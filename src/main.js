import * as THREE from 'three';
import { PersistentRenderer } from './core/Renderer.js';
import { GameLoop } from './core/GameLoop.js';
import { createBattlefield } from './world/Battlefield.js';
import { createEnvironment } from './world/Environment.js';
import { Commander } from './entities/Commander.js';
import { DeathFeedbackPool, createOpposingArmies } from './entities/SoldierArmy.js';
import { CombatSystem } from './combat/CombatSystem.js';
import { TouchControls } from './controls/TouchControls.js';
import { DebugPanel } from './ui/DebugPanel.js';

/**
 * Lightweight Web Audio API foundation (zero external audio files).
 * Unlocks cleanly on first user touch gesture and supports mute toggling
 * plus procedural melee swing / hit / block / defeat SFX.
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
        this.playTone(520, 420, 0.08, 'sine', 0.04);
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

  playTone(startFreq, endFreq, duration, type = 'sine', peakGain = 0.06) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  playSwing() {
    this.playTone(300, 130, 0.11, 'triangle', 0.05);
  }

  playHit() {
    this.playTone(190, 75, 0.12, 'sawtooth', 0.065);
  }

  playBlock() {
    this.playTone(680, 480, 0.1, 'square', 0.045);
  }

  playKill() {
    this.playTone(150, 55, 0.18, 'sawtooth', 0.075);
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

  // 3. Create Battlefield Scene & Camera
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

  // 5. Spawn Mounted Commander, Pooled Death Feedback & Opposing InstancedMesh Armies
  const commander = new Commander(scene, camera);
  const deathPool = new DeathFeedbackPool(scene, 24);
  const { shuArmy, weiArmy } = createOpposingArmies(scene, deathPool);

  // 6. HUD Elements for Phase 2 Combat Feedback
  const hpTextEl = document.getElementById('commander-hp-text');
  const hpFillEl = document.getElementById('commander-hp-fill');
  const statusTagEl = document.getElementById('commander-status-tag');
  const combatFeedEl = document.getElementById('combat-feed');
  const damageFlashEl = document.getElementById('damage-flash');
  const attackBtnEl = document.getElementById('btn-attack');
  const blockBtnEl = document.getElementById('btn-block');

  let flashTimeout = null;
  let lastHudHp = -1;
  let lastHudBlocking = null;
  let lastHudAlive = null;
  let lastHudCooldown = null;

  function triggerScreenFlash(blocked) {
    damageFlashEl.classList.remove('active', 'blocked');
    // Force reflow so rapid hits visibly re-trigger
    void damageFlashEl.offsetWidth;
    damageFlashEl.classList.add(blocked ? 'blocked' : 'active');
    if (flashTimeout !== null) clearTimeout(flashTimeout);
    flashTimeout = setTimeout(() => {
      damageFlashEl.classList.remove('active', 'blocked');
    }, 150);
  }

  function updateCommanderHud() {
    if (commander.hp !== lastHudHp) {
      lastHudHp = commander.hp;
      hpTextEl.textContent = `${commander.hp} / ${commander.maxHp}`;
      const pct = Math.max(0, Math.min(100, (commander.hp / commander.maxHp) * 100));
      hpFillEl.style.width = `${pct.toFixed(1)}%`;
      hpFillEl.classList.toggle('low', pct <= 30);
    }

    if (commander.alive !== lastHudAlive || commander.isBlocking !== lastHudBlocking) {
      lastHudAlive = commander.alive;
      lastHudBlocking = commander.isBlocking;
      statusTagEl.classList.remove('blocking', 'defeated');
      if (!commander.alive) {
        statusTagEl.textContent = '陣亡';
        statusTagEl.classList.add('defeated');
      } else if (commander.isBlocking) {
        statusTagEl.textContent = '格擋中';
        statusTagEl.classList.add('blocking');
      } else {
        statusTagEl.textContent = '備戰';
      }
    }

    const onCooldown = commander.attackTimer > 0;
    if (onCooldown !== lastHudCooldown) {
      lastHudCooldown = onCooldown;
      attackBtnEl.classList.toggle('cooldown', onCooldown);
    }
  }

  // 7. Initialize Web Audio Foundation & Combat System
  const audio = new AudioFoundation(document.getElementById('audio-toggle'));
  const combat = new CombatSystem({
    commander,
    shuArmy,
    weiArmy,
    callbacks: {
      onCommanderAttack(hits, kills) {
        if (kills > 0) {
          audio.playKill();
          combatFeedEl.textContent = `揮砍命中 ${hits} 名魏軍，擊殺 ${kills} 名！`;
        } else if (hits > 0) {
          audio.playHit();
          combatFeedEl.textContent = `揮砍命中 ${hits} 名魏軍（-${commander.attackDamage} HP）`;
        } else {
          audio.playSwing();
          combatFeedEl.textContent = '揮空（目標超出攻擊範圍）';
        }
      },
      onCommanderDamaged(applied, blocked, defeated) {
        triggerScreenFlash(blocked);
        if (blocked) {
          audio.playBlock();
          combatFeedEl.textContent = `格擋成功！受到減傷傷害 -${applied} HP`;
        } else {
          audio.playHit();
          combatFeedEl.textContent = defeated
            ? `主將陣亡（最後傷害 -${applied} HP）`
            : `受到敵軍攻擊 -${applied} HP`;
        }
      },
      onSoldierKilled() {
        // Keep feed focused on player commander actions while armies clash
      },
    },
  });

  // 8. Initialize Multi-Touch Controls (Phase 1 joystick/camera + Phase 2 attack/block)
  const controls = new TouchControls({
    joystickZone: document.getElementById('joystick-zone'),
    joystickBase: document.getElementById('joystick-base'),
    joystickKnob: document.getElementById('joystick-knob'),
    cameraZone: document.getElementById('camera-zone'),
    attackButton: attackBtnEl,
    blockButton: blockBtnEl,
    onFirstTouch: () => audio.unlock(),
  });

  // 9. Start Game Loop
  const loop = new GameLoop((dt, elapsed, fps) => {
    const input = controls.consumeFrameInput();
    commander.update(dt, elapsed, input);
    combat.update(dt, elapsed, input.attackPressed);
    environment.update(elapsed);
    shuArmy.update(dt, elapsed);
    weiArmy.update(dt, elapsed);
    deathPool.update(dt);
    updateCommanderHud();

    persistentRenderer.render(scene, camera);

    const shuInv = shuArmy.verifySyncInvariant();
    const weiInv = weiArmy.verifySyncInvariant();
    const syncText = shuInv.ok && weiInv.ok ? 'OK' : `${shuInv.reason}|${weiInv.reason}`;
    debugPanel.update(
      fps,
      persistentRenderer.info,
      shuArmy.aliveCount,
      weiArmy.aliveCount,
      syncText
    );
  });

  loop.start();
}

bootstrap();
