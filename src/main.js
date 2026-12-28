import * as THREE from 'three';
import { PersistentRenderer } from './core/Renderer.js';
import { GameLoop } from './core/GameLoop.js';
import { createBattlefield } from './world/Battlefield.js';
import { createEnvironment } from './world/Environment.js';
import { Commander } from './entities/Commander.js';
import { DeathFeedbackPool, createOpposingArmies } from './entities/SoldierArmy.js';
import { CombatSystem } from './combat/CombatSystem.js';
import { HitSparkPool, DamageNumberPool } from './combat/ImpactFeedback.js';
import { TouchControls } from './controls/TouchControls.js';
import { DebugPanel } from './ui/DebugPanel.js';

/**
 * Procedural Web Audio API foundation (zero external audio files).
 * Unlocks cleanly on first user touch gesture, supports mute toggling,
 * and synthesizes crisp melee slash, hit impact, block clang, and kill cues.
 */
class AudioFoundation {
  constructor(toggleButton) {
    this.toggleButton = toggleButton;
    this.ctx = null;
    this.noiseBuffer = null;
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
      this._buildNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.unlocked) {
      this.unlocked = true;
      this._updateButton();
    }
  }

  _buildNoiseBuffer() {
    if (!this.ctx) return;
    const len = Math.floor(this.ctx.sampleRate * 0.16);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35));
    }
    this.noiseBuffer = buffer;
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
    gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  playNoiseBurst(filterFreq, q, duration, peakGain) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running' || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.Q.setValueAtTime(q, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(peakGain, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + duration);
  }

  playSwing() {
    this.playNoiseBurst(900, 1.4, 0.11, 0.08);
    this.playTone(280, 120, 0.1, 'triangle', 0.04);
  }

  playSwordHit() {
    // Crisp metallic bite + punchy impact thud
    this.playNoiseBurst(1800, 2.2, 0.09, 0.11);
    this.playTone(210, 72, 0.11, 'sawtooth', 0.065);
    this.playTone(980, 620, 0.07, 'triangle', 0.035);
  }

  playBlock() {
    // Bright metallic shield/polearm parry clang
    this.playTone(920, 640, 0.12, 'square', 0.045);
    this.playTone(1420, 1180, 0.09, 'triangle', 0.04);
  }

  playPlayerHit() {
    this.playNoiseBurst(520, 1.2, 0.1, 0.09);
    this.playTone(165, 62, 0.13, 'sawtooth', 0.06);
  }

  playKill() {
    this.playNoiseBurst(1400, 1.6, 0.14, 0.12);
    this.playTone(170, 50, 0.2, 'sawtooth', 0.08);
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

  // 5. Spawn Mounted Commander, Impact/Death Feedback Pools & Opposing InstancedMesh Armies
  const commander = new Commander(scene, camera);
  const deathPool = new DeathFeedbackPool(scene, 24);
  const hitSparks = new HitSparkPool(scene, 36);
  const damageNumbers = new DamageNumberPool(document.getElementById('damage-numbers-layer'), 16);
  const { shuArmy, weiArmy } = createOpposingArmies(scene, deathPool);

  // 6. HUD Elements
  const hpTextEl = document.getElementById('commander-hp-text');
  const hpFillEl = document.getElementById('commander-hp-fill');
  const statusTagEl = document.getElementById('commander-status-tag');
  const combatFeedEl = document.getElementById('combat-feed');
  const damageFlashEl = document.getElementById('damage-flash');
  const attackBtnEl = document.getElementById('btn-attack');
  const blockBtnEl = document.getElementById('btn-block');
  const resetDisplayBtnEl = document.getElementById('reset-display-btn');

  let flashTimeout = null;
  let lastHudHp = -1;
  let lastHudBlocking = null;
  let lastHudAlive = null;
  let lastHudCooldown = null;

  function triggerScreenFlash(blocked) {
    damageFlashEl.classList.remove('active', 'blocked');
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
      onHitImpact(x, y, z, damage, killed) {
        hitSparks.spawnBurst(x, y, z, killed ? 6 : 4);
        damageNumbers.spawn(
          x,
          y,
          z,
          killed ? `-${damage} 擊殺` : `-${damage}`,
          killed ? 'kill' : 'hit'
        );
      },
      onCommanderAttack(hits, kills) {
        if (kills > 0) {
          audio.playKill();
          combatFeedEl.textContent = `揮砍命中 ${hits} 名魏軍，擊殺 ${kills} 名！`;
        } else if (hits > 0) {
          audio.playSwordHit();
          combatFeedEl.textContent = `揮砍命中 ${hits} 名魏軍（-${commander.attackDamage} HP）`;
        } else {
          audio.playSwing();
          combatFeedEl.textContent = '揮空（目標超出攻擊範圍）';
        }
      },
      onCommanderDamaged(applied, blocked, defeated) {
        triggerScreenFlash(blocked);
        damageNumbers.spawn(
          commander.position.x,
          commander.position.y + 0.8,
          commander.position.z,
          blocked ? `-${applied} 格擋` : `-${applied}`,
          blocked ? 'player-block' : 'player-hit'
        );
        if (blocked) {
          audio.playBlock();
          combatFeedEl.textContent = `格擋成功！受到減傷傷害 -${applied} HP`;
        } else {
          audio.playPlayerHit();
          combatFeedEl.textContent = defeated
            ? `主將陣亡（最後傷害 -${applied} HP）`
            : `受到敵軍攻擊 -${applied} HP`;
        }
      },
    },
  });

  // 8. Initialize Multi-Touch Controls + Safari Gesture Diagnostics
  const controls = new TouchControls({
    viewportEl: document.getElementById('viewport'),
    joystickZone: document.getElementById('joystick-zone'),
    joystickBase: document.getElementById('joystick-base'),
    joystickKnob: document.getElementById('joystick-knob'),
    cameraZone: document.getElementById('camera-zone'),
    attackButton: attackBtnEl,
    blockButton: blockBtnEl,
    onFirstTouch: () => audio.unlock(),
    onViewportDiagnostic: (snap, gestureCount, zoomCount) => {
      debugPanel.recordViewportDiagnostic(snap, gestureCount, zoomCount);
    },
  });

  // P0.E Recovery: Reset Display recalculates canvas & HUD layout without fake CSS transforms
  resetDisplayBtnEl.addEventListener('click', () => {
    controls.resetAllPointers();
    const info = persistentRenderer.resetDisplay();
    commander.updateCamera(1, true, 0);
    const snap = controls.readViewportMetrics('reset-display');
    debugPanel.recordViewportDiagnostic(
      snap,
      controls.gestureEventCount,
      controls.suspectedZoomCount
    );
    combatFeedEl.textContent = `畫面已重設 (${info.width}x${info.height}, DPR ${info.dpr.toFixed(1)})`;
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
    hitSparks.update(dt);
    damageNumbers.update(dt, camera);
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
