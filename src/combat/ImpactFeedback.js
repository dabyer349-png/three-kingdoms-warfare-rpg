import * as THREE from 'three';

/**
 * Lightweight P2 Combat Impact Feedback (zero per-frame allocations):
 * 1. HitSparkPool: Fixed-size InstancedMesh burst sparks at sword-hit positions.
 * 2. DamageNumberPool: Pre-allocated DOM pool projecting 3D world hits to screen coordinates.
 */
export class HitSparkPool {
  constructor(scene, capacity = 36) {
    this.capacity = capacity;
    this.cursor = 0;
    this.sparks = [];

    for (let i = 0; i < capacity; i++) {
      this.sparks.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        duration: 0.24,
      });
    }

    const geo = new THREE.OctahedronGeometry(0.18, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffe07d,
      transparent: true,
      opacity: 0.92,
    });

    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'HitSparkPool';
    scene.add(this.mesh);

    this._dummy = new THREE.Object3D();
  }

  spawnBurst(x, y, z, count = 4) {
    for (let k = 0; k < count; k++) {
      const s = this.sparks[this.cursor];
      this.cursor = (this.cursor + 1) % this.capacity;
      const angle = (k / count) * Math.PI * 2 + (this.cursor * 0.7);
      const speed = 2.4 + (k % 2) * 1.2;
      s.active = true;
      s.x = x;
      s.y = y + 1.05;
      s.z = z;
      s.vx = Math.cos(angle) * speed;
      s.vy = 2.6 + (k % 3) * 0.7;
      s.vz = Math.sin(angle) * speed;
      s.age = 0;
      s.duration = 0.22;
    }
  }

  update(dt) {
    let activeCount = 0;
    const dummy = this._dummy;

    for (let i = 0; i < this.capacity; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;

      s.age += dt;
      if (s.age >= s.duration) {
        s.active = false;
        continue;
      }

      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.vy -= 9.5 * dt;

      const t = s.age / s.duration;
      const scale = Math.max(0.05, 1.15 - t);
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(t * 8, t * 10, 0);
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

export class DamageNumberPool {
  constructor(containerEl, capacity = 16) {
    this.containerEl = containerEl;
    this.capacity = capacity;
    this.cursor = 0;
    this.items = [];
    this._projVec = new THREE.Vector3();

    for (let i = 0; i < capacity; i++) {
      const el = document.createElement('div');
      el.className = 'dmg-num';
      this.containerEl.appendChild(el);
      this.items.push({
        el,
        active: false,
        x: 0,
        y: 0,
        z: 0,
        age: 0,
        duration: 0.65,
      });
    }
  }

  spawn(x, y, z, text, variant = 'hit') {
    const item = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.capacity;

    item.active = true;
    item.x = x;
    item.y = y + 1.85;
    item.z = z;
    item.age = 0;
    item.duration = variant === 'kill' ? 0.78 : 0.62;

    item.el.textContent = text;
    item.el.className = `dmg-num ${variant}`;
    item.el.style.opacity = '1';
  }

  update(dt, camera) {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const v = this._projVec;

    for (let i = 0; i < this.capacity; i++) {
      const item = this.items[i];
      if (!item.active) continue;

      item.age += dt;
      if (item.age >= item.duration) {
        item.active = false;
        item.el.style.opacity = '0';
        continue;
      }

      const t = item.age / item.duration;
      v.set(item.x, item.y + t * 1.4, item.z);
      v.project(camera);

      // Hide if behind camera
      if (v.z > 1) {
        item.el.style.opacity = '0';
        continue;
      }

      const sx = (v.x * 0.5 + 0.5) * width;
      const sy = (-v.y * 0.5 + 0.5) * height;
      const alpha = t < 0.65 ? 1 : Math.max(0, 1 - (t - 0.65) / 0.35);

      item.el.style.opacity = alpha.toFixed(2);
      item.el.style.transform = `translate3d(${(sx - 18).toFixed(1)}px, ${(sy - 12).toFixed(1)}px, 0)`;
    }
  }
}
