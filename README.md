# Despensa

Inventario compartido de la despensa para usar en pareja. Es una web app instalable (PWA): se abre en el celular y se agrega a la pantalla de inicio como cualquier app. Los cambios de uno los ve el otro al instante, y funciona aunque no haya señal.

## Qué hace

**Dos secciones: Productos y Despensa**
- **Productos**: la ficha de cada producto, que se carga una sola vez: nombre, **marca**, **foto del envase**, **envase y contenido** (ej: Caja de 1 l), categoría, en qué se cuenta (u, kg, l…), dónde se guarda y notas.
  - Buscador por nombre, marca, envase o notas. Orden por categoría, de la A a la Z, más comprados o recientes. Filtros: todos, en la despensa, sin stock (por producto: si alguna marca tiene stock, el producto está en la despensa, así cada producto cae en uno solo) y **Para ordenar** (sin marca, sin categoría o con "abierto" escrito en la marca).
  - **Producto → marcas → presentaciones.** Un producto (ej: Harina integral) agrupa todas sus marcas y presentaciones (Pureza · Paquete de 1 kg, Morixe · Paquete de 500 g…). Todos los productos se ven igual, aunque tengan una sola marca: arriba el producto y abajo cada marca con su stock (si hay varias, arriba va el total). Con **+ Otra marca** (debajo de sus marcas) o **+ Otra marca o presentación** en la ficha se carga otra: se copian los datos y se cambia la marca, el envase o el contenido. Una misma marca puede tener varias presentaciones, cada una con su stock y su historial de precios.
  - **Secciones**: un nivel arriba del producto. Quedan cuatro: **sección → tipo → marca → envase** (ej: Gaseosas → Tónica → Schweppes → Lata de 354 ml), y cada envase tiene su stock. Se elige o se escribe en la ficha y es de todo el producto, no de cada marca. Con **Secciones** (en Productos) se acomoda todo en una sola pantalla: se tildan varios y se **mueven juntos**, con el lápiz se cambia tipo, marca y envase, y hay sugerencias que se aplican solo si se tocan. Nada cambia hasta guardar; si dos quedan iguales, avisa antes de unirlos. Tocando una sección se **pliega o despliega** (se recuerda en cada dispositivo; plegada, sigue mostrando si hay algo vencido o por reponer). Con el lápiz de la sección se renombra, se une con otra o se saca. Una sección con un solo tipo a la vista se muestra sin encabezado.
  - **Editar un producto entero**: tocando el nombre del producto (o el lápiz) se abre su ventana: se le cambia el **nombre** a todas sus marcas juntas (si queda igual a otro producto, se unen), la **categoría**, la **imagen general**, se abre cada marca para editarla, se suma otra o se **elimina el producto entero** (todas sus marcas y lo que haya en la despensa, con **Deshacer**). Cada marca se edita o elimina desde su ficha; para pasarla a otro producto se le cambia el nombre.
  - **Imágenes**: cada producto tiene una **imagen general** que la app elige sola por el nombre (café → un grano de café, leche → 🥛, harina → 🌾…) o por la categoría; tocándola se elige otra. Cada marca y envase tiene **su propia foto** (la del paquete), que se carga en su ficha; no se usa la foto de otra marca.
  - La **categoría es del producto**: al cambiarla en una ficha, la toman todas sus marcas. Si alguna quedó en otra categoría, aparece un aviso con **Unificar**.
  - Vista **Marcas**: cada marca con sus productos. Tocarla filtra los productos; con el lápiz se le cambia el nombre en todos (si queda igual a otro producto, se unen).
  - Si alguna marca tiene "a granel" escrito, aparece un aviso con **Arreglar**: limpia la marca, pone Envase: Granel y lo pasa a kg si se contaba en unidades (avisa para revisar la cantidad).
  - Si alguna marca tiene "ABIERTO" escrito (de antes de que existiera **Lo abrí**), aparece un aviso con **Arreglar**: limpia la marca, marca como abierto lo que está en la despensa y une los duplicados.
  - **A granel**: en Envase se elige **Granel**. Se cuenta por peso o volumen (kg, g, l, ml), no se pide el contenido, no se marca como abierto y no figura como "sin marca". En la despensa aparece "a granel".
- **Despensa**: lo que hay en casa. Los productos de una misma sección van juntos, y las marcas de un mismo producto también (como en Productos), con el total arriba y el − / + de cada una. Los **agotados** quedan al final de su grupo con un botón **A compras**: no pasan solos a la lista.
- **Despensa** (cargar): Al tocar **Agregar** se elige un producto de la lista (o se crea uno nuevo) y se carga cantidad, ubicación, vencimiento y precio. Desde ahí, **Editar producto** abre la ficha.
- Si cambiás el nombre, la marca o la foto en Productos, se actualiza también lo que está en la despensa y el historial de precios.

**Inventario**
- Cantidad, ubicación, **vencimiento** y tandas de cada producto.
- Botones − / + en cada producto (bajar la cantidad en el formulario también cuenta como consumo). El paso depende de la unidad: 1 u, 0,5 kg, 100 g, etc.
- Resumen arriba con **vencidos**, **por vencer** y **para reponer**. Tocarlos filtra la lista.
- Búsqueda por nombre, marca, envase o sección, con las palabras en cualquier orden; filtro por ubicación; orden por ubicación, categoría, vencimiento, nombre o recientes.
- Si elegís un producto que ya está en la despensa, suma la cantidad (o una tanda nueva) en vez de duplicarlo.
- Cada producto muestra quién lo modificó por última vez y cuándo.
- Si eliminás algo por error, aparece **Deshacer**.

**Vencimientos**
- Fecha con atajos: +1 semana, +1 mes, +3 meses, +6 meses, +1 año.
- Los productos marcan "Vence en 3 d", "Vence hoy" o "Vencido". Los días de anticipación se configuran en Ajustes.

**Productos abiertos**
- En el producto, **Abrí uno** (o **Lo abrí**) lo marca como abierto con la fecha y pregunta dónde lo guardás (ej: la heladera). La app recuerda esa ubicación para la próxima vez.
- Si hay varias unidades, solo la abierta cambia de lugar ("abierto en Heladera"); si es un solo envase o se mide en kg/l, se mueve el producto entero y vuelve a su lugar cuando se termina.
- En la lista aparece "Abierto hace 3 d" y hay un filtro **Abiertos**. El vencimiento no cambia.
- Al restar una unidad (o al terminarse) deja de figurar como abierto.
- Los productos a granel no se marcan como abiertos.

**Unidades**
- Si cambiás en qué se cuenta un producto, lo que hay se convierte (kg ↔ g, l ↔ ml); si no se puede calcular (ej: de unidades a kg), la app pregunta cuánto es.

**Alertas de stock**
- Cada producto tiene su propia alerta: un interruptor y "Avisar si quedan menos de N". Con la alerta, cuando queda poco (pero algo queda) pasa solo a compras.
- Lo agotado no pasa solo a compras: se manda con **A compras** (en la fila o en el aviso al agotarse).
- En Ajustes, el **stock mínimo por defecto** de los productos nuevos es **sin stock (0)**: sin alerta. Si se pone un número, aparece un botón para aplicarlo a todos los que no tienen alerta.

**Lista de compras**
- Se arma sola con lo que bajó del mínimo e indica cuánto llevar.
- Se pueden **agregar cosas a mano**: una marca y envase puntual, un tipo en general (**cualquier marca**: al comprarlo se elige cuál) o algo que no está en Productos. Lo que está en el inventario se suma ahí al marcarlo como comprado. Con la **x** se quita sin comprarlo.
- Va **ordenada por sección** (o por categoría lo que no tiene), y tocando un renglón se cambia cuánto comprar.
- **Compartir la lista** por WhatsApp u otra app, también por sección.

**Ajustes**
- Nombre de la despensa, código para invitar a tu pareja y lista de integrantes.
- Categorías y ubicaciones: se agregan, se quitan (si nadie las usa) y **se renombran tocándolas**; el cambio llega a la despensa, Productos y los gastos. Si el nombre nuevo ya existe, se unen.
- **Avanzado** (plegado): unirse a otra despensa o dejar esta.
- Las preguntas (borrar, unir, arreglar…) usan ventanas propias de la app, no las del navegador.
- Tema automático, claro u oscuro.
- Notificaciones diarias.
- Exportar el inventario a Excel (CSV).
- **Copia de seguridad**: guarda en un archivo la despensa, productos, secciones, compras, lista y fotos. Al **restaurar** se reemplaza todo (para todos los integrantes); antes se baja sola una copia de lo que hay en ese momento. No incluye integrantes ni código.

## Probarla ya (modo demo)

```powershell
powershell -ExecutionPolicy Bypass -File serve.ps1
```

Abrí <http://localhost:8080/?demo>. Los datos de ejemplo quedan solo en ese navegador.

## Puesta en marcha con Firebase (unos 15 minutos, gratis)

1. **Crear el proyecto**: entrá a <https://console.firebase.google.com>, tocá *Agregar proyecto* y seguí los pasos. Google Analytics no hace falta.
2. **Activar el ingreso con email**: *Compilación → Authentication → Comenzar → Correo electrónico/contraseña → Habilitar*.
3. **Crear la base de datos**: *Compilación → Firestore Database → Crear base de datos*. Elegí la ubicación `southamerica-east1` (San Pablo) y el **modo producción**.
4. **Cargar las reglas de seguridad**: en *Firestore → Reglas*, reemplazá todo por el contenido de [`firestore.rules`](firestore.rules) y tocá *Publicar*.
5. **Registrar la app web**: en *Configuración del proyecto (⚙) → Tus apps → `</>`*, poné un nombre y registrala. Copiá los valores de `firebaseConfig` en [`config.js`](config.js).
6. **Publicarla** (la cámara necesita HTTPS) en Firebase Hosting, gratis y sin carteles de terceros. Con Node.js instalado:
   - Una sola vez: `npx firebase-tools login` (entrás con tu cuenta de Google).
   - Cada vez que cambie algo: `powershell -ExecutionPolicy Bypass -File publicar.ps1`. Queda en `https://<proyecto>.web.app`.
   - **Publicación automática:** cada cambio que entra a `main` en GitHub se publica solo (`.github/workflows/publicar.yml`). GitHub entra a Google sin claves guardadas (Workload Identity Federation), con la cuenta de servicio `github-publicar`, que solo este repo puede usar.
7. **Dominios autorizados**: los de Firebase (`<proyecto>.web.app` y `.firebaseapp.com`) ya vienen autorizados. Si usás otro dominio, agregalo en *Authentication → Configuración → Dominios autorizados*.
8. **Empezar a usarla**:
   - Vos: abrí el link, creá tu cuenta y tocá **Crear una despensa**.
   - En *Ajustes* vas a ver el **código para invitar** (ej: `ABCD-EFGH`). Pasáselo a tu novia.
   - Ella: abre el link, crea su cuenta y toca **Unirme con un código**.
9. **Instalarla en el celular**:
   - **Android (Chrome)**: menú ⋮ → *Instalar aplicación*.
   - **iPhone (Safari)**: Compartir → *Agregar a pantalla de inicio*. En iPhone, las notificaciones solo funcionan con la app instalada.

### Seguridad

- Solo los integrantes de una despensa pueden ver y modificar sus productos. Las reglas lo controlan en el servidor.
- El código de invitación funciona como una llave: quien lo tenga puede sumarse. Hay un tope de 6 personas por despensa. No lo publiques.
- Las claves de `config.js` son públicas por diseño en Firebase. Lo que protege los datos son las reglas.

## Limitaciones actuales

- Las notificaciones aparecen al abrir la app, como mucho una por día. Para recibirlas con la app cerrada hace falta Firebase Cloud Messaging más una función programada (plan Blaze de Firebase).
- Si los dos cambian la cantidad de lo mismo sin conexión, al volver queda la última que se sincronizó.

## Estructura

| Archivo | Qué es |
|---|---|
| `index.html`, `styles.css`, `icons.js` | Pantallas, estilos e íconos |
| `app.js` | Lógica de la app |
| `firebase-data.js` | Conexión con Firebase (ingreso y base de datos) |
| `demo.js` | Modo demo, misma interfaz que Firebase pero en el navegador |
| `config.js` | Claves de Firebase y valores iniciales (categorías, ubicaciones, unidades) |
| `firestore.rules` | Reglas de seguridad de la base de datos |
| `sw.js`, `manifest.webmanifest`, `icons/` | Lo que la hace instalable y usable sin conexión |
| `serve.ps1` | Servidor local para probar en la PC |
