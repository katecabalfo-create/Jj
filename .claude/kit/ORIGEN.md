# Origen

Copia de [artemnovitckii/claude-animation-skills](https://github.com/artemnovitckii/claude-animation-skills), commit `e225238` (licencia MIT, ver `LICENSE`).

- `skills/` del original está en `.claude/skills/`, y `kit/` en `.claude/kit/`.
- No se copió `docs/all-styles.gif` (8,7 MB), el `README.md` ni el `install.sh`, que acá no hace falta.

Cambios propios:

- `skills/map-route`: campo `lang` (`"es"`) para los textos de la tarjeta de llegada.
- `kit/setup.sh`: baja GSAP desde npm (con cdnjs de respaldo) y no se corta si no puede bajar el Chromium de Playwright.
