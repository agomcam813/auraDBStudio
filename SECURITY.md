# Política de seguridad

## Reportar una vulnerabilidad

Si descubres un problema de seguridad en **AuraDB Studio** (por ejemplo, manejo de credenciales, inyección SQL o permisos de Electron IPC), **no abras un issue público**.

Escríbenos directamente a través de un aviso privado de seguridad en GitHub (**Security Advisories**) o por correo electrónico a la dirección indicada en el perfil del repositorio (`agomcam813`).

## Buenas prácticas integradas

- `contextIsolation: true` y `nodeIntegration: false` en el proceso renderer.
- Cifrado de contraseñas de conexión mediante `safeStorage` del sistema operativo cuando está disponible.
- Consultas de edición en directo parametrizadas (`$1..$n` en PostgreSQL y `?` en MySQL/SQLite) y ejecutadas dentro de transacciones atómicas (`BEGIN`/`COMMIT`/`ROLLBACK`).
