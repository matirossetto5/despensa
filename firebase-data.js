// Capa de datos con Firebase (Auth + Firestore). La app solo usa lo que exporta createBackend().
// Firestore guarda una copia local: la app funciona sin conexión y sincroniza al volver la señal.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  updateProfile, sendPasswordResetEmail, signOut,
} from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js';
import {
  initializeFirestore, getFirestore, persistentLocalCache, persistentMultipleTabManager,
  doc, collection, getDoc, setDoc, updateDoc, deleteDoc, onSnapshot, arrayUnion, arrayRemove, increment, deleteField,
} from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js';
import { DEFAULT_SETTINGS } from './config.js';

/** Código de invitación: 8 caracteres sin letras/números confundibles (0/O, 1/I). */
export function genCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return [...crypto.getRandomValues(new Uint8Array(8))].map((b) => abc[b % abc.length]).join('');
}

export function createBackend(config, onError) {
  const app = initializeApp(config);
  const auth = getAuth(app);
  let db;
  try {
    db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  } catch {
    db = getFirestore(app); // navegador sin IndexedDB: funciona, pero sin modo offline
  }

  // Las escrituras no se esperan: con la caché local se aplican al instante y se suben cuando hay red.
  const fire = (p) => { p.catch(onError); };
  const col = (hid, name) => collection(db, 'households', hid, name);
  const toUser = (u) => u && { uid: u.uid, email: u.email, name: u.displayName || u.email.split('@')[0] };

  return {
    onUser: (cb) => onAuthStateChanged(auth, (u) => cb(toUser(u))),
    currentUser: () => toUser(auth.currentUser),
    signIn: (email, pass) => signInWithEmailAndPassword(auth, email, pass),
    async signUp(name, email, pass) {
      const { user } = await createUserWithEmailAndPassword(auth, email, pass);
      await updateProfile(user, { displayName: name });
      return toUser(user);
    },
    resetPassword: (email) => sendPasswordResetEmail(auth, email),
    signOut: () => signOut(auth),

    async getUserDoc(uid) {
      const s = await getDoc(doc(db, 'users', uid));
      return s.exists() ? s.data() : null;
    },
    async createHousehold(user, name) {
      const hid = genCode();
      await setDoc(doc(db, 'households', hid), {
        name, members: [user.uid], memberNames: { [user.uid]: user.name },
        settings: DEFAULT_SETTINGS, createdAt: Date.now(),
      });
      await setDoc(doc(db, 'users', user.uid), { name: user.name, email: user.email, householdId: hid }, { merge: true });
      return hid;
    },
    async joinHousehold(user, code) {
      const ref = doc(db, 'households', code);
      const snap = await getDoc(ref);
      if (!snap.exists()) throw Object.assign(new Error('Código inexistente'), { code: 'not-found' });
      await updateDoc(ref, { members: arrayUnion(user.uid), [`memberNames.${user.uid}`]: user.name });
      await setDoc(doc(db, 'users', user.uid), { name: user.name, email: user.email, householdId: code }, { merge: true });
      return code;
    },
    /** Saca al usuario de la lista de integrantes (sin tocar a qué despensa apunta su perfil). */
    removeMember: (user, hid) =>
      updateDoc(doc(db, 'households', hid), { members: arrayRemove(user.uid), [`memberNames.${user.uid}`]: deleteField() }),
    async leaveHousehold(user, hid) {
      await this.removeMember(user, hid);
      await setDoc(doc(db, 'users', user.uid), { householdId: null }, { merge: true });
    },

    watchHousehold: (hid, cb, onErr) =>
      onSnapshot(doc(db, 'households', hid), (s) => cb(s.exists() ? { id: s.id, ...s.data() } : null), onErr),
    updateHousehold: (hid, patch) => fire(updateDoc(doc(db, 'households', hid), patch)),
    /** Cambios por ruta ("catalog.id.campo"). Valores especiales: { __inc: n } suma, { __del: true } borra. */
    patchHousehold(hid, patch) {
      const data = {};
      for (const [path, v] of Object.entries(patch)) {
        data[path] = v && typeof v === 'object' && '__inc' in v ? increment(v.__inc)
          : v && typeof v === 'object' && v.__del ? deleteField()
          : v;
      }
      fire(updateDoc(doc(db, 'households', hid), data));
    },

    watch: (hid, name, cb, onErr) =>
      onSnapshot(col(hid, name), (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), onErr),
    add(hid, name, data) {
      const ref = doc(col(hid, name));
      fire(setDoc(ref, data));
      return ref.id;
    },
    /** Lee un documento puntual (o null si no existe). */
    async get(hid, name, id) {
      const snap = await getDoc(doc(col(hid, name), id));
      return snap.exists() ? snap.data() : null;
    },
    set: (hid, name, id, data) => fire(setDoc(doc(col(hid, name), id), data)),
    update: (hid, name, id, patch) => fire(updateDoc(doc(col(hid, name), id), patch)),
    remove: (hid, name, id) => fire(deleteDoc(doc(col(hid, name), id))),
  };
}
