# Guía de contribución

¡Gracias por tu interés en contribuir a **AuraDB Studio**!

## Flujo de desarrollo

1. Haz un fork del repositorio y clona tu copia.
2. Instala las dependencias:
   ```bash
   npm install
   ```
3. Arranca en modo desarrollo:
   ```bash
   npm run dev
   ```
4. Antes de abrir un Pull Request, asegúrate de que toda la validación pase en verde:
   ```bash
   npm run typecheck
   npm test
   npm run build
   ```

## Convenciones

- Usa TypeScript estricto (`strict: true`) y respeta los tipos compartidos en `src/shared/types.ts`.
- Mantén los cambios de UI compatibles con los 5 temas (`Obsidian`, `Dracula`, `Nord`, `Emerald`, `Daylight`).
- Añade pruebas unitarias en `tests/` para nuevas utilidades de SQL, autocompletado, análisis ER o drivers.
