// Configuración de Firebase: Consola de Firebase > Configuración del proyecto (⚙) >
// "Tus apps" > app web > "Configuración del SDK" > Config. Pegá los valores acá.
// Estas claves son públicas por diseño; la seguridad la dan las reglas de firestore.rules.
export const firebaseConfig = {
  apiKey: 'AIzaSyDOidRPeKx1yXr8SxdKhSXVyyAuvbykzkE',
  authDomain: 'despensa-88af6.firebaseapp.com',
  projectId: 'despensa-88af6',
  storageBucket: 'despensa-88af6.firebasestorage.app',
  messagingSenderId: '216578609982',
  appId: '1:216578609982:web:7f95d4b70bb64e4dae926f',
};

// Valores iniciales de cada despensa. Después se cambian desde Ajustes, dentro de la app.
export const DEFAULT_SETTINGS = {
  minStockDefault: 0,   // stock mínimo de un producto nuevo (0 = sin alerta: no pasa solo a compras)
  expiryWarnDays: 7,    // días de anticipación para avisar vencimientos
  categories: ['Almacén', 'Lácteos', 'Carnes', 'Frutas y verduras', 'Congelados', 'Conservas', 'Bebidas', 'Snacks y dulces', 'Limpieza', 'Higiene', 'Otros'],
  locations: ['Despensa', 'Alacena', 'Heladera', 'Freezer', 'Lavadero', 'Baño'],
};

// Unidades y cuánto suman/restan los botones − / + en cada una.
export const UNITS = { u: 1, pack: 1, kg: 0.5, g: 100, l: 0.5, ml: 250 };
