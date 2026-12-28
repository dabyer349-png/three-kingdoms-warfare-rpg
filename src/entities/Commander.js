import * as THREE from 'three';
import { BATTLEFIELD_HALF_SIZE, getTerrainHeight } from '../world/Battlefield.js';
import { COMBAT_CONFIG } from '../combat/CombatConfig.js';

/**
 * Low-poly mounted player commander (Phase 1 + Phase 2 Combat + Phase 2.1 Balance & Feedback).
 */
export class Commander {
  constructor(scene, camera) {
    const cfg = COMBAT_CONFIG.commander;
    this.camera = camera;
    this.group = new THREE.Group();
    this.group.name = 'PlayerCommander';

    // Spawn ahead of Shu vanguard facing north (-Z) toward Wei army
    this.position = new THREE.Vector3(0, getTerrainHeight(0, 14), 14);
    this.yaw = Math.PI; // Facing -Z (north)
    this.moveSpeed = cfg.moveSpeed;
    this.blockMoveFactor = cfg.blockMoveFactor;
    this.turnRate = cfg.turnRate;
    this.currentSpeed = 0;
    this.gaitPhase = 0;

    // Health state (centralized in CombatConfig)
    this.maxHp = cfg.maxHp;
    this.hp = this.maxHp;
    this.alive = true;

    // Melee combat state (centralized in CombatConfig)
    this.attackRange = cfg.attackRange;
    this.attackDamage = cfg.attackDamage;
    this.attackCooldown = cfg.attackCooldown;
    this.attackTimer = 0;
    this.swingDuration = cfg.swingDuration;
    this.swingTimer = 0;

    // Hold-to-block state (no 4-directional blocking)
    this.isBlocking = false;
    this.blockDamageMultiplier = cfg.blockDamageMultiplier;

    // Visual feedback timers
    this.hitFlashTimer = 0;
    this.hitFlashDuration = cfg.hitFlashDuration;
    this.cameraShakeTimer = 0;
    this.cameraShakeIntensity = 0;

    // Third-person camera orbit parameters
    this.cameraYaw = Math.PI;
    this.cameraPitch = 0.36;
    this.cameraDistance = 11.5;
    this.cameraTargetOffset = new THREE.Vector3(0, 2.5, 0);
    this._currentCamPos = new THREE.Vector3();
    this._currentLookAt = new THREE.Vector3();
    this._desiredPos = new THREE.Vector3();
    this._desiredLook = new THREE.Vector3();
    this._cameraInitialized = false;

    this._legs = [];
    this._armorBaseColor = new THREE.Color(0x267349);
    this._armorHitColor = new THREE.Color(0xd93829);
    this._armorBlockColor = new THREE.Color(0x3a88c8);

    this._buildModel();

    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;
    scene.add(this.group);

    this.updateCamera(1, true);
  }

  _buildModel() {
    this.rig = new THREE.Group();
    this.group.add(this.rig);

    // --- HORSE ---
    const horseCoatMat = new THREE.MeshStandardMaterial({
      color: 0x7a3b1e,
      roughness: 0.82,
      flatShading: true,
    });
    const horseDarkMat = new THREE.MeshStandardMaterial({
      color: 0x2b1810,
      roughness: 0.9,
      flatShading: true,
    });
    const saddleMat = new THREE.MeshStandardMaterial({
      color: 0x215c3a,
      roughness: 0.78,
      flatShading: true,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xe0b949,
      roughness: 0.35,
      metalness: 0.6,
      flatShading: true,
    });

    const horseBody = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.92, 2.25), horseCoatMat);
    horseBody.position.set(0, 1.38, 0);
    horseBody.castShadow = true;
    horseBody.receiveShadow = true;
    this.rig.add(horseBody);

    const saddleCloth = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.36, 1.05), saddleMat);
    saddleCloth.position.set(0, 1.72, -0.05);
    this.rig.add(saddleCloth);

    const saddleTrim = new THREE.Mesh(new THREE.BoxGeometry(1.07, 0.08, 1.08), goldMat);
    saddleTrim.position.set(0, 1.55, -0.05);
    this.rig.add(saddleTrim);

    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.98, 0.56), horseCoatMat);
    neck.position.set(0, 2.02, 0.92);
    neck.rotation.x = 0.42;
    neck.castShadow = true;
    this.rig.add(neck);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.42, 0.85), horseCoatMat);
    head.position.set(0, 2.42, 1.38);
    head.rotation.x = 0.25;
    head.castShadow = true;
    this.rig.add(head);

    const mane = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.92, 0.2), horseDarkMat);
    mane.position.set(0, 2.15, 0.72);
    mane.rotation.x = 0.42;
    this.rig.add(mane);

    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.85, 0.18), horseDarkMat);
    tail.position.set(0, 1.25, -1.24);
    tail.rotation.x = -0.35;
    this.rig.add(tail);

    const legGeo = new THREE.BoxGeometry(0.22, 1.15, 0.24);
    legGeo.translate(0, -0.52, 0);
    const legOffsets = [
      { x: -0.32, z: 0.78, phase: 0 },
      { x: 0.32, z: 0.78, phase: Math.PI },
      { x: -0.32, z: -0.78, phase: Math.PI },
      { x: 0.32, z: -0.78, phase: 0 },
    ];
    legOffsets.forEach(({ x, z, phase }) => {
      const leg = new THREE.Mesh(legGeo, horseCoatMat);
      leg.position.set(x, 1.1, z);
      leg.castShadow = true;
      this.rig.add(leg);
      this._legs.push({ mesh: leg, phase });
    });

    // --- RIDER (Shu Commander) ---
    this.armorMat = new THREE.MeshStandardMaterial({
      color: this._armorBaseColor.clone(),
      roughness: 0.55,
      metalness: 0.25,
      flatShading: true,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xe3b892,
      roughness: 0.75,
      flatShading: true,
    });
    const capeMat = new THREE.MeshStandardMaterial({
      color: 0xb83028,
      roughness: 0.82,
      side: THREE.DoubleSide,
      flatShading: true,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xd0d8e0,
      roughness: 0.3,
      metalness: 0.75,
      flatShading: true,
    });

    this.rider = new THREE.Group();
    this.rider.position.set(0, 1.88, -0.06);
    this.rig.add(this.rider);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.88, 0.44), this.armorMat);
    torso.position.y = 0.48;
    torso.castShadow = true;
    this.rider.add(torso);

    const pauldronGeo = new THREE.BoxGeometry(0.28, 0.24, 0.48);
    const leftPauldron = new THREE.Mesh(pauldronGeo, goldMat);
    leftPauldron.position.set(-0.44, 0.78, 0);
    const rightPauldron = new THREE.Mesh(pauldronGeo, goldMat);
    rightPauldron.position.set(0.44, 0.78, 0);
    this.rider.add(leftPauldron, rightPauldron);

    const riderHead = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.38, 0.36), skinMat);
    riderHead.position.y = 1.12;
    riderHead.castShadow = true;
    this.rider.add(riderHead);

    const helmet = new THREE.Mesh(new THREE.ConeGeometry(0.29, 0.34, 6), goldMat);
    helmet.position.y = 1.4;
    helmet.castShadow = true;
    this.rider.add(helmet);

    const plume = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.32, 0.26), capeMat);
    plume.position.set(0, 1.56, -0.14);
    this.rider.add(plume);

    const cloak = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.05, 0.08), capeMat);
    cloak.position.set(0, 0.36, -0.34);
    cloak.rotation.x = 0.26;
    cloak.castShadow = true;
    this.rider.add(cloak);

    // Weapon pivot at right shoulder for procedural melee swing & block guard pose
    this.weaponPivot = new THREE.Group();
    this.weaponPivot.position.set(0.56, 0.72, 0.12);
    this.rider.add(this.weaponPivot);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 3.3, 6), horseDarkMat);
    shaft.position.set(0, 0.42, 0.35);
    shaft.rotation.x = 0.45;
    this.weaponPivot.add(shaft);

    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.78, 0.24), steelMat);
    blade.position.set(0, 1.82, 1.08);
    blade.rotation.x = 0.45;
    this.weaponPivot.add(blade);

    // Subtle guard-arc visual shown only while holding Block
    const guardArcGeo = new THREE.TorusGeometry(0.85, 0.055, 6, 16, Math.PI);
    const guardArcMat = new THREE.MeshStandardMaterial({
      color: 0x76c7ff,
      emissive: 0x2b74b8,
      emissiveIntensity: 0.75,
      transparent: true,
      opacity: 0.78,
      flatShading: true,
    });
    this.blockArc = new THREE.Mesh(guardArcGeo, guardArcMat);
    this.blockArc.position.set(0, 0.68, 0.78);
    this.blockArc.rotation.z = Math.PI;
    this.blockArc.visible = false;
    this.rider.add(this.blockArc);
  }

  /**
   * Triggers a brief, lightweight camera micro-shake on sword impact.
   */
  triggerHitShake(intensity = 0.16) {
    this.cameraShakeTimer = 0.1;
    this.cameraShakeIntensity = Math.max(this.cameraShakeIntensity, intensity);
  }

  /**
   * Attempts to trigger a melee attack if alive and off cooldown.
   */
  tryAttack() {
    if (!this.alive || this.attackTimer > 0) return false;
    this.attackTimer = this.attackCooldown;
    this.swingTimer = this.swingDuration;
    return true;
  }

  /**
   * Applies incoming damage to the commander.
   * Blocking reduces damage according to CombatConfig.commander.blockDamageMultiplier.
   */
  takeDamage(rawAmount) {
    if (!this.alive || rawAmount <= 0) {
      return { applied: 0, blocked: false, defeated: false };
    }

    const blocked = this.isBlocking;
    const applied = Math.max(
      1,
      Math.round(blocked ? rawAmount * this.blockDamageMultiplier : rawAmount)
    );

    this.hp = Math.max(0, this.hp - applied);
    this.hitFlashTimer = this.hitFlashDuration;
    this.triggerHitShake(blocked ? 0.08 : 0.18);

    let defeated = false;
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
      this.isBlocking = false;
      defeated = true;
    }

    return { applied, blocked, defeated };
  }

  update(dt, elapsed, input) {
    if (this.attackTimer > 0) {
      this.attackTimer = Math.max(0, this.attackTimer - dt);
    }
    if (this.swingTimer > 0) {
      this.swingTimer = Math.max(0, this.swingTimer - dt);
    }
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    }
    if (this.cameraShakeTimer > 0) {
      this.cameraShakeTimer = Math.max(0, this.cameraShakeTimer - dt);
      if (this.cameraShakeTimer === 0) this.cameraShakeIntensity = 0;
    }

    this.isBlocking = this.alive && Boolean(input.isBlocking);

    this.cameraYaw -= input.camDeltaYaw;
    this.cameraPitch = THREE.MathUtils.clamp(
      this.cameraPitch + input.camDeltaPitch,
      0.14,
      1.12
    );

    if (this.alive) {
      const forwardInput = -input.moveY;
      const rightInput = input.moveX;
      const mag = Math.min(1, Math.hypot(rightInput, forwardInput));

      if (mag > 0.04) {
        const forwardX = Math.sin(this.cameraYaw);
        const forwardZ = Math.cos(this.cameraYaw);
        const rightX = -Math.cos(this.cameraYaw);
        const rightZ = Math.sin(this.cameraYaw);

        const dirX = forwardX * forwardInput + rightX * rightInput;
        const dirZ = forwardZ * forwardInput + rightZ * rightInput;
        const len = Math.hypot(dirX, dirZ) || 1;
        const normX = dirX / len;
        const normZ = dirZ / len;

        const targetYaw = Math.atan2(normX, normZ);
        let diff = targetYaw - this.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.yaw += diff * Math.min(1, this.turnRate * dt);

        const speedCap = this.isBlocking
          ? this.moveSpeed * this.blockMoveFactor
          : this.moveSpeed;
        const speed = speedCap * mag;
        this.currentSpeed = speed;
        this.position.x += normX * speed * dt;
        this.position.z += normZ * speed * dt;

        const limit = BATTLEFIELD_HALF_SIZE - 8;
        this.position.x = THREE.MathUtils.clamp(this.position.x, -limit, limit);
        this.position.z = THREE.MathUtils.clamp(this.position.z, -limit, limit);
      } else {
        this.currentSpeed = THREE.MathUtils.lerp(this.currentSpeed, 0, Math.min(1, 10 * dt));
      }
    } else {
      this.currentSpeed = 0;
    }

    this.position.y = getTerrainHeight(this.position.x, this.position.z);
    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;

    const speedRatio = this.currentSpeed / this.moveSpeed;
    if (this.alive && speedRatio > 0.03) {
      this.gaitPhase += dt * (7.5 + speedRatio * 5.5);
      this.rig.position.y = Math.abs(Math.sin(this.gaitPhase)) * 0.16 * speedRatio;
      this.rig.rotation.x = Math.sin(this.gaitPhase) * 0.045 * speedRatio;
      this.rig.rotation.z = 0;
      for (let i = 0; i < this._legs.length; i++) {
        const leg = this._legs[i];
        leg.mesh.rotation.x = Math.sin(this.gaitPhase + leg.phase) * 0.55 * speedRatio;
      }
    } else if (this.alive) {
      this.rig.position.y = Math.sin(elapsed * 2.0) * 0.025;
      this.rig.rotation.x = 0;
      this.rig.rotation.z = 0;
      for (let i = 0; i < this._legs.length; i++) {
        this._legs[i].mesh.rotation.x *= Math.max(0, 1 - 10 * dt);
      }
    } else {
      this.rig.position.y = -0.2;
      this.rig.rotation.z = THREE.MathUtils.lerp(this.rig.rotation.z, 0.85, Math.min(1, 5 * dt));
    }

    if (this.swingTimer > 0) {
      const p = 1 - this.swingTimer / this.swingDuration;
      const slashWave = Math.sin(p * Math.PI);
      this.weaponPivot.rotation.set(
        slashWave * 1.42 - 0.15,
        -0.38 + p * 1.55,
        -slashWave * 0.7
      );
      this.weaponPivot.position.set(0.56 - slashWave * 0.22, 0.72, 0.12 + slashWave * 0.38);
    } else if (this.isBlocking) {
      this.weaponPivot.rotation.set(0.55, 1.15, 1.05);
      this.weaponPivot.position.set(0.24, 0.84, 0.42);
    } else {
      this.weaponPivot.rotation.set(0, 0, 0);
      this.weaponPivot.position.set(0.56, 0.72, 0.12);
    }

    this.blockArc.visible = this.isBlocking;
    if (this.hitFlashTimer > 0) {
      this.armorMat.color.copy(this._armorHitColor);
    } else if (this.isBlocking) {
      this.armorMat.color.copy(this._armorBlockColor);
    } else {
      this.armorMat.color.copy(this._armorBaseColor);
    }

    this.updateCamera(dt, false, elapsed);
  }

  updateCamera(dt, immediate, elapsed = 0) {
    const horizDist = Math.cos(this.cameraPitch) * this.cameraDistance;
    const vertOffset = Math.sin(this.cameraPitch) * this.cameraDistance + 1.8;

    const camX = this.position.x - Math.sin(this.cameraYaw) * horizDist;
    const camZ = this.position.z - Math.cos(this.cameraYaw) * horizDist;
    const rawCamY = this.position.y + vertOffset;

    const minSafeCamY = getTerrainHeight(camX, camZ) + 1.5;
    const clampedCamY = Math.max(rawCamY, minSafeCamY);

    this._desiredPos.set(camX, clampedCamY, camZ);
    this._desiredLook.set(
      this.position.x + this.cameraTargetOffset.x,
      this.position.y + this.cameraTargetOffset.y,
      this.position.z + this.cameraTargetOffset.z
    );

    if (immediate || !this._cameraInitialized) {
      this._currentCamPos.copy(this._desiredPos);
      this._currentLookAt.copy(this._desiredLook);
      this._cameraInitialized = true;
    } else {
      const alpha = 1 - Math.exp(-11 * dt);
      this._currentCamPos.lerp(this._desiredPos, alpha);
      const interpolatedFloor =
        getTerrainHeight(this._currentCamPos.x, this._currentCamPos.z) + 1.5;
      if (this._currentCamPos.y < interpolatedFloor) {
        this._currentCamPos.y = interpolatedFloor;
      }
      this._currentLookAt.lerp(this._desiredLook, alpha);
    }

    let shakeX = 0;
    let shakeY = 0;
    if (this.cameraShakeTimer > 0) {
      const decay = this.cameraShakeTimer / 0.1;
      shakeX = Math.sin(elapsed * 75) * this.cameraShakeIntensity * decay;
      shakeY = Math.cos(elapsed * 90) * this.cameraShakeIntensity * 0.65 * decay;
    }

    this.camera.position.set(
      this._currentCamPos.x + shakeX,
      Math.max(
        this._currentCamPos.y + shakeY,
        getTerrainHeight(this._currentCamPos.x, this._currentCamPos.z) + 1.5
      ),
      this._currentCamPos.z
    );
    this.camera.lookAt(this._currentLookAt);
  }
}
