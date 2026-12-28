import * as THREE from 'three';
import { getTerrainHeight } from '../world/Battlefield.js';

/**
 * InstancedMesh-backed army foundation.
 *
 * Architectural invariant (SPEC.md):
 * - Decouples logical soldier data from rendering from day one.
 * - Uses THREE.InstancedMesh (never individual meshes per soldier).
 * - Packs living soldiers contiguously into instance slots `0 .. aliveCount - 1`
 *   and maintains a synchronized `slotToSoldierId` Int32Array mapping so Phase 2
 *   death handling needs zero refactor.
 *
 * Phase 1 scope: Idle opposing armies only (50 Shu vs. 50 Wei).
 * Strictly excludes combat, pathfinding, morale, and formation commands.
 */
export class SoldierArmy {
  constructor(scene, config) {
    this.faction = config.faction; // 'shu' | 'wei'
    this.maxCount = config.count; // 50
    this.aliveCount = 0;

    // Logical soldier state array (decoupled from Three.js render instances)
    this.soldiers = [];
    // Synchronized mapping: instanceSlot (0 .. aliveCount - 1) -> logical soldier.id
    this.slotToSoldierId = new Int32Array(this.maxCount);
    this.slotToSoldierId.fill(-1);

    this.group = new THREE.Group();
    this.group.name = `Army_${this.faction}`;
    scene.add(this.group);

    this._dummy = new THREE.Object3D();

    this._initLogicalSoldiers(config);
    this._initInstancedMeshes(config.colors);
    this.syncInstances(0);
  }

  _initLogicalSoldiers({ faction, count, originZ, facingYaw, rows, cols, spacingX, spacingZ }) {
    let idx = 0;
    for (let r = 0; r < rows && idx < count; r++) {
      for (let c = 0; c < cols && idx < count; c++) {
        const x = (c - (cols - 1) * 0.5) * spacingX;
        const z = originZ + (r - (rows - 1) * 0.5) * spacingZ;
        const y = getTerrainHeight(x, z);

        this.soldiers.push({
          id: idx,
          faction,
          squadId: `${faction}_infantry_0`,
          hp: 100,
          maxHp: 100,
          x,
          y,
          z,
          yaw: facingYaw,
          state: 'idle',
          alive: true,
          phaseOffset: (r * 0.7 + c * 0.43) % (Math.PI * 2),
        });
        idx++;
      }
    }
  }

  _initInstancedMeshes(colors) {
    // 3 compact InstancedMesh layers per faction (body/armor, helmet/head, spear)
    // = 6 draw calls total for 100 soldiers across both armies.
    const bodyGeo = new THREE.BoxGeometry(0.62, 1.05, 0.38);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: colors.armor,
      roughness: 0.72,
      metalness: 0.15,
      flatShading: true,
    });
    this.bodyMesh = new THREE.InstancedMesh(bodyGeo, bodyMat, this.maxCount);
    this.bodyMesh.castShadow = true;
    this.bodyMesh.receiveShadow = true;

    const headGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.42, 6);
    const headMat = new THREE.MeshStandardMaterial({
      color: colors.helmet,
      roughness: 0.48,
      metalness: 0.35,
      flatShading: true,
    });
    this.headMesh = new THREE.InstancedMesh(headGeo, headMat, this.maxCount);
    this.headMesh.castShadow = true;

    const spearGeo = new THREE.CylinderGeometry(0.03, 0.03, 2.75, 5);
    const spearMat = new THREE.MeshStandardMaterial({
      color: colors.weapon,
      roughness: 0.65,
      metalness: 0.3,
      flatShading: true,
    });
    this.weaponMesh = new THREE.InstancedMesh(spearGeo, spearMat, this.maxCount);
    this.weaponMesh.castShadow = true;

    this.group.add(this.bodyMesh, this.headMesh, this.weaponMesh);
  }

  /**
   * Packs all living logical soldiers contiguously into slots `0 .. aliveCount - 1`,
   * keeps `slotToSoldierId` synchronized, and updates `InstancedMesh.count` + matrices.
   */
  syncInstances(elapsed) {
    let slot = 0;
    const dummy = this._dummy;

    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i];
      if (!s.alive) continue;

      this.slotToSoldierId[slot] = s.id;

      // Ground strictly to shared terrain height + subtle idle breathing bob
      const groundY = getTerrainHeight(s.x, s.z);
      s.y = groundY;
      const idleBob = Math.sin(elapsed * 2.0 + s.phaseOffset) * 0.025;

      // Body
      dummy.position.set(s.x, groundY + 0.56 + idleBob, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this.bodyMesh.setMatrixAt(slot, dummy.matrix);

      // Head / Helmet
      dummy.position.set(s.x, groundY + 1.3 + idleBob, s.z);
      dummy.updateMatrix();
      this.headMesh.setMatrixAt(slot, dummy.matrix);

      // Upright spear held at soldier's right side
      const cosY = Math.cos(s.yaw);
      const sinY = Math.sin(s.yaw);
      const spearX = s.x + cosY * 0.42 + sinY * 0.12;
      const spearZ = s.z - sinY * 0.42 + cosY * 0.12;
      dummy.position.set(spearX, groundY + 1.42 + idleBob * 0.5, spearZ);
      dummy.rotation.set(0.06, s.yaw, 0);
      dummy.updateMatrix();
      this.weaponMesh.setMatrixAt(slot, dummy.matrix);

      slot++;
    }

    // Clear trailing slot mappings beyond aliveCount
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
  }

  update(elapsed) {
    this.syncInstances(elapsed);
  }
}

/**
 * Spawns both opposing Phase 1 idle armies: Shu (50) facing North, Wei (50) facing South.
 */
export function createOpposingArmies(scene) {
  const shuArmy = new SoldierArmy(scene, {
    faction: 'shu',
    count: 50,
    originZ: 24,
    facingYaw: Math.PI, // Facing -Z (North)
    rows: 5,
    cols: 10,
    spacingX: 2.4,
    spacingZ: 2.3,
    colors: {
      armor: 0x2b7a4b, // Shu emerald green
      helmet: 0xd4b254, // Brass/gold helmet
      weapon: 0x7b5b3a,
    },
  });

  const weiArmy = new SoldierArmy(scene, {
    faction: 'wei',
    count: 50,
    originZ: -24,
    facingYaw: 0, // Facing +Z (South)
    rows: 5,
    cols: 10,
    spacingX: 2.4,
    spacingZ: 2.3,
    colors: {
      armor: 0x25477d, // Wei imperial navy blue
      helmet: 0xaab6c6, // Steel helmet
      weapon: 0x5c4a3c,
    },
  });

  return { shuArmy, weiArmy };
}
