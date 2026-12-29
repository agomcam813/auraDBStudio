# Changelog

Todos los cambios relevantes de **KalyxDB** (anteriormente AuraDB Studio) se documentan en este archivo siguiendo [Semantic Versioning](https://semver.org/).

## [0.4.0] - 2026-12-29

### Añadido
- **Autocompletado en el filtro `WHERE`:** nuevo componente `WhereFilterInput` con sugerencias contextuales de columnas (con comillas automáticas según dialecto), operadores (`=`, `!=`, `LIKE`, `ILIKE`, `IS NULL`, `IS NOT NULL`, `IN`, `BETWEEN`), valores de ejemplo de las filas cargadas y operadores lógicos (`AND`, `OR`, `NOT`). Navegación con `↑`/`↓`, inserción con `Tab` y envío con `Enter`.
- **Carpetas desplegables en el lateral:** `Tablas`, `Vistas` y `Restricciones` ahora aparecen como secciones independientes bajo cada esquema SQL. Al pulsar `Vistas` o `Restricciones` se abre directamente su pestaña en la vista del esquema, y al pulsar una restricción (`PK`, `FK`, `UQ`, `CK`) se abre la estructura de su tabla. Precarga automática de detalles del esquema al conectar.

### Corregido
- **Toggle `Tabla | NoSQL` según motor de BD:** ocultado en bases de datos relacionales (`PostgreSQL`, `MySQL`, `SQLite`) para mostrar únicamente la vista de tabla; visible y por defecto en modo documentos para `MongoDB`. También propagado el `dialect` a los resultados del editor SQL.

## [0.3.0] - 2026-12-28

### Cambiado
- **Rebranding oficial a KalyxDB** (`productName: KalyxDB`, `appId: com.kalyxdb.app`, icono y título de ventana, exportaciones `kalyxdb-resultados.*`, docs y plantillas de comunidad).
- **Migración automática de datos locales:** conserva conexiones guardadas (`connections.json`), preferencias de tema y BD demo eliminadas (`demo-state.json`) al pasar de `auradb-studio` a `kalyxdb`.
- `electron-builder.yml` detecta automáticamente el repositorio en GitHub Actions (`GITHUB_REPOSITORY`) para funcionar tanto en el nombre actual como si se renombra el repositorio a `KalyxDB`.

## [0.2.0] - 2026-12-28

### Añadido
- **Visualizador NoSQL estilo Firebase Firestore:** vista maestro-detalle de 2 paneles (`Documentos` → `Campos`) con breadcrumb de ruta, etiquetas de tipo (`string`, `number`, `boolean`, `null`, `map`, `array`), swatches de color inline dentro de objetos/arrays anidados, edición inline de campos, `+ Añadir campo`, `+ Nuevo` documento y modo `JSON Raw`.
- **Soporte MongoDB / NoSQL completo:** conexiones a servidores `mongodb://` / Atlas (`mongodb+srv://`) y archivos `.json` locales con preview de comandos `db.<col>.*`.
- **Eliminación persistente de bases de datos de prueba:** si eliminas las BD demo (`SQLite` o `NoSQL`), se registra en `demo-state.json` y no vuelven a aparecer al reiniciar la aplicación.

### Corregido
- **5 Temas visuales completos (`Obsidian`, `Dracula`, `Nord`, `Emerald`, `Daylight`):** eliminados colores fijos en `DataGrid` y diagrama ER; ahora las escalas `obsidian`, `slate` y `zinc` cambian de forma uniforme en toda la app con contraste accesible en modo claro.
- **CI/CD de Releases en GitHub Actions:**
  - Icono `resources/icon.png` ampliado a `512x512` (corrige el error de compilación en **macOS**).
  - Configuración `publish.owner` / `publish.repo` movida a `electron-builder.yml` y paso de publicación con `shell: bash` (corrige el error `ENOENT` en **Windows**).
  - Targets de **Linux** ampliados a `.AppImage` y `.deb`.
- Enlaces, badges y metadatos actualizados a `https://github.com/agomcam813/auraDBStudio`.

## [0.1.0] - 2026-12-28

### Añadido
- Cliente de escritorio multi-motor para **PostgreSQL**, **MySQL / MariaDB** y **SQLite** (WASM `sql.js`, sin dependencias nativas C++).
- Base de datos **Demo SQLite** integrada para probar vistas previas de color y edición en vivo desde el primer arranque.
- **Preview y Picker inteligente de colores** inline (`HEX`, `HEX+Alpha`, `RGB/RGBA`, `HSL/HSLA`, `OKLCH` y nombres CSS en columnas cromáticas).
- **Edición en directo transaccional** (`+ Fila`, `Eliminar fila`, `Set NULL`, diff visual, vista previa SQL y commit atómico `Ctrl+S`).
- **Auto-Refresh configurable** desactivado por defecto, con intervalos `1s`–`60s` + personalizado y pausa automática al editar.
- **Autocompletado SQL inteligente** con soporte para columnas por tabla y alias (`u.`, `u.n`, `JOIN`, `WHERE`, `schema.table.`) incluso en tablas con palabras reservadas como `"user"`.
- **Esquema dinámico / Diagrama ER interactivo** con tarjetas arrastrables, zoom/pan, layout topológico, terminaciones **Crow's Foot**, etiquetas **`1:1` / `N:1` / `N:M`**, tablas puente, indicadores `UQ`, `UQ+`, `UQ*`, `PK`, `FK`, `* NOT NULL` / `? NULL`.
- Explorador de **Vistas** (con SQL de definición) y **Restricciones** (`PRIMARY KEY`, `FOREIGN KEY`, `UNIQUE`, `CHECK` e índices únicos).
- Panel de **Administración BD** con **Espacio y Almacenamiento** (usado, libre en disco/motor y desglose por tabla), **Roles y Usuarios**, y **Eventos Automáticos** (Triggers, Event Triggers, `pg_cron` y eventos programados de MySQL).
- **Sistema de 5 temas visuales**: `Obsidian`, `Dracula`, `Nord`, `Emerald` y `Daylight (Claro)` sincronizados con CodeMirror 6.
- **Auto-actualización** integrada con `electron-updater` y **CI/CD automático** con GitHub Actions para compilar y publicar releases en Windows, macOS y Linux.
- Numeración inteligente de pestañas `+ SQL` (reutiliza siempre el menor número libre).
