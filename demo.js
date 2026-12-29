// Modo demo: imita la capa de Firebase guardando todo en localStorage de este navegador.
// Se abre con ?demo (ej: http://localhost:8080/?demo). Sirve para probar la app sin configurar nada.
import { DEFAULT_SETTINGS } from './config.js';

const KEY = 'despensa-demo-v7';
const norm = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const iso = (d) => { const t = new Date(); t.setDate(t.getDate() + d); return t.toISOString().slice(0, 10); };
const ago = (h) => Date.now() - h * 3600e3;

function seed() {
  const products = {};
  [
    ['Leche larga vida', 'La Serenísima', 'Lácteos', 'Despensa', 1, 'u', 2, iso(3), 'Vos', 2],
    ['Yerba mate', 'Playadito', 'Almacén', 'Despensa', 1, 'kg', 1, null, 'Ana', 30],
    ['Aceite de girasol', 'Natura', 'Almacén', 'Despensa', 1, 'l', 1, iso(150), 'Vos', 100],
    ['Fideos tirabuzón', 'Matarazzo', 'Almacén', 'Alacena', 4, 'u', 2, iso(200), 'Vos', 50],
    ['Atún al natural', 'La Campagnola', 'Conservas', 'Alacena', 3, 'u', 2, iso(400), 'Ana', 70],
    ['Galletitas de agua', 'Criollitas', 'Snacks y dulces', 'Alacena', 1, 'u', 0, iso(-1), 'Ana', 5],
    ['Arvejas congeladas', 'McCain', 'Congelados', 'Freezer', 0.5, 'kg', 0.5, iso(60), 'Vos', 90],
    ['Detergente', 'Magistral', 'Limpieza', 'Lavadero', 0, 'u', 1, null, 'Ana', 12],
    ['Jabón en polvo', 'Ala', 'Limpieza', 'Lavadero', 1, 'kg', 1, null, 'Vos', 40],
    ['Papel higiénico', 'Higienol', 'Higiene', 'Baño', 8, 'u', 4, null, 'Ana', 20],
    ['Fideos dedalitos', 'Arcor', 'Almacén', 'Alacena', 1, 'u', 0, null, 'Vos', 55],
    ['Fideos ramen', '', 'Almacén', 'Alacena', 200, 'g', 0, null, 'Ana', 56],
    ['Aderezos', 'Mostaza Natura', 'Almacén', 'Alacena', 1, 'u', 0, null, 'Ana', 57],
    ['Aderezos', 'Mayonesa Hellmans Liviana', 'Almacén', 'Alacena', 3, 'u', 0, null, 'Ana', 58],
    ['Lentejas', '', 'Almacén', 'Alacena', 1.5, 'kg', 0.5, null, 'Vos', 60],
  ].forEach(([name, brand, category, location, quantity, unit, minStock, expiry, by, h], i) => {
    products['p' + i] = {
      name, brand, category, location, quantity, unit, minStock, expiry,
      barcode: null, notes: '', createdAt: ago(h), updatedAt: ago(h), updatedBy: by,
    };
  });
  // Tandas: dos cajas de leche con fechas distintas.
  products.p0.quantity = 3;
  products.p0.lots = [{ q: 1, e: iso(3) }, { q: 2, e: iso(25) }];
  // Abiertos: una de las leches está en la heladera; el aceite, abierto donde estaba.
  products.p0.open = { at: iso(-2), loc: 'Heladera', from: null };
  products.p2.open = { at: iso(-20), loc: null, from: null };
  // Consumo: la yerba se usa ~1 kg cada 10 días; el papel higiénico, 1 rollo cada 2 días.
  const day = 24;
  products.p1.useLog = [[ago(40 * day), 0.5], [ago(30 * day), 0.5], [ago(20 * day), 0.5], [ago(10 * day), 0.5], [ago(5 * day), 0.5]];
  products.p1.quantity = 1.5;
  products.p9.useLog = Array.from({ length: 10 }, (_, i) => [ago((20 - i * 2) * day), 1]);
  products.p9.quantity = 2;
  products.p9.minStock = 1;

  // Compras con precio de los últimos dos meses.
  const purchases = {};
  const buy = (i, name, brand, category, unit, qty, price, daysAgo, by) => {
    purchases['b' + i] = { name, brand, key: '', category, unit, qty, price, at: ago(daysAgo * day), by };
  };
  [
    ['Leche larga vida', 'La Serenísima', 'Lácteos', 'u', 6, 7200, 45, 'Vos'],
    ['Yerba mate', 'Playadito', 'Almacén', 'kg', 1, 4300, 40, 'Ana'],
    ['Papel higiénico', 'Higienol', 'Higiene', 'u', 12, 6800, 35, 'Ana'],
    ['Aceite de girasol', 'Natura', 'Almacén', 'l', 1.5, 3900, 33, 'Vos'],
    ['Detergente', 'Magistral', 'Limpieza', 'u', 1, 2600, 30, 'Ana'],
    ['Leche larga vida', 'La Serenísima', 'Lácteos', 'u', 6, 8100, 12, 'Ana'],
    ['Yerba mate', 'Playadito', 'Almacén', 'kg', 1, 4700, 9, 'Vos'],
    ['Fideos tirabuzón', 'Matarazzo', 'Almacén', 'u', 4, 5200, 6, 'Vos'],
    ['Atún al natural', 'La Campagnola', 'Conservas', 'u', 3, 6300, 4, 'Ana'],
    ['Papel higiénico', 'Higienol', 'Higiene', 'u', 12, 6500, 2, 'Vos'],
  ].forEach((r, i) => buy(i, ...r));

  // Ficha de algunos productos (envase y contenido).
  const key = (n, b) => 'k_' + `${norm(n)}|${norm(b)}`.replace(/[^a-z0-9|]+/g, '_').replace(/\|/g, '__').slice(0, 120);
  const catalog = {};
  const packs = {
    'Leche larga vida': ['Caja', '1 l'], 'Yerba mate': ['Paquete', '1 kg'], 'Aceite de girasol': ['Botella', '1,5 l'],
    'Fideos tirabuzón': ['Paquete', '500 g'], 'Atún al natural': ['Lata', '170 g'], 'Galletitas de agua': ['Paquete', '3 x 100 g'],
    'Arvejas congeladas': ['Bolsa', '500 g'], 'Detergente': ['Botella', '750 ml'], 'Jabón en polvo': ['Caja', '800 g'],
    'Papel higiénico': ['Paquete', '4 rollos de 30 m'], 'Lentejas': ['Granel', ''],
  };
  for (const p of Object.values(products)) {
    const [pack, size] = packs[p.name] || ['', ''];
    catalog[key(p.name, p.brand)] = {
      name: p.name, brand: p.brand, barcode: null, category: p.category, location: p.location, unit: p.unit,
      minStock: p.minStock, pack, size, notes: '', uses: 2, since: p.createdAt, lastUsed: p.updatedAt,
    };
  }
  catalog[key('Café molido', 'La Virginia')] = {
    name: 'Café molido', brand: 'La Virginia', barcode: null, category: 'Almacén', location: 'Alacena', unit: 'u',
    minStock: 1, pack: 'Paquete', size: '250 g', notes: '', uses: 1, since: ago(400), lastUsed: ago(300),
  };

  return {
    purchases,
    household: {
      id: 'DEMO2026', name: 'Nuestra despensa', members: ['demo', 'ana'],
      memberNames: { demo: 'Vos', ana: 'Ana' }, settings: { ...DEFAULT_SETTINGS }, catalog,
    },
    products,
    shopping: { s1: { name: 'Pan lactal', quantity: 1, unit: 'u', productId: null, addedBy: 'Ana', createdAt: ago(3) } },
  };
}

export function createBackend() {
  let db = JSON.parse(localStorage.getItem(KEY) || 'null') || seed();
  const listeners = new Set();
  const persist = () => {
    localStorage.setItem(KEY, JSON.stringify(db));
    queueMicrotask(() => listeners.forEach((l) => l()));
  };
  const sub = (fn) => { listeners.add(fn); fn(); return () => listeners.delete(fn); };
  const user = { uid: 'demo', email: 'demo@ejemplo.com', name: 'Vos' };

  return {
    demo: true,
    onUser: (cb) => setTimeout(() => cb(user)),
    currentUser: () => user,
    signIn: async () => user,
    signUp: async () => user,
    resetPassword: async () => {},
    signOut: () => { localStorage.removeItem(KEY); location.href = location.pathname + '?demo'; },
    getUserDoc: async () => ({ householdId: db.household.id }),
    createHousehold: async () => db.household.id,
    joinHousehold: async () => db.household.id,
    leaveHousehold: async () => {},
    removeMember: async () => {},

    watchHousehold: (_hid, cb) => sub(() => cb(structuredClone(db.household))),
    updateHousehold: (_hid, patch) => { db.household = { ...db.household, ...patch }; persist(); },
    patchHousehold: (_hid, patch) => {
      for (const [path, v] of Object.entries(patch)) {
        const keys = path.split('.');
        let o = db.household;
        for (const k of keys.slice(0, -1)) o = (o[k] ??= {});
        const last = keys[keys.length - 1];
        if (v && typeof v === 'object' && '__inc' in v) o[last] = (o[last] || 0) + v.__inc;
        else if (v && typeof v === 'object' && v.__del) delete o[last];
        else o[last] = v;
      }
      persist();
    },
    watch: (_hid, name, cb) => sub(() => cb(Object.entries(db[name] || {}).map(([id, v]) => ({ id, ...structuredClone(v) })))),
    add: (_hid, name, data) => { const id = crypto.randomUUID(); (db[name] ??= {})[id] = data; persist(); return id; },
    get: async (_hid, name, id) => structuredClone(db[name]?.[id] ?? null),
    set: (_hid, name, id, data) => { (db[name] ??= {})[id] = data; persist(); },
    update: (_hid, name, id, patch) => { db[name][id] = { ...db[name][id], ...patch }; persist(); },
    remove: (_hid, name, id) => { delete db[name][id]; persist(); },
  };
}
