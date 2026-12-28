import * as THREE from 'three';
import { PersistentRenderer } from './core/Renderer.js';
import { GameLoop } from './core/GameLoop.js';
import { createBattlefield } from './world/Battlefield.js';
import { createEnvironment } from './world/Environment.js';
import { Commander } from './entities/Commander.js';
import { createOpposingArmies } from './entities/SoldierArmy.js';
import { TouchControls } from './controls/TouchControls.js';
import { DebugPanel } from './ui/DebugPanel.js';

/**
 * Lightweight Web Audio API foundation (zero external audio files).
 * Unlocks cleanly on first user touch gesture and supports mute toggling.
 */
class AudioFoundation {
  constructor(toggleButton) {
    this.toggleButton = toggleButton;
    this.ctx = null;
    this.muted = false;
    this.unlocked = false;

    this.toggleButton.addEventListener('click', () => {
      this.unlock();
      this.muted = !this.muted;
      this._updateButton();
      if (!this.muted) {
        this.playSoftCue(520, 0.08);
      }
    });
    this._updateButton();
  }

  unlock() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.unlocked) {
      this.unlocked = true;
      this._updateButton();
    }
  }

  playSoftCue(freq = 440, duration = 0.08) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.05, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  _updateButton() {
    if (!this.unlocked) {
      this.toggleButton.textContent = '音效：待解鎖';
      this.toggleButton.setAttribute('aria-pressed', 'false');
    } else if (this.muted) {
      this.toggleButton.textContent = '音效：靜音';
      this.toggleButton.setAttribute('aria-pressed', 'true');
    } else {
      this.toggleButton.textContent = '音效：開啟';
      this.toggleButton.setAttribute('aria-pressed', 'false');
    }
  }
}

function bootstrap() {
  // 1. Initialize on-screen diagnostics & error listeners first
  const debugPanel = new DebugPanel();

  // 2. Initialize single persistent WebGLRenderer
  const canvas = document.getElementById('game-canvas');
  const persistentRenderer = new PersistentRenderer(canvas);

  // 3. Create Phase 1 Battlefield Scene & Camera
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    55,
    window.innerWidth / Math.max(window.innerHeight, 1),
    0.2,
    420
  );
  persistentRenderer.attachCamera(camera);

  // 4. Build Battlefield Terrain & Environment Props (all snapped to getTerrainHeight)
  const battlefieldMesh = createBattlefield();
  scene.add(battlefieldMesh);
  const environment = createEnvironment(scene);

  // 5. Spawn Mounted Commander & Opposing Idle InstancedMesh Armies (50 Shu vs. 50 Wei)
  const commander = new Commander(scene, camera);
  const { shuArmy, weiArmy } = createOpposingArmies(scene);

  // 6. Initialize Web Audio Foundation & Multi-Touch Controls
  const audio = new AudioFoundation(document.getElementById('audio-toggle'));
  const controls = new TouchControls({
    joystickZone: document.getElementById('joystick-zone'),
    joystickBase: document.getElementById('joystick-base'),
    joystickKnob: document.getElementById('joystick-knob'),
    cameraZone: document.getElementById('camera-zone'),
    onFirstTouch: () => audio.unlock(),
  });

  // 7. Start Game Loop
  const loop = new GameLoop((dt, elapsed, fps) => {
    const input = controls.consumeFrameInput();
    commander.update(dt, elapsed, input);
    environment.update(elapsed);
    shuArmy.update(elapsed);
    weiArmy.update(elapsed);

    persistentRenderer.render(scene, camera);
    debugPanel.update(fps, persistentRenderer.info, shuArmy.aliveCount, weiArmy.aliveCount);
  });

  loop.start();
}

bootstrap();
