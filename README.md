# BumpMesh Rebuild

Browser-based 3D mesh displacement texturing tool (based on BumpMesh by CNC Kitchen) for adding displacement textures to STL, OBJ, 3MF, and STEP models locally and exporting printable textured meshes.

## Live Demo

- GitHub Pages: https://benson-lee-cpu.github.io/bumpmesh-rebuild/

## Development

```bash
npm install
npm run dev
```

## Build & Test

```bash
# Run unit tests
npm test

# Build production bundle into dist/
npm run build

# Preview production build locally
npm run preview
```

## Deployment

Pushing to `main` automatically runs tests, builds the Vite bundle, and deploys `dist/` to GitHub Pages via [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml).

## Project Structure

- `index.html` / `style.css` — Application shell and styles
- `js/` — Mesh processing pipeline, Three.js viewer, Web Workers (`exportWorker`, `previewWorker`, `outlineWrapWorker`, `stepWorker`), and i18n bundles
- `public/` — Static assets (`logo.png`, `changelog.html`, `textures/`)
- `tests/` — Node.js unit tests (`node --test`)
- `vite.config.js` — Vite build configuration (`base: './'`, ES module workers, ES2022 target)

## License

AGPL-3.0-only (see source file headers).
