# PROJECT: THREE KINGDOMS WARFARE RPG — Master Specification (v3.1)

## Core Vision & Platform
- Single-player Three Kingdoms strategy & real-time warfare RPG inspired by Total War: Three Kingdoms and Mount & Blade II: Bannerlord.
- Target Platform: iPad Safari (iPadOS). Developer owns ONLY an iPad (no Windows/macOS local desktop IDE).
- Stack: HTML5, CSS3, Modular ES JavaScript, Three.js (WebGL), Web Audio API (unlocked on first touch, with mute toggle), `localStorage` (wrapped in availability check + `try/catch` + manual JSON Export/Import backup).
- Zero External Assets: Procedurally generate all initial 3D geometry and Web Audio SFX. Three.js library itself may be bundled via Vite or loaded via a pinned CDN importmap.

## Architecture & Technical Invariants
- InstancedMesh Lifecycle: Decouple logical soldier data (HP, position, faction, squad ID, state, alive/dead) from rendering. Use `THREE.InstancedMesh` (never standard `mesh.remove()` per soldier, never rebuild the entire `InstancedMesh` on death). When updating `instancedMesh.count = aliveCount`, pack living soldiers contiguously into instance slots `0 .. aliveCount - 1` and maintain a synchronized `slotToSoldierId` mapping so targeting, damage, and faction data never desync.
- Persistent WebGLRenderer: Keep ONE persistent `WebGLRenderer` across scene transitions. Note that `renderer.clear()` only clears frame buffers and does NOT dispose scene geometries/materials/textures. For scene transition verification, initialize and warm up the renderer first, record a stable baseline, dispose battle-specific resources and remove battle event listeners on exit, and compare `renderer.info.memory` after 3 consecutive Map -> Battle -> Map transitions (investigate any unexpected drift rather than assuming no leak).
- Honest Diagnostics: Monitor FPS, `renderer.info.render.calls`, `renderer.info.render.triangles`, `renderer.info.memory.geometries`, and `renderer.info.memory.textures`. Never use Chromium-only `performance.memory` and never invent GPU MB usage.
- Out of Scope for MVP: Jump, 4-directional manual blocking, dismounting (commander stays mounted), Phase 3 cavalry squads (data stub only), complex buildings/castle collision, custom LOD pooling, skeletal animation, diplomacy.

## 7-Phase Roadmap Summary
- Phase 1: Playable 3D battlefield, touch controls, mounted commander, 50 vs. 50 idle `InstancedMesh` armies, debug panel.
- Phase 2: Core combat loop (Attack, hold-to-Block damage reduction, HP, `InstancedMesh` death packing, basic enemy AI).
- Phase 3: Armies (Wei/Shu/Wu configs; Shu 50 vs. Wei 50 deployed with Infantry & Archers only; Cavalry stub only), formations (Line/Wedge/Square), collapsible Command UI (0.3x slow-mo), morale & routing.
- Phase 4: Complete battle loop (Victory/Defeat conditions, summary screen, clean Reset via `disposeBattleScene()`).
- Phase 5: Commander mounted combat physics upgrade (inertia, turning radius, speed momentum damage, charge knockback).
- Phase 6: Freeze `BattleInput` / `BattleResult` contract first; build 2D Three Kingdoms Node-Graph map (7–9 cities/passes), Gold/Food economy, recruitment, Auto-Resolve, defensive `localStorage` + JSON saves.
- Phase 7: Connect 2D <-> 3D via contract, proportional troop scaling (hard cap 100 soldiers, Largest Remainder integer allocation, non-zero army visibility priority without exceeding cap, bounded strategic casualty conversion), AI factions, and 3-transition memory verification.

## Strict Phase Gate
- Never declare a phase complete merely because code was written. Every phase requires a 6-point report and explicit user confirmation before proceeding. Real-device iPad Safari checks must remain `UNVERIFIED` until the user tests them personally.
