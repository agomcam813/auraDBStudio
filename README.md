<div align="center">

# AuraDB Studio

**Cliente SQL de escritorio moderno, rápido y open-source.**  
Diagramas ER interactivos (`1:1`, `N:1`, `N:M`), vista previa inteligente de colores, autocompletado SQL con alias, edición transaccional en directo, 5 temas visuales y auto-actualizaciones vía GitHub Releases.

![CI](https://img.shields.io/github/actions/workflow/status/agomcam813/auradb-studio/ci.yml?branch=main&style=flat-square&label=CI)
![Release](https://img.shields.io/github/v/release/agomcam813/auradb-studio?style=flat-square&label=Release)
![Electron](https://img.shields.io/badge/Electron-35-47848F?style=flat-square&logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-6366f1?style=flat-square)

</div>

---

## Características principales

- **Multi-motor nativo:** Compatible con **PostgreSQL**, **MySQL / MariaDB** y **SQLite** (basado en `sql.js` WASM, sin compilación C++). Incluye base de datos **Demo** precargada para probar al instante.
- **Diagrama ER Dinámico y Esquema (`public · esquema`):**
  - Tarjetas de tablas/vistas arrastrables con zoom, pan y layout topológico automático.
  - Notación **Crow's Foot** real y etiquetas claras de cardinalidad **`1:1`**, **`N:1`** (`1:N`) y **tablas puente `N:M`**.
  - Indicadores por columna: **`PK`**, **`FK`**, **`UQ`** (único simple), **`UQ+`** (único compuesto), **`UQ*`** (índice único parcial), **`*`** (`NOT NULL`) y **`?`** (`NULL`).
  - Sub-pestañas para inspeccionar **Vistas** (SQL de definición, copiar y abrir en editor) y **Restricciones** (`PRIMARY KEY`, `FOREIGN KEY`, `UNIQUE`, `CHECK` e índices únicos).
- **Preview y Picker inteligente de colores:** Detecta automáticamente columnas cromáticas (`HEX`, `HEX+Alpha`, `RGB/RGBA`, `HSL/HSLA`, `OKLCH` y nombres CSS) mostrando swatch con checkerboard alfa y selector interactivo inline.
- **Editor SQL con autocompletado por tabla y alias:** Basado en CodeMirror 6. Resuelve `tabla.`, `alias.` (`u.n`), `JOIN`, `WHERE` y `schema.table.`, manejando correctamente identificadores reservados como `public."user"`. Incluye ejecución de selección (`Ctrl+Enter`) y exportación a **CSV / JSON**.
- **Edición en directo con transacciones seguras:** Doble clic o `Enter` para editar, `+ Fila`, `Eliminar fila`, `Set NULL`, resaltado de cambios pendientes, vista previa del SQL exacto y commit atómico (`Ctrl+S`).
- **Auto-Refresh configurable:** **Desactivado por defecto** (`Off`), intervalos de `1s` a `60s` o personalizado, y **pausa automática** mientras editas celdas o tienes cambios sin guardar.
- **Administración BD (`Espacio`, `Roles`, `Eventos`):**
  - Almacenamiento usado por la BD, espacio libre disponible (disco local o motor) y desglose datos vs índices por tabla.
  - Roles/usuarios con permisos (`SUPERUSER`, `LOGIN`, `CREATEDB`, `CREATEROLE`), límite de conexiones y membresías.
  - Triggers, Event Triggers, `pg_cron` jobs (PostgreSQL) y eventos programados (`information_schema.EVENTS` en MySQL).
- **5 Temas visuales integrados:** `Obsidian`, `Dracula`, `Nord`, `Emerald` y `Daylight (Claro)`, persistidos y sincronizados en tiempo real con el editor SQL.
- **Auto-actualizaciones integradas:** Cliente `electron-updater` conectado a GitHub Releases con verificación en segundo plano, barra de progreso e instalación en un clic.

## Descarga e instalación

Descarga el instalador para **Windows (`.exe`)**, **macOS (`.dmg`)** o **Linux (`.AppImage`)** desde la sección [Releases](https://github.com/agomcam813/auradb-studio/releases) del repositorio.

## Desarrollo local

```bash
git clone https://github.com/agomcam813/auradb-studio.git
cd auradb-studio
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
| `npm run release:patch` | Incrementa versión (`patch`) y crea tag `vX.Y.Z` para lanzar release. |

## Releases automáticas y auto-actualización

El proyecto incluye dos workflows en `.github/workflows/`:

1. **`ci.yml`**: ejecuta `typecheck`, `test` y `build` en cada push o pull request.
2. **`release.yml`**: al subir un tag `v*.*.*`, compila los instaladores para **Windows, macOS y Linux** y publica la GitHub Release con los metadatos (`latest.yml`) que usa `electron-updater`.

```bash
npm run release:patch   # crea v0.1.1 y su tag
git push origin main --tags
```

## Arquitectura

```text
src/
├── main/               # Proceso principal Electron, drivers SQL, IPC y electron-updater
│   └── db/             # PostgreSQL (pg), MySQL (mysql2), SQLite (sql.js), SQL builder, seed demo
├── preload/            # Puente seguro contextBridge exponiendo window.dbApi
├── shared/             # Contrato TypeScript compartido (@shared/types)
└── renderer/src/       # React 19 + Tailwind CSS v4 + CodeMirror 6
    ├── components/
    │   ├── AdminView/        # Espacio, roles y eventos automáticos
    │   ├── ConnectionModal/  # Configuración y prueba de conexiones
    │   ├── DataGrid/         # Grilla viva, ColorCell, StagedChangesBar, AutoRefreshControl
    │   ├── Layout/           # TopTabBar, ThemeSelector, StatusBar, UpdateModal
    │   ├── SchemaView/       # Diagrama ER Crow's Foot, vistas y restricciones
    │   ├── Sidebar/          # Árbol de conexiones, esquemas, tablas y vistas
    │   ├── SqlEditor/        # Editor CodeMirror 6 con autocompletado y exportación
    │   └── StructureView/    # Columnas, PK/FK/UNIQUE y SQL de vistas
    ├── hooks/          # useAutoRefresh, useTheme
    └── utils/          # colorUtils, sqlCompletion, erDiagramUtils, tabUtils
```

## Atajos de teclado

- `Ctrl+Enter` — Ejecutar consulta SQL (o solo la selección)
- `Ctrl+S` — Guardar cambios pendientes en la tabla (commit transaccional)
- `Ctrl+N` — Nueva pestaña de consulta SQL
- `Clic central` en pestaña — Cerrar pestaña

## Contribuir y seguridad

- Consulta [CONTRIBUTING.md](./CONTRIBUTING.md) para abrir Pull Requests.
- Para reportar vulnerabilidades, sigue [SECURITY.md](./SECURITY.md).
- Historial de cambios en [CHANGELOG.md](./CHANGELOG.md).

## Licencia

Distribuido bajo la **Licencia MIT**. Consulta [LICENSE](./LICENSE) para más detalles.

Copyright (c) 2026 Antonio Gómez Camarena (`agomcam813`) & AuraDB Studio Contributors.
