# Changelog

Todos los cambios relevantes de **AuraDB Studio** se documentan en este archivo siguiendo [Semantic Versioning](https://semver.org/).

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
