# Three Kingdoms Warfare RPG

A single-player Three Kingdoms strategy & real-time warfare RPG built for **iPad Safari (iPadOS)** using HTML5, CSS3, modular ES JavaScript, Three.js (WebGL), and the Web Audio API with zero external 3D/audio assets.

> **Current Status:** Phase 1 — Playable 3D Battlefield Prototype (see [`SPEC.md`](./SPEC.md) for the full 7-phase roadmap and architectural invariants).

## Architecture Summary

The codebase uses native browser ES Modules with a pinned Three.js CDN `importmap` (`three@0.170.0`) and strictly relative `./` paths so it runs directly on GitHub Pages without a build step.

- `./index.html` — Entry page, viewport/touch CSS, pinned Three.js `importmap`, and HUD/touch containers.
- `./src/main.js` — Application bootstrapper, Web Audio first-touch unlock + mute toggle, and scene orchestration.
- `./src/core/Renderer.js` — Single persistent `THREE.WebGLRenderer` instance and resize management.
- `./src/core/GameLoop.js` — `requestAnimationFrame` loop with clamped delta time and live FPS tracking.
- `./src/world/Battlefield.js` — Deterministic sloped terrain (`getTerrainHeight(x, z)`) and battlefield geometry.
- `./src/world/Environment.js` — Lighting, atmospheric sky/fog, procedural trees, military tents, and Shu/Wei army flags snapped to terrain height.
- `./src/entities/Commander.js` — Low-poly mounted player commander (visually distinct horse & rider), movement, procedural gait bob, and terrain-clamped third-person follow camera.
- `./src/entities/SoldierArmy.js` — Decoupled logical soldier data + `THREE.InstancedMesh` rendering for 50 Shu vs. 50 Wei idle soldiers with contiguous slot packing and `slotToSoldierId` mapping.
- `./src/controls/TouchControls.js` — Multi-touch isolated Pointer Events controller (`joystickPointerId` on the left, `cameraPointerId` on the right) with clean `pointerup`/`pointercancel` resets.
- `./src/ui/DebugPanel.js` — Collapsible diagnostics panel (FPS, `renderer.info.render` / `renderer.info.memory`) and on-screen runtime error logger (`error` + `unhandledrejection`, latest 5 errors).

## GitHub Pages Deployment

1. Hosted directly from the `main` branch root (`/`) via GitHub Pages.
2. All module imports and links use relative `./` paths to avoid 404s under `/three-kingdoms-warfare-rpg/`.
3. Live URL: `https://dabyer349-png.github.io/three-kingdoms-warfare-rpg/`
