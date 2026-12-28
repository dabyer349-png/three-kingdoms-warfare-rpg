import * as THREE from 'three';
import { BATTLEFIELD_HALF_SIZE, getTerrainHeight } from '../world/Battlefield.js';
import { COMBAT_CONFIG } from '../combat/CombatConfig.js';

/**
 * Pooled InstancedMesh visual death feedback (zero per-soldier Mesh creation,
 * zero per-frame allocations).
 */
export class DeathFeedbackPool {
  constructor(scene, capacity = 24) {
    this.capacity = capacity;
    this.cursor = 0;
    this.slots = [];

    for (let i = 0; i < capacity; i++) {
      this.slots.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        age: 0,
        duration: 0.45,
      });
    }

    const geo = new THREE.OctahedronGeometry(0.45, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xff6b4a,
      transparent: true,
      opacity: 0.85,
    });

    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'DeathFeedbackPool';
    scene.add(this.mesh);

    this._dummy = new THREE.Object3D();
  }

  spawn(x, y, z) {
    const slot = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % this.capacity;
    slot.active = true;
    slot.x = x;
    slot.y = y + 0.9;
    slot.z = z;
    slot.age = 0;
  }

  update(dt) {
    let activeCount = 0;
    const dummy = this._dummy;

    for (let i = 0; i < this.capacity; i++) {
      const s = this.slots[i];
      if (!s.active) continue;

      s.age += dt;
      if (s.age >= s.duration) {
        s.active = false;
        continue;
      }

      const t = s.age / s.duration;
      const scale = Math.max(0.05, (1 - t) * 1.35);
      dummy.position.set(s.x, s.y + t * 1.25, s.z);
      dummy.rotation.set(t * 4.5, t * 6.0, 0);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      this.mesh.setMatrixAt(activeCount, dummy.matrix);
      activeCount++;
    }

    this.mesh.count = activeCount;
    if (activeCount > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

/**
 * InstancedMesh-backed army (Phase 1 foundation + Phase 2 death packing + Phase 2.1 hit knockback).
 */
export class SoldierArmy {
  constructor(scene, config, deathPool = null) {
    this.faction = config.faction; // 'shu' | 'wei'
    this.maxCount = config.count; // 50
    this.aliveCount = 0;
    this.deathPool = deathPool;

    this.soldiers = [];
    this.slotToSoldierId = new Int32Array(this.maxCount);
    this.soldierIdToSlot = new Int32Array(this.maxCount);
    this.slotToSoldierId.fill(-1);
    this.soldierIdToSlot.fill(-1);

    this.group = new THREE.Group();
    this.group.name = `Army_${this.faction}`;
    scene.add(this.group);

    this._dummy = new THREE.Object3D();
    this._baseColor = new THREE.Color(config.colors.armor);
    this._hitColor = new THREE.Color(0xff4a38);
    this._damagedColor = new THREE.Color(config.colors.armor).lerp(
      new THREE.Color(0x521814),
      0.38
    );

    this._dmgResult = { hit: false, killed: false, damage: 0, remainingHp: 0, x: 0, y: 0, z: 0 };

    this._initLogicalSoldiers(config);
    this._initInstancedMeshes(config.colors);
    this.syncInstances(0);
  }

  _initLogicalSoldiers({ faction, count, originZ, facingYaw, rows, cols, spacingX, spacingZ }) {
    const soldierMaxHp = COMBAT_CONFIG.soldier.maxHp;
    let idx = 0;
    for (let r = 0; r < rows && idx < count; r++) {
      for (let c = 0; c < cols && idx < count; c++) {
        const x = (c - (cols - 1) * 0.5) * spacingX;
        const z = originZ + (r - (rows - 1) * 0.5) * spacingZ;
        const y = getTerrainHeight(x, z);

        this.soldiers.push({
          soldierId: idx,
          id: idx,
          faction,
          squadId: `${faction}_infantry_0`,
          hp: soldierMaxHp,
          maxHp: soldierMaxHp,
          position: { x, y, z },
          yaw: facingYaw,
          state: 'idle',
          alive: true,
          instanceSlot: idx,
          attackTimer: (r * 0.17 + c * 0.11) % 0.6,
          swingTimer: 0,
          hitFlashTimer: 0,
          phaseOffset: (r * 0.7 + c * 0.43) % (Math.PI * 2),
        });
        idx++;
      }
    }
  }

  _initInstancedMeshes(colors) {
    const bodyGeo = new THREE.BoxGeometry(0.62, 1.05, 0.38);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.15,
      flatShading: true,
    });
    this.bodyMesh = new THREE.InstancedMesh(bodyGeo, bodyMat, this.maxCount);
    this.bodyMesh.castShadow = true;
    this.bodyMesh.receiveShadow = true;
    this.bodyMesh.frustumCulled = false;

    const headGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.42, 6);
    const headMat = new THREE.MeshStandardMaterial({
      color: colors.helmet,
      roughness: 0.48,
      metalness: 0.35,
      flatShading: true,
    });
    this.headMesh = new THREE.InstancedMesh(headGeo, headMat, this.maxCount);
    this.headMesh.castShadow = true;
    this.headMesh.frustumCulled = false;

    const spearGeo = new THREE.CylinderGeometry(0.03, 0.03, 2.75, 5);
    const spearMat = new THREE.MeshStandardMaterial({
      color: colors.weapon,
      roughness: 0.65,
      metalness: 0.3,
      flatShading: true,
    });
    this.weaponMesh = new THREE.InstancedMesh(spearGeo, spearMat, this.maxCount);
    this.weaponMesh.castShadow = true;
    this.weaponMesh.frustumCulled = false;

    for (let i = 0; i < this.maxCount; i++) {
      this.bodyMesh.setColorAt(i, this._baseColor);
    }
    if (this.bodyMesh.instanceColor) {
      this.bodyMesh.instanceColor.needsUpdate = true;
    }

    this.group.add(this.bodyMesh, this.headMesh, this.weaponMesh);
  }

  /**
   * Applies damage to a logical soldier by `soldierId`, with optional knockback direction.
   * Prevents damage to already-dead soldiers and immediately repacks InstancedMesh on death.
   */
  applyDamage(soldierId, amount, elapsed = 0, knockX = 0, knockZ = 0) {
    const res = this._dmgResult;
    res.hit = false;
    res.killed = false;
    res.damage = 0;
    res.remainingHp = 0;

    if (soldierId < 0 || soldierId >= this.soldiers.length || amount <= 0) {
      return res;
    }

    const s = this.soldiers[soldierId];
    if (!s || !s.alive) {
      return res;
    }

    const cfg = COMBAT_CONFIG.soldier;
    const applied = Math.max(1, Math.round(amount));
    s.hp = Math.max(0, s.hp - applied);
    s.hitFlashTimer = cfg.hitFlashDuration;

    // Lightweight physical knockback reaction snapped to battlefield bounds
    if (knockX !== 0 || knockZ !== 0) {
      const limit = BATTLEFIELD_HALF_SIZE - 8;
      const nx = s.position.x + knockX * cfg.hitKnockbackDistance;
      const nz = s.position.z + knockZ * cfg.hitKnockbackDistance;
      s.position.x = nx < -limit ? -limit : nx > limit ? limit : nx;
      s.position.z = nz < -limit ? -limit : nz > limit ? limit : nz;
      s.position.y = getTerrainHeight(s.position.x, s.position.z);
    }

    res.hit = true;
    res.damage = applied;
    res.remainingHp = s.hp;
    res.x = s.position.x;
    res.y = s.position.y;
    res.z = s.position.z;

    if (s.hp <= 0) {
      s.hp = 0;
      s.alive = false;
      s.state = 'dead';
      s.instanceSlot = -1;
      res.killed = true;

      if (this.deathPool) {
        this.deathPool.spawn(s.position.x, s.position.y, s.position.z);
      }

      this.syncInstances(elapsed);
    }

    return res;
  }

  syncInstances(elapsed) {
    let slot = 0;
    const dummy = this._dummy;
    const swingDur = COMBAT_CONFIG.soldier.swingDuration;

    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i];
      if (!s.alive) {
        s.instanceSlot = -1;
        this.soldierIdToSlot[s.soldierId] = -1;
        continue;
      }

      s.instanceSlot = slot;
      this.slotToSoldierId[slot] = s.soldierId;
      this.soldierIdToSlot[s.soldierId] = slot;

      const groundY = getTerrainHeight(s.position.x, s.position.z);
      s.position.y = groundY;

      const isMoving = s.state === 'approach';
      const bobFreq = isMoving ? 8.0 : 2.0;
      const bobAmp = isMoving ? 0.08 : 0.025;
      const bob = Math.abs(Math.sin(elapsed * bobFreq + s.phaseOffset)) * bobAmp;
      const hitRecoil = s.hitFlashTimer > 0 ? -0.26 : 0;

      dummy.position.set(s.position.x, groundY + 0.56 + bob, s.position.z);
      dummy.rotation.set(hitRecoil, s.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this.bodyMesh.setMatrixAt(slot, dummy.matrix);

      if (s.hitFlashTimer > 0) {
        this.bodyMesh.setColorAt(slot, this._hitColor);
      } else if (s.hp < s.maxHp * 0.6) {
        this.bodyMesh.setColorAt(slot, this._damagedColor);
      } else {
        this.bodyMesh.setColorAt(slot, this._baseColor);
      }

      dummy.position.set(s.position.x, groundY + 1.3 + bob, s.position.z);
      dummy.rotation.set(hitRecoil * 0.6, s.yaw, 0);
      dummy.updateMatrix();
      this.headMesh.setMatrixAt(slot, dummy.matrix);

      const cosY = Math.cos(s.yaw);
      const sinY = Math.sin(s.yaw);
      let thrustForward = 0;
      let spearPitch = 0.06;
      if (s.swingTimer > 0) {
        const p = 1 - s.swingTimer / swingDur;
        const thrustWave = Math.sin(p * Math.PI);
        thrustForward = thrustWave * 0.72;
        spearPitch = 0.06 + thrustWave * 1.15;
      }

      const spearX = s.position.x + cosY * 0.42 + sinY * (0.12 + thrustForward);
      const spearZ = s.position.z - sinY * 0.42 + cosY * (0.12 + thrustForward);
      dummy.position.set(spearX, groundY + 1.42 + bob * 0.5, spearZ);
      dummy.rotation.set(spearPitch, s.yaw, 0);
      dummy.updateMatrix();
      this.weaponMesh.setMatrixAt(slot, dummy.matrix);

      slot++;
    }

    for (let j = slot; j < this.maxCount; j++) {
      this.slotToSoldierId[j] = -1;
    }

    this.aliveCount = slot;
    this.bodyMesh.count = slot;
    this.headMesh.count = slot;
    this.weaponMesh.count = slot;

    this.bodyMesh.instanceMatrix.needsUpdate = true;
    this.headMesh.instanceMatrix.needsUpdate = true;
    this.weaponMesh.instanceMatrix.needsUpdate = true;
    if (this.bodyMesh.instanceColor) {
      this.bodyMesh.instanceColor.needsUpdate = true;
    }
  }

  verifySyncInvariant() {
    if (
      this.bodyMesh.count !== this.aliveCount ||
      this.headMesh.count !== this.aliveCount ||
      this.weaponMesh.count !== this.aliveCount
    ) {
      return { ok: false, reason: 'mesh.count mismatch' };
    }

    let countedAlive = 0;
    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i];
      if (s.alive) {
        countedAlive++;
        const slot = s.instanceSlot;
        if (slot < 0 || slot >= this.aliveCount) {
          return { ok: false, reason: `alive soldier ${s.soldierId} invalid slot ${slot}` };
        }
        if (this.slotToSoldierId[slot] !== s.soldierId) {
          return { ok: false, reason: `slotToSoldierId[${slot}] desync` };
        }
        if (this.soldierIdToSlot[s.soldierId] !== slot) {
          return { ok: false, reason: `soldierIdToSlot[${s.soldierId}] desync` };
        }
      } else {
        if (s.instanceSlot !== -1 || this.soldierIdToSlot[s.soldierId] !== -1) {
          return { ok: false, reason: `dead soldier ${s.soldierId} still mapped` };
        }
      }
    }

    if (countedAlive !== this.aliveCount) {
      return { ok: false, reason: `aliveCount mismatch (${countedAlive} vs ${this.aliveCount})` };
    }

    for (let j = this.aliveCount; j < this.maxCount; j++) {
      if (this.slotToSoldierId[j] !== -1) {
        return { ok: false, reason: `trailing slot ${j} not cleared` };
      }
    }

    return { ok: true, reason: 'OK' };
  }

  update(dt, elapsed) {
    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i];
      if (!s.alive) continue;
      if (s.attackTimer > 0) s.attackTimer = Math.max(0, s.attackTimer - dt);
      if (s.swingTimer > 0) s.swingTimer = Math.max(0, s.swingTimer - dt);
      if (s.hitFlashTimer > 0) s.hitFlashTimer = Math.max(0, s.hitFlashTimer - dt);
    }
    this.syncInstances(elapsed);
  }
}

export function createOpposingArmies(scene, deathPool) {
  const shuArmy = new SoldierArmy(
    scene,
    {
      faction: 'shu',
      count: 50,
      originZ: 24,
      facingYaw: Math.PI,
      rows: 5,
      cols: 10,
      spacingX: 2.4,
      spacingZ: 2.3,
      colors: {
        armor: 0x2b7a4b,
        helmet: 0xd4b254,
        weapon: 0x7b5b3a,
      },
    },
    deathPool
  );

  const weiArmy = new SoldierArmy(
    scene,
    {
      faction: 'wei',
      count: 50,
      originZ: -24,
      facingYaw: 0,
      rows: 5,
      cols: 10,
      spacingX: 2.4,
      spacingZ: 2.3,
      colors: {
        armor: 0x25477d,
        helmet: 0xaab6c6,
        weapon: 0x5c4a3c,
      },
    },
    deathPool
  );

  return { shuArmy, weiArmy };
}
