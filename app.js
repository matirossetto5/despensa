import { firebaseConfig, DEFAULT_SETTINGS, UNITS } from './config.js';
import { icon, hydrateIcons } from './icons.js';

/* =========================================================================
   Utilidades
   ========================================================================= */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Crea elementos DOM sin innerHTML (lo que escribe el usuario nunca se interpreta como HTML). */
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) {
    if (c == null || c === false || c === '') continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

const round = (n) => Math.round(n * 1000) / 1000;
const num = (s) => { const n = parseFloat(String(s).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const fmtNum = (n) => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 });
const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
/** Todas las palabras buscadas están, en cualquier orden. */
const matches = (text, q) => { const t = norm(text).replace(/(\d),(\d)/g, '$1.$2'); return norm(q).replace(/(\d),(\d)/g, '$1.$2').split(/\s+/).every((w) => t.includes(w)); };
const toISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDaysISO = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return toISO(d); };
const fmtDate = (iso) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y.slice(2)}`; };
const step = (unit) => UNITS[unit] ?? 1;

function daysUntil(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((new Date(y, m - 1, d) - today) / 86400000);
}

function timeAgo(ts) {
  if (!ts) return '';
  const min = (Date.now() - ts) / 60000;
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${Math.floor(min)} min`;
  if (min < 1440) return `hace ${Math.floor(min / 60)} h`;
  if (min < 43200) return `hace ${Math.floor(min / 1440)} d`;
  return new Date(ts).toLocaleDateString('es-AR');
}

const toastEl = $('#toast');
let toastTimer;
/** Aviso abajo. actions: pares etiqueta, función (hasta dos). */
function toast(msg, ...actions) {
  const t = toastEl;
  t.replaceChildren(h('span', {}, msg));
  for (let i = 0; i < actions.length; i += 2) {
    if (actions[i]) t.append(h('button', { type: 'button', onclick: () => { t.hidden = true; actions[i + 1](); } }, actions[i]));
  }
  // Con una ventana abierta el aviso va adentro (si no, queda tapado y no se puede tocar).
  const host = $$('dialog[open]').pop();
  (host || document.body).append(t);
  host?.addEventListener('close', () => { if (host.contains(t)) document.body.append(t); }, { once: true });
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, actions[0] ? 6000 : 2600);
}

/**
 * Ventana propia para confirmar o escribir algo (en vez de confirm/prompt del navegador).
 * Devuelve true/false; con input, el texto escrito o null si cancelan.
 */
function ask({ title, text = '', list = [], ok = 'Aceptar', cancel = 'Cancelar', danger = false, input = null, dismiss }) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'ask' });
    const field = input ? h('input', { type: 'text', value: input.value ?? '', placeholder: input.placeholder || '', autocomplete: 'off', 'aria-label': title }) : null;
    const no = field ? null : false;
    const away = dismiss === undefined ? no : dismiss; // cerrar sin elegir
    const done = (v) => { if (dlg.open) dlg.close(); dlg.remove(); resolve(v); };
    dlg.append(h('form', { class: 'sheet', novalidate: true, onsubmit: (e) => { e.preventDefault(); done(field ? field.value.trim() : true); } },
      h('div', { class: 'sheet-head' }, h('h2', {}, title)),
      text ? h('p', { class: 'ask-text' }, text) : null,
      list.length ? h('ul', { class: 'ask-list' }, ...list.slice(0, 10).map((x) => h('li', {}, x)),
        list.length > 10 ? h('li', { class: 'muted' }, `y ${list.length - 10} más`) : null) : null,
      field ? h('label', { class: 'field' }, field) : null,
      h('div', { class: 'sheet-foot' },
        h('button', { type: 'button', class: 'btn ghost', onclick: () => done(no) }, cancel),
        h('button', { type: 'submit', class: `btn primary${danger ? ' danger-fill' : ''}` }, ok))));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); done(away); });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) done(away); });
    document.body.append(dlg);
    dlg.showModal();
    if (field) { field.focus(); field.select(); }
  });
}

/* =========================================================================
   Estado y backend
   ========================================================================= */
const state = {
  user: null,
  hid: null,
  household: null,
  products: [],
  shopping: [],
  purchases: [],        // compras registradas (con precio opcional)
  thumbs: new Map(),    // clave del producto -> miniatura
  photoDraft: undefined, // foto elegida en el formulario: undefined = sin cambios, null = quitar
  spendMonth: null,     // mes que se ve en Gastos ('AAAA-MM')
  loaded: false,
  unsubs: [],
  tab: 'inventory',
  status: 'all',        // filtro del resumen: all | expired | soon | low
  loc: '',              // filtro por ubicación
  q: '',
  cq: '',               // Productos: búsqueda
  cview: 'products',    // Productos: products | brands
  cfilter: '',          // Productos: '' | in | out | todo
  cbrand: '',           // Productos: filtro por marca
  csort: localStorage.getItem('csort') || 'category',
  sort: localStorage.getItem('sort') || 'location',
  collapsed: new Set(JSON.parse(localStorage.getItem('collapsed') || '[]')), // secciones plegadas
  editing: null,
  pendingName: null,
};

/** Ajustes de la despensa (compartidos entre los integrantes). */
const S = () => ({ ...DEFAULT_SETTINGS, ...(state.household?.settings || {}) });

const isOut = (p) => Number(p.quantity) <= 0;
/** Queda poco (pero algo queda): pasa solo a compras. Los agotados no: se mandan a mano. */
const isLow = (p) => Number(p.minStock) > 0 && !isOut(p) && Number(p.quantity) < Number(p.minStock);
/** Ya está en la lista de compras (agregado a mano o desde un agotado). */
const inList = (p) => state.shopping.some((s) => s.productId === p.id || s.key === keyOf(p));
const isExpired = (p) => { const d = daysUntil(p.expiry); return d != null && d < 0 && !isOut(p); };
const isSoon = (p) => { const d = daysUntil(p.expiry); return d != null && d >= 0 && d <= S().expiryWarnDays && !isOut(p); };

/* Productos abiertos: p.open = { at: 'AAAA-MM-DD', loc, from } o null.
   loc: dónde quedó la unidad abierta si es distinto de p.location (varias unidades, abrieron una).
   from: dónde estaba el producto antes de moverlo entero al abrirlo (vuelve ahí cuando se termina). */
const isOpen = (p) => !!p.open?.at && !isOut(p) && !isBulk(p);
const countable = (unit) => unit === 'u' || unit === 'pack';
function openedAgo(p) {
  const d = -daysUntil(p.open.at);
  return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} d`;
}
/** Al consumir: se cierra el abierto si se terminó todo o si se usó una unidad entera. */
function closeOpenPatch(p, newQty, used) {
  if (!p.open) return {};
  if (newQty <= 0) return { open: null, ...(p.open.from ? { location: p.open.from } : {}) };
  if (used && countable(p.unit)) return { open: null };
  return {};
}
/** Redondea hacia arriba al paso de la unidad (ej: de a 0,5 kg). */
const ceilStep = (n, unit) => round(Math.ceil(round(n / step(unit))) * step(unit));
/** Cuánto comprar: llevar el stock al doble del mínimo, o a dos semanas de consumo si ya lo conocemos. */
const toBuy = (p) => {
  const r = rateOf(p);
  const target = Math.max(Number(p.minStock) * 2, r ? r * 14 : 0);
  return ceilStep(Math.max(target - Number(p.quantity), step(p.unit)), p.unit);
};

/* =========================================================================
   Tandas: un producto puede tener varias, cada una con su vencimiento.
   p.lots = [{ q, e }] (e = 'AAAA-MM-DD' o null). quantity y expiry se derivan:
   quantity = suma de tandas, expiry = la fecha más próxima.
   ========================================================================= */
const byExpiry = (a, b) => (a.e || '9999').localeCompare(b.e || '9999');

function lotsOf(p) {
  const q = round(Number(p.quantity) || 0);
  if (q <= 0) return [];
  let lots = (Array.isArray(p.lots) ? p.lots : [])
    .map((l) => ({ q: round(Number(l.q) || 0), e: l.e || null })).filter((l) => l.q > 0);
  if (!lots.length) return [{ q, e: p.expiry || null }];
  const sum = round(lots.reduce((s, l) => s + l.q, 0));
  if (sum < q) lots.push({ q: round(q - sum), e: null });
  else if (sum > q) lots = consumeLots(lots, sum - q);
  return lots.sort(byExpiry);
}

/** Saca una cantidad empezando por la tanda que vence antes. */
function consumeLots(lots, amount) {
  let left = round(amount);
  const out = [];
  for (const l of [...lots].sort(byExpiry)) {
    const take = Math.min(l.q, left);
    left = round(left - take);
    if (l.q - take > 0) out.push({ q: round(l.q - take), e: l.e });
  }
  return out;
}

function addLot(lots, q, e) {
  if (!(q > 0)) return lots;
  const same = lots.find((l) => (l.e || null) === (e || null));
  return (same ? lots.map((l) => (l === same ? { ...l, q: round(l.q + q) } : l)) : [...lots, { q: round(q), e: e || null }]).sort(byExpiry);
}

/** Campos a guardar a partir de las tandas. */
function lotsPatch(lots) {
  const clean = lots.filter((l) => l.q > 0).sort(byExpiry);
  return {
    lots: clean,
    quantity: round(clean.reduce((s, l) => s + l.q, 0)),
    expiry: clean.map((l) => l.e).filter(Boolean).sort()[0] || null,
  };
}

/* =========================================================================
   Consumo: cada vez que restan, se anota cuánto y cuándo (p.useLog = [[ms, cant]]).
   Con eso se estima cuánto consumen por día y cuánto les dura lo que hay.
   ========================================================================= */
const DAY = 86400000;

function rateOf(p) {
  const log = (p.useLog || []).filter(([t]) => Date.now() - t < 120 * DAY);
  if (log.length < 3) return null;
  const days = (Date.now() - log[0][0]) / DAY;
  if (days < 7) return null;
  const used = log.slice(1).reduce((s, [, q]) => s + Number(q), 0);
  return used > 0 ? used / days : null;
}

function daysLeft(p) {
  const r = rateOf(p);
  return r && !isOut(p) ? Math.floor(Number(p.quantity) / r) : null;
}

/** Mínimo sugerido: lo que consumen en una semana. */
function suggestedMin(p) {
  const r = rateOf(p);
  return r ? ceilStep(Math.max(r * 7, step(p.unit)), p.unit) : null;
}

/** Se acaba pronto según el consumo (y todavía no está en "Queda poco"). */
const runsOutSoon = (p) => { const d = daysLeft(p); return d != null && d <= 5 && !isLow(p); };

const round1 = (n) => Math.round(n * 10) / 10;
const fmtPer = (r, unit) => (r >= 1 ? `~${fmtNum(round1(r))} ${unit} por día` : `~${fmtNum(round1(r * 7))} ${unit} por semana`);

const params = new URLSearchParams(location.search);
const DEMO = params.has('demo');
const CONFIGURED = DEMO || !String(firebaseConfig.apiKey).startsWith('PEGAR');

function onBackendError(e) {
  console.error(e);
  toast(e?.code === 'permission-denied' ? 'No tenés permiso para esa acción.' : 'No se pudo guardar. Probá de nuevo.');
}

let be = null;
try {
  if (DEMO) be = (await import('./demo.js')).createBackend();
  else if (CONFIGURED) be = (await import('./firebase-data.js')).createBackend(firebaseConfig, onBackendError);
} catch (e) {
  console.error('No se pudo iniciar el backend', e);
}

/* =========================================================================
   Arranque y pantallas
   ========================================================================= */
hydrateIcons();
bindStatic();
applyTheme();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

if (!be) show('setup');
else be.onUser(handleUser);

function show(name) {
  for (const n of ['setup', 'auth', 'onboard', 'app']) $('#screen-' + n).hidden = n !== name;
  if (name === 'app') render();
}

async function handleUser(user) {
  stopWatching();
  if (user && state.pendingName) user = { ...user, name: state.pendingName };
  state.user = user;
  if (!user) { setAuthMode('login'); show('auth'); return; }

  let hid = localStorage.getItem('hid:' + user.uid);
  try {
    const profile = await be.getUserDoc(user.uid);
    hid = profile?.householdId || null;
  } catch { /* sin conexión: usamos la última despensa conocida */ }
  if (hid) enterHousehold(hid);
  else show('onboard');
}

function enterHousehold(hid) {
  state.hid = hid;
  localStorage.setItem('hid:' + state.user.uid, hid);
  show('app');
  const onErr = (e) => {
    if (e?.code === 'permission-denied') {
      stopWatching();
      localStorage.removeItem('hid:' + state.user.uid);
      show('onboard');
      toast('No tenés acceso a esa despensa.');
    } else onBackendError(e);
  };
  state.unsubs = [
    be.watchHousehold(hid, (hh) => {
      if (!hh) return onErr({ code: 'permission-denied' });
      state.household = hh;
      // Una sola vez: el predeterminado viejo (1) pasa a "sin stock" (0).
      if (!hh.settings?.minDefaultV2) {
        updateSettings({ minDefaultV2: true, ...(Number(hh.settings?.minStockDefault ?? 1) === 1 ? { minStockDefault: 0 } : {}) });
      }
      render();
    }, onErr),
    be.watch(hid, 'products', (list) => { state.products = list; state.loaded = true; render(); maybeNotify(); }, onErr),
    be.watch(hid, 'shopping', (list) => { state.shopping = list; render(); }, onErr),
    be.watch(hid, 'purchases', (list) => {
      state.purchases = list.map((x) => ({ ...x, key: x.key || catKey(x.name, x.brand) })).sort((a, b) => (a.at || 0) - (b.at || 0));
      render();
      if ($('#spend-dialog').open) renderSpend();
    }, (e) => console.warn('Compras no disponibles', e)),
    be.watch(hid, 'thumbs', (list) => {
      state.thumbs = new Map(list.filter((x) => x.t).map((x) => [x.id, x.t]));
      render();
    }, (e) => console.warn('Fotos no disponibles', e)),
  ];
}

function stopWatching() {
  state.unsubs.forEach((u) => u && u());
  Object.assign(state, { unsubs: [], hid: null, household: null, products: [], shopping: [], purchases: [], thumbs: new Map(), loaded: false, catalogSeeded: false });
  $('#view').dataset.tab = '';
}

/* =========================================================================
   Ingreso, registro y bienvenida
   ========================================================================= */
let authMode = 'login';
function setAuthMode(mode) {
  authMode = mode;
  const f = $('#auth-form');
  $('#f-name').hidden = mode !== 'signup';
  $('#f-pass').hidden = mode === 'reset';
  f.elements.password.autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
  $('#auth-submit').textContent = { login: 'Ingresar', signup: 'Crear cuenta', reset: 'Enviar email de recuperación' }[mode];
  $('#auth-toggle').textContent = mode === 'login' ? 'Crear una cuenta' : 'Ya tengo cuenta';
  $('#auth-forgot').hidden = mode !== 'login';
  $('#auth-sub').textContent = {
    login: 'Ingresá para ver tu inventario.',
    signup: 'Creá tu cuenta. Después vas a crear una despensa o sumarte a una.',
    reset: 'Te enviamos un email para elegir una contraseña nueva.',
  }[mode];
  $('#auth-error').textContent = '';
}

function authMessage(code) {
  return {
    'auth/invalid-credential': 'Email o contraseña incorrectos.',
    'auth/wrong-password': 'Email o contraseña incorrectos.',
    'auth/user-not-found': 'Email o contraseña incorrectos.',
    'auth/email-already-in-use': 'Ya existe una cuenta con ese email.',
    'auth/weak-password': 'La contraseña debe tener al menos 6 caracteres.',
    'auth/invalid-email': 'El email no es válido.',
    'auth/missing-password': 'Escribí la contraseña.',
    'auth/network-request-failed': 'Sin conexión. Probá de nuevo.',
    'auth/too-many-requests': 'Demasiados intentos. Esperá unos minutos.',
    'auth/operation-not-allowed': 'El ingreso con email no está habilitado en Firebase (Authentication → Método de acceso).',
    'auth/configuration-not-found': 'Falta activar Authentication en la consola de Firebase.',
    name: 'Escribí tu nombre.',
  }[code] || 'No se pudo completar. Probá de nuevo.';
}

async function submitAuth(e) {
  e.preventDefault();
  const f = e.target;
  const email = f.elements.email.value.trim();
  const pass = f.elements.password.value;
  const name = f.elements.name.value.trim();
  const btn = $('#auth-submit');
  $('#auth-error').textContent = '';
  btn.disabled = true;
  try {
    if (authMode === 'reset') {
      await be.resetPassword(email);
      setAuthMode('login');
      toast('Listo: revisá tu email.');
    } else if (authMode === 'signup') {
      if (!name) throw { code: 'name' };
      state.pendingName = name;
      await be.signUp(name, email, pass);
    } else {
      await be.signIn(email, pass);
    }
  } catch (err) {
    state.pendingName = null;
    $('#auth-error').textContent = authMessage(err?.code);
  } finally {
    btn.disabled = false;
  }
}

async function submitOnboard(e, kind) {
  e.preventDefault();
  const f = e.target;
  const err = $('#onboard-error');
  const btn = f.querySelector('[type=submit]');
  err.textContent = '';
  btn.disabled = true;
  try {
    let hid;
    if (kind === 'create') {
      hid = await be.createHousehold(state.user, f.elements.name.value.trim() || 'Nuestra despensa');
    } else {
      const code = f.elements.code.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (code.length !== 8) throw { code: 'format' };
      hid = await be.joinHousehold(state.user, code);
    }
    enterHousehold(hid);
  } catch (ex) {
    err.textContent = {
      format: 'El código tiene 8 caracteres (ej: ABCD-EFGH).',
      'not-found': 'No existe una despensa con ese código.',
      'permission-denied': 'No se pudo unir. Puede que la despensa ya esté completa.',
      unavailable: 'Sin conexión. Probá de nuevo.',
    }[ex?.code] || 'No se pudo completar. Probá de nuevo.';
  } finally {
    btn.disabled = false;
  }
}

/** Desde Ajustes: cambiar a otra despensa con su código. */
async function joinOtherHousehold(e) {
  e.preventDefault();
  const f = e.target;
  const btn = f.querySelector('[type=submit]');
  const code = f.elements.code.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 8) return toast('El código tiene 8 caracteres (ej: ABCD-EFGH).');
  if (code === state.hid) return toast('Ya estás en esa despensa.');
  const oldHid = state.hid;
  const oldCode = `${oldHid.slice(0, 4)}-${oldHid.slice(4)}`;
  const alone = (state.household?.members || []).length <= 1;
  if (!await ask({
    title: '¿Pasarte a la otra despensa?',
    text: `Vas a salir de “${state.household?.name || 'esta'}”. `
      + (alone ? `Sos la única persona: los datos no se borran, pero solo se puede volver con el código ${oldCode}. Anotalo antes.`
        : `Los demás la siguen usando. Para volver vas a necesitar el código ${oldCode}.`),
    ok: 'Pasarme',
  })) return;
  btn.disabled = true;
  try {
    const hid = await be.joinHousehold(state.user, code);
    // Ya estás en la nueva: salir de la anterior. Si falla (p. ej. sin conexión) no frena el cambio.
    be.removeMember(state.user, oldHid).catch((err) => console.warn('No se pudo salir de la despensa anterior', err));
    stopWatching();
    enterHousehold(hid);
    toast('Te uniste a la despensa.');
  } catch (ex) {
    toast({
      'not-found': 'No existe una despensa con ese código.',
      'permission-denied': 'No se pudo unir. Puede que la despensa ya esté completa.',
      unavailable: 'Sin conexión. Probá de nuevo.',
    }[ex?.code] || 'No se pudo completar. Probá de nuevo.');
  } finally {
    btn.disabled = false;
  }
}

async function leaveHousehold() {
  const code = `${state.hid.slice(0, 4)}-${state.hid.slice(4)}`;
  const alone = (state.household?.members || []).length <= 1;
  const text = alone
    ? `Sos la única persona: los datos no se borran, pero solo se puede volver a entrar con el código ${code}. Anotalo antes de salir.`
    : `Los demás la siguen usando. Para volver vas a necesitar el código ${code}.`;
  if (!await ask({ title: `¿Dejar “${state.household?.name || 'esta despensa'}”?`, text, ok: 'Dejar', danger: true })) return;
  try {
    await be.leaveHousehold(state.user, state.hid);
  } catch (ex) {
    return toast(ex?.code === 'unavailable' ? 'Sin conexión. Probá de nuevo.' : 'No se pudo salir. Probá de nuevo.');
  }
  localStorage.removeItem('hid:' + state.user.uid);
  stopWatching();
  show('onboard');
  toast('Saliste de la despensa.');
}

/* =========================================================================
   Eventos fijos
   ========================================================================= */
function bindStatic() {
  $('#auth-form').addEventListener('submit', submitAuth);
  $('#auth-toggle').addEventListener('click', () => setAuthMode(authMode === 'login' ? 'signup' : 'login'));
  $('#auth-forgot').addEventListener('click', () => setAuthMode('reset'));
  $('#create-form').addEventListener('submit', (e) => submitOnboard(e, 'create'));
  $('#join-form').addEventListener('submit', (e) => submitOnboard(e, 'join'));
  $('#onboard-logout').addEventListener('click', () => be.signOut());

  $$('.bottomnav [data-tab]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
  $('#nav-add').addEventListener('click', () => openEditor(null));

  // Despensa: stock de un producto
  const dlg = $('#edit-dialog');
  const f = $('#edit-form');
  dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  // Ojo: los botones del contador NO pueden estar dentro de un <label>: en iPhone, tocar "+"
  // también "tocaba" el primer botón del label (el "−") y el número no cambiaba.
  $$('[data-step]', f).forEach((b) => b.addEventListener('click', () => {
    const q = f.elements.quantity;
    q.value = Math.max(0, round(num(q.value) + Number(b.dataset.step) * step(f.elements.unit.value)));
    updatePriceHint();
  }));
  $$('#quick-dates button').forEach((b) => b.addEventListener('click', () => {
    f.elements.expiry.value = b.dataset.days === '' ? '' : addDaysISO(Number(b.dataset.days));
  }));
  f.elements.price.addEventListener('input', updatePriceHint);
  f.elements.quantity.addEventListener('input', updatePriceHint);
  $('#pick-q').addEventListener('input', renderPicker);
  $('#pick-q').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    $('#pick-list .row')?.click();
  });

  // Productos: ficha del producto
  const pdlg = $('#product-dialog');
  const pf = $('#product-form');
  pdlg.querySelector('[data-close]').addEventListener('click', () => pdlg.close());
  pdlg.addEventListener('click', (e) => { if (e.target === pdlg) pdlg.close(); });
  pf.addEventListener('submit', submitProduct);
  pf.elements.name.addEventListener('input', syncProductForm);
  pf.elements.brand.addEventListener('input', syncProductForm);
  pf.elements.pack.addEventListener('input', syncProductForm);
  pf.elements.size.addEventListener('input', syncProductForm);
  $('#product-delete').addEventListener('click', deleteProduct);
  $('#product-stock').addEventListener('click', productToStock);
  $('#product-variant').addEventListener('click', productVariant);
  $('#photo-input').addEventListener('change', pickPhoto);
  $('#photo-remove').addEventListener('click', () => { state.photoDraft = null; renderPhotoEdit(); });
  $('#photo-preview').addEventListener('click', () => {
    const p = { name: pf.elements.name.value.trim(), brand: pf.elements.brand.value.trim(), key: state.prodKey };
    openPhoto(p, state.photoDraft || undefined);
  });
  const pd = $('#photo-dialog');
  pd.querySelector('[data-close]').addEventListener('click', () => pd.close());
  pd.addEventListener('click', (e) => { if (e.target === pd || e.target.id === 'photo-full') pd.close(); });
  $('#split-btn').addEventListener('click', () => {
    const q = Math.max(0, round(num(f.elements.quantity.value)));
    setLotMode([...(q > 0 ? [{ q, e: f.elements.expiry.value || null }] : []), { q: step(f.elements.unit.value), e: '' }]);
    $$('#lots-rows input[type=date]').pop()?.focus();
  });
  $('#lot-add').addEventListener('click', () => {
    renderLotRows([...readLots(), { q: step(f.elements.unit.value), e: '' }]);
    $$('#lots-rows input[type=date]').pop()?.focus();
  });

  // Abierto
  $('#open-btn').addEventListener('click', () => state.editing && openOpen(state.editing));
  $('#unopen-btn').addEventListener('click', unopenEditing);
  const od = $('#open-dialog');
  od.querySelector('[data-close]').addEventListener('click', () => od.close());
  od.addEventListener('click', (e) => { if (e.target === od) od.close(); });
  $('#open-form').elements.loc.addEventListener('change', syncOpenHint);
  $('#open-form').addEventListener('submit', submitOpen);

  // Registrar compra
  const bd = $('#buy-dialog');
  const bf = $('#buy-form');
  bd.querySelector('[data-close]').addEventListener('click', () => bd.close());
  bd.addEventListener('click', (e) => { if (e.target === bd) bd.close(); });
  $$('[data-bstep]', bf).forEach((b) => b.addEventListener('click', () => {
    const q = bf.elements.quantity;
    q.value = Math.max(0, round(num(q.value) + Number(b.dataset.bstep) * step(state.buyingProduct?.unit)));
    updateBuyHint();
  }));
  $$('#buy-dates button').forEach((b) => b.addEventListener('click', () => {
    bf.elements.expiry.value = b.dataset.days === '' ? '' : addDaysISO(Number(b.dataset.days));
  }));
  bf.elements.price.addEventListener('input', updateBuyHint);
  bf.elements.quantity.addEventListener('input', updateBuyHint);
  bf.addEventListener('submit', submitBuy);

  // Gastos
  const sd = $('#spend-dialog');
  sd.querySelector('[data-close]').addEventListener('click', () => sd.close());
  sd.addEventListener('click', (e) => { if (e.target === sd) sd.close(); });
  $('#spend-prev').addEventListener('click', () => { state.spendMonth = shiftMonth(state.spendMonth, -1); renderSpend(); });
  $('#spend-next').addEventListener('click', () => { state.spendMonth = shiftMonth(state.spendMonth, 1); renderSpend(); });
  f.elements.alertOn.addEventListener('change', syncAlertRow);
  f.addEventListener('submit', saveEditor);
  $('#delete-btn').addEventListener('click', deleteEditing);
  $('#to-list-btn').addEventListener('click', addEditingToList);

  // Conexión
  const syncOnline = () => { $('#offline').hidden = !be || be.demo || navigator.onLine; };
  addEventListener('online', syncOnline);
  addEventListener('offline', syncOnline);
  syncOnline();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
}

function setTab(tab) {
  state.tab = tab;
  render();
  window.scrollTo(0, 0);
}

/* =========================================================================
   Render general
   ========================================================================= */
function render() {
  if ($('#screen-app').hidden) return;
  seedCatalog();
  const pending = shoppingAuto().length + state.shopping.length;
  const badge = $('#shop-count');
  badge.hidden = pending === 0;
  badge.textContent = pending;
  $$('.bottomnav [data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));
  renderTopbar();
  if ($('#edit-dialog').open && !state.picking) renderProdCard();
  if (state.tab === 'inventory') renderInventory();
  else if (state.tab === 'catalog') renderCatalog();
  else if (state.tab === 'shopping') renderShopping();
  else renderSettings();
}

function renderTopbar() {
  const actions = $('#top-actions');
  actions.replaceChildren();
  const hhName = state.household?.name || '';
  if (state.tab === 'inventory') {
    $('#view-title').textContent = 'Despensa';
    const n = state.products.length;
    $('#view-sub').textContent = [hhName, state.loaded ? `${n} producto${n === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
  } else if (state.tab === 'catalog') {
    const n = familiesOf(catalog()).length;
    $('#view-title').textContent = 'Productos';
    $('#view-sub').textContent = `${n} producto${n === 1 ? '' : 's'} · marca, foto y envase`;
    actions.append(
      h('button', { class: 'icon-btn', 'aria-label': 'Nuevo producto', title: 'Nuevo producto', onclick: () => openProductEditor(null) }, icon('plus')));
  } else if (state.tab === 'shopping') {
    const n = shoppingAuto().length + state.shopping.length;
    $('#view-title').textContent = 'Compras';
    $('#view-sub').textContent = n ? `${n} para comprar` : 'Todo en orden';
    actions.append(h('button', { class: 'icon-btn', 'aria-label': 'Compartir lista', title: 'Compartir lista', onclick: shareList }, icon('share')));
  } else {
    $('#view-title').textContent = 'Ajustes';
    $('#view-sub').textContent = hhName;
  }
}

/** Arma la estructura fija de una pestaña una sola vez (así no se pierde lo que se está escribiendo). */
function ensureView(tab, build) {
  const v = $('#view');
  if (v.dataset.tab !== tab) {
    v.dataset.tab = tab;
    v.replaceChildren(...build());
  }
}

const group = (title, rows, aside) =>
  h('section', { class: 'group' },
    title ? h('div', { class: 'group-title' }, h('span', {}, title), aside ? h('span', {}, aside) : null) : null,
    h('div', { class: 'list-card' }, rows));

/* =========================================================================
   Inventario
   ========================================================================= */
function renderInventory() {
  ensureView('inventory', () => [
    h('div', { class: 'summary', id: 'inv-summary' }),
    h('div', { class: 'searchbar' },
      h('label', { class: 'search' }, icon('search', 18),
        h('input', { type: 'search', placeholder: 'Buscar', 'aria-label': 'Buscar por nombre, marca, envase o sección', value: state.q, oninput: (e) => { state.q = e.target.value; renderInventory(); } })),
      h('select', { class: 'sort', 'aria-label': 'Ordenar', onchange: (e) => { state.sort = e.target.value; localStorage.setItem('sort', state.sort); renderInventory(); } },
        [['location', 'Por ubicación'], ['category', 'Por categoría'], ['expiry', 'Por vencimiento'], ['name', 'Por nombre'], ['recent', 'Recientes']]
          .map(([v, t]) => h('option', { value: v, selected: v === state.sort }, t)))),
    h('div', { class: 'chips', id: 'inv-chips' }),
    h('div', { id: 'inv-fix' }),
    h('div', { id: 'inv-list' }),
  ]);

  // Resumen (también funciona como filtro)
  const counts = {
    expired: state.products.filter(isExpired).length,
    soon: state.products.filter(isSoon).length,
    low: state.products.filter(isLow).length,
  };
  $('#inv-summary').replaceChildren(...[
    ['expired', 'Vencidos', 'danger'],
    ['soon', `Vencen en ${S().expiryWarnDays} d`, 'warn'],
    ['low', 'Para reponer', 'warn'],
  ].map(([key, label, tone]) => h('button', {
    class: `stat ${tone}${counts[key] ? '' : ' zero'}${state.status === key ? ' active' : ''}`,
    onclick: () => { state.status = state.status === key ? 'all' : key; renderInventory(); },
  }, h('b', {}, counts[key]), h('span', {}, label))));

  // Ubicaciones
  const locs = S().locations;
  $('#inv-chips').replaceChildren(
    h('button', { class: `chip${!state.loc ? ' active' : ''}`, onclick: () => { state.loc = ''; renderInventory(); } }, 'Todas'),
    ...locs.map((l) => h('button', { class: `chip${state.loc === l ? ' active' : ''}`, onclick: () => { state.loc = state.loc === l ? '' : l; renderInventory(); } },
      l, ' ', h('span', { class: 'muted' }, state.products.filter((p) => atLoc(p, l)).length))));
  const nOpen = state.products.filter(isOpen).length;
  if (nOpen || state.status === 'open') {
    $('#inv-chips').append(h('span', { class: 'chip-sep' }),
      h('button', { class: `chip${state.status === 'open' ? ' active' : ''}`, onclick: () => { state.status = state.status === 'open' ? 'all' : 'open'; renderInventory(); } },
        'Abiertos ', h('span', { class: 'muted' }, nOpen)));
  }

  const foldAll = foldAllChip();
  if (foldAll && !['expiry', 'recent'].includes(state.sort)) $('#inv-chips').append(h('span', { class: 'chip-sep' }), foldAll);

  // Todavía no se usan secciones: se ofrece ordenar todo de una vez.
  $('#inv-fix').replaceChildren(...(state.loaded && offerSections() ? [sectionsBox()] : []));

  const list = $('#inv-list');
  if (!state.loaded) { list.replaceChildren(h('div', { class: 'empty' }, h('p', {}, 'Cargando…'))); return; }
  if (!state.products.length) {
    list.replaceChildren(h('div', { class: 'empty' }, icon('box', 40),
      h('p', { class: 'serif', style: 'font-size:19px;color:var(--text)' }, 'La despensa está vacía'),
      h('p', {}, 'Tocá Agregar y elegí un producto de tu lista (o creá uno nuevo).'),
      h('div', { class: 'inline', style: 'justify-content:center;margin-top:16px' },
        h('button', { class: 'btn primary', onclick: () => openEditor(null) }, icon('plus', 18), 'Agregar'))));
    return;
  }

  const items = filterProducts();
  if (!items.length) {
    list.replaceChildren(h('div', { class: 'empty' }, icon('search', 36), h('p', {}, 'Ningún producto coincide con el filtro.'),
      h('button', { class: 'link', onclick: clearFilters }, 'Quitar filtros')));
    return;
  }
  list.replaceChildren(...groupProducts(items).map(([title, g]) => group(title, inventoryRows(g, state.sort === 'location' ? title : state.loc), title ? String(g.length) : null)));
}

function clearFilters() {
  Object.assign(state, { status: 'all', loc: '', q: '' });
  $('#view').dataset.tab = '';
  renderInventory();
}

/** Está en esa ubicación (o tiene ahí la unidad abierta). */
const atLoc = (p, l) => p.location === l || (isOpen(p) && p.open.loc === l);

function filterProducts() {
  const q = norm(state.q);
  return state.products.filter((p) =>
    (!q || matches(`${p.name} ${p.brand || ''} ${packLabel(entryOf(p))} ${sectionOf(p.name)}`, q)) &&
    (!state.loc || atLoc(p, state.loc)) &&
    (state.status === 'all' ||
      (state.status === 'open' && isOpen(p)) ||
      (state.status === 'expired' && isExpired(p)) ||
      (state.status === 'soon' && isSoon(p)) ||
      (state.status === 'low' && isLow(p))));
}

function groupProducts(items) {
  const byName = (a, b) => a.name.localeCompare(b.name, 'es');
  const sort = state.status === 'soon' || state.status === 'expired' ? 'expiry' : state.sort;
  if (sort === 'location' || sort === 'category') {
    const order = sort === 'location' ? S().locations : S().categories;
    const of = new Map(items.map((p) => [p, sort === 'category' && sectionOf(p.name) ? shownCategory(p.name) : p[sort]]));
    const keys = [...new Set([...order, ...of.values()])];
    return keys.map((k) => [k, items.filter((p) => of.get(p) === k).sort(byName)]).filter(([, g]) => g.length);
  }
  const cmp = {
    expiry: (a, b) => (a.expiry || '9999').localeCompare(b.expiry || '9999') || byName(a, b),
    name: byName,
    recent: (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0),
  }[sort];
  return [[null, [...items].sort(cmp)]];
}

/**
 * Fila de la despensa. variant: dentro de un producto con varias marcas (título = marca).
 * section: dentro de una sección (título = tipo, sin repetir la sección).
 * deep: marca de un tipo que ya está dentro de una sección. sameBrand: misma marca que la fila de arriba.
 */
function productRow(p, { variant = false, section = '', deep = false, sameBrand = false } = {}) {
  const d = daysUntil(p.expiry);
  const warnDays = S().expiryWarnDays;
  const tags = [];
  const firstLot = lotsOf(p)[0];
  const partial = firstLot && firstLot.q < Number(p.quantity) ? `${fmtNum(firstLot.q)} ${p.unit} ` : '';
  if (d != null && !isOut(p)) {
    if (d < 0) tags.push(['danger', partial ? `${partial}vencido` : `Vencido hace ${-d} d`]);
    else if (partial && d <= warnDays) tags.push([d <= 0 ? 'danger' : 'warn', d === 0 ? `${partial}vence hoy` : `${partial}vence en ${d} d`]);
    else if (d === 0) tags.push(['danger', 'Vence hoy']);
    else if (d <= warnDays) tags.push(['warn', d === 1 ? 'Vence mañana' : `Vence en ${d} d`]);
  }
  if (isOpen(p)) tags.push(['open', `Abierto ${openedAgo(p)}`]);
  if (isOut(p)) tags.push(['neutral', 'Agotado']);
  else if (isLow(p)) tags.push(['warn', 'Queda poco']);
  else if (runsOutSoon(p)) { const dl = daysLeft(p); tags.push(['warn', dl <= 1 ? 'Se acaba mañana' : `Se acaba en ~${dl} d`]); }

  const lots = lotsOf(p);
  const dated = lots.filter((l) => l.e);
  const where = state.sort === 'location' || state.loc ? null : p.location;
  const dl = daysLeft(p);
  // Entre las marcas de un tipo se ve el envase completo (lata, botella…): es lo que las distingue.
  const pres = isBulk(p) ? 'A granel' : variant ? packLabel(entryOf(p)) : entryOf(p)?.size;
  const sub = [
    variant || (section && titleInSection(p, section) === p.brand) ? pres : [p.brand, pres].filter(Boolean).join(' '), where,
    isOpen(p) && p.open.loc ? `abierto en ${p.open.loc}` : null,
    p.expiry && d > warnDays ? `vence ${fmtDate(p.expiry)}` : null,
    dated.length > 1 ? `${lots.length} tandas` : null,
    dl != null && dl > 5 ? `alcanza ~${dl} d` : null,
  ].filter(Boolean).join(' · ');
  const label = [p.name, variant ? p.brand : null].filter(Boolean).join(' ');
  return h('div', { class: `row${isOut(p) ? ' out' : ''}${variant || section ? ' variant' : ''}${deep ? ' deep' : ''}${sameBrand ? ' same-brand' : ''}` },
    thumbEl(p, { slot: variant, onEmpty: () => (variant && entryOf(p) ? openProductEditor(entryOf(p)) : openEditor(p)) }),
    h('button', { class: 'row-main', 'aria-label': `Editar ${label}`, onclick: () => openEditor(p) },
      h('div', { class: 'row-title' }, variant ? p.brand || 'Sin marca' : section ? titleInSection(p, section) : p.name),
      sub ? h('div', { class: 'row-sub' }, sub) : null,
      tags.length ? h('div', { class: 'row-tags' }, tags.map(([tone, t]) => h('span', { class: `tag ${tone}` }, t))) : null),
    isOut(p)
      // Agotado: no pasa solo a compras; se manda con un toque (o se vuelve a sumar con +).
      ? h('div', { class: 'out-actions' },
        inList(p)
          ? h('span', { class: 'in-list' }, icon('check', 14), 'En compras')
          : h('button', { class: 'btn', 'aria-label': `Mandar ${label} a compras`, onclick: () => addToList(p) }, icon('cart', 16), 'A compras'),
        h('button', { class: 'icon-btn qty-plus', 'aria-label': `Sumar ${label}`, onclick: () => changeQty(p, 1) }, icon('plus', 16)))
      : h('div', { class: 'qty' },
        h('button', { 'aria-label': `Restar ${label}`, onclick: () => changeQty(p, -1) }, icon('minus', 16)),
        h('div', { class: 'n' }, fmtNum(p.quantity), h('small', {}, p.unit)),
        h('button', { 'aria-label': `Sumar ${label}`, onclick: () => changeQty(p, 1) }, icon('plus', 16))));
}

/**
 * Filas de un grupo de la despensa: los productos de una misma sección van juntos, igual que
 * las marcas de un mismo producto, y los agotados, al final. Por vencimiento o recientes se respeta ese orden.
 */
function inventoryRows(items, place = '') {
  const outLast = (list) => [...list.filter((p) => !isOut(p)), ...list.filter(isOut)];
  const sort = state.status === 'soon' || state.status === 'expired' ? 'expiry' : state.sort;
  if (sort === 'expiry' || sort === 'recent') return outLast(items).map((p) => productRow(p));
  const fams = new Map();
  for (const p of items) { const n = norm(p.name); if (!fams.has(n)) fams.set(n, []); fams.get(n).push(p); }
  const done = (f) => f.every(isOut);
  const isOpenSec = (s) => !!state.q || !state.collapsed.has(norm(s));
  const head = (title, category, sub, list, cls = 'family', name = title) => {
    const summary = stockSummaryOf(list);
    // Si hay más en otra ubicación (o el filtro deja algo afuera), no es el total.
    const all = state.products.filter((p) => (norm(p.name) === norm(name) && cls !== 'section') || (cls === 'section' && sectionOf(p.name) === title));
    const scope = stockSummaryOf(all) === summary ? 'en total' : place ? `en ${place}` : 'en esta vista';
    return h('div', { class: `row ${cls === 'section' ? 'family' : cls}${done(list) ? ' out' : ''}` },
      artEl(name, category),
      cls === 'section'
        ? foldButton(title, isOpenSec(title), h('div', { class: 'row-title' }, title), h('div', { class: 'row-sub' }, sub),
          isOpenSec(title) ? null : hiddenAlerts(list))
        : h('div', { class: 'row-main' },
          h('div', { class: 'row-title' }, title),
          h('div', { class: 'row-sub' }, sub)),
      h('div', { class: 'stock' }, h('b', {}, summary || 'Agotado'), summary ? scope : null));
  };
  const outLastFams = (list) => [...list.filter((f) => !done(f)), ...list.filter(done)];
  // Las marcas de un tipo, con los envases de cada una juntos.
  const brandRows = (f, opts) => outLast([...f].sort((a, b) => (a.brand || '').localeCompare(b.brand || '', 'es')))
    .map((p, i, l) => productRow(p, { variant: true, sameBrand: i > 0 && norm(l[i - 1].brand) === norm(p.brand) && isOut(l[i - 1]) === isOut(p), ...opts }));
  const brandsText = (f) => {
    const n = new Set(f.map((p) => norm(p.brand))).size;
    return n > 1 ? `${n} marcas` : [f[0].brand, `${f.length} envases`].filter(Boolean).join(' · ');
  };
  const blocks = sectionBlocks([...fams.values()], (f) => f[0].name);
  const out = (b) => b.fams.every(done);
  return [...blocks.filter((b) => !out(b)), ...blocks.filter(out)].flatMap(({ section, fams: fs }) => {
    if (!section) {
      const f = fs[0];
      if (f.length === 1) return [productRow(f[0])];
      const sec = sectionOf(f[0].name);
      return [head(f[0].name, f[0].category, (sec && norm(sec) !== norm(f[0].name) ? `${sec} · ` : '') + brandsText(f), f), ...brandRows(f)];
    }
    // Sección → tipo → marca → envase. Un tipo con una sola marca y envase va en una fila.
    return [
      head(section, fs[0][0].category, `${fs.length} tipos`, fs.flat(), 'section'),
      ...(isOpenSec(section) ? outLastFams(fs) : []).flatMap((f) => {
        const { name, category } = f[0];
        if (f.length === 1) return [productRow(f[0], { section })];
        if (norm(name) === norm(section)) return brandRows(f);
        return [head(nameInSection(name, section), category, brandsText(f), f, 'family variant', name), ...brandRows(f, { deep: true })];
      }),
    ];
  });
}

/** Encabezado que pliega o despliega una sección (se recuerda en este dispositivo). */
function foldButton(section, open, ...kids) {
  return h('button', { class: `row-main fold${open ? ' open' : ''}`, 'aria-expanded': String(open), 'aria-label': `${open ? 'Plegar' : 'Desplegar'} ${section}`, onclick: () => foldSections([section], open) },
    h('span', { class: 'fold-icon', 'aria-hidden': 'true' }, icon('chevronRight', 16)), h('div', {}, kids));
}

function foldSections(list, fold) {
  for (const s of list) state.collapsed[fold ? 'add' : 'delete'](norm(s));
  localStorage.setItem('collapsed', JSON.stringify([...state.collapsed]));
  render();
}

/** Botón para plegar o desplegar todas las secciones. */
function foldAllChip() {
  const all = sectionsInUse();
  if (!all.length) return null;
  const fold = all.some((s) => !state.collapsed.has(norm(s)));
  return h('button', { class: 'chip', onclick: () => foldSections(all, fold) }, fold ? 'Plegar todo' : 'Desplegar todo');
}

/** Con la sección plegada se siguen viendo los avisos de lo que hay adentro. */
function hiddenAlerts(list) {
  const n = [['danger', list.filter(isExpired).length, 'vencido'], ['warn', list.filter(isSoon).length, 'por vencer'], ['warn', list.filter(isLow).length, 'para reponer']].filter(([, k]) => k);
  return n.length ? h('div', { class: 'row-tags' }, n.map(([tone, k, t]) => h('span', { class: `tag ${tone}` }, `${k} ${t}${t === 'vencido' && k > 1 ? 's' : ''}`))) : null;
}

/** Total de varios ítems de la despensa: "3 pack + 1 u". */
function stockSummaryOf(items) {
  const by = new Map();
  for (const p of items) if (!isOut(p)) by.set(p.unit, round((by.get(p.unit) || 0) + Number(p.quantity)));
  return [...by].map(([u, q]) => `${fmtNum(q)} ${u}`).join(' + ');
}

/* =========================================================================
   Productos: la ficha de cada producto (marca, foto, envase, código…).
   Lo que hay y cuánto se maneja en la Despensa.
   ========================================================================= */
function renderCatalog() {
  ensureView('catalog', () => [
    h('div', { class: 'segmented wide', id: 'cat-view' }),
    h('div', { class: 'searchbar' },
      h('label', { class: 'search' }, icon('search', 18),
        h('input', { type: 'search', id: 'cat-q', placeholder: 'Buscar producto o marca', 'aria-label': 'Buscar producto o marca', value: state.cq || '', oninput: (e) => { state.cq = e.target.value; renderCatalog(); } })),
      h('select', { class: 'sort', id: 'cat-sort', 'aria-label': 'Ordenar', onchange: (e) => { state.csort = e.target.value; localStorage.setItem('csort', state.csort); renderCatalog(); } },
        [['category', 'Por categoría'], ['name', 'De la A a la Z'], ['uses', 'Más comprados'], ['recent', 'Recientes']]
          .map(([v, t]) => h('option', { value: v, selected: v === state.csort }, t)))),
    h('div', { id: 'cat-fix' }),
    h('div', { class: 'chips', id: 'cat-chips' }),
    h('div', { id: 'cat-list' }),
  ]);
  const all = catalog();
  const brandsView = state.cview === 'brands';
  $('#cat-view').replaceChildren(...[['products', `Productos ${familiesOf(all).length}`], ['brands', `Marcas ${brandList(all).length}`]].map(([k, t]) =>
    h('button', { class: state.cview === k ? 'active' : '', onclick: () => { state.cview = k; renderCatalog(); } }, t)));
  $('#cat-sort').hidden = brandsView;
  $('#cat-q').placeholder = brandsView ? 'Buscar marca' : 'Buscar producto o marca';

  // Productos con "abierto" escrito en la marca (de antes de que existiera "Lo abrí").
  const withOpen = all.filter((c) => OPEN_RE.test(c.brand || ''));
  const withBulk = all.filter((c) => BULK_RE.test(c.brand || ''));
  // Productos con marcas en distintas categorías (la categoría es del producto, no de cada marca).
  const mixed = familiesOf(all).filter((f) => new Set(f.map((c) => c.category || 'Otros')).size > 1);
  $('#cat-fix').replaceChildren(...(offerSections() && !brandsView ? [sectionsBox()] : []),
  ...(withOpen.length && !brandsView ? [h('div', { class: 'fix-box' },
    h('div', {},
      h('b', {}, `${withOpen.length} producto${withOpen.length > 1 ? 's tienen' : ' tiene'} “abierto” en la marca`),
      h('small', {}, 'Ahora eso se marca en la despensa con “Lo abrí”. Se limpia la marca y queda marcado como abierto.')),
    h('button', { class: 'btn', onclick: () => fixOpenBrands(withOpen) }, 'Arreglar'))] : []),
  // Productos con "a granel" escrito en la marca (de antes de que existiera el envase Granel).
  ...(withBulk.length && !brandsView ? [h('div', { class: 'fix-box' },
    h('div', {},
      h('b', {}, `${withBulk.length} producto${withBulk.length > 1 ? 's tienen' : ' tiene'} “a granel” en la marca`),
      h('small', {}, 'Ahora eso va en Envase: Granel. Se limpia la marca y se cuenta por peso o volumen.')),
    h('button', { class: 'btn', onclick: () => fixBulkBrands(withBulk) }, 'Arreglar'))] : []),
  ...(mixed.length && !brandsView ? [h('div', { class: 'fix-box' },
    h('div', {},
      h('b', {}, mixed.length > 1 ? `${mixed.length} productos tienen marcas en distintas categorías` : `${mixed[0][0].name} tiene marcas en distintas categorías`),
      h('small', {}, `${mixed.slice(0, 4).map((f) => `${f[0].name} → ${familyCategory(f)}`).join(' · ')}${mixed.length > 4 ? ' …' : ''}. Todas sus marcas pasan a la misma.`)),
    h('button', { class: 'btn', onclick: () => fixMixedCategories(mixed) }, 'Unificar'))] : []));

  const list = $('#cat-list');
  if (!all.length) {
    $('#cat-chips').replaceChildren();
    list.replaceChildren(h('div', { class: 'empty' }, icon('tag', 40),
      h('p', { class: 'serif', style: 'font-size:19px;color:var(--text)' }, 'Todavía no hay productos'),
      h('p', {}, 'Cargá cada producto una vez, con su marca, foto y envase. Después lo sumás a la despensa con un toque.'),
      h('div', { class: 'inline', style: 'justify-content:center;margin-top:16px' },
        h('button', { class: 'btn primary', onclick: () => openProductEditor(null) }, icon('plus', 18), 'Nuevo producto'))));
    return;
  }
  if (brandsView) return renderBrands(all);

  // Filtros
  const has = (c) => { const inv = stockOf(c.key); return inv && !isOut(inv); };
  const byBrand = (c) => !state.cbrand || (state.cbrand === NO_BRAND ? !c.brand : norm(c.brand) === norm(state.cbrand));
  const pool = all.filter(byBrand);
  const nTodo = pool.filter((c) => issuesOf(c).length).length;
  const filters = [['', 'Todos'], ['in', 'En la despensa'], ['out', 'Sin stock'], ...(nTodo || state.cfilter === 'todo' ? [['todo', 'Para ordenar']] : [])];
  // "En la despensa" y "Sin stock" son del producto: hay stock si alguna de sus marcas tiene.
  // Así cada producto está en uno solo de los dos y se ve entero (con todas sus marcas).
  const famHas = new Map(familiesOf(all).map((f) => [norm(f[0].name), f.some(has)]));
  const pass = {
    '': () => true,
    in: (c) => famHas.get(norm(c.name)),
    out: (c) => !famHas.get(norm(c.name)),
    todo: (c) => issuesOf(c).length > 0,
  };
  if (!pass[state.cfilter || '']) state.cfilter = '';
  const chips = filters.map(([k, label]) => h('button', {
    class: `chip${(state.cfilter || '') === k ? ' active' : ''}${k === 'todo' ? ' todo' : ''}`, onclick: () => { state.cfilter = k; renderCatalog(); },
  }, label, ' ', h('span', { class: 'muted' }, familiesOf(pool.filter(pass[k])).length)));
  if (state.cbrand) {
    chips.unshift(h('button', { class: 'chip active', 'aria-label': 'Quitar filtro de marca', onclick: () => { state.cbrand = ''; renderCatalog(); } },
      state.cbrand === NO_BRAND ? 'Sin marca' : state.cbrand, ' ', icon('x', 13)), h('span', { class: 'chip-sep' }));
  }
  chips.push(h('span', { class: 'chip-sep' }), h('button', { class: 'chip', onclick: openSections }, icon('sort', 13), ' Secciones'));
  const foldAll = foldAllChip();
  if (foldAll && ['category', 'name'].includes(state.csort)) chips.push(foldAll);
  $('#cat-chips').replaceChildren(...chips);

  const q = norm(state.cq);
  const items = pool.filter((c) => (!q || matches(`${c.name} ${c.brand || ''} ${packLabel(c)} ${c.notes || ''} ${sectionOf(c.name)}`, q)) && pass[state.cfilter || ''](c));
  if (!items.length) {
    list.replaceChildren(h('div', { class: 'empty' }, icon('search', 36), h('p', {}, 'Ningún producto coincide.'),
      h('div', { class: 'inline', style: 'justify-content:center;margin-top:12px' },
        h('button', { class: 'btn', onclick: () => openProductEditor(null, { name: state.cq || '' }) }, icon('plus', 16), 'Crear producto'),
        state.cbrand || state.cfilter ? h('button', { class: 'link', onclick: () => { Object.assign(state, { cbrand: '', cfilter: '' }); renderCatalog(); } }, 'Quitar filtros') : null)));
    return;
  }

  // Producto → sus marcas y presentaciones, todas juntas (aunque alguna tenga otra categoría).
  const byName = (a, b) => a[0].name.localeCompare(b[0].name, 'es');
  // Las de una misma sección van juntas (salvo por más comprados o recientes, que respetan ese orden).
  const rows = (fams) => sectionBlocks(fams, (f) => f[0].name).flatMap(({ section, fams: fs }) => (section
    ? [sectionBand(section, fs.length, q || !state.collapsed.has(norm(section))), ...(q || !state.collapsed.has(norm(section)) ? fs : []).flatMap((f) => familyRows(f, section)).map((el) => { el.classList.add('in-section'); return el; })]
    : fs.flatMap((f) => familyRows(f))));
  const sort = state.csort;
  if (sort === 'category') {
    const fams = familiesOf(items);
    const catOf = new Map(fams.map((f) => [f, shownCategory(f[0].name)]));
    const cats = [...new Set([...S().categories, ...catOf.values()])];
    list.replaceChildren(...cats
      .map((cat) => [cat, fams.filter((f) => catOf.get(f) === cat).sort(byName)])
      .filter(([, f]) => f.length)
      .map(([cat, f]) => group(cat, rows(f), String(f.length))));
    return;
  }
  const score = {
    name: null,
    uses: (f) => -f.reduce((s, c) => s + (c.uses || 0), 0),
    recent: (f) => -Math.max(...f.map((c) => c.lastUsed || c.since || 0)),
  }[sort];
  const fams = familiesOf(items).sort((a, b) => (score ? score(a) - score(b) : 0) || byName(a, b));
  list.replaceChildren(group(null, score ? fams.flatMap((f) => familyRows(f)) : rows(fams)));
}

const NO_BRAND = '\u0000';
const OPEN_RE = /\babiert[oa]s?\b/i;
const BULK_RE = /(^|[^\p{L}])(a\s*)?granel(?![\p{L}])/iu;

/** Lo que le falta (o le sobra) a la ficha de un producto. */
function issuesOf(c) {
  const out = [];
  if (OPEN_RE.test(c.brand || '')) out.push('“Abierto” en la marca');
  if (BULK_RE.test(c.brand || '')) out.push('“A granel” en la marca');
  if (!c.brand && !isBulkPack(c.pack)) out.push('Sin marca');
  if (!c.category || c.category === 'Otros' || !S().categories.includes(c.category)) out.push('Sin categoría');
  return out;
}

/** Agrupa las fichas por producto: cada grupo con sus marcas y presentaciones, la habitual primero. */
function familiesOf(list) {
  const m = new Map();
  for (const c of list) { const n = norm(c.name); if (!m.has(n)) m.set(n, []); m.get(n).push(c); }
  return [...m.values()].map((v) => {
    // Las presentaciones de una misma marca van juntas; las marcas, de la más comprada a la menos.
    const sorted = [...v].sort(byUsual);
    const rank = new Map();
    sorted.forEach((c) => { const b = norm(c.brand); if (!rank.has(b)) rank.set(b, rank.size); });
    return sorted.sort((a, b) => rank.get(norm(a.brand)) - rank.get(norm(b.brand)) || byUsual(a, b));
  });
}

/** Lo que hay en la despensa de un grupo de fichas: "3 u", "1 kg + 2 u"… */
function stockSummary(list) {
  return stockSummaryOf(list.map((c) => stockOf(c.key)).filter(Boolean));
}

/** Columna derecha: cuánto hay, o el botón para sumarlo a la despensa. */
function stockCell(c) {
  const inv = stockOf(c.key);
  const label = [c.name, c.brand, packLabel(c)].filter(Boolean).join(' ');
  return inv && !isOut(inv)
    ? h('button', { class: 'row-main stock', style: 'flex:none', 'aria-label': `Ver ${label} en la despensa`, onclick: () => openEditor(inv) },
      h('b', {}, `${fmtNum(inv.quantity)} ${inv.unit}`), isOpen(inv) ? 'abierto' : 'en despensa')
    : h('button', { class: 'btn', 'aria-label': `Agregar ${label} a la despensa`, onclick: () => pickProduct(c) }, icon('plus', 16), 'Despensa');
}

/** Un producto: arriba el producto, abajo cada marca y presentación. section: si ya está dentro de esa sección. */
function familyRows(f, section = '') {
  const head = f[0];
  const all = siblingsOf(head.name);
  const nBrands = new Set(all.map((c) => norm(c.brand))).size;
  const nPres = all.length;
  const summary = stockSummary(all);
  const sec = section ? '' : sectionOf(head.name);
  const sub = (sec && norm(sec) !== norm(head.name) ? `${sec} · ` : '') + (nBrands > 1
    ? `${nBrands} marcas${nPres > nBrands ? ` · ${nPres} presentaciones` : ''}`
    : nPres > 1 ? `1 marca · ${nPres} presentaciones` : '1 marca');
  const add = () => openProductEditor(null, {
    name: head.name, category: familyCategory(all), unit: head.unit, location: head.location,
  }, `Otra marca o presentación de ${head.name}.`);
  // Arriba, el producto con su imagen general; abajo, cada marca con la foto de su envase.
  const top = h('div', { class: 'row family' },
    artEl(head.name, familyCategory(all)),
    h('button', { class: 'row-main', 'aria-label': `Editar el producto ${head.name}`, onclick: () => openFamily(head.name) },
      h('div', { class: 'row-title' }, head.name),
      h('div', { class: 'row-sub' }, sub)),
    // Con una sola marca, el stock ya está en su fila: arriba no se repite.
    nPres > 1 ? h('div', { class: 'stock' }, h('b', {}, summary || 'Nada'), 'en despensa') : null,
    h('button', { class: 'icon-btn', 'aria-label': `Editar ${head.name}`, title: 'Editar producto', onclick: () => openFamily(head.name) }, icon('edit', 18)));
  const kids = f.map((c, i) => {
    const issues = state.cfilter === 'todo' ? issuesOf(c) : [];
    const repeat = i > 0 && norm(f[i - 1].brand) === norm(c.brand);
    return h('div', { class: `row variant${repeat ? ' same-brand' : ''}` },
      thumbEl(c, { slot: true, onEmpty: () => openProductEditor(c) }),
      h('button', { class: 'row-main', 'aria-label': `Editar ${[c.name, c.brand, packLabel(c)].filter(Boolean).join(' ')}`, onclick: () => openProductEditor(c) },
        h('div', { class: 'row-title' }, c.brand || (isBulkPack(c.pack) ? 'A granel' : 'Sin marca')),
        packLabel(c) && !(isBulkPack(c.pack) && !c.brand) ? h('div', { class: 'row-sub' }, packLabel(c)) : null,
        issues.length ? h('div', { class: 'row-tags' }, issues.map((t) => h('span', { class: 'tag warn' }, t))) : null),
      stockCell(c));
  });
  // Sumar otra marca va al final de sus marcas, no al lado del total (ahí parecía sumar stock).
  const more = h('div', { class: 'row variant add-variant' },
    h('button', { class: 'link', onclick: add }, icon('plus', 14), 'Otra marca'));
  return [top, ...kids, more];
}

/**
 * Un producto entero (todas sus marcas y presentaciones): nombre, categoría e imagen,
 * sus marcas para editar una por una, sumar otra o eliminarlo todo.
 */
function openFamily(name) {
  const list = siblingsOf(name);
  if (!list.length) return;
  const head = familiesOf(list)[0][0];
  const category = familyCategory(list);
  const dlg = h('dialog', { class: 'ask family-sheet' });
  const close = () => { if (dlg.open) dlg.close(); dlg.remove(); };
  const go = (fn) => () => { close(); fn(); };
  const nameIn = h('input', { name: 'name', value: head.name, autocomplete: 'off', required: true });
  const catSel = h('select', { name: 'category' });
  fillSelect(catSel, S().categories, category);
  const secIn = sectionInput(sectionOf(head.name));
  let art = artEl(head.name, category);
  const refreshArt = () => { const n = artEl(head.name, catSel.value); n.onclick = pickHere; art.replaceWith(n); art = n; };
  const pickHere = () => pickArt(head.name, catSel.value, refreshArt);
  art.onclick = pickHere;
  catSel.onchange = refreshArt;

  const inStock = list.map((c) => stockOf(c.key)).filter((p) => p && !isOut(p));
  const variantRow = (c) => h('button', { type: 'button', class: 'row', 'aria-label': `Editar ${[c.brand || 'sin marca', packLabel(c)].filter(Boolean).join(' ')}`, onclick: go(() => openProductEditor(c)) },
    (() => { const t = thumbOf(c.name, c.brand, c.key); return h('span', { class: `thumb pack${t ? '' : ' no-photo'}` }, t ? h('img', { src: t, alt: '' }) : icon('image', 16)); })(),
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, c.brand || (isBulkPack(c.pack) ? 'A granel' : 'Sin marca')),
      packLabel(c) ? h('div', { class: 'row-sub' }, packLabel(c)) : null),
    (() => { const inv = stockOf(c.key); return inv && !isOut(inv) ? h('span', { class: 'have' }, `${fmtNum(inv.quantity)} ${inv.unit}`) : null; })(),
    icon('edit', 16));

  const save = async (e) => {
    e.preventDefault();
    const next = nameIn.value.trim();
    if (!next) { nameIn.focus(); return toast('Escribí el nombre del producto.'); }
    const cat = catSel.value;
    const renamed = next !== head.name;
    const others = renamed && norm(next) !== norm(head.name) ? siblingsOf(next) : [];
    if (others.length && !await ask({
      title: `¿Unir con ${others[0].name}?`,
      text: `Ya hay un producto “${others[0].name}”. Sus marcas quedan juntas; si alguna marca tiene la misma presentación, se suman las cantidades y las compras.`,
      ok: 'Unir',
    })) return;
    close();
    if (renamed) {
      // La imagen elegida pasa al nombre nuevo (si el otro no tiene una propia).
      const own = state.household?.art?.[artKey(head.name)];
      if (own && artKey(next) !== artKey(head.name)) {
        patchNow({ [`art.${artKey(head.name)}`]: { __del: true }, ...(state.household?.art?.[artKey(next)] ? {} : { [`art.${artKey(next)}`]: own }) });
      }
      for (const c of list) rekeyProduct(c.key, { name: next, category: cat });
    }
    const target = others.length ? others[0].name : next;
    // Al unirse con otro producto queda la sección de ese, salvo que se haya escrito una.
    const sec = sectionName(secIn.value);
    const moved = sec !== sectionOf(target) && !(others.length && sec === sectionOf(head.name));
    if (moved) setSections({ [target]: sec });
    const n = setFamilyCategory(siblingsOf(target), cat);
    toast(others.length ? `Unido con ${target}` : renamed ? `Ahora se llama ${target}` : n ? `Categoría: ${cat}` : moved ? (sec ? `Sección: ${sec}` : 'Sin sección') : 'Sin cambios');
  };

  const remove = async () => {
    const lines = list.map((c) => {
      const inv = stockOf(c.key);
      return `${[c.brand || 'Sin marca', packLabel(c)].filter(Boolean).join(' · ')}${inv && !isOut(inv) ? ` (en la despensa: ${fmtNum(inv.quantity)} ${inv.unit})` : ''}`;
    });
    if (!await ask({
      title: `¿Eliminar ${head.name}?`,
      text: `Se borra${list.length > 1 ? `n sus ${list.length} marcas y presentaciones` : ''} de Productos${inStock.length ? ' y de la despensa' : ''}. Las compras ya registradas quedan en los gastos.`,
      list: list.length > 1 || inStock.length ? lines : [], ok: 'Eliminar', danger: true,
    })) return;
    close();
    deleteFamily(list);
  };

  dlg.append(h('form', { class: 'sheet', novalidate: true, onsubmit: save },
    h('div', { class: 'sheet-head' }, h('h2', {}, 'Producto'),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Cerrar', onclick: close }, icon('x'))),
    h('div', { class: 'family-top' }, art,
      h('label', { class: 'field' }, 'Nombre', nameIn)),
    h('label', { class: 'field' }, 'Categoría (de todas sus marcas)', catSel),
    h('label', { class: 'field' }, 'Sección', secIn),
    h('div', { class: 'field' }, `Marcas y presentaciones (${list.length})`,
      h('div', { class: 'pick-list' }, ...list.map(variantRow))),
    h('button', { type: 'button', class: 'link small', onclick: go(() => openProductEditor(null, {
      name: head.name, category: catSel.value, unit: head.unit, location: head.location,
    }, `Otra marca o presentación de ${head.name}.`)) }, '+ Otra marca o presentación'),
    h('p', { class: 'meta', style: 'margin:0' }, 'Para pasar una marca a otro producto, abrila y cambiale el nombre.'),
    h('div', { class: 'sheet-foot' },
      h('button', { type: 'button', class: 'btn ghost danger', 'aria-label': `Eliminar ${head.name}`, title: 'Eliminar producto', onclick: remove }, icon('trash', 18)),
      h('button', { type: 'submit', class: 'btn primary' }, 'Guardar'))));
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  dlg.showModal();
}

/** Borra un producto entero: todas sus fichas, lo que hay en la despensa y su imagen elegida. Con Deshacer. */
function deleteFamily(list) {
  const name = list[0].name;
  const cat = state.household?.catalog || {};
  const saved = list.map((c) => ({ key: c.key, entry: cat[c.key], inv: stockOf(c.key) }));
  const art = state.household?.art?.[artKey(name)];
  const patch = Object.fromEntries(list.map((c) => [`catalog.${c.key}`, { __del: true }]));
  if (art) patch[`art.${artKey(name)}`] = { __del: true };
  patchNow(patch);
  for (const x of saved) if (x.inv) be.remove(state.hid, 'products', x.inv.id);
  toast(`Eliminado: ${name}`, 'Deshacer', () => {
    const back = Object.fromEntries(saved.filter((x) => x.entry).map((x) => [`catalog.${x.key}`, x.entry]));
    if (art) back[`art.${artKey(name)}`] = art;
    patchNow(back);
    for (const x of saved) if (x.inv) { const { id, ...data } = x.inv; be.set(state.hid, 'products', id, data); }
  });
}

/** Todas las marcas de cada producto pasan a la categoría del producto. */
async function fixMixedCategories(fams) {
  const lines = fams.map((f) => `${f[0].name} → ${familyCategory(f)} (${f.map((c) => `${c.brand || 'sin marca'}: ${c.category || 'Otros'}`).join(', ')})`);
  if (!await ask({
    title: `¿Unificar la categoría de ${fams.length} producto${fams.length > 1 ? 's' : ''}?`,
    list: lines, text: 'Lo que esté en la despensa también cambia de categoría.', ok: 'Unificar',
  })) return;
  const n = fams.reduce((s, f) => s + setFamilyCategory(f, familyCategory(f)), 0);
  toast(`Listo: ${n} marca${n === 1 ? '' : 's'} cambiada${n === 1 ? '' : 's'} de categoría`);
}

/** Marcas con sus productos, de la más usada a la menos. */
function brandList(all) {
  const m = new Map();
  for (const c of all) {
    if (!c.brand) continue;
    const k = norm(c.brand);
    if (!m.has(k)) m.set(k, { names: new Map(), items: [] });
    const b = m.get(k);
    b.items.push(c);
    b.names.set(c.brand, (b.names.get(c.brand) || 0) + 1);
  }
  return [...m.values()].map((b) => ({
    brand: [...b.names.entries()].sort((x, y) => y[1] - x[1])[0][0],
    items: b.items,
  })).sort((a, b) => a.brand.localeCompare(b.brand, 'es'));
}

function renderBrands(all) {
  $('#cat-chips').replaceChildren();
  const q = norm(state.cq);
  const brands = brandList(all).filter((b) => !q || matches(b.brand, q));
  const noBrand = all.filter((c) => !c.brand);
  const list = $('#cat-list');
  if (!brands.length && !(noBrand.length && !q)) {
    list.replaceChildren(h('div', { class: 'empty' }, icon('search', 36), h('p', {}, 'Ninguna marca coincide.')));
    return;
  }
  const show = (brand) => { Object.assign(state, { cview: 'products', cbrand: brand, cfilter: '', cq: '' }); $('#view').dataset.tab = ''; renderCatalog(); };
  const row = (b) => {
    const inStock = b.items.filter((c) => { const inv = stockOf(c.key); return inv && !isOut(inv); }).length;
    return h('div', { class: 'row' },
      h('span', { class: 'brand-mark', 'aria-hidden': 'true' }, b.brand.trim().charAt(0).toUpperCase()),
      h('button', { class: 'row-main', 'aria-label': `Ver productos de ${b.brand}`, onclick: () => show(b.brand) },
        h('div', { class: 'row-title' }, b.brand),
        h('div', { class: 'row-sub' }, [...new Set(b.items.map((c) => c.name))].sort((x, y) => x.localeCompare(y, 'es')).join(', ')),
        h('div', { class: 'row-sub' }, [`${b.items.length} producto${b.items.length > 1 ? 's' : ''}`, inStock ? `${inStock} en la despensa` : null].filter(Boolean).join(' · '))),
      h('button', { class: 'icon-btn', 'aria-label': `Cambiar el nombre de ${b.brand}`, title: 'Cambiar nombre', onclick: () => renameBrand(b) }, icon('edit', 18)));
  };
  list.replaceChildren(
    group(null, brands.map(row)),
    noBrand.length && !q ? group(null, [h('div', { class: 'row' },
      h('span', { class: 'brand-mark muted', 'aria-hidden': 'true' }, '–'),
      h('button', { class: 'row-main', onclick: () => show(NO_BRAND) },
        h('div', { class: 'row-title' }, 'Sin marca'),
        h('div', { class: 'row-sub' }, `${noBrand.length} producto${noBrand.length > 1 ? 's' : ''}`)))]) : null,
    h('p', { class: 'footnote' }, 'Tocá una marca para ver sus productos. Con el lápiz le cambiás el nombre en todos.'));
}

async function renameBrand(b) {
  const next = await ask({
    title: `Cambiar el nombre de ${b.brand}`,
    text: `Se cambia en ${b.items.length} producto${b.items.length > 1 ? 's' : ''}. Dejalo vacío para quitar la marca.`,
    input: { value: b.brand, placeholder: 'Sin marca' }, ok: 'Cambiar',
  });
  if (next == null) return;
  const brand = next.trim();
  if (brand === b.brand) return;
  const merges = b.items.filter((c) => catKey(c.name, brand) !== c.key && state.household?.catalog?.[catKey(c.name, brand)]);
  if (merges.length && !await ask({
    title: '¿Unir productos?',
    text: `${merges.map((c) => c.name).join(', ')} ya ${merges.length > 1 ? 'existen' : 'existe'} con la marca “${brand || 'sin marca'}”. Se suman las cantidades y las compras.`,
    ok: 'Unir',
  })) return;
  const ok = b.items.filter((c) => rekeyProduct(c.key, { name: c.name, brand })).length;
  if (ok) toast(brand ? `Marca cambiada a ${brand}` : 'Marca quitada');
}

/** "ABIERTO // gallo" → "Gallo". re: lo que se saca (por defecto, "abierto"). */
function cleanOpenBrand(brand, re = OPEN_RE) {
  const b = (brand || '').replace(re, ' ').replace(/^[\s/\\·|:,;.\-–—()]+|[\s/\\·|:,;.\-–—()]+$/g, '').replace(/\s+/g, ' ').trim();
  return b && b === b.toLowerCase() ? b.replace(/(^|\s)\p{L}/gu, (x) => x.toUpperCase()) : b;
}

async function fixOpenBrands(items) {
  const lines = items.map((c) => `${c.name}: “${c.brand}” → ${cleanOpenBrand(c.brand) ? `“${cleanOpenBrand(c.brand)}”` : 'sin marca'}`);
  if (!await ask({
    title: `¿Arreglar ${items.length} producto${items.length > 1 ? 's' : ''}?`, list: lines, ok: 'Arreglar',
    text: 'Lo que esté en la despensa queda marcado como abierto. Si ya existía el mismo producto con esa marca, se unen.',
  })) return;
  const ok = items.filter((c) => rekeyProduct(c.key, { name: c.name, brand: cleanOpenBrand(c.brand) }, { markOpen: true })).length;
  toast(`Listo: ${ok} producto${ok === 1 ? '' : 's'} arreglado${ok === 1 ? '' : 's'}`);
}

/** "A granel" en la marca → envase Granel, sin marca (o con lo que quede) y contado en kg, g, l o ml. */
async function fixBulkBrands(items) {
  const plan = items.map((c) => {
    const brand = cleanOpenBrand(c.brand, BULK_RE);
    const unit = BULK_UNITS.includes(c.unit) ? c.unit : 'kg';
    const inv = stockOf(c.key);
    const recount = unit !== c.unit && inv && !isOut(inv);
    return { c, brand, unit, recount, line: `${c.name}: “${c.brand}” → ${brand ? `“${brand}”` : 'sin marca'}${unit !== c.unit ? ` (de ${c.unit || 'u'} a ${unit})` : ''}` };
  });
  const recount = plan.filter((x) => x.recount);
  const lines = plan.map((x) => x.line);
  if (!await ask({
    title: `¿Pasar ${items.length} producto${items.length > 1 ? 's' : ''} a granel?`, list: lines, ok: 'Pasar a granel',
    text: (recount.length ? `Ojo: ${recount.map((x) => x.c.name).join(', ')} se contaba${recount.length > 1 ? 'n' : ''} en unidades; la cantidad queda igual pero en kg, revisala. ` : '')
      + 'Si ya existía el mismo producto con esa marca, se unen.',
  })) return;
  const ok = plan.filter(({ c, brand, unit }) => rekeyProduct(c.key, { name: c.name, brand, pack: 'Granel', size: '', unit })).length;
  toast(`Listo: ${ok} producto${ok === 1 ? '' : 's'} a granel`);
}

/**
 * Cambia los datos de un producto (nombre, marca…) y arrastra lo que está en la despensa,
 * la foto, el historial de compras y la lista. Si ya hay otro producto con ese nombre y
 * esa marca, los une en uno: se suman las cantidades y las compras.
 * markOpen: lo que esté en la despensa queda marcado como abierto. photo: false si la foto se maneja aparte.
 * Devuelve la clave nueva, o null si no se pudo.
 */
function rekeyProduct(oldKey, data, { markOpen = false, photo = true, strict = false } = {}) {
  const cat = state.household?.catalog || {};
  const old = cat[oldKey];
  if (!old) return null;
  const name = data.name ?? old.name;
  const brand = data.brand ?? old.brand ?? '';
  const merged = { ...old, ...data };
  // Si ya hay esa marca en esa presentación, se unen; si no, conserva su clave o toma una nueva.
  const same = sameVariant(name, brand, merged, oldKey, strict);
  const sameNameBrand = norm(name) === norm(old.name) && norm(brand) === norm(old.brand);
  const key = same && !sameNameBrand ? same.key : sameNameBrand ? oldKey : variantKey(name, brand, merged, oldKey);
  const target = key !== oldKey ? cat[key] : null;
  const inv = stockOf(oldKey);
  const tInv = target ? stockOf(key) : null;
  // Al unir manda la unidad de la otra ficha; si no se puede convertir, la de la que tiene stock.
  // Con data.unit (a granel) la cantidad ya se toma en esa unidad.
  const src = inv && data.unit ? { ...inv, unit: data.unit } : inv;
  let conv = null;
  let unit = target ? (tInv || target).unit : null;
  if (target && src && src.unit !== unit) {
    const factor = unitFactor(src.unit, unit);
    if (factor) conv = convertPatch(src, unit, factor);
    else if (isOut(src)) conv = { unit, lots: [], quantity: 0, expiry: null, useLog: [] };
    else if (!tInv || isOut(tInv)) unit = src.unit;
    else {
      toast(`No se pudo unir ${name}: uno se cuenta en ${unitPlural(src.unit)} y el otro en ${unitPlural(tInv.unit)}.`);
      return null;
    }
  }
  const stock = inv && { ...inv, ...conv };

  let entry;
  const patch = {};
  if (key === oldKey) {
    entry = { ...old, ...data };
    for (const [k, v] of Object.entries(data)) patch[`catalog.${key}.${k}`] = v;
  } else {
    entry = { ...old, ...data, name, brand };
    if (target) {
      for (const [k, v] of Object.entries(target)) if (v != null && v !== '' && !(k in data)) entry[k] = v;
      entry.name = target.name;
      entry.brand = target.brand;
      if (unit) entry.unit = unit;
      entry.uses = (target.uses || 0) + (old.uses || 0);
      entry.since = Math.min(target.since || Date.now(), old.since || Date.now());
      entry.lastUsed = Math.max(target.lastUsed || 0, old.lastUsed || 0);
    }
    for (const k of Object.keys(entry)) if (entry[k] === undefined) delete entry[k];
    patch[`catalog.${oldKey}`] = { __del: true };
    patch[`catalog.${key}`] = entry;
  }
  patchNow(patch);

  if (key !== oldKey) {
    if (photo) { if (state.thumbs.has(key)) removePhoto(oldKey); else movePhoto(oldKey, key); }
    state.purchases.filter((x) => x.key === oldKey)
      .forEach((x) => be.update(state.hid, 'purchases', x.id, { name: entry.name, brand: entry.brand, key }));
    // Anotados en Compras sin estar en la despensa.
    state.shopping.filter((x) => x.key === oldKey)
      .forEach((x) => be.update(state.hid, 'shopping', x.id, { name: entry.name, brand: entry.brand, key }));
  }

  const openOf = (p) => (markOpen && !isOut(p) ? { at: toISO(new Date(p.updatedAt || Date.now())), loc: null, from: null } : null);
  const fields = {};
  for (const k of ['name', 'brand', 'category', 'unit', 'barcode', 'notes']) if (entry[k] !== undefined) fields[k] = entry[k];
  fields.ckey = ckeyFor(key, entry.name, entry.brand);
  if (inv && tInv && inv.id !== tInv.id) {
    saveProduct(tInv.id, {
      ...(unit !== tInv.unit ? { unit } : {}),
      ...lotsPatch(lotsOf(stock).reduce((acc, l) => addLot(acc, l.q, l.e), lotsOf(tInv))),
      useLog: [...(unit === tInv.unit ? tInv.useLog || [] : []), ...(stock.useLog || [])].sort((a, b) => a[0] - b[0]).slice(-40),
      open: tInv.open || inv.open || openOf(inv),
    });
    removeProduct(inv.id);
    state.shopping.filter((x) => x.productId === inv.id)
      .forEach((x) => be.update(state.hid, 'shopping', x.id, { productId: tInv.id, name: entry.name, brand: entry.brand, key }));
  } else if (inv) {
    const open = !inv.open && openOf(inv);
    saveProduct(inv.id, { ...conv, ...fields, ...(open ? { open } : {}) });
    if (key !== oldKey) state.shopping.filter((x) => x.productId === inv.id)
      .forEach((x) => be.update(state.hid, 'shopping', x.id, { name: entry.name, brand: entry.brand, key }));
  }
  return key;
}

/**
 * Guarda cambios en la despensa y los aplica ya en la copia local, así varios cambios
 * seguidos (renombrar todas las marcas de un producto) ven los anteriores.
 */
function patchNow(patch) {
  be.patchHousehold(state.hid, patch);
  if (!state.household) return;
  for (const [path, v] of Object.entries(patch)) {
    const keys = path.split('.');
    let o = state.household;
    for (const k of keys.slice(0, -1)) o = (o[k] = o[k] && typeof o[k] === 'object' ? { ...o[k] } : {});
    const last = keys[keys.length - 1];
    if (v && typeof v === 'object' && '__inc' in v) o[last] = (o[last] || 0) + v.__inc;
    else if (v && typeof v === 'object' && v.__del) delete o[last];
    else o[last] = v;
  }
}

function saveProduct(id, patch) {
  const full = { ...patch, updatedAt: Date.now(), updatedBy: state.user.name };
  // También en la copia local: varios cambios seguidos (unir dos marcas) ven los anteriores.
  state.products = state.products.map((p) => (p.id === id ? { ...p, ...full } : p));
  be.update(state.hid, 'products', id, full);
}

/* ----- Unidades: pasar lo que hay de una a otra ----- */
const FACTORS = { 'kg>g': 1000, 'g>kg': 0.001, 'l>ml': 1000, 'ml>l': 0.001 };
/** Por cuánto se multiplica al pasar de una unidad a otra (null si no son del mismo tipo). */
const unitFactor = (from, to) => (from === to ? 1 : FACTORS[`${from}>${to}`] ?? null);

/** Lo que trae cada envase en esa unidad: "500 g" → 0,5 en kg (null si no se sabe). */
function sizeIn(size, unit) {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(kg|grs?|g|lts?|l|ml|cc)\.?\s*$/i.exec(size || '');
  if (!m) return null;
  const u = m[2].toLowerCase();
  const k = unitFactor(u === 'kg' ? 'kg' : u.startsWith('g') ? 'g' : u.startsWith('l') ? 'l' : 'ml', unit);
  return k == null ? null : num(m[1]) * k;
}

/** Cantidades de un ítem de la despensa pasadas a otra unidad. */
function convertPatch(p, unit, factor) {
  const x = (n) => round(Number(n) * factor);
  return {
    unit, ...lotsPatch(lotsOf(p).map((l) => ({ q: x(l.q), e: l.e }))),
    minStock: x(p.minStock || 0), useLog: (p.useLog || []).map(([t, q]) => [t, x(q)]),
  };
}

/** Saca un ítem de la despensa (también de la copia local). */
function removeProduct(id) {
  state.products = state.products.filter((p) => p.id !== id);
  be.remove(state.hid, 'products', id);
}

/* =========================================================================
   Productos recordados (catálogo de la despensa)
   Se guarda dentro del documento de la despensa: catalog.{clave} = {...}.
   La clave une nombre + marca, así un mismo producto puede tener varias marcas.
   ========================================================================= */
const CATALOG_FIELDS = ['name', 'brand', 'barcode', 'category', 'location', 'unit', 'minStock'];
const catKey = (name, brand) => 'k_' + `${norm(name)}|${norm(brand)}`.replace(/[^a-z0-9|]+/g, '_').replace(/\|/g, '__').slice(0, 120);
const catalog = () => Object.entries(state.household?.catalog || {}).map(([key, c]) => ({ key, ...c })).filter((c) => c.name);
/** Clave de la ficha de un ítem de la despensa. ckey: solo cuando es otra presentación de la misma marca. */
const keyOf = (p) => p.ckey || catKey(p.name, p.brand);
/** ckey a guardar en la despensa para la ficha key (null si alcanza con nombre + marca). */
const ckeyFor = (key, name, brand) => (key && key !== catKey(name, brand) ? key : null);
/** Ficha del producto (en Productos) de un ítem de la despensa. */
const entryOf = (p) => { const k = keyOf(p); const c = state.household?.catalog?.[k]; return c?.name ? { key: k, ...c } : null; };
/** El ítem de la despensa de ese producto (o undefined). */
const stockOf = (key) => state.products.find((p) => keyOf(p) === key);
/** Se compra suelto (a granel): siempre está "abierto", no se marca. */
const isBulkPack = (pack) => /^\s*(a\s+)?granel\s*$/i.test(pack || '');
const isBulk = (p) => isBulkPack(entryOf(p)?.pack);
/** "Caja de 1 l", "500 g", "Botella"… */
const packLabel = (c) => (!c ? '' : isBulkPack(c.pack) ? 'A granel' : c.pack && c.size ? `${c.pack} de ${c.size}` : c.pack || c.size || '');
/** La presentación (envase + contenido) normalizada para comparar. */
const presOf = (c) => norm(packLabel(c)).replace(/\s+/g, ' ');

/**
 * Producto → marcas → presentaciones. Cada ficha es una marca en una presentación
 * (ej: Harina integral · Morixe · Paquete de 1 kg). La clave es nombre + marca; si
 * esa ya la usa otra presentación de la misma marca, se le suma la presentación.
 */
function variantKey(name, brand, c, self) {
  const cat = state.household?.catalog || {};
  const base = catKey(name, brand);
  if (!cat[base]?.name || base === self) return base;
  const slug = presOf(c).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'otra';
  let k = `${base}__${slug}`;
  for (let i = 2; cat[k]?.name && k !== self; i++) k = `${base}__${slug}_${i}`;
  return k;
}

/**
 * Otra ficha con el mismo nombre, marca y presentación. strict: false también toma
 * una a la que le falta la presentación (para unir duplicados al arreglar marcas).
 */
function sameVariant(name, brand, c, self, strict = false) {
  const pres = presOf(c);
  const sibs = catalog().filter((x) => x.key !== self && norm(x.name) === norm(name) && norm(x.brand) === norm(brand));
  return sibs.find((x) => presOf(x) === pres) || (strict ? null : sibs.find((x) => !pres || !presOf(x))) || null;
}

/** Fichas del mismo producto (todas sus marcas y presentaciones), la habitual primero. */
const siblingsOf = (name) => catalog().filter((c) => norm(c.name) === norm(name)).sort(byUsual);

/** La categoría del producto: la de la habitual, o la primera que no sea "Otros". */
function familyCategory(list) {
  const cats = S().categories;
  const ok = list.map((c) => c.category).filter((x) => x && cats.includes(x));
  return ok.find((x) => x !== 'Otros') || ok[0] || 'Otros';
}

/** Pone la misma categoría a todas las marcas y presentaciones de un producto (y a lo que está en la despensa). */
function setFamilyCategory(list, category) {
  const patch = {};
  let n = 0;
  for (const c of list) {
    const inv = stockOf(c.key);
    if (inv && inv.category !== category) saveProduct(inv.id, { category });
    if (c.category === category) continue;
    patch[`catalog.${c.key}.category`] = category;
    n++;
  }
  if (n) be.patchHousehold(state.hid, patch);
  return n;
}

/** Guarda (o actualiza) el producto en el catálogo. use=true suma una compra. */
function remember(p, use = true) {
  if (!state.hid || !p?.name) return;
  const key = keyOf(p);
  const patch = {};
  const isNew = !state.household?.catalog?.[key];
  for (const f of CATALOG_FIELDS) {
    if (f === 'location' && !isNew) continue; // "dónde se guarda" se elige en Productos
    patch[`catalog.${key}.${f}`] = p[f] ?? (f === 'brand' ? '' : null);
  }
  patch[`catalog.${key}.lastUsed`] = Date.now();
  if (isNew) patch[`catalog.${key}.since`] = Date.now();
  if (use) patch[`catalog.${key}.uses`] = { __inc: 1 };
  else if (isNew) patch[`catalog.${key}.uses`] = 0;
  be.patchHousehold(state.hid, patch);
}

function forget(c) {
  be.patchHousehold(state.hid, { [`catalog.${c.key}`]: { __del: true } });
}

/** La habitual: la más comprada; si empatan, la que compran desde hace más tiempo. */
const byUsual = (a, b) => (b.uses || 0) - (a.uses || 0) || (a.since || a.lastUsed || 0) - (b.since || b.lastUsed || 0);

/** Variantes (marcas) de un mismo producto, la habitual primero. */
function variantsOf(name) {
  const n = norm(name);
  return catalog().filter((c) => norm(c.name) === n).sort(byUsual);
}

/** Un producto por nombre (con su marca habitual), ordenado por uso. */
function catalogByName() {
  const groups = new Map();
  for (const c of catalog()) {
    const n = norm(c.name);
    if (!groups.has(n)) groups.set(n, []);
    groups.get(n).push(c);
  }
  return [...groups.values()].map((list) => ({
    c: list.sort(byUsual)[0],
    count: list.length,
    total: list.reduce((s, c) => s + (c.uses || 0), 0),
    last: Math.max(...list.map((c) => c.lastUsed || 0)),
  })).sort((a, b) => b.total - a.total || b.last - a.last);
}

/* =========================================================================
   Fotos de productos. Se guardan por producto recordado (nombre + marca), así
   siguen estando aunque se termine o se borre del inventario:
   thumbs/{clave} = { t: miniatura }  (pocos KB, se ven en las listas)
   photos/{clave} = { d: foto grande } (se baja recién al abrirla)
   ========================================================================= */
/**
 * Foto de una marca en un envase (la de esa ficha). No se toma la de otra marca:
 * cada marca y envase tiene la suya; el producto tiene su imagen general (artEl).
 */
function thumbOf(name, brand, key) {
  if (!name) return null;
  return state.thumbs.get(key || catKey(name, brand)) || null;
}

/**
 * Cuadradito con la foto de esa marca y envase. Tocarlo abre la foto grande.
 * Sin foto: la imagen general del producto; o, con slot, un lugar para sacarle foto.
 */
function thumbEl(p, { small = false, onEmpty, slot = false } = {}) {
  const t = thumbOf(p.name, p.brand, p.key || keyOf(p));
  if (small) return t ? h('span', { class: 'thumb sm' }, h('img', { src: t, alt: '' })) : null;
  const label = [p.name, p.brand].filter(Boolean).join(' ');
  if (t) {
    return h('button', { class: `thumb${slot ? ' pack' : ''}`, type: 'button', 'aria-label': `Ver foto de ${label}`, onclick: () => openPhoto(p) },
      h('img', { src: t, alt: '', loading: 'lazy' }));
  }
  if (slot) {
    return h('button', { class: 'thumb pack no-photo', type: 'button', 'aria-label': `Agregar foto de ${label}`, title: 'Foto del envase', onclick: () => onEmpty?.() },
      icon('image', 16));
  }
  return h('button', { class: `thumb noimg art tone-${toneOf(p)}`, type: 'button', 'aria-label': `Agregar foto de ${label}`, onclick: () => onEmpty?.() },
    artFace(p.name, p.category || entryOf(p)?.category));
}

/** Sin foto: la inicial del producto, con un color suave según la categoría. */
const initialOf = (name) => (name || '?').trim().charAt(0).toUpperCase();
function toneOf(p) {
  const cat = p.category || entryOf(p)?.category || '';
  const i = S().categories.indexOf(cat);
  return i < 0 ? 0 : (i % 6) + 1;
}

/* =========================================================================
   Imagen general del producto (no de una marca): un dibujo según el nombre
   (café → un grano de café, leche → 🥛…) o, si no se reconoce, según la categoría.
   Se puede elegir otra tocándola: se guarda en household.art.{clave del nombre}.
   ========================================================================= */
const BEAN = 'bean'; // grano de café (dibujo propio: no hay emoji)
const ART_WORDS = [
  ['pasta dental|cepillo', '🪥'], ['papel higienico|servilleta|rollo de cocina', '🧻'], ['dulce de leche|mermelada|miel', '🍯'],
  ['agua tonica|gaseosa|coca|soda|tonica|sprite|fanta|pepsi|7up|lima limon|cola(?![a-zñ])', '🥤'], ['cafe', BEAN], ['yerba|mate(?![a-zñ])', '🧉'], ['te(?![a-zñ])', '🍵'],
  ['leche|yogur', '🥛'], ['queso', '🧀'], ['manteca', '🧈'], ['crema', '🥛'], ['huevo', '🥚'],
  ['harina|trigo|salvado', '🌾'], ['arroz', '🍚'], ['fideo|spaghetti|tallarin|pasta|ravioles|ñoqui', '🍝'],
  ['pan(?:es)?(?![a-zñ])|tostada|pan rallado', '🍞'], ['galletit|galleta|biscochit|bizcochit', '🍪'], ['chocolate|cacao|bombon', '🍫'],
  ['almendra|nuez|nueces|mani|castaña|pistacho', '🥜'], ['azucar|edulcorante|caramelo', '🍬'], ['sal(?:es)?(?![a-zñ])', '🧂'],
  ['aceite|aceituna', '🫒'], ['vinagre|aceto', '🍶'], ['arveja', '🫛'], ['lenteja|garbanzo|poroto|soja', '🫘'],
  ['atun|caballa|sardina|pescado|merluza|salmon', '🐟'], ['pollo|pechuga|nugget', '🍗'],
  ['jamon|salame|fiambre|panceta|bondiola', '🥓'], ['carne|bife|milanesa|asado|picada|hamburguesa', '🥩'],
  ['salsa|pure de tomate|tomate triturado|lata', '🥫'], ['tomate', '🍅'], ['papa|batata', '🥔'], ['cebolla', '🧅'], ['ajos?(?![a-zñ])', '🧄'],
  ['zanahoria', '🥕'], ['choclo|maiz|polenta', '🌽'], ['lechuga|espinaca|acelga|verdura', '🥬'], ['palta', '🥑'],
  ['manzana', '🍎'], ['banana', '🍌'], ['limon', '🍋'], ['naranja|mandarina', '🍊'], ['frutilla', '🍓'], ['uvas?(?![a-zñ])|pasas?(?![a-zñ])', '🍇'],
  ['avena|cereal|granola|copos', '🥣'], ['sopa|caldo', '🍲'], ['pizza|prepizza', '🍕'], ['helado', '🍨'],
  ['mayonesa|ketchup|kepchup|mostaza|aderezo', '🫙'], ['conserva|palmito', '🥫'], ['infusion', '☕'], ['postre|flan', '🍮'], ['frutos secos|semilla|garrapinada', '🥜'], ['dulces y', '🍯'], ['aguas y', '💧'], ['pimienta|oregano|condimento|especia|pimenton|comino', '🌿'],
  ['cerveza', '🍺'], ['vino', '🍷'], ['jugo', '🧃'], ['agua', '💧'], ['hielo', '🧊'],
  ['jabon', '🧼'], ['esponja|virulana', '🧽'], ['detergente|lavandina|limpiador|suavizante|shampoo|acondicionador|desodorante|cif|lysoform', '🧴'],
].map(([w, a]) => [new RegExp(`(^|[^a-zñ])(${w})`), a]);
const ART_CATEGORY = {
  'Almacén': '🫙', 'Lácteos': '🥛', 'Carnes': '🥩', 'Frutas y verduras': '🥬', 'Congelados': '🧊', 'Conservas': '🥫',
  'Bebidas': '🥤', 'Snacks y dulces': '🍪', 'Limpieza': '🧴', 'Higiene': '🧼',
};
const ART_CHOICES = [BEAN, ...new Set([...ART_WORDS.map(([, a]) => a), ...Object.values(ART_CATEGORY)].filter((a) => a !== BEAN)), '🛒'];
const artKey = (name) => catKey(name, '').replace(/__$/, '');

/** La imagen general del producto: la elegida, la del nombre o la de la categoría (o null). */
function artOf(name, category) {
  const own = state.household?.art?.[artKey(name)];
  if (own) return own;
  const n = norm(name);
  for (const [re, a] of ART_WORDS) if (re.test(n)) return a;
  return ART_CATEGORY[category] || null;
}

const BEAN_SVG = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><g transform="rotate(-35 12 12)"><ellipse cx="12" cy="12" rx="6.6" ry="9.2" fill="#6b4226"/><path d="M12 3.2c-2.6 3-2.6 5.8 0 8.8s2.6 5.8 0 8.8" fill="none" stroke="#2e1a0e" stroke-width="1.6" stroke-linecap="round"/><ellipse cx="9.6" cy="8.6" rx="1.2" ry="2.6" fill="#8d5b37" opacity=".7"/></g></svg>';
/** El dibujo (o la inicial, si no hay). */
function artFace(name, category, art = artOf(name, category)) {
  if (art === BEAN) { const s = h('span', { class: 'art-svg', 'aria-hidden': 'true' }); s.innerHTML = BEAN_SVG; return s; }
  return art ? h('span', { class: 'art-emoji', 'aria-hidden': 'true' }, art) : h('span', { class: 'initial', 'aria-hidden': 'true' }, initialOf(name));
}

/** Imagen general de un producto (arriba del grupo). Tocarla deja elegir otra. */
function artEl(name, category) {
  return h('button', { class: `thumb noimg art tone-${toneOf({ category })}`, type: 'button', 'aria-label': `Cambiar la imagen de ${name}`, title: 'Imagen del producto', onclick: () => pickArt(name, category) },
    artFace(name, category));
}

function pickArt(name, category, onDone) {
  const own = state.household?.art?.[artKey(name)];
  const auto = (() => { const n = norm(name); for (const [re, a] of ART_WORDS) if (re.test(n)) return a; return ART_CATEGORY[category] || null; })();
  const dlg = h('dialog', { class: 'ask' });
  const done = (v) => {
    if (dlg.open) dlg.close(); dlg.remove();
    if (v !== undefined) patchNow({ [`art.${artKey(name)}`]: v ? v : { __del: true } });
    onDone?.();
  };
  const cell = (a, sel) => h('button', { type: 'button', class: `art-cell${sel ? ' active' : ''}`, 'aria-label': a === BEAN ? 'Grano de café' : a, onclick: () => done(a === auto ? null : a) }, artFace(name, category, a));
  dlg.append(h('div', { class: 'sheet' },
    h('div', { class: 'sheet-head' }, h('h2', {}, `Imagen de ${name}`)),
    h('p', { class: 'ask-text' }, 'Es la imagen general del producto. La foto de cada marca y envase se carga en su ficha.'),
    h('div', { class: 'art-grid' }, ...ART_CHOICES.map((a) => cell(a, (own || auto) === a))),
    h('div', { class: 'sheet-foot' },
      own ? h('button', { type: 'button', class: 'btn ghost', onclick: () => done(null) }, 'Automática') : null,
      h('button', { type: 'button', class: 'btn primary', onclick: () => done(undefined) }, 'Listo'))));
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); done(undefined); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) done(undefined); });
  document.body.append(dlg);
  dlg.showModal();
}

/* =========================================================================
   Secciones: un nivel arriba del producto (Fideos → dedalitos, tirabuzón, ramen…).
   Son del producto (nombre), no de cada marca: household.sections.{clave del nombre}.
   '' = se eligió dejarlo sin sección; sin guardar = todavía no se ordenó.
   Una sección con un solo producto a la vista no lleva encabezado.
   ========================================================================= */
/** Sugerencias: gana la palabra que aparece primero en el nombre ("Galletitas con chocolate" → Galletitas). */
const SECTION_WORDS = [
  ['Aderezos', 'mayonesa|ketchup|kepchup|mostaza|salsa golf|salsa (?:de )?soja|salsa (?:de )?ostras|salsa barbacoa|barbacoa|savora|aderezos?'],
  ['Fideos', 'fideos?|spaghettis?|espaguetis?|tallarin(?:es)?|mostachol(?:es)?|tirabuzon(?:es)?|ramen|pastas?(?! dental)|ravioles|noquis|capelet\\w*|lasagna'],
  ['Arroz', 'arroz|risotto'],
  ['Harinas', 'harinas?|premezcla|maicena|fecula|semola|polenta|salvado|pan rallado|rebozador'],
  ['Legumbres', 'lentejas?|garbanzos?|porotos?|arvejas? partidas'],
  ['Aceites y vinagres', 'aceites?|fritolim|rocio vegetal|vinagres?|aceto'],
  ['Salsas y tomate', 'salsas?|pure (?:de )?tomate|tomates? (?:triturado|perita|cubeteado|(?:en )?lata)|pulpa (?:de )?tomate|extracto (?:de )?tomate|pomarola|filetto'],
  ['Conservas', 'conservas?|lomitos de atun|atun|caballa|sardinas?|jurel|palmitos|arvejas?|choclo|jardinera|(?:garbanzos?|lentejas?|porotos?) (?:en )?lata|aceitunas?|pickles'],
  ['Galletitas', 'galletitas?|galletas?|cerealitas|bizcoch\\w*|biscochit\\w*|tostad(?:as?|itas?)|grisines|oblea'],
  ['Chocolates y golosinas', 'chocolates?|bombon(?:es)?|alfajor(?:es)?|caramelos?|chicles?|gomitas|turron(?:es)?'],
  ['Frutos secos y semillas', 'almendras?|garrapinadas?|nuez|nueces|mani|castanas?|pistachos?|pasas?|frutos secos|semillas?'],
  ['Dulces y mermeladas', 'dulce de|mermeladas?|miel|jaleas?'],
  ['Azúcar y edulcorantes', 'azucar|edulcorantes?|stevia'],
  ['Condimentos', 'sal|pimienta|oregano|condimentos?|especias?|pimenton|comino|provenzal|curry|curcuma|aji molido|laurel|canela|nuez moscada|albahaca|ajo en polvo'],
  ['Infusiones', 'cafe|te|yerba|mate cocido|capsulas?'],
  ['Leches', 'leches?'],
  ['Quesos', 'quesos?|muzzarella|mozzarella'],
  ['Yogures', 'yogur(?:es)?'],
  ['Postres', 'postres?|flan(?:es)?|gelatinas?'],
  ['Cereales', 'avena|cereal(?:es)?|granola|copos'],
  ['Caldos y sopas', 'caldos?|sopas?'],
  ['Snacks', 'papas fritas|palitos|chizitos?|nachos?|pochoclos?|snacks?'],
  ['Panes', 'pan|panes|prepizzas?|tapas?|rapiditas?|tortillas?'],
  ['Gaseosas', 'gaseosas?|coca|pepsi|sprite|fanta|7up|seven up|paso de los toros|schweppes|tonica|agua tonica|cola|lima limon'],
  ['Aguas y jugos', 'agua|soda|jugos?|terma|amargo'],
  ['Bebidas con alcohol', 'cervezas?|vinos?|fernet|gin|vodka|ron|whisky|aperol|campari|vermut'],
  ['Limpieza de la ropa', 'jabon en polvo|jabon liquido|jabon para ropa|suavizante|quitamanchas'],
  ['Limpieza', 'detergente|desodorante (?:para|de) pisos?|lavandina|limpia\\w*|esponjas?|virulana|desinfectante|trapos?|cif|lysoform|desengrasante|bolsas? de (?:residuo|basura|consorcio)\\w*'],
  ['Papel', 'papel higienico|servilletas?|rollos? (?:de )?cocina|panuelos?'],
  ['Higiene personal', 'jabon|shampoo|acondicionador|desodorante|pasta dental|gillet\\w*|repuestos? gillet\\w*|afeitadoras?|cepillos?|algodon|hisopos'],
].map(([s, w]) => [s, new RegExp(`(^|[^a-z0-9])(${w})(?![a-z0-9])`)]);

const sectionOf = (name) => state.household?.sections?.[artKey(name)] || '';
const hasSection = (name) => typeof state.household?.sections?.[artKey(name)] === 'string';
/** Las secciones en uso, de la A a la Z. */
const sectionsInUse = () => [...new Set(catalog().map((c) => sectionOf(c.name)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));

/** Lo escrito, con la forma de la sección que ya existe ("fideos" → "Fideos"). */
function sectionName(raw) {
  const v = (raw || '').trim().replace(/\s+/g, ' ');
  if (!v) return '';
  return [...sectionsInUse(), ...SECTION_WORDS.map(([s]) => s)].find((s) => norm(s) === norm(v)) || v.charAt(0).toUpperCase() + v.slice(1);
}

/** Sección sugerida por el nombre (o '' si no se reconoce). */
function suggestSection(name) {
  const n = norm(name);
  const own = sectionsInUse().find((s) => norm(s) === n);
  if (own) return own;
  let best = null;
  for (const [section, re] of SECTION_WORDS) {
    const m = re.exec(n);
    if (!m) continue;
    const at = m.index + m[1].length;
    if (!best || at < best.at || (at === best.at && m[2].length > best.len)) best = { section, at, len: m[2].length };
  }
  return best?.section || '';
}

/** La sección para la ficha: la que ya tiene ese producto o, si es nuevo, la sugerida. */
const sectionFor = (name, suggest) => (hasSection(name) ? sectionOf(name) : suggest && name.trim() ? suggestSection(name) : '');

/** { nombre: sección } */
function setSections(map) {
  patchNow(Object.fromEntries(Object.entries(map).map(([name, s]) => [`sections.${artKey(name)}`, s])));
}

/** "Fideos dedalitos" dentro de Fideos → "Dedalitos" (si lo que queda se entiende solo). */
function nameInSection(name, section) {
  const word = norm(section).split(' ')[0];
  const [first, ...rest] = name.trim().split(/\s+/);
  const same = norm(first) === word || `${norm(first)}s` === word;
  if (!same || !rest.length || /^(de|del|con|sin|a|al|en|para|y|\d.*)$/.test(norm(rest[0]))) return name;
  const out = rest.join(' ');
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** Título de una fila de la sección. Si el producto se llama como la sección (Gaseosas · Pepsi Black), la marca. */
const titleInSection = (p, section) => (p.brand && norm(p.name) === norm(section) ? p.brand : nameInSection(p.name, section));

/** Categoría donde se muestra un producto: la de su sección, para que la sección no quede partida. */
function shownCategory(name) {
  const s = sectionOf(name);
  return familyCategory(s ? catalog().filter((c) => sectionOf(c.name) === s).sort(byUsual) : siblingsOf(name));
}

/** Junta los productos de una misma sección (desde dos) y ordena todo de la A a la Z. */
function sectionBlocks(fams, nameOf) {
  const m = new Map();
  for (const f of fams) {
    const s = sectionOf(nameOf(f));
    const k = s ? `s|${norm(s)}` : `p|${norm(nameOf(f))}`;
    if (!m.has(k)) m.set(k, { section: s, fams: [] });
    m.get(k).fams.push(f);
  }
  return [...m.values()]
    .map((b) => (b.fams.length > 1 ? b : { ...b, section: '' }))
    .map((b) => ({ ...b, label: b.section || nameOf(b.fams[0]) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'es'));
}

function sectionInput(value, label = 'Sección') {
  fillSectionList();
  return h('input', { value, autocomplete: 'off', placeholder: 'Sin sección', 'aria-label': label, list: 'section-list' });
}
function fillSectionList() {
  const all = [...new Set([...sectionsInUse(), ...SECTION_WORDS.map(([s]) => s)])];
  $('#section-list').replaceChildren(...all.map((s) => h('option', { value: s })));
}

/** Encabezado de una sección en Productos: se pliega al tocarla; con el lápiz se le cambia el nombre. */
function sectionBand(section, n, open) {
  return h('div', { class: 'row section-band' },
    foldButton(section, open, h('span', { class: 'row-title' }, section), h('span', { class: 'row-sub' }, `${n} tipos`)),
    h('button', { class: 'icon-btn', 'aria-label': `Cambiar el nombre de la sección ${section}`, title: 'Cambiar nombre', onclick: () => renameSection(section) }, icon('edit', 16)));
}

async function renameSection(section) {
  const names = familiesOf(catalog()).map((f) => f[0].name).filter((n) => sectionOf(n) === section);
  const next = await ask({
    title: `Sección ${section}`, input: { value: section, placeholder: 'Sin sección' }, ok: 'Guardar',
    text: `Se cambia en ${names.length} producto${names.length === 1 ? '' : 's'}. Si ya existe otra con ese nombre, se unen. Dejalo vacío para sacar la sección (los productos no se borran).`,
  });
  if (next == null) return;
  // Si solo cambian mayúsculas o acentos, vale lo escrito.
  const to = norm(next) === norm(section) ? next.trim() : sectionName(next);
  if (to === section) return;
  setSections(Object.fromEntries(names.map((n) => [n, to])));
  toast(to ? `Sección: ${to}` : `Se sacó la sección ${section}`);
}

/** Tipo de gaseosa según la marca. Los que tienen strip se sacan de la marca (Schweppes Tónica → Schweppes). */
const SODA_TYPES = [
  ['Tónica', /(^|\s)t[oó]nica(?=\s|$)/i, true], ['Pomelo', /(^|\s)pomelo(?=\s|$)/i, true],
  ['Cola', /^(coca|pepsi)/i], ['Lima limón', /^(7 ?up|seven ?up|sprite)/i], ['Naranja', /^(fanta|mirinda)/i],
  ['Tónica', /^(paso de los toros)$/i],
];
/** Marcas que suelen quedar escritas en el nombre (Café Cabrales). */
const BRANDS_IN_NAME = /\s(cabrales|la virginia|la morenita|royal|knorr|maggi|playadito|taragüi)(?=\s|$)/i;
const SIZE_IN_NAME = /\s(\d+(?:[.,]\d+)?\s?(?:l|lt|lts|ml|cc|g|gr|kg))\.?$/i;
const upper1 = (t) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * Fichas con los niveles mezclados: el tipo escrito en la marca, o la marca o el tamaño en el nombre.
 *   Aderezos · "Mostaza Natura" → Mostaza · Natura;  Gaseosas · "Schweppes Tónica" → Tónica · Schweppes;
 *   "Coca Cola Zero 1.5 L" → Cola · Coca Cola Zero · 1.5 L;  "Café Cabrales" → Café · Cabrales.
 * Devuelve { name, brand, size?, section } o null si no hay nada para separar.
 */
function splitOf(c) {
  const brand = (c.brand || '').trim();
  const rule = SECTION_WORDS.find(([s]) => norm(s) === norm(c.name));
  const soda = (text) => {
    const t = SODA_TYPES.find(([, re]) => re.test(text));
    return t && { name: t[0], brand: (t[2] ? text.replace(t[1], ' ') : text).replace(/\s+/g, ' ').trim(), section: 'Gaseosas' };
  };
  if (rule) {
    if (rule[0] === 'Gaseosas') return soda(brand) || null;
    const m = rule[1].exec(norm(brand));
    if (!m || m.index || m[1]) return null;
    const words = brand.split(/\s+/);
    const n = m[2].split(' ').length;
    const name = words.slice(0, n).join(' ');
    return norm(name) === norm(c.name) ? null : { name: upper1(name), brand: words.slice(n).join(' '), section: rule[0] };
  }
  const size = SIZE_IN_NAME.exec(c.name)?.[1];
  const name = size ? c.name.replace(SIZE_IN_NAME, '').trim() : c.name;
  const extra = size && !c.size ? { size } : {};
  const known = !brand && BRANDS_IN_NAME.exec(name);
  const x = (!brand || norm(name).startsWith(norm(brand))) && soda(name);
  if (x && norm(x.name) !== norm(name) && x.brand) return { ...x, ...extra };
  if (known) return { name: upper1(name.replace(BRANDS_IN_NAME, '').trim()), brand: upper1(known[1]), ...extra, section: suggestSection(name) };
  // El tamaño solo se saca del nombre si no contradice al que ya tiene la ficha.
  return size && (!c.size || norm(c.size).replace(/\s/g, '') === norm(size).replace(/\s/g, '')) ? { name, brand, ...extra, section: suggestSection(name) } : null;
}

/** Se ofrece ordenar mientras no haya ninguna sección; después queda el botón Secciones en Productos. */
const offerSections = () => !sectionsInUse().length && catalog().length > 1;

function sectionsBox() {
  return h('div', { class: 'fix-box' },
    h('div', {},
      h('b', {}, 'Podés ordenar los productos en secciones'),
      h('small', {}, 'Por ejemplo, todos los fideos juntos dentro de Fideos. Podés mover varios a la vez.')),
    h('button', { class: 'btn', onclick: openSections }, 'Ordenar'));
}

/**
 * Todos los productos con su sección, para acomodarlos en una sola pantalla: se tildan varios y se
 * mandan juntos a una sección, o con el lápiz se les cambia el tipo, la marca y el envase.
 * Arranca con lo que ya está cargado; las sugerencias se aplican solo si se tocan. Todo queda en
 * borrador hasta guardar, y se escribe solo lo que cambió.
 */
function openSections() {
  const items = familiesOf(catalog()).flat().map((c) => ({ c, name: c.name, brand: c.brand || '', pack: c.pack || '', size: c.size || '' }));
  // La sección es del tipo: la comparten todas sus marcas y envases.
  const secs = new Map(items.map((d) => [norm(d.name), sectionOf(d.name)]));
  const secOf = (d) => secs.get(norm(d.name)) ?? sectionOf(d.name);
  const picked = new Set();
  let editing = null;
  let q = '';

  const renamed = (d) => d.name !== d.c.name || d.brand !== (d.c.brand || '') || d.pack !== (d.c.pack || '') || d.size !== (d.c.size || '');
  const dirty = () => items.some((d) => renamed(d) || secOf(d) !== sectionOf(d.name));
  const hintOf = (d) => {
    const x = splitOf(d);
    if (x) return x;
    const s = secOf(d) ? '' : suggestSection(d.name);
    return s ? { section: s } : null;
  };
  /** Al cambiar de tipo se lleva la sección, salvo que el tipo nuevo ya tenga una. */
  const change = (d, x) => {
    const before = secOf(d);
    for (const k of ['name', 'brand', 'pack', 'size']) if (x[k] !== undefined) d[k] = x[k];
    const n = norm(d.name);
    if (x.section !== undefined) secs.set(n, x.section);
    else if (!secs.get(n)) secs.set(n, sectionOf(d.name) || before);
  };

  const dlg = h('dialog', { class: 'ask sections-sheet' });
  const shut = () => { if (dlg.open) dlg.close(); dlg.remove(); };
  const close = async () => {
    if (dirty() && !await ask({ title: '¿Salir sin guardar?', text: 'Se pierde lo que acomodaste recién.', ok: 'Salir sin guardar', cancel: 'Seguir acomodando', danger: true })) return;
    shut();
  };
  const list = h('div', { class: 'sec-list' });
  const tools = h('div', { class: 'sec-tools' });
  const target = sectionInput('', 'Sección a la que se mueven');
  target.placeholder = 'Elegí o escribí la sección';
  const moveText = h('b', {});
  const mover = h('div', { class: 'sec-move', hidden: true }, moveText, target,
    h('button', { type: 'button', class: 'btn primary', onclick: () => move() }, 'Mover'));

  const visible = () => items.filter((d) => !q || matches(`${d.name} ${d.brand} ${packLabel(d)} ${secOf(d)}`, q));
  const move = () => {
    const s = sectionName(target.value);
    if (!s && !target.dataset.empty) { target.dataset.empty = '1'; target.focus(); return toast('Sin escribir nada quedan sin sección. Tocá Mover de nuevo para confirmar.'); }
    for (const d of picked) secs.set(norm(d.name), s);
    picked.clear();
    target.value = '';
    delete target.dataset.empty;
    draw();
  };
  target.addEventListener('input', () => delete target.dataset.empty);
  target.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); move(); } });

  const check = (on, label, onchange, some = false) => {
    const el = h('input', { type: 'checkbox', class: 'sec-check', 'aria-label': label, onchange: (e) => { onchange(e.target.checked); draw(); } });
    el.checked = on;
    el.indeterminate = some;
    return el;
  };
  const rowEl = (d) => {
    const x = hintOf(d);
    const label = [d.name, d.brand, packLabel(d)].filter(Boolean).join(' ');
    const main = h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, d.name),
      h('div', { class: 'row-sub' }, [d.brand || (isBulkPack(d.pack) ? '' : 'Sin marca'), packLabel(d)].filter(Boolean).join(' · ')),
      x ? h('button', { type: 'button', class: 'link small sec-hint', onclick: () => { change(d, x); draw(); } },
        `Usar ${x.name ? [x.section, x.name, x.brand, x.size].filter(Boolean).join(' → ') : x.section}`) : null);
    if (editing === d) {
      const f = {};
      const field = (k, t, value, listId) => h('label', {}, t, f[k] = h('input', { value, autocomplete: 'off', ...(listId ? { list: listId } : {}) }));
      const apply = () => {
        const name = f.name.value.trim();
        if (!name) { f.name.focus(); return toast('Falta el tipo de producto.'); }
        const bulk = isBulkPack(f.pack.value);
        change(d, { section: sectionName(f.section.value), name, brand: f.brand.value.trim(), pack: bulk ? 'Granel' : f.pack.value.trim(), size: bulk ? '' : f.size.value.trim() });
        editing = null;
        draw();
      };
      main.replaceChildren(h('div', { class: 'sec-split', onkeydown: (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); apply(); } } },
        field('section', 'Sección', secOf(d), 'section-list'), field('name', 'Tipo', d.name), field('brand', 'Marca', d.brand),
        field('pack', 'Envase', d.pack), field('size', 'Contenido', d.size),
        h('div', { class: 'inline', style: 'justify-content:flex-end' },
          h('button', { type: 'button', class: 'btn ghost', onclick: () => { editing = null; draw(); } }, 'Cancelar'),
          h('button', { type: 'button', class: 'btn', onclick: apply }, 'Listo'))));
      d.apply = apply;
    }
    return h('div', { class: `sec-row${editing === d ? ' split' : ''}${renamed(d) || secOf(d) !== sectionOf(d.name) ? ' changed' : ''}` },
      check(picked.has(d), `Elegir ${label}`, (on) => picked[on ? 'add' : 'delete'](d)), main,
      editing === d ? null : h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Editar ${label}`, title: 'Tipo, marca y envase', onclick: () => { editing = d; draw(); } }, icon('edit', 16)));
  };

  const draw = () => {
    const shown = visible();
    const groups = new Map();
    // Sin sección primero (es lo que falta); juntos los que tienen la misma sugerencia.
    const near = (d) => secOf(d) || hintOf(d)?.section || '\uffff';
    for (const d of [...shown].sort((a, b) => Number(!!secOf(a)) - Number(!!secOf(b)) || near(a).localeCompare(near(b), 'es') || a.name.localeCompare(b.name, 'es') || a.brand.localeCompare(b.brand, 'es'))) {
      const s = secOf(d);
      if (!groups.has(s)) groups.set(s, []);
      groups.get(s).push(d);
    }
    const top = list.scrollTop;
    list.replaceChildren(...[...groups].flatMap(([s, l]) => {
      const n = l.filter((d) => picked.has(d)).length;
      return [
        h('label', { class: 'sec-head' },
          check(n === l.length, `Elegir todo ${s || 'sin sección'}`, (on) => l.forEach((d) => picked[on ? 'add' : 'delete'](d)), n > 0 && n < l.length),
          h('b', {}, s || 'Sin sección'), h('span', { class: 'muted' }, l.length)),
        ...l.map(rowEl),
      ];
    }), ...(shown.length ? [] : [h('p', { class: 'ask-text', style: 'padding:14px' }, 'Nada coincide.')]));
    list.scrollTop = top;
    list.querySelector('.sec-row.split')?.scrollIntoView({ block: 'nearest' });
    mover.hidden = !picked.size;
    moveText.textContent = `${picked.size} elegido${picked.size === 1 ? '' : 's'}`;
    const hints = shown.filter(hintOf);
    tools.replaceChildren(...(hints.length ? [h('button', { type: 'button', class: 'link small', onclick: () => { hints.forEach((d) => { const x = hintOf(d); if (x) change(d, x); }); draw(); } },
      hints.length > 1 ? `Usar las ${hints.length} sugerencias` : 'Usar la sugerencia')] : []));
  };

  /** Mismo tipo y marca, y la misma presentación (o una sin cargar): quedarían en una sola ficha. */
  const clash = (a, b) => norm(a.name) === norm(b.name) && norm(a.brand) === norm(b.brand || '') && (presOf(a) === presOf(b) || !presOf(a) || !presOf(b));
  const save = async (e) => {
    e.preventDefault();
    if (editing) { editing.apply(); if (editing) return; }
    const moved = items.filter(renamed);
    const joins = moved.flatMap((d) => items.filter((o) => o !== d && clash(d, o) && (!moved.includes(o) || items.indexOf(o) < items.indexOf(d)))
      .map((o) => `${[d.c.name, d.c.brand, packLabel(d.c)].filter(Boolean).join(' · ')} + ${[o.c.name, o.c.brand, packLabel(o.c)].filter(Boolean).join(' · ')}`));
    if (joins.length && !await ask({ title: `Se ${joins.length > 1 ? `van a unir ${joins.length} pares` : 'van a unir dos'}`, text: 'Quedan con el mismo tipo, marca y envase: se suman las cantidades y las compras.', list: joins, ok: 'Unir y guardar' })) return;
    shut();

    let changed = 0;
    let failed = 0;
    // Primero los que no chocan con uno que todavía no se movió (si no, se unirían por el camino).
    const left = [...moved];
    while (left.length) {
      const i = Math.max(0, left.findIndex((d) => !left.some((o) => o !== d && clash(d, o.c))));
      const [d] = left.splice(i, 1);
      const old = d.c;
      if (rekeyProduct(old.key, { name: d.name, brand: d.brand, pack: d.pack, size: d.size })) changed++;
      else { failed++; d.name = old.name; }
    }
    const map = {};
    for (const d of items) if (secOf(d) !== sectionOf(d.name)) map[d.name] = secOf(d);
    if (Object.keys(map).length) setSections(map);
    // Al separar, un tipo puede juntar marcas de distintas categorías: queda una sola.
    for (const name of new Set(moved.map((d) => d.name))) {
      const sibs = siblingsOf(name);
      if (sibs.length) setFamilyCategory(sibs, familyCategory(sibs));
    }
    changed += Object.keys(map).length;
    if (!failed) toast(changed ? 'Listo: quedó acomodado' : 'Sin cambios'); // si algo falló, queda a la vista ese aviso
  };

  dlg.append(h('form', { class: 'sheet', novalidate: true, onsubmit: save },
    h('div', { class: 'sheet-head' }, h('h2', {}, 'Ordenar en secciones'),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Cerrar', onclick: close }, icon('x'))),
    h('p', { class: 'ask-text' }, 'Tildá varios para moverlos juntos, o tocá el lápiz para cambiar tipo, marca y envase. Nada cambia hasta que guardes.'),
    h('label', { class: 'search' }, icon('search', 18),
      h('input', { type: 'search', placeholder: 'Buscar', 'aria-label': 'Buscar en la lista', oninput: (e) => { q = e.target.value; draw(); }, onkeydown: (e) => { if (e.key === 'Enter') e.preventDefault(); } })),
    tools, list, mover,
    h('div', { class: 'sheet-foot' },
      h('button', { type: 'button', class: 'btn ghost', onclick: close }, 'Cancelar'),
      h('button', { type: 'submit', class: 'btn primary' }, 'Guardar'))));
  // Sin cerrar al tocar afuera: se perdería lo que se estuvo acomodando.
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  draw();
  document.body.append(dlg);
  dlg.showModal();
}

/** Achica la imagen en el celular antes de guardarla. square: recorta al centro. */
async function shrinkImage(file, max, quality, square = false) {
  const bmp = await createImageBitmap(file);
  let sx = 0, sy = 0, sw = bmp.width, sh = bmp.height;
  if (square) {
    const side = Math.min(sw, sh);
    sx = (sw - side) / 2; sy = (sh - side) / 2; sw = sh = side;
  }
  const scale = Math.min(1, max / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.round(sw * scale);
  c.height = Math.round(sh * scale);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
  bmp.close?.();
  return c.toDataURL('image/jpeg', quality);
}

async function photoFromFile(file) {
  const [t, d] = await Promise.all([shrinkImage(file, 160, 0.72, true), shrinkImage(file, 1000, 0.72)]);
  return { t, d };
}

function savePhoto(key, draft) {
  const at = Date.now();
  be.set(state.hid, 'thumbs', key, { t: draft.t, at });
  be.set(state.hid, 'photos', key, { d: draft.d, at });
}

function removePhoto(key) {
  be.remove(state.hid, 'thumbs', key);
  be.remove(state.hid, 'photos', key);
}

/** Si cambió el nombre o la marca, la foto acompaña al producto. */
async function movePhoto(fromKey, toKey) {
  const t = state.thumbs.get(fromKey);
  if (!t || fromKey === toKey || state.thumbs.has(toKey)) return;
  be.set(state.hid, 'thumbs', toKey, { t, at: Date.now() });
  try {
    const full = await be.get(state.hid, 'photos', fromKey);
    if (full?.d) be.set(state.hid, 'photos', toKey, { d: full.d, at: Date.now() });
    removePhoto(fromKey);
  } catch { /* queda la miniatura */ }
}

/** Foto en grande: muestra la miniatura al instante y después la de buena calidad. */
async function openPhoto(p, draft) {
  const img = $('#photo-full');
  $('#photo-caption').textContent = [p.name, p.brand].filter(Boolean).join(' · ');
  if (draft) {
    img.src = draft.d;
  } else {
    const own = p.key || keyOf(p);
    img.src = thumbOf(p.name, p.brand, own) || '';
    if (state.thumbs.has(own)) be.get(state.hid, 'photos', own).then((full) => { if (full?.d) img.src = full.d; }).catch(() => {});
  }
  $('#photo-dialog').showModal();
}


/** Datos para precargar el formulario desde el catálogo. */
function fromCatalog(c) {
  const out = {};
  for (const f of CATALOG_FIELDS) if (c[f] != null && c[f] !== '') out[f] = c[f];
  if (c.key) out.ckey = ckeyFor(c.key, c.name, c.brand) || '';
  if (out.location && !S().locations.includes(out.location)) delete out.location;
  if (out.category && !S().categories.includes(out.category)) delete out.category;
  return out;
}

/** Una sola vez: los productos que ya estaban se suman al catálogo. */
function seedCatalog() {
  if (state.catalogSeeded || !state.household || !state.loaded) return;
  state.catalogSeeded = true;
  const cat = state.household.catalog || {};
  const missing = state.products.filter((p) => !cat[keyOf(p)]);
  if (!missing.length) return;
  const patch = {};
  for (const p of missing) {
    const key = keyOf(p);
    for (const f of CATALOG_FIELDS) patch[`catalog.${key}.${f}`] = p[f] ?? (f === 'brand' ? '' : null);
    patch[`catalog.${key}.uses`] = 1;
    patch[`catalog.${key}.lastUsed`] = p.updatedAt || p.createdAt || Date.now();
    patch[`catalog.${key}.since`] = p.createdAt || p.updatedAt || Date.now();
  }
  be.patchHousehold(state.hid, patch);
}

/** Lo necesario para deshacer un cambio de stock. */
const stockSnapshot = (p) => ({
  quantity: Number(p.quantity) || 0, expiry: p.expiry || null, lots: lotsOf(p), useLog: p.useLog || [],
  open: p.open || null, location: p.location,
});

/** Lo que se agotó con el − (por si fue sin querer): id -> { at, before }. */
const lastOut = new Map();

function changeQty(p, dir) {
  const before = stockSnapshot(p);
  const amount = Math.min(step(p.unit), dir < 0 ? before.quantity : Infinity);
  if (!(amount > 0)) return;
  let patch;
  if (dir < 0) {
    patch = { ...lotsPatch(consumeLots(before.lots, amount)), useLog: [...before.useLog, [Date.now(), amount]].slice(-40) };
    Object.assign(patch, closeOpenPatch(p, patch.quantity, true));
  } else if (!before.quantity && Date.now() - (lastOut.get(p.id)?.at || 0) < 120e3 && lastOut.get(p.id).before.quantity === amount) {
    // Se había agotado recién y lo vuelven a sumar: fue un toque de más. Vuelve como estaba (vencimiento, abierto…).
    saveProduct(p.id, lastOut.get(p.id).before);
    lastOut.delete(p.id);
    return;
  } else {
    // Lo sumado con + va a la tanda más nueva (la de vencimiento más lejano).
    const last = before.lots[before.lots.length - 1];
    patch = lotsPatch(addLot(before.lots, amount, last?.e || null));
  }
  saveProduct(p.id, patch);
  const after = { ...p, ...patch };
  const undo = () => saveProduct(p.id, before);
  if (after.quantity === 0) {
    lastOut.set(p.id, { at: Date.now(), before });
    toast(`${p.name}: agotado`, ...(inList(p) ? [] : ['A compras', () => addToList(after)]), 'Deshacer', undo);
  } else if (dir < 0 && !isLow(p) && isLow(after)) {
    toast(`${p.name}: queda poco, pasó a compras`, 'Deshacer', undo);
  } else if (dir < 0 && before.lots.length > 1 && before.expiry && after.expiry !== before.expiry) {
    toast(`${p.name}: se terminó la tanda que vencía ${fmtDate(before.expiry)}`);
  } else if (dir < 0 && p.open && patch.open === null) {
    toast(`${p.name}: se terminó el que estaba abierto`, 'Deshacer', undo);
  }
}

/* =========================================================================
   Lista de compras
   ========================================================================= */
/** Productos con stock bajo que no fueron agregados a mano a la lista. */
function shoppingAuto() {
  return state.products.filter((p) => isLow(p) && !inList(p));
}

function renderShopping() {
  ensureView('shopping', () => [
    h('form', { class: 'quick-add', onsubmit: quickAdd },
      h('label', { class: 'search' }, icon('search', 18),
        h('input', {
          type: 'search', name: 'entry', placeholder: 'Buscar un producto o escribir algo…', autocomplete: 'off', enterkeyhint: 'done',
          'aria-label': 'Buscar un producto para agregar a la lista', 'aria-controls': 'shop-suggest',
          oninput: renderShopSuggest,
          onkeydown: (e) => { if (e.key === 'Escape') { e.target.value = ''; renderShopSuggest(); } },
        })),
      h('button', { class: 'btn primary', type: 'submit', 'aria-label': 'Agregar' }, icon('plus', 18))),
    h('div', { id: 'shop-suggest', class: 'list-card pick-list shop-suggest', hidden: true }),
    h('div', { id: 'shop-list' }),
  ]);
  renderShopSuggest();

  const list = $('#shop-list');
  const groups = shoppingGroups();
  const soon = state.products.filter((p) => runsOutSoon(p) && !inList(p))
    .sort((a, b) => daysLeft(a) - daysLeft(b));
  const spend = spendCard();

  if (!groups.length && !soon.length) {
    list.replaceChildren(...[spend, h('div', { class: 'empty' }, icon('check', 40),
      h('p', { class: 'serif', style: 'font-size:19px;color:var(--text)' }, 'No falta nada'),
      h('p', {}, 'Los productos que bajen de su stock mínimo aparecen acá solos.'))].filter(Boolean));
    return;
  }

  const row = ({ s, name, quantity, unit }) => {
    const { prod, detail, any } = shopInfo(s);
    const sub = [detail || (any ? 'cualquier marca' : null), prod ? `hay ${fmtNum(prod.quantity)} ${prod.unit}` : null,
      s.auto ? null : s.addedBy ? `${s.addedBy}, ${timeAgo(s.createdAt)}` : null].filter(Boolean).join(' · ');
    const label = [name, detail].filter(Boolean).join(' ');
    return h('div', { class: 'row shop' },
      h('button', { class: 'checkbox', 'aria-label': `Marcar ${label} como comprado`, onclick: () => (s.auto ? openBuy(prod, { qty: quantity }) : checkItem(s)) }, icon('check', 14)),
      thumbOf(name, s.brand, prod ? keyOf(prod) : s.key) ? thumbEl(prod || { name, brand: s.brand, key: s.key }) : null,
      h('button', { class: 'row-main', 'aria-label': `Cambiar la cantidad de ${label}`, onclick: () => editShopItem(s) },
        h('div', { class: 'row-title' }, name),
        sub ? h('div', { class: 'row-sub' }, sub) : null,
        s.auto ? h('div', { class: 'row-tags' }, h('span', { class: 'tag warn' }, 'Queda poco')) : null),
      h('button', { class: 'shop-qty', 'aria-hidden': 'true', tabindex: '-1', onclick: () => editShopItem(s) }, `${fmtNum(quantity)} ${unit}`),
      s.auto ? null : h('button', { class: 'icon-btn', 'aria-label': `Quitar ${label} de la lista`, title: 'Quitar de la lista', onclick: () => dropItem(s) }, icon('x', 18)));
  };
  const sections = spend ? [spend] : [];
  sections.push(...groups.map(([title, items]) => group(title, items.map(row), String(items.length))));
  if (soon.length) {
    sections.push(group('Se acaban pronto', soon.map((p) => h('div', { class: 'row' },
      thumbEl(p, { onEmpty: () => openEditor(p) }),
      h('button', { class: 'row-main', onclick: () => openEditor(p) },
        h('div', { class: 'row-title' }, p.name),
        h('div', { class: 'row-sub' }, [`Alcanza ~${daysLeft(p)} d`, p.brand, packLabel(entryOf(p)), `hay ${fmtNum(p.quantity)} ${p.unit}`].filter(Boolean).join(' · '))),
      h('button', { class: 'btn', 'aria-label': `Agregar ${p.name} a la lista`, onclick: () => addToList(p) }, icon('plus', 16), 'Agregar'))), 'según el consumo'));
  }
  list.replaceChildren(...sections);
}

/**
 * Todo lo que hay que comprar, por sección (o por categoría lo que no tiene), como para recorrer
 * el súper: lo que queda poco (auto) junto con lo agregado a mano. Lo que no se reconoce, al final.
 */
function shoppingGroups() {
  const rows = [
    ...shoppingAuto().map((p) => ({ s: { auto: true, name: p.name, brand: p.brand, key: keyOf(p), productId: p.id }, name: p.name, category: p.category, quantity: toBuy(p), unit: p.unit })),
    ...state.shopping.map((s) => ({ s, name: s.name, category: (shopInfo(s).c || variantsOf(s.name)[0])?.category, quantity: Number(s.quantity) || 1, unit: s.unit || 'u' })),
  ];
  const m = new Map();
  for (const x of rows) {
    const known = x.s.key || x.s.productId || variantsOf(x.name).length;
    const cat = x.category && x.category !== 'Otros' ? x.category : '';
    const title = sectionOf(x.name) || (known ? cat : suggestSection(x.name)) || 'Otros';
    if (!m.has(title)) m.set(title, []);
    m.get(title).push(x);
  }
  return [...m.entries()]
    .sort(([a], [b]) => Number(a === 'Otros') - Number(b === 'Otros') || a.localeCompare(b, 'es'))
    .map(([t, l]) => [t, l.sort((a, b) => a.name.localeCompare(b.name, 'es') || (a.s.brand || '').localeCompare(b.s.brand || '', 'es'))]);
}

/** Cambiar cuánto comprar. Lo que está solo porque queda poco pasa a la lista con esa cantidad. */
function editShopItem(s) {
  const { prod, detail } = shopInfo(s);
  const unit = s.unit || prod?.unit || 'u';
  const q = h('input', { type: 'number', inputmode: 'decimal', min: 0, step: 'any', value: s.auto ? toBuy(prod) : Number(s.quantity) || 1, 'aria-label': `Cantidad (${unitPlural(unit)})` });
  const move = (d) => () => { q.value = Math.max(0, round(num(q.value) + d * step(unit))); };
  const dlg = h('dialog', { class: 'ask' });
  const close = () => { if (dlg.open) dlg.close(); dlg.remove(); };
  const save = (e) => {
    e.preventDefault();
    const n = round(num(q.value));
    if (!(n > 0)) { q.focus(); return toast('Poné una cantidad mayor a 0.'); }
    close();
    if (s.auto) {
      be.add(state.hid, 'shopping', {
        name: s.name, brand: s.brand || '', key: s.key, quantity: n, unit, productId: s.productId, addedBy: state.user.name, createdAt: Date.now(),
      });
    } else be.update(state.hid, 'shopping', s.id, { quantity: n });
  };
  dlg.append(h('form', { class: 'sheet', novalidate: true, onsubmit: save },
    h('div', { class: 'sheet-head' }, h('h2', {}, `Comprar ${s.name}`),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Cerrar', onclick: close }, icon('x'))),
    detail ? h('p', { class: 'ask-text' }, detail) : null,
    h('div', { class: 'field' }, h('span', {}, `Cantidad (${unitPlural(unit)})`),
      h('div', { class: 'stepper' },
        h('button', { type: 'button', 'aria-label': 'Restar', onclick: move(-1) }, icon('minus', 16)), q,
        h('button', { type: 'button', 'aria-label': 'Sumar', onclick: move(1) }, icon('plus', 16)))),
    prod ? h('button', { type: 'button', class: 'link small', style: 'justify-self:start', onclick: () => { close(); openEditor(prod); } }, 'Ver en la despensa') : null,
    h('div', { class: 'sheet-foot' },
      h('button', { type: 'button', class: 'btn ghost', onclick: close }, 'Cancelar'),
      h('button', { type: 'submit', class: 'btn primary' }, 'Guardar'))));
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  dlg.showModal();
}

/**
 * Un renglón de la lista: el producto de la despensa (si está), marca y envase, y si es un tipo
 * con varias marcas sin elegir ninguna (any).
 * shopping/{id} = { name, brand?, key?, quantity, unit, productId|null, addedBy, createdAt }
 */
function shopInfo(s) {
  const prod = state.products.find((p) => p.id === s.productId) || (s.key ? stockOf(s.key) : null) || null;
  const c = prod ? entryOf(prod) || prod : (s.key && state.household?.catalog?.[s.key]) || null;
  const detail = [c ? c.brand : s.brand, packLabel(c)].filter(Boolean).join(' · ');
  return { prod, c, detail, any: !prod && !s.key && !s.brand && variantsOf(s.name).length > 1 };
}

function dropItem(s) {
  const { id, ...data } = s;
  be.remove(state.hid, 'shopping', id);
  toast(`${s.name}: fuera de la lista`, 'Deshacer', () => be.set(state.hid, 'shopping', id, data));
}

/**
 * Coincidencias del listado para Compras. Un tipo con una sola marca y envase es un renglón;
 * con varias, primero el tipo (cualquier marca) y después cada marca y envase.
 */
function shopMatches(q) {
  const out = [];
  for (const f of familiesOf(catalog())) {
    const total = f.reduce((t, c) => t + (c.uses || 0), 0);
    const n = norm(f[0].name);
    const base = { n, total, starts: n.startsWith(q) };
    const hit = f.filter((c) => matches(`${c.name} ${c.brand || ''} ${packLabel(c)} ${sectionOf(c.name)}`, q));
    if (!hit.length) continue;
    if (f.length === 1) { out.push({ ...base, c: f[0], rows: [{ c: f[0], key: f[0].key }] }); continue; }
    const byType = matches(`${f[0].name} ${sectionOf(f[0].name)}`, q);
    out.push({ ...base, c: f[0], rows: [...(byType ? [{ c: f[0], key: null, count: f.length }] : []), ...hit.map((c) => ({ c, key: c.key }))] });
  }
  return out.sort((a, b) => Number(!a.starts) - Number(!b.starts) || b.total - a.total || a.n.localeCompare(b.n, 'es')).slice(0, 8);
}

/** Ya está para comprar esa marca y envase (key) o, sin key, ese tipo en general. */
function onShopping(name, key) {
  const n = norm(name);
  const inv = key ? stockOf(key) : null;
  if (key) return state.shopping.some((s) => s.key === key || (inv && s.productId === inv.id)) || !!(inv && isLow(inv));
  return state.shopping.some((s) => norm(s.name) === n && !s.key && !s.productId);
}

/** Sugerencias debajo del buscador de Compras. */
function renderShopSuggest() {
  const box = $('#shop-suggest');
  const input = $('#view .quick-add input');
  if (!box || !input) return;
  const raw = input.value.trim();
  const q = norm(raw);
  box.hidden = !q;
  if (!q) { box.replaceChildren(); return; }
  const found = shopMatches(q);
  const rows = found.flatMap((m) => m.rows).slice(0, 14).map(({ c, key, count }) => {
    const inv = key ? stockOf(key) : null;
    const already = onShopping(c.name, key);
    const t = key ? thumbOf(c.name, c.brand, key) : null;
    const sub = key
      ? [c.brand, packLabel(c), inv ? (isOut(inv) ? 'agotado' : `hay ${fmtNum(inv.quantity)} ${inv.unit}`) : null]
      : ['Cualquier marca', `${count} opciones`];
    const label = [c.name, ...(key ? [c.brand, packLabel(c)] : ['cualquier marca'])].filter(Boolean).join(' ');
    return h('button', {
      type: 'button', class: 'row', 'aria-label': already ? `${label}: ya está en la lista` : `Agregar ${label} a la lista`,
      onclick: () => addToShopping(c.name, key),
    },
    t ? h('span', { class: 'thumb' }, h('img', { src: t, alt: '' }))
      : h('span', { class: `thumb noimg art tone-${toneOf(c)}` }, artFace(c.name, c.category)),
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, c.name),
      h('div', { class: 'row-sub' }, sub.filter(Boolean).join(' · ') || c.category || '')),
    already ? h('span', { class: 'in-list' }, icon('check', 14), 'En la lista') : h('span', { class: 'have' }, icon('plus', 18)));
  });
  if (!found.some((x) => x.n === q)) {
    rows.push(h('button', { type: 'button', class: 'row create', onclick: () => addToShopping(raw) },
      h('span', { class: 'thumb' }, icon('plus', 18)),
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title' }, `Agregar “${raw}”`),
        h('div', { class: 'row-sub' }, found.length ? 'Tal cual lo escribiste' : 'No está en tus productos'))));
  }
  box.replaceChildren(...rows);
}

function quickAdd(e) {
  e.preventDefault();
  const name = e.target.elements.entry.value.trim();
  if (!name) return;
  // Si lo escrito es justo un producto (o hay una sola coincidencia), se usa ese.
  const found = shopMatches(norm(name));
  const pick = found.find((x) => x.n === norm(name)) || (found.length === 1 ? found[0] : null);
  if (pick) addToShopping(pick.c.name, pick.rows[0].key);
  else addToShopping(name);
}

/** Suma algo a la lista. key: esa marca y envase (enlazado con la despensa si está); sin key, el tipo o lo escrito. */
function addToShopping(name, key = null) {
  const input = $('#view .quick-add input');
  if (input) { input.value = ''; renderShopSuggest(); input.focus(); }
  const c = key ? state.household?.catalog?.[key] : null;
  const prod = key ? stockOf(key) : null;
  if (onShopping(name, key)) return toast(`${[name, c?.brand].filter(Boolean).join(' ')} ya está en la lista.`);
  be.add(state.hid, 'shopping', {
    name, brand: c?.brand || '', key: key || null, quantity: prod ? toBuy(prod) : 1, unit: prod?.unit || c?.unit || variantsOf(name)[0]?.unit || 'u',
    productId: prod?.id || null, addedBy: state.user.name, createdAt: Date.now(),
  });
}

/** Comprado: si está en la despensa se suma ahí; si es un tipo sin marca elegida, se pregunta cuál. */
async function checkItem(s) {
  const { prod, any } = shopInfo(s);
  const buy = (p) => openBuy(p, { qty: Number(s.quantity) || step(p.unit), item: s });
  if (prod) return buy(prod);
  let c = null;
  if (any) {
    c = await choose(`¿Cuál ${s.name} compraste?`, familiesOf(variantsOf(s.name))[0].map((v) => {
      const inv = stockOf(v.key);
      return [v, [v.brand || 'Sin marca', packLabel(v)].filter(Boolean).join(' · '), inv && !isOut(inv) ? `hay ${fmtNum(inv.quantity)} ${inv.unit}` : ''];
    }));
    if (!c) return;
    const inv = stockOf(c.key);
    if (inv) return buy(inv);
  } else {
    const vs = variantsOf(s.name);
    c = vs.find((v) => v.key === s.key) || vs.find((v) => s.brand && norm(v.brand) === norm(s.brand)) || (s.brand ? null : vs[0]) || null;
  }
  const { id, ...data } = s;
  be.remove(state.hid, 'shopping', id);
  const load = () => openEditor(null, { ...(c ? fromCatalog(c) : { name: s.name }), quantity: s.quantity || 1 }, '', { fresh: !!c });
  if (any) return load();
  toast(`Comprado: ${s.name}`, 'Cargar al inventario', load, 'Deshacer', () => be.set(state.hid, 'shopping', id, data));
}

/** Ventana para elegir una opción. options: [valor, título, detalle]. Devuelve el valor o null. */
function choose(title, options) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'ask' });
    const done = (v) => { if (dlg.open) dlg.close(); dlg.remove(); resolve(v); };
    dlg.append(h('div', { class: 'sheet' },
      h('div', { class: 'sheet-head' }, h('h2', {}, title)),
      h('div', { class: 'list-card pick-list' }, ...options.map(([v, t, sub]) => h('button', { type: 'button', class: 'row', onclick: () => done(v) },
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, t), sub ? h('div', { class: 'row-sub' }, sub) : null)))),
      h('div', { class: 'sheet-foot' }, h('button', { type: 'button', class: 'btn ghost', onclick: () => done(null) }, 'Cancelar'))));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); done(null); });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) done(null); });
    document.body.append(dlg);
    dlg.showModal();
  });
}

/* =========================================================================
   Compras con precio y gastos
   purchases/{id} = { name, brand, key, category, unit, qty, price|null, at, by }
   ========================================================================= */
const fmtMoney = (n) => Number(n).toLocaleString('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const UNIT_NAMES = { u: 'unidad', pack: 'paquete', kg: 'kg', g: 'g', l: 'litro', ml: 'ml' };
const unitName = (u) => UNIT_NAMES[u] || u;
const UNIT_PLURALS = { u: 'unidades', pack: 'paquetes', l: 'litros' };
const unitPlural = (u) => UNIT_PLURALS[u] || unitName(u);
const monthOf = (ts) => toISO(new Date(ts)).slice(0, 7);
const shiftMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return toISO(d).slice(0, 7); };
const monthName = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  const s = new Date(y, m - 1, 1).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const priced = () => state.purchases.filter((x) => Number(x.price) > 0 && Number(x.qty) > 0);

function recordPurchase(p, qty, price) {
  if (!(qty > 0)) return null;
  return be.add(state.hid, 'purchases', {
    name: p.name, brand: p.brand || '', key: keyOf(p), category: p.category || '', unit: p.unit,
    qty: round(qty), price: price > 0 ? round(price) : null, at: Date.now(), by: state.user.name,
  });
}

/** La última compra con precio de ese producto (antes de cierto momento). */
function lastPriced(key, before = Infinity) {
  const list = priced().filter((x) => x.key === key && x.at < before);
  return list[list.length - 1] || null;
}

/** Compara el precio por unidad con la última vez. */
function priceHint(key, qty, price, unit) {
  const last = lastPriced(key);
  if (!last) return null;
  const before = last.price / last.qty;
  if (!(price > 0) || !(qty > 0) || last.unit !== unit) {
    return { text: `La última vez: ${fmtMoney(before)} por ${unitName(last.unit)} (${timeAgo(last.at)})` };
  }
  const pct = Math.round((price / qty / before - 1) * 100);
  if (Math.abs(pct) < 3) return { text: `Igual que la última vez (${fmtMoney(before)} por ${unitName(unit)})` };
  return {
    text: `${pct > 0 ? 'Subió' : 'Bajó'} ${Math.abs(pct)}% desde la última vez (${fmtMoney(before)} → ${fmtMoney(price / qty)} por ${unitName(unit)})`,
    cls: pct > 0 ? 'up' : 'down',
  };
}

/* ----- "Compré": cantidad, precio y vencimiento de la tanda ----- */
function openBuy(p, { qty, item } = {}) {
  state.buyingProduct = p;
  state.buyingItem = item || null;
  const f = $('#buy-form');
  $('#buy-title').textContent = `Compré: ${p.name}`;
  $('#buy-sub').textContent = [p.brand, packLabel(entryOf(p)), `hay ${fmtNum(p.quantity)} ${p.unit}`].filter(Boolean).join(' · ');
  f.elements.quantity.value = qty || step(p.unit);
  f.elements.price.value = '';
  f.elements.expiry.value = '';
  updateBuyHint();
  $('#buy-dialog').showModal();
}

function updateBuyHint() {
  const p = state.buyingProduct;
  const f = $('#buy-form');
  const hint = p && priceHint(keyOf(p), num(f.elements.quantity.value), num(f.elements.price.value), p.unit);
  const el = $('#buy-hint');
  el.hidden = !hint;
  el.className = `hint${hint?.cls ? ' ' + hint.cls : ''}`;
  el.textContent = hint?.text || '';
}

function submitBuy(e) {
  e.preventDefault();
  const p = state.buyingProduct;
  const item = state.buyingItem;
  const f = e.target;
  const q = Math.max(0, round(num(f.elements.quantity.value)));
  if (!p || !(q > 0)) { toast('Poné cuánto compraron.'); return; }
  const before = stockSnapshot(p);
  saveProduct(p.id, lotsPatch(addLot(before.lots, q, f.elements.expiry.value || null)));
  remember(p);
  const pid = recordPurchase(p, q, num(f.elements.price.value));
  if (item) be.remove(state.hid, 'shopping', item.id);
  $('#buy-dialog').close();
  toast(`${p.name}: +${fmtNum(q)} ${p.unit}`, 'Deshacer', () => {
    saveProduct(p.id, before);
    if (pid) be.remove(state.hid, 'purchases', pid);
    if (item) { const { id, ...data } = item; be.set(state.hid, 'shopping', id, data); }
  });
}

/* ----- Resumen de gastos ----- */
const monthTotal = (ym) => priced().filter((x) => monthOf(x.at) === ym).reduce((s, x) => s + Number(x.price), 0);

function spendCard() {
  if (!priced().length) return null;
  const ym = monthOf(Date.now());
  const prev = monthTotal(shiftMonth(ym, -1));
  return h('button', { class: 'spend-card', onclick: () => { state.spendMonth = ym; renderSpend(); $('#spend-dialog').showModal(); } },
    h('div', {},
      h('small', {}, `Gastado en ${monthName(ym).split(' ')[0].toLowerCase()}`),
      h('b', {}, fmtMoney(monthTotal(ym))),
      prev ? h('small', {}, `El mes pasado: ${fmtMoney(prev)}`) : null),
    h('span', { class: 'link' }, 'Ver detalle'));
}

function renderSpend() {
  const ym = state.spendMonth || monthOf(Date.now());
  const list = priced().filter((x) => monthOf(x.at) === ym);
  const total = list.reduce((s, x) => s + Number(x.price), 0);
  const prev = monthTotal(shiftMonth(ym, -1));
  $('#spend-month').textContent = monthName(ym);
  $('#spend-next').disabled = ym >= monthOf(Date.now());

  const bars = (rows) => {
    const max = Math.max(...rows.map(([, v]) => v), 1);
    return rows.map(([label, v, sub]) => h('div', { class: 'bar-row' },
      h('div', { class: 'top' }, h('span', {}, label, sub ? h('span', { class: 'muted' }, ` · ${sub}`) : null), h('b', {}, fmtMoney(v))),
      h('div', { class: 'bar' }, h('i', { style: `width:${Math.max(2, (v / max) * 100)}%` }))));
  };
  const sumBy = (keyFn) => {
    const m = new Map();
    for (const x of list) { const k = keyFn(x); m.set(k, (m.get(k) || 0) + Number(x.price)); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };

  // Cambios de precio: cada producto comprado este mes contra su compra anterior.
  const changes = [];
  const seen = new Set();
  for (const x of [...list].reverse()) {
    if (seen.has(x.key)) continue;
    seen.add(x.key);
    const prevBuy = lastPriced(x.key, x.at);
    if (!prevBuy || prevBuy.unit !== x.unit) continue;
    const pct = Math.round(((x.price / x.qty) / (prevBuy.price / prevBuy.qty) - 1) * 100);
    if (Math.abs(pct) >= 5) changes.push([x, prevBuy, pct]);
  }
  changes.sort((a, b) => b[2] - a[2]);

  const body = [
    h('div', { class: 'spend-total' },
      h('b', {}, fmtMoney(total)),
      h('small', {}, list.length
        ? `${list.length} compra${list.length > 1 ? 's' : ''} con precio${prev ? ` · mes anterior ${fmtMoney(prev)}` : ''}`
        : 'Sin compras con precio este mes')),
  ];
  if (list.length) {
    // La categoría actual del producto (si se recategorizó, las compras viejas la siguen).
    body.push(group('Por categoría', bars(sumBy((x) => state.household?.catalog?.[x.key]?.category || x.category || 'Otros'))));
    const byProduct = sumBy((x) => x.key).slice(0, 8).map(([k, v]) => {
      const x = list.find((y) => y.key === k);
      return [x.name, v, x.brand];
    });
    body.push(group('Lo que más gastaron', bars(byProduct)));
    if (changes.length) {
      body.push(group('Cambios de precio', changes.map(([x, p, pct]) => h('div', { class: 'row' },
        h('div', { class: 'row-main' },
          h('div', { class: 'row-title' }, x.name, x.brand ? h('span', { class: 'muted' }, ` · ${x.brand}`) : null),
          h('div', { class: 'row-sub' }, `${fmtMoney(p.price / p.qty)} → ${fmtMoney(x.price / x.qty)} por ${unitName(x.unit)}`)),
        h('span', { class: `tag ${pct > 0 ? 'warn' : 'neutral'}` }, `${pct > 0 ? '+' : ''}${pct}%`)))));
    }
    body.push(group('Compras del mes', [...list].reverse().map((x) => h('div', { class: 'row' },
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title' }, x.name, x.brand ? h('span', { class: 'muted' }, ` · ${x.brand}`) : null),
        h('div', { class: 'row-sub' }, `${new Date(x.at).toLocaleDateString('es-AR')} · ${fmtNum(x.qty)} ${x.unit}${x.by ? ` · ${x.by}` : ''}`)),
      h('b', {}, fmtMoney(x.price)))), String(list.length)));
  }
  $('#spend-body').replaceChildren(...body);
}

function shareList() {
  const groups = shoppingGroups();
  if (!groups.length) return toast('La lista está vacía.');
  const line = ({ s, name, quantity, unit }) => {
    const d = shopInfo(s).detail.replace(' · ', ', ');
    return `• ${name}${d ? ` (${d})` : ''}${quantity > 1 || unit !== 'u' ? `: ${fmtNum(quantity)} ${unit}` : ''}`;
  };
  const text = `Lista de compras\n${groups.map(([t, l]) => `${groups.length > 1 ? `\n*${t}*\n` : ''}${l.map(line).join('\n')}`).join('\n')}`;
  if (navigator.share) navigator.share({ title: 'Lista de compras', text }).catch(() => {});
  else copyText(text, 'Lista copiada: pegala en WhatsApp.');
}

function copyText(text, okMsg) {
  navigator.clipboard?.writeText(text).then(() => toast(okMsg), () => toast('No se pudo copiar.'))
    ?? toast('No se pudo copiar.');
}

/* =========================================================================
   Ajustes
   ========================================================================= */
function updateSettings(patch) {
  be.updateHousehold(state.hid, { settings: { ...S(), ...patch } });
}

function renderSettings() {
  const v = $('#view');
  // Si se está escribiendo en un campo, no redibujamos (evita perder lo tipeado).
  if (v.dataset.tab === 'settings' && v.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  v.dataset.tab = 'settings';

  const s = S();
  const hh = state.household || {};
  const code = state.hid ? `${state.hid.slice(0, 4)}-${state.hid.slice(4)}` : '';
  const setting = (title, desc, control) => h('div', { class: 'setting' },
    h('div', { class: 'label' }, h('b', {}, title), desc ? h('small', {}, desc) : null), control);
  const numInput = (value, onSave, min = 0) => h('input', {
    type: 'number', inputmode: 'decimal', min, step: 'any', value,
    onchange: (e) => {
      const n = num(e.target.value);
      if (e.target.value === '' || n < min) { e.target.value = value; return; }
      onSave(n);
      toast('Guardado');
    },
  });
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';

  v.replaceChildren(
    group('Despensa', [
      setting('Nombre', null, h('input', {
        type: 'text', value: hh.name || '',
        onchange: (e) => { const name = e.target.value.trim(); if (name) { be.updateHousehold(state.hid, { name }); toast('Guardado'); } },
      })),
      setting('Código para invitar', 'Compartilo para que la otra persona se sume.',
        h('div', { class: 'inline', style: 'align-items:center' },
          h('span', { class: 'code' }, code),
          h('button', { class: 'icon-btn', 'aria-label': 'Copiar código', onclick: () => copyText(code, 'Código copiado.') }, icon('copy', 18)),
          navigator.share ? h('button', {
            class: 'icon-btn', 'aria-label': 'Compartir código',
            onclick: () => navigator.share({ text: `Sumate a nuestra despensa con el código ${code}: ${location.origin}${location.pathname}` }).catch(() => {}),
          }, icon('share', 18)) : null)),
      setting('Integrantes', Object.values(hh.memberNames || {}).join(', ') || '—', null),
    ]),
    group('Alertas', [
      setting('Stock mínimo por defecto', s.minStockDefault > 0
        ? `Los productos nuevos pasan solos a compras cuando quedan menos de ${fmtNum(s.minStockDefault)}. Cada uno puede tener el suyo.`
        : 'Sin stock: los productos nuevos no pasan solos a compras. Cada uno puede tener su alerta.',
      numInput(s.minStockDefault, (n) => { updateSettings({ minStockDefault: n }); renderSettings(); })),
      setting('Anticipación de vencimientos', 'Días antes de la fecha en que se avisa.',
        numInput(s.expiryWarnDays, (n) => updateSettings({ expiryWarnDays: Math.round(n) }), 1)),
      s.minStockDefault > 0 ? setting('Activar alerta en todos', 'Aplica el mínimo por defecto a los productos que no tienen alerta.',
        h('button', { class: 'btn', onclick: applyDefaultMin }, 'Aplicar')) : null,
      setting('Mínimos según el consumo', 'Para los productos que la app ya conoce: lo que consumen en una semana.',
        h('button', { class: 'btn', onclick: applySuggestedMins }, 'Ajustar')),
      setting('Notificaciones', {
        granted: 'Activadas en este dispositivo. Un aviso por día al abrir la app.',
        denied: 'Bloqueadas. Habilitalas desde la configuración del navegador.',
        unsupported: 'No disponibles. En iPhone, primero instalá la app en la pantalla de inicio.',
      }[perm] || 'Recibí un aviso diario con vencimientos y faltantes.',
      perm === 'default' ? h('button', { class: 'btn', onclick: enableNotifications }, icon('bell', 16), 'Activar') : null),
    ]),
    listEditor('Categorías', 'categories', 'category'),
    listEditor('Ubicaciones', 'locations', 'location'),
    group('Apariencia', [
      setting('Tema', null, h('div', { class: 'segmented' },
        [['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Oscuro']].map(([val, t]) => h('button', {
          class: (localStorage.getItem('theme') || 'auto') === val ? 'active' : '',
          onclick: () => { localStorage.setItem('theme', val); applyTheme(); v.dataset.tab = ''; renderSettings(); },
        }, t)))),
    ]),
    group('Cuenta', [
      setting(state.user.name, state.user.email, h('button', { class: 'btn', onclick: () => be.signOut() }, icon('logout', 16), 'Cerrar sesión')),
      setting('Exportar inventario', 'Planilla para Excel o Google Sheets.', h('button', { class: 'btn', onclick: exportCSV }, icon('download', 16), 'Exportar')),
    ]),
    group('Copia de seguridad', [
      setting('Guardar una copia', 'Un archivo con todo: despensa, productos, secciones, compras, lista y fotos.',
        h('button', { class: 'btn', onclick: (e) => saveBackup(e.currentTarget) }, icon('download', 16), 'Guardar')),
      setting('Restaurar una copia', 'Reemplaza lo que hay por lo del archivo, para los dos.',
        h('label', { class: 'btn' }, 'Elegir archivo', h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: restoreBackup }))),
    ]),
    // Avanzado: lo que cambia de despensa, plegado para no tocarlo sin querer.
    h('details', { class: 'group advanced', open: !!state.advOpen, ontoggle: (e) => { state.advOpen = e.target.open; } },
      h('summary', { class: 'group-title' }, h('span', {}, 'Avanzado')),
      h('div', { class: 'list-card' },
      h('form', { class: 'setting', style: 'flex-wrap:wrap', onsubmit: joinOtherHousehold },
        h('div', { class: 'label' }, h('b', {}, 'Unirme a otra despensa'), h('small', {}, 'Pegá el código que te pasó la otra persona.')),
        h('div', { class: 'inline', style: 'align-items:center;width:100%' },
          h('input', { type: 'text', name: 'code', class: 'code', placeholder: 'ABCD-EFGH', autocapitalize: 'characters', autocomplete: 'off', style: 'flex:1;min-width:0;font-size:15px', required: true }),
          h('button', { class: 'btn', type: 'submit' }, 'Unirme'))),
      setting('Dejar esta despensa', 'Dejás de verla. Podés volver con el código.',
        h('button', { class: 'btn', onclick: leaveHousehold }, 'Dejar')),
      )),
    h('p', { class: 'footnote' }, be.demo ? 'Modo demo: los datos quedan solo en este navegador.' : 'Despensa'),
  );
}

function listEditor(title, key, field) {
  const items = S()[key];
  // En uso: en la despensa o en alguna ficha de Productos (si no, quedarían sin categoría/ubicación).
  const used = (name) => new Set([
    ...state.products.filter((p) => p[field] === name).map((p) => keyOf(p)),
    ...catalog().filter((c) => c[field] === name).map((c) => c.key),
  ]).size;
  return h('section', { class: 'group' },
    h('div', { class: 'group-title' }, h('span', {}, title)),
    h('div', { class: 'list-card' },
      h('div', { class: 'pills' }, items.map((name) => h('span', { class: 'pill' },
        h('button', { class: 'pill-name', 'aria-label': `Cambiar el nombre de ${name}`, onclick: () => renameListItem(key, field, name) }, name),
        h('button', {
          'aria-label': `Quitar ${name}`,
          onclick: () => {
            const n = used(name);
            if (n) return toast(`No se puede quitar: ${n} producto${n > 1 ? 's usan' : ' usa'} “${name}”.`);
            if (items.length <= 1) return toast('Tiene que quedar al menos una.');
            updateSettings({ [key]: items.filter((x) => x !== name) });
          },
        }, icon('x', 14))))),
      h('form', {
        class: 'add-row',
        onsubmit: (e) => {
          e.preventDefault();
          const input = e.target.elements.n;
          const val = input.value.trim();
          if (!val) return;
          if (items.some((x) => norm(x) === norm(val))) return toast('Ya existe.');
          input.value = '';
          input.blur();
          updateSettings({ [key]: [...items, val] });
        },
      },
      h('input', { name: 'n', placeholder: key === 'categories' ? 'Nueva categoría' : 'Nueva ubicación', autocomplete: 'off' }),
      h('button', { class: 'btn', type: 'submit' }, 'Agregar')),
      h('p', { class: 'meta', style: 'margin:0;padding:0 14px 12px' }, 'Tocá una para cambiarle el nombre.')));
}

/** Cambia el nombre de una categoría o ubicación en los ajustes, la despensa, Productos y las compras. */
async function renameListItem(key, field, old) {
  const kind = key === 'categories' ? 'categoría' : 'ubicación';
  const items = S()[key];
  const next = await ask({ title: `Cambiar el nombre de ${old}`, text: `Se cambia en todos los productos con esa ${kind}.`, input: { value: old }, ok: 'Cambiar' });
  if (next == null || !next || next === old) return;
  const other = items.find((x) => x !== old && norm(x) === norm(next));
  if (other && !await ask({ title: `Ya existe “${other}”`, text: `¿Unir “${old}” con “${other}”? Todo lo de “${old}” pasa a “${other}”.`, ok: 'Unir' })) return;
  const to = other || next;
  updateSettings({ [key]: other ? items.filter((x) => x !== old) : items.map((x) => (x === old ? to : x)) });
  // Despensa
  for (const p of state.products) {
    const patch = {};
    if (p[field] === old) patch[field] = to;
    if (field === 'location' && p.open?.loc === old) patch['open.loc'] = to;
    if (field === 'location' && p.open?.from === old) patch['open.from'] = to;
    if (Object.keys(patch).length) be.update(state.hid, 'products', p.id, patch);
  }
  // Productos
  const cat = {};
  for (const c of catalog()) {
    if (c[field] === old) cat[`catalog.${c.key}.${field}`] = to;
    if (field === 'location' && c.openLoc === old) cat[`catalog.${c.key}.openLoc`] = to;
  }
  if (Object.keys(cat).length) be.patchHousehold(state.hid, cat);
  // Gastos por categoría
  if (field === 'category') state.purchases.filter((x) => x.category === old).forEach((x) => be.update(state.hid, 'purchases', x.id, { category: to }));
  if (state.loc === old) state.loc = to;
  toast(other ? `“${old}” unida a “${to}”` : `Ahora se llama “${to}”`);
}

async function applySuggestedMins() {
  const changes = state.products.map((p) => [p, suggestedMin(p)]).filter(([p, sug]) => sug && sug !== Number(p.minStock));
  if (!changes.length) return toast('Todavía no hay consumo suficiente: hace falta usar los productos (botón −) durante una semana.');
  const list = changes.map(([p, sug]) => `${p.name}: ${fmtNum(Number(p.minStock) || 0)} → ${fmtNum(sug)} ${p.unit}`);
  if (!await ask({ title: `¿Ajustar el stock mínimo de ${changes.length} producto${changes.length > 1 ? 's' : ''}?`, list, ok: 'Ajustar' })) return;
  const before = changes.map(([p]) => [p.id, Number(p.minStock) || 0]);
  changes.forEach(([p, sug]) => saveProduct(p.id, { minStock: sug }));
  toast('Mínimos ajustados', 'Deshacer', () => before.forEach(([id, m]) => saveProduct(id, { minStock: m })));
}

async function applyDefaultMin() {
  const min = S().minStockDefault;
  const targets = state.products.filter((p) => !(Number(p.minStock) > 0));
  if (!targets.length) return toast('Todos los productos ya tienen alerta.');
  if (!(min > 0)) return toast('Primero poné un stock mínimo por defecto mayor a 0.');
  if (!await ask({ title: `¿Activar la alerta en ${targets.length} producto${targets.length > 1 ? 's' : ''}?`, text: `Van a pasar a compras cuando queden menos de ${fmtNum(min)}.`, ok: 'Activar' })) return;
  targets.forEach((p) => saveProduct(p.id, { minStock: min }));
  toast('Listo');
}

function applyTheme() {
  const t = localStorage.getItem('theme') || 'auto';
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('meta[name=theme-color]').content = dark ? '#121412' : '#f5f3ef';
}

function exportCSV() {
  const cols = [['section', 'Sección'], ['name', 'Producto'], ['brand', 'Marca'], ['pack', 'Envase'], ['quantity', 'Cantidad'], ['unit', 'Unidad'], ['location', 'Ubicación'],
    ['category', 'Categoría'], ['expiry', 'Vencimiento'], ['minStock', 'Stock mínimo'], ['open', 'Abierto'], ['notes', 'Notas']];
  const cell = (v) => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // evita que Excel lo interprete como fórmula
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [...state.products].sort((a, b) => a.name.localeCompare(b.name, 'es')).map((p) => cols.map(([k]) =>
    cell(k === 'quantity' || k === 'minStock' ? String(p[k] ?? '').replace('.', ',') : k === 'expiry' && p.expiry ? fmtDate(p.expiry)
      : k === 'open' ? (isOpen(p) ? [fmtDate(p.open.at), p.open.loc].filter(Boolean).join(' en ') : '')
      : k === 'section' ? sectionOf(p.name)
      : k === 'pack' ? packLabel(entryOf(p)) : p[k])).join(';'));
  const csv = '﻿' + [cols.map((c) => c[1]).join(';'), ...rows].join('\r\n');
  download(`despensa-${toISO(new Date())}.csv`, csv, 'text/csv;charset=utf-8');
}

/* =========================================================================
   Copia de seguridad: un archivo JSON con todo lo de la despensa (menos integrantes y código).
   ========================================================================= */
const BACKUP_HOUSEHOLD = ['name', 'settings', 'catalog', 'sections', 'art'];
const BACKUP_LISTS = ['products', 'shopping', 'purchases'];

function download(name, text, type) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/** Arma y baja la copia. Devuelve cuántas fotos grandes no se pudieron leer. */
async function saveBackup(btn) {
  if (!state.loaded || !state.household) { toast('Esperá a que termine de cargar.'); return null; }
  if (btn) btn.disabled = true;
  try {
    const byId = (list) => Object.fromEntries(list.map(({ id, ...x }) => [id, x]));
    const data = { app: 'despensa', version: 1, at: new Date().toISOString(), household: {}, thumbs: Object.fromEntries(state.thumbs), photos: {} };
    for (const k of BACKUP_HOUSEHOLD) if (state.household[k] !== undefined) data.household[k] = state.household[k];
    for (const k of BACKUP_LISTS) data[k] = byId(state[k]);
    let missing = 0;
    await Promise.all([...state.thumbs.keys()].map(async (key) => {
      try { const p = await be.get(state.hid, 'photos', key); if (p?.d) data.photos[key] = p.d; } catch { missing++; }
    }));
    download(`despensa-copia-${toISO(new Date())}.json`, JSON.stringify(data), 'application/json');
    toast(missing ? `Copia guardada, pero sin ${missing} foto${missing > 1 ? 's' : ''} en grande (no hay conexión).` : 'Copia guardada');
    return missing;
  } finally {
    if (btn) btn.disabled = false;
  }
}

/** Revisa el archivo y deja solo lo que la app conoce. null si no es una copia válida. */
function readBackup(text) {
  let d;
  try { d = JSON.parse(text); } catch { return null; }
  const obj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  if (d?.app !== 'despensa' || d.version !== 1 || !obj(d.household) || !BACKUP_LISTS.every((k) => obj(d[k]))) return null;
  const okId = (id) => /^[\w-]{1,400}$/.test(id) && !/^__.*__$/.test(id);
  const pick = (map, ok) => Object.fromEntries(Object.entries(obj(map) ? map : {}).filter(([id, x]) => okId(id) && ok(x)));
  const image = (max) => (x) => typeof x === 'string' && x.startsWith('data:image/') && x.length < max;
  const named = (x) => obj(x) && typeof x.name === 'string' && !!x.name.trim();
  const hh = d.household;
  const settings = { ...DEFAULT_SETTINGS, ...(obj(hh.settings) ? hh.settings : {}), minDefaultV2: true };
  for (const k of ['categories', 'locations']) if (!Array.isArray(settings[k]) || !settings[k].length || !settings[k].every((x) => typeof x === 'string')) settings[k] = DEFAULT_SETTINGS[k];
  return {
    at: d.at,
    household: {
      name: typeof hh.name === 'string' && hh.name ? hh.name : 'Nuestra despensa', settings,
      catalog: pick(hh.catalog, named), sections: pick(hh.sections, (x) => typeof x === 'string'), art: pick(hh.art, (x) => typeof x === 'string'),
    },
    products: pick(d.products, (x) => named(x) && Number.isFinite(Number(x.quantity))),
    shopping: pick(d.shopping, named), purchases: pick(d.purchases, named),
    thumbs: pick(d.thumbs, image(60000)), photos: pick(d.photos, image(700000)),
  };
}

async function restoreBackup(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  if (!state.loaded || !state.household) return toast('Esperá a que termine de cargar.');
  if (!be.demo && !navigator.onLine) return toast('Para restaurar hace falta conexión.');
  const data = readBackup(await file.text());
  if (!data) return toast('Ese archivo no es una copia de Despensa.');
  const count = (x) => Object.keys(x).length;
  const when = data.at && !Number.isNaN(Date.parse(data.at)) ? new Date(data.at).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' }) : 'sin fecha';
  if (!await ask({
    title: '¿Restaurar esta copia?', ok: 'Restaurar', danger: true,
    text: `Copia del ${when}. Todo lo de ahora se reemplaza, también para los demás. Antes se baja una copia de lo que hay hoy, por si querés volver.`,
    list: [
      `En la despensa: ${count(data.products)} (ahora ${state.products.length})`, `Productos, marcas y envases: ${count(data.household.catalog)} (ahora ${catalog().length})`,
      `Compras registradas: ${count(data.purchases)} (ahora ${state.purchases.length})`, `Lista de compras: ${count(data.shopping)} (ahora ${state.shopping.length})`,
      `Fotos: ${count(data.thumbs)} (ahora ${state.thumbs.size})`,
    ],
  })) return;
  const missing = await saveBackup();
  if (missing && !await ask({ title: 'La copia de ahora quedó incompleta', text: `No se pudieron leer ${missing} fotos en grande. ¿Restaurar igual?`, ok: 'Restaurar igual', danger: true })) return;

  be.updateHousehold(state.hid, data.household);
  for (const k of BACKUP_LISTS) {
    const old = state[k].map((x) => x.id);
    for (const id of old) if (!(id in data[k])) be.remove(state.hid, k, id);
    for (const [id, x] of Object.entries(data[k])) be.set(state.hid, k, id, x);
  }
  for (const key of [...state.thumbs.keys()]) if (!(key in data.thumbs)) removePhoto(key);
  const at = Date.now();
  for (const [key, t] of Object.entries(data.thumbs)) be.set(state.hid, 'thumbs', key, { t, at });
  for (const [key, d] of Object.entries(data.photos)) be.set(state.hid, 'photos', key, { d, at });
  toast('Copia restaurada');
}

/* =========================================================================
   Editor de producto
   ========================================================================= */
function fillSelect(sel, list, current) {
  const opts = current && !list.includes(current) ? [...list, current] : list;
  sel.replaceChildren(...opts.map((v) => h('option', { value: v }, v)));
}

function syncAlertRow() {
  const f = $('#edit-form');
  $('#min-row').hidden = !f.elements.alertOn.checked;
  $('#min-unit').textContent = f.elements.unit.value;
}

/**
 * Abre la despensa de un producto. p = ítem de la despensa (editar) o null (agregar).
 * Al agregar, prefill trae el producto (de Productos); sin producto se muestra el buscador.
 * opts.newLot: suma una tanda vacía de esa cantidad (al elegir algo que ya tienen).
 * opts.fresh: el producto recién se creó (puede no estar todavía en la lista).
 * El precio se pide al cargar algo nuevo o al sumar una tanda.
 */
function openEditor(p, prefill = {}, note = '', opts = {}) {
  if (!p) {
    const key = prefill.ckey || (prefill.name ? catKey(prefill.name, prefill.brand) : null);
    const inv = key && stockOf(key);
    if (inv) return addMore(inv);
    const known = key && state.household?.catalog?.[key];
    if (!prefill.name || (!known && !opts.fresh)) return openPicker(prefill.name || '', note);
    if (known) prefill = { ...fromCatalog({ key, ...known }), ...prefill };
  }
  state.editing = p;
  const f = $('#edit-form');
  const s = S();
  const v = {
    name: '', brand: '', quantity: 1, unit: 'u', location: s.locations[0],
    category: s.categories.includes('Otros') ? 'Otros' : s.categories[0],
    minStock: s.minStockDefault, expiry: '', barcode: '', notes: '', ckey: '',
    ...(p || {}), ...prefill,
  };
  fillSelect(f.elements.location, s.locations, v.location);
  for (const k of ['name', 'brand', 'quantity', 'unit', 'location', 'category', 'expiry', 'barcode', 'notes', 'ckey']) f.elements[k].value = v[k] ?? '';
  const alertOn = Number(v.minStock) > 0;
  f.elements.alertOn.checked = alertOn;
  f.elements.minStock.value = alertOn ? v.minStock : (s.minStockDefault || 1);
  syncAlertRow();
  setPickMode(false);

  // Tandas: con más de una (o al sumar una nueva) se muestran una por una.
  const lots = p ? lotsOf(p) : [];
  if (opts.newLot) setLotMode([...lots, { q: opts.newLot, e: '' }]);
  else setLotMode(lots.length > 1 ? lots : null);

  state.buying = !p || !!opts.newLot || !!opts.buying;
  $('#price-field').hidden = !state.buying;
  f.elements.price.value = '';
  updatePriceHint();
  renderMinHint();
  renderProdCard();

  renderOpenBox();
  $('#edit-title').textContent = p ? 'En la despensa' : 'Agregar a la despensa';
  $('#delete-btn').hidden = !p;
  $('#to-list-btn').hidden = !p;
  $('#edit-note').hidden = !note;
  $('#edit-note').textContent = note;
  const last = p && lastPriced(keyOf(p));
  const r = p && rateOf(p);
  $('#edit-meta').textContent = [
    r ? `Consumen ${fmtPer(r, p.unit)}` : null,
    last ? `Último precio: ${fmtMoney(last.price / last.qty)} por ${unitName(last.unit)} (${timeAgo(last.at)})` : null,
    p?.updatedBy ? `Última modificación: ${p.updatedBy}, ${timeAgo(p.updatedAt)}` : null,
  ].filter(Boolean).join(' · ');
  if (!$('#edit-dialog').open) $('#edit-dialog').showModal();
  f.scrollTop = 0;
  if (opts.newLot) $$('#lots-rows input[type=date]').pop()?.focus();
}

/** Ya lo tienen: abre ese producto para sumar (una tanda nueva si tiene vencimiento). */
function addMore(inv) {
  if (inv.expiry) {
    openEditor(inv, {}, 'Ya lo tenés: agregué una tanda nueva. Poné su vencimiento y guardá.', { newLot: step(inv.unit) });
  } else {
    openEditor(inv, { quantity: round(Number(inv.quantity) + step(inv.unit)) },
      'Ya lo tenés: sumé uno a la cantidad. Revisá y guardá.', { buying: true });
  }
}

/** Arriba del formulario: el producto (foto, marca, envase) con acceso a su ficha. */
function renderProdCard() {
  const f = $('#edit-form');
  const p = { name: f.elements.name.value, brand: f.elements.brand.value, ckey: f.elements.ckey.value };
  const c = entryOf(p);
  const unit = f.elements.unit.value;
  $('#qty-label').textContent = `Cantidad (${unitPlural(unit)})`;
  $('#prod-card').replaceChildren(
    thumbEl(p, { onEmpty: () => editProductFromStock() }),
    h('div', { class: 'info' },
      h('b', {}, p.name),
      h('small', {}, [p.brand, packLabel(c), f.elements.category.value].filter(Boolean).join(' · '))),
    h('div', { class: 'stack-tight', style: 'justify-items:end' },
      h('button', { type: 'button', class: 'link', onclick: editProductFromStock }, 'Editar producto'),
      state.editing ? null : h('button', { type: 'button', class: 'link small', onclick: () => openPicker('') }, 'Cambiar')));
}

/** Abre la ficha del producto encima del formulario de la despensa. */
/** La ficha (marca y presentación) que se está cargando en el formulario de la despensa. */
const editKey = () => { const f = $('#edit-form').elements; return f.ckey.value || catKey(f.name.value, f.brand.value); };

function editProductFromStock() {
  const f = $('#edit-form');
  const key = editKey();
  const c = state.household?.catalog?.[key];
  const base = c ? { key, ...c } : null;
  openProductEditor(base, base ? {} : {
    name: f.elements.name.value, brand: f.elements.brand.value, unit: f.elements.unit.value,
    category: f.elements.category.value, barcode: f.elements.barcode.value, location: f.elements.location.value,
  }, '', { fromStock: true });
}

/* ----- Elegir el producto al agregar ----- */
function setPickMode(on) {
  state.picking = on;
  $('#pick-box').hidden = !on;
  $('#stock-box').hidden = on;
  $('#edit-foot').hidden = on;
}

function openPicker(q = '', note = '') {
  state.editing = null;
  setPickMode(true);
  $('#edit-title').textContent = 'Agregar a la despensa';
  $('#edit-note').hidden = !note;
  $('#edit-note').textContent = note;
  $('#pick-q').value = q;
  renderPicker();
  if (!$('#edit-dialog').open) $('#edit-dialog').showModal();
  $('#pick-q').focus();
}

function renderPicker() {
  const raw = $('#pick-q').value.trim();
  const q = norm(raw);
  const found = catalog()
    .filter((c) => !q || matches(`${c.name} ${c.brand || ''} ${packLabel(c)} ${sectionOf(c.name)}`, q))
    .sort((a, b) => (q ? Number(!norm(a.name).startsWith(q)) - Number(!norm(b.name).startsWith(q)) : 0) || byUsual(a, b))
    .slice(0, 40);
  const exact = found.some((c) => norm(c.name) === q);
  const rows = found.map((c) => {
    const inv = stockOf(c.key);
    const t = thumbOf(c.name, c.brand, c.key);
    return h('button', { type: 'button', class: 'row', onclick: () => pickProduct(c) },
      t ? h('span', { class: 'thumb' }, h('img', { src: t, alt: '' }))
        : h('span', { class: `thumb noimg art tone-${toneOf(c)}` }, artFace(c.name, c.category)),
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title' }, c.name),
        h('div', { class: 'row-sub' }, [c.brand, packLabel(c)].filter(Boolean).join(' · ') || c.category || '')),
      inv ? h('span', { class: 'have' }, isOut(inv) ? 'agotado' : `hay ${fmtNum(inv.quantity)} ${inv.unit}`) : null);
  });
  if (!exact) {
    rows[raw ? 'push' : 'unshift'](h('button', {
      type: 'button', class: 'row create',
      onclick: () => { $('#edit-dialog').close(); openProductEditor(null, { name: raw }, '', { thenStock: true }); },
    }, h('span', { class: 'thumb' }, icon('plus', 18)),
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, raw ? `Crear “${raw}”` : 'Crear un producto nuevo'),
      h('div', { class: 'row-sub' }, 'Con marca, foto y envase'))));
  }
  $('#pick-list').replaceChildren(...rows);
}

function pickProduct(c) {
  const inv = stockOf(c.key);
  if (inv) return addMore(inv);
  openEditor(null, fromCatalog(c), '', { fresh: true });
}

/* ----- Abierto ----- */
function renderOpenBox() {
  const p = state.editing;
  const box = $('#open-box');
  box.hidden = !p || isOut(p) || isBulk(p);
  if (box.hidden) return;
  const open = isOpen(p);
  $('#open-text').textContent = open
    ? [`Abierto el ${fmtDate(p.open.at)} (${openedAgo(p)})`, p.open.loc ? `en ${p.open.loc}` : null].filter(Boolean).join(' · ')
    : 'Sin abrir';
  $('#open-btn').hidden = open;
  $('#open-btn-text').textContent = countable(p.unit) && Number(p.quantity) > 1 ? 'Abrí uno' : 'Lo abrí';
  $('#unopen-btn').hidden = !open;
}

function openOpen(p) {
  state.opening = p;
  const f = $('#open-form');
  const remembered = state.household?.catalog?.[keyOf(p)]?.openLoc;
  const locs = S().locations;
  fillSelect(f.elements.loc, locs, p.location);
  f.elements.loc.value = locs.includes(remembered) ? remembered : p.location;
  f.elements.at.value = toISO(new Date());
  $('#open-title').textContent = `Abrí: ${p.name}`;
  syncOpenHint();
  $('#open-dialog').showModal();
}

function syncOpenHint() {
  const p = state.opening;
  const loc = $('#open-form').elements.loc.value;
  const rest = Number(p.quantity) - 1;
  $('#open-hint').textContent = countable(p.unit) && rest > 0 && loc !== p.location
    ? `Solo el abierto va a ${loc}; ${rest === 1 ? 'el otro sigue' : `los otros ${fmtNum(rest)} siguen`} en ${p.location}.`
    : 'El vencimiento no cambia.';
}

function submitOpen(e) {
  e.preventDefault();
  const p = state.opening;
  const f = e.target;
  const loc = f.elements.loc.value;
  const at = f.elements.at.value || toISO(new Date());
  const before = stockSnapshot(p);
  // Un solo envase (o algo que se mide en kg, l…): se mueve el producto entero.
  const whole = !countable(p.unit) || Number(p.quantity) <= 1;
  const patch = whole
    ? { open: { at, loc: null, from: loc !== p.location ? p.location : null }, location: loc }
    : { open: { at, loc: loc !== p.location ? loc : null, from: null } };
  saveProduct(p.id, patch);
  const key = keyOf(p);
  if (!state.household?.catalog?.[key]) remember(p, false);
  be.patchHousehold(state.hid, { [`catalog.${key}.openLoc`]: loc });
  $('#open-dialog').close();
  // Si vino desde el formulario, se actualiza ahí sin perder lo que estaban editando.
  if (state.editing?.id === p.id && $('#edit-dialog').open) {
    state.editing = { ...p, ...patch };
    if (whole) $('#edit-form').elements.location.value = loc;
    renderOpenBox();
  }
  toast(`${p.name}: abierto${loc !== p.location ? `, en ${loc}` : ''}`, 'Deshacer', () => {
    saveProduct(p.id, before);
    if (state.editing?.id === p.id && $('#edit-dialog').open) $('#edit-dialog').close();
  });
}

function unopenEditing() {
  const p = state.editing;
  saveProduct(p.id, { open: null });
  state.editing = { ...p, open: null };
  renderOpenBox();
}

/* ----- Tandas en el formulario ----- */
function setLotMode(lots) {
  state.lotMode = !!lots;
  $('#lots-box').hidden = !lots;
  $('#qty-field').hidden = !!lots;
  $('#expiry-block').hidden = !!lots;
  if (lots) renderLotRows(lots);
}

function renderLotRows(lots) {
  $('#lots-rows').replaceChildren(...lots.map((l) => h('div', { class: 'lot-row' },
    h('input', { type: 'number', inputmode: 'decimal', min: 0, step: 'any', value: l.q, 'aria-label': 'Cantidad de la tanda', oninput: syncLotsLegend }),
    h('input', { type: 'date', value: l.e || '', 'aria-label': 'Vencimiento de la tanda' }),
    h('button', {
      type: 'button', class: 'icon-btn', 'aria-label': 'Quitar tanda',
      onclick: (e) => { e.currentTarget.parentElement.remove(); syncLotsLegend(); },
    }, icon('x', 16)))));
  syncLotsLegend();
}

function readLots() {
  return $$('#lots-rows .lot-row').map((row) => {
    const [q, d] = row.querySelectorAll('input');
    return { q: Math.max(0, round(num(q.value))), e: d.value || null };
  }).filter((l) => l.q > 0);
}

function syncLotsLegend() {
  const total = readLots().reduce((s, l) => s + l.q, 0);
  $('#lots-legend').textContent = `Tandas · en total ${fmtNum(round(total))} ${$('#edit-form').elements.unit.value}`;
  updatePriceHint();
}

/** Cantidad que se está comprando ahora (para el precio). */
function buyingQty() {
  const f = $('#edit-form');
  const total = state.lotMode ? readLots().reduce((s, l) => s + l.q, 0) : num(f.elements.quantity.value);
  return Math.max(0, round(total - (state.editing ? Number(state.editing.quantity) || 0 : 0)));
}

function updatePriceHint() {
  const f = $('#edit-form');
  const el = $('#price-hint');
  if (!state.buying) { el.hidden = true; return; }
  const name = f.elements.name.value.trim();
  const hint = name ? priceHint(editKey(), buyingQty(), num(f.elements.price.value), f.elements.unit.value) : null;
  el.hidden = !hint;
  el.className = `hint${hint?.cls ? ' ' + hint.cls : ''}`;
  el.textContent = hint?.text || '';
}

/** Stock mínimo sugerido según lo que consumen. */
function renderMinHint() {
  const p = state.editing;
  const box = $('#min-hint');
  const sug = p && suggestedMin(p);
  box.hidden = !sug;
  if (!sug) return;
  const f = $('#edit-form');
  box.replaceChildren(
    h('span', {}, `Consumen ${fmtPer(rateOf(p), p.unit)}. Para que alcance una semana: ${fmtNum(sug)} ${p.unit}.`),
    h('button', {
      type: 'button', class: 'link small', onclick: () => {
        f.elements.alertOn.checked = true;
        f.elements.minStock.value = sug;
        syncAlertRow();
      },
    }, 'Usar'));
}

/* ----- Foto en el formulario ----- */
function renderPhotoEdit() {
  const f = $('#product-form');
  const name = f.elements.name.value.trim();
  const brand = f.elements.brand.value.trim();
  const draft = state.photoDraft;
  const src = draft ? draft.t : draft === null || !state.prodKey ? null : thumbOf(name, brand, state.prodKey);
  const prev = $('#photo-preview');
  prev.hidden = !src;
  if (src) prev.querySelector('img').src = src;
  $('#photo-pick-text').textContent = src ? 'Cambiar foto del envase' : 'Foto del envase';
  $('#photo-remove').hidden = !(draft || (draft === undefined && !!state.prodKey && state.thumbs.has(state.prodKey)));
}

async function pickPhoto(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  $('#photo-pick-text').textContent = 'Procesando…';
  try {
    state.photoDraft = await photoFromFile(file);
  } catch {
    toast('No se pudo leer esa imagen.');
  }
  renderPhotoEdit();
}

/** Aplica la foto elegida (o quitada) al guardar el producto. */
function applyPhotoDraft(key, oldKey) {
  const draft = state.photoDraft;
  if (draft) savePhoto(key, draft);
  else if (draft === null) removePhoto(oldKey || key);
  else if (oldKey && oldKey !== key) movePhoto(oldKey, key);
  state.photoDraft = undefined;
}

async function saveEditor(e) {
  e.preventDefault();
  const f = e.target;
  const val = (k) => f.elements[k].value;
  const name = val('name').trim();
  if (!name) { openPicker(''); return; }
  const qty = Math.max(0, round(num(val('quantity'))));
  const lots = state.lotMode ? readLots() : (qty > 0 ? [{ q: qty, e: val('expiry') || null }] : []);
  const row = {
    name,
    brand: val('brand').trim(),
    ...lotsPatch(lots),
    unit: val('unit'),
    location: val('location'),
    category: val('category'),
    minStock: f.elements.alertOn.checked ? Math.max(0, num(val('minStock'))) : 0,
    barcode: val('barcode').trim() || null,
    notes: val('notes').trim(),
    ckey: val('ckey') || null,
    updatedAt: Date.now(),
    updatedBy: state.user.name,
  };
  const price = num(val('price'));
  const bought = state.buying ? buyingQty() : 0;
  const close = () => $('#edit-dialog').close();

  if (state.editing) {
    // Solo se escribe lo que se tocó: lo demás puede haberlo cambiado la otra persona mientras tanto.
    const was = state.editing;
    const now = state.products.find((p) => p.id === was.id);
    if (!now) { close(); toast(`${name} ya no está en la despensa: lo sacaron mientras lo editabas.`); return; }
    const stockOfItem = (p) => JSON.stringify(lotsPatch(lotsOf(p)));
    const patch = {};
    for (const k of ['unit', 'location', 'category', 'minStock', 'notes']) if ((row[k] ?? '') !== (was[k] ?? '')) patch[k] = row[k];
    let stock = stockOfItem(row) !== stockOfItem(was);
    if (stock && stockOfItem(now) !== stockOfItem(was)) {
      const mine = await ask({
        title: `${now.updatedBy && now.updatedBy !== state.user.name ? now.updatedBy : 'Otra persona'} cambió ${name}`,
        text: `Mientras editabas, la cantidad pasó a ${fmtNum(now.quantity)} ${now.unit}. ¿Qué dejamos?`,
        ok: `La mía (${fmtNum(row.quantity)})`, cancel: `La de ahora (${fmtNum(now.quantity)})`, dismiss: null,
      });
      if (mine == null) return;
      stock = mine;
    }
    if (stock) {
      Object.assign(patch, { lots: row.lots, quantity: row.quantity, expiry: row.expiry });
      // Bajar la cantidad acá es consumir, igual que con el −.
      const used = round(Number(now.quantity) - row.quantity);
      if (used > 0 && !state.buying) {
        patch.useLog = [...(now.useLog || []), [Date.now(), used]].slice(-40);
        const { location, ...closed } = closeOpenPatch(now, row.quantity, true);
        Object.assign(patch, closed, location && !patch.location ? { location } : {});
      } else if (now.open && row.quantity <= 0) patch.open = null;
    }
    if (Object.keys(patch).length) saveProduct(was.id, patch);
    if (Object.keys(patch).length) remember({ ...now, ...patch }, stock && bought > 0);
    if (stock && bought > 0) recordPurchase({ ...now, ...patch }, bought, price);
    close();
    toast(Object.keys(patch).length ? 'Guardado' : 'Sin cambios');
    return;
  }

  // ¿Ya existe? Ofrecer sumar la cantidad en vez de duplicar.
  const dup = state.products.find((p) => (row.barcode && p.barcode === row.barcode) || keyOf(p) === keyOf(row));
  const merge = dup && await ask({
    title: `Ya tenés ${dup.name}${dup.brand ? ` ${dup.brand}` : ''}`,
    text: `¿Sumar ${fmtNum(row.quantity)} ${row.unit} a ese en vez de cargarlo de nuevo?`, ok: 'Sumar', cancel: 'Cargar aparte', dismiss: null,
  });
  if (merge === null) return; // cerraron sin elegir
  if (merge) {
    // Cada fecha queda como una tanda aparte.
    const merged = row.lots.reduce((acc, l) => addLot(acc, l.q, l.e), lotsOf(dup));
    const patch = lotsPatch(merged);
    saveProduct(dup.id, patch);
    remember(dup);
    recordPurchase(dup, row.quantity, price);
    close();
    toast(`${dup.name}: ahora hay ${fmtNum(patch.quantity)} ${dup.unit}`);
    return;
  }

  be.add(state.hid, 'products', { ...row, createdAt: Date.now() });
  remember(row);
  recordPurchase(row, row.quantity, price);
  close();
  toast(`Agregado: ${row.name}`);
}

function deleteEditing() {
  const p = state.editing;
  if (!p) return;
  const { id, ...data } = p;
  $('#edit-dialog').close();
  be.remove(state.hid, 'products', id);
  toast(`Eliminado: ${p.name}`, 'Deshacer', () => be.set(state.hid, 'products', id, data));
}

/** Guarda lo que se estaba editando y lo manda a compras. */
async function addEditingToList() {
  const id = state.editing?.id;
  if (!id) return;
  await saveEditor({ preventDefault() {}, target: $('#edit-form') });
  if ($('#edit-dialog').open) return; // no se guardó (faltó algo o cancelaron)
  const p = state.products.find((x) => x.id === id);
  if (p) addToList(p);
}

/** Manda un producto de la despensa a la lista de compras. */
function addToList(p) {
  if (inList(p)) { toast('Ya está en la lista.'); return false; }
  const id = be.add(state.hid, 'shopping', {
    name: p.name, brand: p.brand || '', key: keyOf(p), quantity: toBuy(p), unit: p.unit, productId: p.id,
    addedBy: state.user.name, createdAt: Date.now(),
  });
  toast(`${p.name}: a compras`, 'Deshacer', () => be.remove(state.hid, 'shopping', id));
  return true;
}

/* =========================================================================
   Ficha del producto (Productos)
   ========================================================================= */
const PACKS = ['Botella', 'Caja', 'Bolsa', 'Lata', 'Frasco', 'Paquete', 'Sachet', 'Pote', 'Bandeja', 'Doypack', 'Rollo', 'Unidad suelta', 'Granel'];
/** Unidades posibles para algo a granel (se compra suelto, por peso o volumen). */
const BULK_UNITS = ['kg', 'g', 'l', 'ml'];

/** c = producto de la lista (con su key) o null para uno nuevo. opts: thenStock, fromStock. */
function openProductEditor(c, prefill = {}, note = '', opts = {}) {
  state.prodKey = c?.key || null;
  state.prodOpts = opts;
  state.photoDraft = undefined;
  const f = $('#product-form');
  const s = S();
  const v = {
    name: '', brand: '', pack: '', size: '', barcode: '', notes: '', unit: 'u', location: s.locations[0],
    category: s.categories.includes('Otros') ? 'Otros' : s.categories[0],
    ...(c || {}), ...prefill,
  };
  fillSelect(f.elements.category, s.categories, v.category);
  fillSelect(f.elements.location, s.locations, v.location);
  fillUnitSelect(f.elements.unit, isBulkPack(v.pack) ? BULK_UNITS : Object.keys(UNITS), v.unit);
  for (const k of ['name', 'brand', 'pack', 'size', 'barcode', 'notes', 'location', 'category']) f.elements[k].value = v[k] ?? '';

  // La sección es del producto (nombre): se completa sola con la que ya tiene o la sugerida.
  f.elements.section.value = sectionFor(v.name, !c);
  f.elements.section.dataset.auto = f.elements.section.value;
  fillSectionList();

  const brands = [...new Set([...state.products, ...catalog()].map((x) => x.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  $('#brand-list').replaceChildren(...brands.map((b) => h('option', { value: b })));
  const packs = [...new Set([...PACKS, ...catalog().map((x) => x.pack).filter(Boolean)])];
  $('#pack-list').replaceChildren(...packs.map((b) => h('option', { value: b })));

  $('#product-title').textContent = c ? 'Producto' : 'Nuevo producto';
  $('#product-note').hidden = !note;
  $('#product-note').textContent = note;
  $('#product-delete').hidden = !c;
  $('#product-variant').hidden = !c;
  const inv = c && stockOf(c.key);
  const stockBtn = $('#product-stock');
  stockBtn.hidden = !c || opts.fromStock;
  stockBtn.replaceChildren(icon('box', 18), inv && !isOut(inv) ? 'Ver en despensa' : 'A la despensa');
  $('#product-save').textContent = opts.thenStock ? 'Siguiente' : 'Guardar';
  $('#product-meta').textContent = [
    inv ? (isOut(inv) ? 'En la despensa: agotado' : `En la despensa: ${fmtNum(inv.quantity)} ${inv.unit}`) : c ? 'No está en la despensa' : null,
    c?.uses ? `Comprado ${c.uses} ${c.uses === 1 ? 'vez' : 'veces'}` : null,
  ].filter(Boolean).join(' · ');
  syncProductForm();
  if (!$('#product-dialog').open) $('#product-dialog').showModal();
  f.scrollTop = 0;
  if (!c && !v.name) f.elements.name.focus();
}

function fillUnitSelect(sel, units, value) {
  fillSelect(sel, units);
  sel.value = units.includes(value) ? value : units[0];
  [...sel.options].forEach((o) => { o.textContent = unitName(o.value) === o.value ? o.value : `${unitName(o.value)} (${o.value})`; });
}

/** Granel: sin "Contenido" y solo unidades de peso o volumen. */
function syncBulkFields() {
  const f = $('#product-form');
  const bulk = isBulkPack(f.elements.pack.value);
  $('#size-field').hidden = bulk;
  $('#bulk-hint').hidden = !bulk;
  const units = bulk ? BULK_UNITS : Object.keys(UNITS);
  if (f.elements.unit.options.length !== units.length) fillUnitSelect(f.elements.unit, units, f.elements.unit.value);
}

function syncProductForm() {
  const f = $('#product-form');
  syncBulkFields();
  renderPhotoEdit();
  // Mientras no se la toque, la sección sigue al nombre.
  const sec = f.elements.section;
  if (sec.value === sec.dataset.auto && document.activeElement !== sec) sec.value = sec.dataset.auto = sectionFor(f.elements.name.value, !state.prodKey);
  const v = (k) => f.elements[k].value.trim();
  const pres = { pack: v('pack'), size: isBulkPack(v('pack')) ? '' : v('size') };
  const clash = v('name') && sameVariant(v('name'), v('brand'), pres, state.prodKey, true);
  // Aviso suave: esa marca ya tiene una ficha sin envase (quizás es la misma).
  const loose = !clash && v('name') && presOf(pres) && sameVariant(v('name'), v('brand'), pres, state.prodKey);
  const hint = $('#brand-hint');
  hint.hidden = !clash && !loose;
  hint.className = 'hint up';
  hint.textContent = clash ? clashText(clash)
    : loose ? `${loose.brand || 'Sin marca'} ya tiene una ficha sin envase. Si es la misma presentación, mejor completala ahí; si es otra, guardá esta.` : '';
}

/** Ya existe esa marca en esa presentación. */
const clashText = (c) => packLabel(c)
  ? `Ya está ${c.brand || 'sin marca'} en ${packLabel(c)}. Si es otra presentación, cambiá el envase o el contenido.`
  : `Ya está ${c.brand || 'sin marca'} sin envase. Si es otra presentación, completá el envase o el contenido.`;

async function submitProduct(e) {
  e.preventDefault();
  const f = e.target;
  const val = (k) => f.elements[k].value.trim();
  const name = val('name');
  if (!name) { f.elements.name.focus(); toast('Escribí el nombre del producto.'); return; }
  const bulk = isBulkPack(val('pack'));
  const data = {
    name, brand: val('brand'), pack: bulk ? 'Granel' : val('pack'), size: bulk ? '' : val('size'),
    category: f.elements.category.value, unit: f.elements.unit.value, location: f.elements.location.value,
    barcode: val('barcode') || null, notes: val('notes'),
  };
  const oldKey = state.prodKey;
  const cat = state.household?.catalog || {};
  const clash = sameVariant(name, data.brand, data, oldKey, true);
  if (clash) { toast(clashText(clash)); return; }

  // Cambió en qué se cuenta: lo que hay se convierte (kg ↔ g, l ↔ ml) o se pregunta cuánto es.
  const inv = oldKey ? stockOf(oldKey) : null;
  let conv = null;
  if (inv && inv.unit !== data.unit) {
    let factor = unitFactor(inv.unit, data.unit);
    if (factor == null && isOut(inv)) conv = { unit: data.unit, minStock: 0, useLog: [] };
    else if (factor == null) {
      const have = Number(inv.quantity);
      const each = countable(inv.unit) ? sizeIn(data.size, data.unit) : sizeIn(data.size, inv.unit);
      const guess = !each ? '' : countable(inv.unit) ? round(have * each) : countable(data.unit) ? Math.max(1, Math.round(have / each)) : '';
      const ans = await ask({
        title: `¿Cuánto hay en ${unitPlural(data.unit)}?`,
        text: `${name} se contaba en ${unitPlural(inv.unit)} (hay ${fmtNum(have)}). Poné cuánto es en ${unitPlural(data.unit)}.`,
        input: { value: guess === '' ? '' : String(guess).replace('.', ','), placeholder: 'Cantidad' }, ok: 'Guardar',
      });
      if (ans == null) return;
      if (!(num(ans) > 0)) { toast('Poné una cantidad mayor a 0.'); return; }
      factor = num(ans) / have;
    }
    if (!conv) conv = convertPatch(inv, data.unit, factor);
    if (conv.minStock !== undefined) data.minStock = conv.minStock;
  }

  let key;
  if (!oldKey) {
    key = variantKey(name, data.brand, data);
    const now = Date.now();
    be.patchHousehold(state.hid, { [`catalog.${key}`]: { ...data, minStock: S().minStockDefault, uses: 0, since: now, lastUsed: now } });
  } else {
    // Arrastra lo que está en la despensa, el historial de compras y la lista.
    key = rekeyProduct(oldKey, data, { photo: false, strict: true }) || oldKey;
    if (conv) {
      saveProduct(inv.id, conv);
      state.shopping.filter((x) => x.productId === inv.id).forEach((x) => be.update(state.hid, 'shopping', x.id, { unit: data.unit, quantity: toBuy({ ...inv, ...conv }) }));
    }
  }
  applyPhotoDraft(key, oldKey);
  const section = sectionName(val('section'));
  if (section !== sectionOf(name) || !oldKey) setSections({ [name]: section });
  // La categoría es del producto: la toman todas sus marcas y presentaciones.
  const recat = setFamilyCategory(siblingsOf(name).filter((c) => c.key !== oldKey && c.key !== key), data.category);
  const ckey = ckeyFor(key, data.name, data.brand) || '';
  const fields = { name: data.name, brand: data.brand, category: data.category, unit: data.unit, barcode: data.barcode, notes: data.notes };

  const opts = state.prodOpts || {};
  $('#product-dialog').close();
  // Si se abrió desde la despensa, se actualiza ese formulario sin perder lo que estaban cargando.
  const ef = $('#edit-form');
  if ($('#edit-dialog').open && !state.picking && (!oldKey || editKey() === oldKey)) {
    for (const k of ['name', 'brand', 'category', 'unit', 'barcode', 'notes']) ef.elements[k].value = fields[k] ?? '';
    ef.elements.ckey.value = ckey;
    if (state.editing) state.editing = { ...state.editing, ...fields, ckey: ckey || null, ...conv };
    if (conv && state.editing) {
      // La cantidad del formulario pasa a la unidad nueva.
      const lots = lotsOf(state.editing);
      ef.elements.quantity.value = state.editing.quantity;
      ef.elements.expiry.value = state.editing.expiry || '';
      ef.elements.alertOn.checked = Number(state.editing.minStock) > 0;
      if (state.editing.minStock) ef.elements.minStock.value = state.editing.minStock;
      setLotMode(lots.length > 1 ? lots : null);
      state.buying = false;
      $('#price-field').hidden = true;
      updatePriceHint();
    }
    syncAlertRow();
    if (state.lotMode) syncLotsLegend();
    renderProdCard();
  }
  if (opts.thenStock) {
    openEditor(null, { ...data, ckey, minStock: Number(cat[oldKey]?.minStock ?? S().minStockDefault) }, '', { fresh: true });
  } else {
    toast(conv && conv.quantity ? `Guardado: ahora hay ${fmtNum(conv.quantity)} ${data.unit}` : `${oldKey ? 'Producto guardado' : `Producto creado: ${name}`}${recat ? ` · categoría ${data.category} en todas sus marcas` : ''}`);
  }
}

async function deleteProduct() {
  const key = state.prodKey;
  const c = state.household?.catalog?.[key];
  if (!c) return;
  const inv = stockOf(key);
  const label = `${c.name}${c.brand ? ` ${c.brand}` : ''}`;
  if (!await ask({
    title: `¿Eliminar ${label}?`,
    text: inv ? `Está en la despensa (${fmtNum(inv.quantity)} ${inv.unit}). Se borra de Productos y de la despensa.` : 'Se borra de tus productos.',
    ok: 'Eliminar', danger: true,
  })) return;
  forget({ key });
  if (inv) be.remove(state.hid, 'products', inv.id);
  $('#product-dialog').close();
  if ($('#edit-dialog').open && inv && state.editing?.id === inv.id) $('#edit-dialog').close();
  toast(`Eliminado: ${c.name}`, 'Deshacer', () => {
    be.patchHousehold(state.hid, { [`catalog.${key}`]: c });
    if (inv) { const { id, ...data } = inv; be.set(state.hid, 'products', id, data); }
  });
}

/** Otra marca o presentación del mismo producto: se copia la ficha y se cambia la marca o el envase. */
function productVariant() {
  const f = $('#product-form');
  const base = {};
  for (const k of ['name', 'brand', 'pack', 'size', 'category', 'unit', 'location']) base[k] = f.elements[k].value;
  openProductEditor(null, base, `Otra marca o presentación de ${base.name}: cambiá la marca, el envase o el contenido.`);
  f.elements.brand.select();
}

function productToStock() {
  const key = state.prodKey;
  const c = state.household?.catalog?.[key];
  if (!c) return;
  $('#product-dialog').close();
  pickProduct({ key, ...c });
}

/* =========================================================================
   Notificaciones
   ========================================================================= */
async function enableNotifications() {
  if (!('Notification' in window)) return toast('Este navegador no permite avisos.');
  const perm = await Notification.requestPermission();
  toast(perm === 'granted' ? 'Avisos activados' : 'Avisos no permitidos');
  if (perm === 'granted') { localStorage.removeItem('lastNotify'); maybeNotify(); }
  if (state.tab === 'settings') { $('#view').dataset.tab = ''; renderSettings(); }
}

/** Como máximo un aviso por día, al abrir la app, con vencimientos y faltantes. */
async function maybeNotify() {
  if (!('Notification' in window) || Notification.permission !== 'granted' || !state.household) return;
  const today = new Date().toDateString();
  if (localStorage.getItem('lastNotify') === today) return;
  const expired = state.products.filter(isExpired).length;
  const soon = state.products.filter(isSoon).length;
  const low = state.products.filter((p) => isLow(p) || runsOutSoon(p)).length;
  if (!expired && !soon && !low) return;
  const body = [expired && `${expired} vencido${expired > 1 ? 's' : ''}`, soon && `${soon} por vencer`, low && `${low} para reponer`].filter(Boolean).join(' · ');
  localStorage.setItem('lastNotify', today);
  const reg = await navigator.serviceWorker?.getRegistration();
  const opts = { body, icon: 'icons/icon-192.png', tag: 'despensa-diario' };
  if (reg) reg.showNotification('Despensa', opts);
  else new Notification('Despensa', opts);
}
