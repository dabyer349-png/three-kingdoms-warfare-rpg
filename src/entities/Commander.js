import * as THREE from 'three';
import { BATTLEFIELD_HALF_SIZE, getTerrainHeight } from '../world/Battlefield.js';

/**
 * Low-poly mounted player commander with visually distinguishable horse and rider,
 * touch-driven movement, procedural gait bob, and terrain-clamped third-person follow camera.
 * Phase 1: No jumping, no dismounting, no combat actions.
 */
export class Commander {
  constructor(scene, camera) {
    this.camera = camera;
    this.group = new THREE.Group();
    this.group.name = 'PlayerCommander';

    // Spawn ahead of Shu vanguard facing north (-Z) toward Wei army
    this.position = new THREE.Vector3(0, getTerrainHeight(0, 14), 14);
    this.yaw = Math.PI; // Facing -Z (north)
    this.moveSpeed = 13.5;
    this.turnRate = 8.0;
    this.currentSpeed = 0;
    this.gaitPhase = 0;

    // Third-person camera orbit parameters
    this.cameraYaw = Math.PI; // Behind commander looking north (-Z)
    this.cameraPitch = 0.36; // Elevation angle in radians
    this.cameraDistance = 11.5;
    this.cameraTargetOffset = new THREE.Vector3(0, 2.5, 0);
    this._currentCamPos = new THREE.Vector3();
    this._currentLookAt = new THREE.Vector3();
    this._cameraInitialized = false;

    this._legs = [];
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
      color: 0x7a3b1e, // Chestnut bay
      roughness: 0.82,
      flatShading: true,
    });
    const horseDarkMat = new THREE.MeshStandardMaterial({
      color: 0x2b1810, // Mane, tail, hooves
      roughness: 0.9,
      flatShading: true,
    });
    const saddleMat = new THREE.MeshStandardMaterial({
      color: 0x215c3a, // Shu emerald saddlecloth
      roughness: 0.78,
      flatShading: true,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xe0b949,
      roughness: 0.35,
      metalness: 0.6,
      flatShading: true,
    });

    // Horse torso
    const horseBody = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.92, 2.25), horseCoatMat);
    horseBody.position.set(0, 1.38, 0);
    horseBody.castShadow = true;
    horseBody.receiveShadow = true;
    this.rig.add(horseBody);

    // Saddlecloth & saddle
    const saddleCloth = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.36, 1.05), saddleMat);
    saddleCloth.position.set(0, 1.72, -0.05);
    this.rig.add(saddleCloth);

    const saddleTrim = new THREE.Mesh(new THREE.BoxGeometry(1.07, 0.08, 1.08), goldMat);
    saddleTrim.position.set(0, 1.55, -0.05);
    this.rig.add(saddleTrim);

    // Horse neck & head (oriented toward +Z in local space)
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

    // Horse legs (4 pivoting legs for procedural trot/gallop)
    const legGeo = new THREE.BoxGeometry(0.22, 1.15, 0.24);
    legGeo.translate(0, -0.52, 0); // Pivot at hip/shoulder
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
    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x267349, // Shu emerald armor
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
      color: 0xb83028, // Crimson commander cloak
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

    const rider = new THREE.Group();
    rider.position.set(0, 1.88, -0.06);
    this.rig.add(rider);

    // Torso
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.88, 0.44), armorMat);
    torso.position.y = 0.48;
    torso.castShadow = true;
    rider.add(torso);

    // Shoulder pauldrons (gold-trimmed)
    const pauldronGeo = new THREE.BoxGeometry(0.28, 0.24, 0.48);
    const leftPauldron = new THREE.Mesh(pauldronGeo, goldMat);
    leftPauldron.position.set(-0.44, 0.78, 0);
    const rightPauldron = new THREE.Mesh(pauldronGeo, goldMat);
    rightPauldron.position.set(0.44, 0.78, 0);
    rider.add(leftPauldron, rightPauldron);

    // Rider head & helmet with plume
    const riderHead = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.38, 0.36), skinMat);
    riderHead.position.y = 1.12;
    riderHead.castShadow = true;
    rider.add(riderHead);

    const helmet = new THREE.Mesh(new THREE.ConeGeometry(0.29, 0.34, 6), goldMat);
    helmet.position.y = 1.4;
    helmet.castShadow = true;
    rider.add(helmet);

    const plume = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.32, 0.26), capeMat);
    plume.position.set(0, 1.56, -0.14);
    rider.add(plume);

    // Flowing commander cloak
    const cloak = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.05, 0.08), capeMat);
    cloak.position.set(0, 0.36, -0.34);
    cloak.rotation.x = 0.26;
    cloak.castShadow = true;
    rider.add(cloak);

    // Long polearm / Guandao held at the right side (visual prop only in Phase 1)
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 3.3, 6), horseDarkMat);
    shaft.position.set(0.56, 0.85, 0.35);
    shaft.rotation.x = 0.45;
    rider.add(shaft);

    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.72, 0.22), steelMat);
    blade.position.set(0.56, 2.22, 1.05);
    blade.rotation.x = 0.45;
    rider.add(blade);
  }

  /**
   * Updates commander movement, procedural motion, terrain snapping, and follow camera.
   * @param {number} dt
   * @param {number} elapsed
   * @param {{ moveX: number, moveY: number, camDeltaYaw: number, camDeltaPitch: number }} input
   */
  update(dt, elapsed, input) {
    // 1. Apply camera touch-drag deltas
    this.cameraYaw -= input.camDeltaYaw;
    this.cameraPitch = THREE.MathUtils.clamp(
      this.cameraPitch + input.camDeltaPitch,
      0.14,
      1.12
    );

    // 2. Compute camera-relative movement vector from left joystick
    // Joystick: moveX (+right), moveY (+down on screen, so -moveY is forward)
    const forwardInput = -input.moveY;
    const rightInput = input.moveX;
    const mag = Math.min(1, Math.hypot(rightInput, forwardInput));

    if (mag > 0.04) {
      // Camera forward on XZ plane points toward (sin(cameraYaw), cos(cameraYaw))
      const forwardX = Math.sin(this.cameraYaw);
      const forwardZ = Math.cos(this.cameraYaw);
      // Right vector = forward x up = (-cos(cameraYaw), sin(cameraYaw))
      const rightX = -Math.cos(this.cameraYaw);
      const rightZ = Math.sin(this.cameraYaw);

      const dirX = forwardX * forwardInput + rightX * rightInput;
      const dirZ = forwardZ * forwardInput + rightZ * rightInput;
      const len = Math.hypot(dirX, dirZ) || 1;
      const normX = dirX / len;
      const normZ = dirZ / len;

      // Smoothly rotate commander toward movement heading
      const targetYaw = Math.atan2(normX, normZ);
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, this.turnRate * dt);

      const speed = this.moveSpeed * mag;
      this.currentSpeed = speed;
      this.position.x += normX * speed * dt;
      this.position.z += normZ * speed * dt;

      // Keep inside battlefield perimeter
      const limit = BATTLEFIELD_HALF_SIZE - 8;
      this.position.x = THREE.MathUtils.clamp(this.position.x, -limit, limit);
      this.position.z = THREE.MathUtils.clamp(this.position.z, -limit, limit);
    } else {
      this.currentSpeed = THREE.MathUtils.lerp(this.currentSpeed, 0, Math.min(1, 10 * dt));
    }

    // 3. Snap strictly to shared deterministic terrain height
    this.position.y = getTerrainHeight(this.position.x, this.position.z);
    this.group.position.copy(this.position);
    this.group.rotation.y = this.yaw;

    // 4. Procedural gait bob & leg swing
    const speedRatio = this.currentSpeed / this.moveSpeed;
    if (speedRatio > 0.03) {
      this.gaitPhase += dt * (7.5 + speedRatio * 5.5);
      this.rig.position.y = Math.abs(Math.sin(this.gaitPhase)) * 0.16 * speedRatio;
      this.rig.rotation.x = Math.sin(this.gaitPhase) * 0.045 * speedRatio;
      for (let i = 0; i < this._legs.length; i++) {
        const leg = this._legs[i];
        leg.mesh.rotation.x = Math.sin(this.gaitPhase + leg.phase) * 0.55 * speedRatio;
      }
    } else {
      // Subtle breathing idle motion
      this.rig.position.y = Math.sin(elapsed * 2.0) * 0.025;
      this.rig.rotation.x = 0;
      for (let i = 0; i < this._legs.length; i++) {
        this._legs[i].mesh.rotation.x *= Math.max(0, 1 - 10 * dt);
      }
    }

    // 5. Update smooth third-person follow camera
    this.updateCamera(dt, false);
  }

  updateCamera(dt, immediate) {
    const horizDist = Math.cos(this.cameraPitch) * this.cameraDistance;
    const vertOffset = Math.sin(this.cameraPitch) * this.cameraDistance + 1.8;

    const camX = this.position.x - Math.sin(this.cameraYaw) * horizDist;
    const camZ = this.position.z - Math.cos(this.cameraYaw) * horizDist;
    const rawCamY = this.position.y + vertOffset;

    // Strict terrain-height clamping to prevent ground clipping
    const minSafeCamY = getTerrainHeight(camX, camZ) + 1.5;
    const clampedCamY = Math.max(rawCamY, minSafeCamY);

    const desiredPos = new THREE.Vector3(camX, clampedCamY, camZ);
    const desiredLook = new THREE.Vector3(
      this.position.x + this.cameraTargetOffset.x,
      this.position.y + this.cameraTargetOffset.y,
      this.position.z + this.cameraTargetOffset.z
    );

    if (immediate || !this._cameraInitialized) {
      this._currentCamPos.copy(desiredPos);
      this._currentLookAt.copy(desiredLook);
      this._cameraInitialized = true;
    } else {
      const alpha = 1 - Math.exp(-11 * dt);
      this._currentCamPos.lerp(desiredPos, alpha);
      // Re-clamp after lerp so interpolated camera never dips below terrain
      const interpolatedFloor =
        getTerrainHeight(this._currentCamPos.x, this._currentCamPos.z) + 1.5;
      if (this._currentCamPos.y < interpolatedFloor) {
        this._currentCamPos.y = interpolatedFloor;
      }
      this._currentLookAt.lerp(desiredLook, alpha);
    }

    this.camera.position.copy(this._currentCamPos);
    this.camera.lookAt(this._currentLookAt);
  }
}
