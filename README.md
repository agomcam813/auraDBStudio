<div align="center">

# AuraDB Studio

**Cliente SQL y NoSQL de escritorio moderno, rápido y open-source.**  
Diagramas ER interactivos (`1:1`, `N:1`, `N:M`), explorador NoSQL estilo **Firebase Firestore**, vista previa inteligente de colores, autocompletado SQL con alias, edición transaccional en directo, 5 temas visuales completos y auto-actualizaciones vía GitHub Releases.

![CI](https://img.shields.io/github/actions/workflow/status/agomcam813/auraDBStudio/ci.yml?branch=master&style=flat-square&label=CI)
![Release](https://img.shields.io/github/v/release/agomcam813/auraDBStudio?style=flat-square&label=Release)
![Electron](https://img.shields.io/badge/Electron-35-47848F?style=flat-square&logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-6366f1?style=flat-square)

</div>

---

## Características principales

- **Multi-motor SQL y NoSQL nativo:** Compatible con **PostgreSQL**, **MySQL / MariaDB**, **SQLite** (`sql.js` WASM sin compilación C++) y **MongoDB / NoSQL** (servidores `mongodb://`, Atlas `mongodb+srv://` y archivos JSON locales). Incluye bases **Demo SQLite** y **Demo NoSQL** precargadas — y si las eliminas, **no vuelven a aparecer** al reiniciar la app.
- **Explorador NoSQL estilo Firebase Firestore (`Tabla | NoSQL`):**
  - Alterna cualquier tabla, consulta o colección entre vista tabular y vista maestro-detalle de **2 columnas** (`Documentos` → `Campos`).
  - Breadcrumb de ruta (`colección > documento_id`), buscador por ID o contenido y etiquetas de tipo por campo (`string`, `number`, `boolean`, `null`, `map`, `array`).
  - Expansión y edición inline de campos primitivos y anidados, **`+ Añadir campo`** en colecciones schema-less, **`+ Nuevo`** documento, muestras de color inline dentro de mapas/arrays y modo **`JSON Raw`**.
- **Diagrama ER Dinámico y Esquema (`public · esquema`):**
  - Tarjetas arrastrables con zoom, pan y layout topológico automático.
  - Notación **Crow's Foot** real con etiquetas claras **`1:1`**, **`N:1`** (`1:N`) y detección automática de **tablas puente `N:M`**.
  - Badges por columna: **`PK`**, **`FK`**, **`UQ`** (único simple), **`UQ+`** (único compuesto), **`UQ*`** (índice único parcial), **`*`** (`NOT NULL`) y **`?`** (`NULL`).
  - Sub-pestañas dedicadas para **Vistas** (SQL de definición) y **Restricciones** (`PRIMARY KEY`, `FOREIGN KEY`, `UNIQUE`, `CHECK` e índices únicos).
- **Preview y Picker inteligente de colores:** Detecta automáticamente valores cromáticos (`HEX`, `HEX+Alpha`, `RGB/RGBA`, `HSL/HSLA`, `OKLCH` y nombres CSS) mostrando swatch con checkerboard alfa y selector interactivo inline tanto en la grilla como en documentos NoSQL.
- **Editor SQL con autocompletado por tabla y alias:** Basado en CodeMirror 6. Resuelve `tabla.`, `alias.` (`u.email`), `JOIN`, `WHERE` y `schema.table.`, incluso con tablas reservadas como `public."user"`. Incluye ejecución de selección (`Ctrl+Enter`) y exportación a **CSV / JSON**.
- **Edición en directo con transacciones seguras:** Doble clic o `Enter` para editar, `+ Fila`, `Eliminar fila`, `Set NULL`, resaltado de cambios pendientes, vista previa del SQL / comando Mongo exacto y commit atómico (`Ctrl+S`).
- **Auto-Refresh configurable:** **Desactivado por defecto** (`Off`), intervalos de `1s` a `60s` o personalizado, y **pausa automática** mientras editas o tienes cambios sin guardar.
- **Administración BD (`Espacio`, `Roles`, `Eventos`):** Tamaño usado, espacio libre disponible (disco local o motor), desglose datos vs índices por tabla, roles/usuarios con permisos, triggers, event triggers, `pg_cron` jobs (PostgreSQL) y eventos programados (MySQL).
- **5 Temas visuales completos:** `Obsidian`, `Dracula`, `Nord`, `Emerald` y `Daylight (Claro)` aplicados de forma consistente a toda la app (sidebar, grilla, vista NoSQL, diagrama ER, editor CodeMirror 6, modales y barra de estado).
- **Auto-actualizaciones integradas:** Cliente `electron-updater` conectado a GitHub Releases con verificación en segundo plano, barra de progreso e instalación en un clic.

## Descarga e instalación

Descarga el instalador para tu sistema operativo desde la sección [Releases](https://github.com/agomcam813/auraDBStudio/releases):

| Plataforma | Formato |
| --- | --- |
| **Windows** | Instalador `AuraDB Studio Setup X.Y.Z.exe` (NSIS x64) |
| **macOS** | `.dmg` y `.zip` (Apple Silicon / Intel según runner) |
| **Linux** | `.AppImage` (ejecutable portable) y `.deb` (Debian/Ubuntu) |

## Desarrollo local

```bash
git clone https://github.com/agomcam813/auraDBStudio.git
cd auraDBStudio
npm install
npm run dev
```

### Scripts principales

| Comando | Descripción |
| --- | --- |
| `npm run dev` | Inicia AuraDB Studio en modo desarrollo con HMR. |
| `npm run typecheck` | Verificación estricta de tipos con TypeScript (`tsc --noEmit`). |
| `npm test` | Ejecuta la suite de pruebas con Vitest. |
| `npm run build` | Compila `main`, `preload` y `renderer`. |
| `npm run pack:local` | Empaqueta ejecutable local de Windows en `release/win-unpacked/`. |
| `npm run dist` | Genera instaladores de producción usando `electron-builder.yml`. |
| `npm run release:patch` | Incrementa versión (`patch`) y crea tag `vX.Y.Z`. |
| `npm run release:minor` | Incrementa versión (`minor`) y crea tag `vX.Y.Z`. |

## Releases automáticas y auto-actualización

El repositorio cuenta con dos workflows en `.github/workflows/`:

1. **`ci.yml`**: ejecuta `typecheck`, `test` y `build` en cada push o pull request.
2. **`release.yml`**: al subir un tag `v*.*.*`, compila los instaladores para **Windows (`.exe`)**, **macOS (`.dmg`/`.zip`)** y **Linux (`.AppImage`/`.deb`)** y publica la GitHub Release con los metadatos (`latest.yml`) que consume `electron-updater`.

```bash
npm run release:patch   # crea v0.2.1 y su tag
git push origin master --tags
```

## Arquitectura

```text
src/
├── main/               # Proceso principal Electron, drivers SQL/NoSQL, IPC y electron-updater
│   └── db/             # PostgreSQL (pg), MySQL (mysql2), SQLite (sql.js), MongoDB/JSON, seed demo
├── preload/            # Puente seguro contextBridge exponiendo window.dbApi
├── shared/             # Contrato TypeScript compartido (@shared/types)
└── renderer/src/       # React 19 + Tailwind CSS v4 + CodeMirror 6
    ├── components/
    │   ├── AdminView/        # Espacio, roles y eventos automáticos
    │   ├── ConnectionModal/  # Configuración y prueba de conexiones SQL y MongoDB/JSON
    │   ├── DataGrid/         # Grilla viva, NoSqlDocumentView (Firestore), ColorCell, AutoRefresh
    │   ├── Layout/           # TopTabBar, ThemeSelector, StatusBar, UpdateModal
    │   ├── SchemaView/       # Diagrama ER Crow's Foot, vistas y restricciones
    │   ├── Sidebar/          # Árbol de conexiones, esquemas, tablas y vistas
    │   ├── SqlEditor/        # Editor CodeMirror 6 con autocompletado y exportación
    │   └── StructureView/    # Columnas, PK/FK/UNIQUE y SQL de vistas
    ├── hooks/          # useAutoRefresh, useTheme
    └── utils/          # colorUtils, sqlCompletion, erDiagramUtils, tabUtils
```

## Atajos de teclado

- `Ctrl+Enter` — Ejecutar consulta SQL / Mongo (o solo la selección)
- `Ctrl+S` — Guardar cambios pendientes (commit transaccional)
- `Ctrl+N` — Nueva pestaña de consulta SQL
- `Clic central` en pestaña — Cerrar pestaña

## Contribuir y seguridad

- Consulta [CONTRIBUTING.md](./CONTRIBUTING.md) para abrir Pull Requests.
- Para reportar vulnerabilidades, sigue [SECURITY.md](./SECURITY.md).
- Historial de cambios en [CHANGELOG.md](./CHANGELOG.md).

## Licencia

Distribuido bajo la **Licencia MIT**. Consulta [LICENSE](./LICENSE) para más detalles.

Copyright (c) 2026 Antonio Gómez Camarena (`agomcam813`) & AuraDB Studio Contributors.
