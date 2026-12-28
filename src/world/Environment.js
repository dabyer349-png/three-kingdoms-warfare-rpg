import * as THREE from 'three';
import { getTerrainHeight } from './Battlefield.js';

/**
 * Deterministic PRNG (Mulberry32) so prop placement is reproducible across runs.
 */
function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a procedural banner texture with faction kanji ("蜀" / "魏") using Canvas2D.
 * Zero external assets.
 */
function createBannerTexture(label, bgHex, borderHex, textHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 128, 256);

  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 112, 240);

  ctx.fillStyle = textHex;
  ctx.font = 'bold 76px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 64, 128);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createMilitaryTent(accentColor) {
  const tent = new THREE.Group();

  const canvasMat = new THREE.MeshStandardMaterial({
    color: 0xd9cfb8,
    roughness: 0.9,
    flatShading: true,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.8,
    flatShading: true,
  });

  // Base walls (sunk slightly at y=0 so sloped ground never leaves a floating gap)
  const body = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.2, 3.6), canvasMat);
  body.position.y = 0.8;
  body.castShadow = true;
  body.receiveShadow = true;
  tent.add(body);

  // Pitched roof pyramid
  const roof = new THREE.Mesh(new THREE.ConeGeometry(3.6, 2.1, 4), trimMat);
  roof.rotation.y = Math.PI / 4;
  roof.position.y = 2.9;
  roof.castShadow = true;
  roof.receiveShadow = true;
  tent.add(roof);

  // Entrance dark opening
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x26211c, roughness: 1 });
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.5, 0.15), doorMat);
  door.position.set(0, 0.75, 1.8);
  tent.add(door);

  return tent;
}

function createArmyFlag(bannerTexture, trimColor) {
  const flagGroup = new THREE.Group();

  const poleMat = new THREE.MeshStandardMaterial({ color: 0x4b382a, roughness: 0.85 });
  const finialMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.4, metalness: 0.5 });

  // Pole (extends slightly below y=0 to stay firmly rooted on slopes)
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 7.6, 6), poleMat);
  pole.position.y = 3.5;
  pole.castShadow = true;
  flagGroup.add(pole);

  // Horizontal crossbar at top
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.9, 6), poleMat);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0.85, 6.95, 0);
  flagGroup.add(bar);

  // Spear finial
  const finial = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.55, 5), finialMat);
  finial.position.y = 7.5;
  flagGroup.add(finial);

  // Hanging vertical banner
  const bannerGeo = new THREE.PlaneGeometry(1.6, 3.2, 1, 4);
  const bannerMat = new THREE.MeshStandardMaterial({
    map: bannerTexture,
    side: THREE.DoubleSide,
    roughness: 0.75,
  });
  const banner = new THREE.Mesh(bannerGeo, bannerMat);
  banner.position.set(0.9, 5.25, 0);
  banner.castShadow = true;
  flagGroup.add(banner);

  // Small base mound / collar
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.36, 0.35, 6),
    new THREE.MeshStandardMaterial({ color: trimColor, roughness: 0.8 })
  );
  collar.position.y = 0.1;
  flagGroup.add(collar);

  return { group: flagGroup, banner };
}

/**
 * Sets up atmospheric lighting, sky/fog, instanced trees, military tents,
 * and Shu/Wei army flags — all grounded via getTerrainHeight(x, z).
 */
export function createEnvironment(scene) {
  // Warm late-afternoon Three Kingdoms battlefield sky & fog
  const skyColor = new THREE.Color(0x9fc5db);
  scene.background = skyColor;
  scene.fog = new THREE.FogExp2(0xaac7d6, 0.0052);

  // Lighting
  const hemiLight = new THREE.HemisphereLight(0xd9efff, 0x4d5d38, 0.85);
  hemiLight.position.set(0, 80, 0);
  scene.add(hemiLight);

  const ambientLight = new THREE.AmbientLight(0xfff4e0, 0.28);
  scene.add(ambientLight);

  const sunLight = new THREE.DirectionalLight(0xfff1d6, 1.55);
  sunLight.position.set(48, 72, 36);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 210;
  const d = 72;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);

  const envGroup = new THREE.Group();
  envGroup.name = 'EnvironmentProps';
  scene.add(envGroup);

  // 1. Procedural low-poly trees via InstancedMesh (2 draw calls total for all trees)
  const rng = createRng(208); // Battle of Red Cliffs year seed
  const treePositions = [];
  const targetTrees = 52;
  let attempts = 0;

  while (treePositions.length < targetTrees && attempts < 400) {
    attempts++;
    const angle = rng() * Math.PI * 2;
    const radius = 44 + rng() * 64;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    // Keep central army & camp corridor clear
    if (Math.abs(x) < 28 && Math.abs(z) < 52) continue;

    const scale = 0.85 + rng() * 0.65;
    treePositions.push({ x, z, scale, rotY: rng() * Math.PI * 2 });
  }

  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.42, 2.8, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4028, roughness: 0.95, flatShading: true });
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
  trunkMesh.castShadow = true;
  trunkMesh.receiveShadow = true;

  const crownGeo = new THREE.ConeGeometry(2.1, 5.2, 7);
  const crownMat = new THREE.MeshStandardMaterial({ color: 0x2d5a2e, roughness: 0.88, flatShading: true });
  const crownMesh = new THREE.InstancedMesh(crownGeo, crownMat, treePositions.length);
  crownMesh.castShadow = true;
  crownMesh.receiveShadow = true;

  const dummy = new THREE.Object3D();
  treePositions.forEach((tree, i) => {
    const groundY = getTerrainHeight(tree.x, tree.z);

    dummy.position.set(tree.x, groundY + 1.15 * tree.scale, tree.z);
    dummy.rotation.set(0, tree.rotY, 0);
    dummy.scale.setScalar(tree.scale);
    dummy.updateMatrix();
    trunkMesh.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tree.x, groundY + 4.3 * tree.scale, tree.z);
    dummy.updateMatrix();
    crownMesh.setMatrixAt(i, dummy.matrix);
  });

  trunkMesh.instanceMatrix.needsUpdate = true;
  crownMesh.instanceMatrix.needsUpdate = true;
  envGroup.add(trunkMesh, crownMesh);

  // 2. Military Tents — Shu Camp (South, +Z) & Wei Camp (North, -Z)
  const shuTentCoords = [
    { x: -16, z: 46, rotY: Math.PI + 0.15 },
    { x: -8, z: 50, rotY: Math.PI },
    { x: 10, z: 49, rotY: Math.PI - 0.12 },
    { x: 18, z: 45, rotY: Math.PI - 0.25 },
  ];

  const weiTentCoords = [
    { x: -17, z: -46, rotY: 0.2 },
    { x: -9, z: -50, rotY: 0.05 },
    { x: 9, z: -50, rotY: -0.05 },
    { x: 17, z: -46, rotY: -0.2 },
  ];

  shuTentCoords.forEach(({ x, z, rotY }) => {
    const tent = createMilitaryTent(0x276e47);
    tent.position.set(x, getTerrainHeight(x, z), z);
    tent.rotation.y = rotY;
    envGroup.add(tent);
  });

  weiTentCoords.forEach(({ x, z, rotY }) => {
    const tent = createMilitaryTent(0x26467a);
    tent.position.set(x, getTerrainHeight(x, z), z);
    tent.rotation.y = rotY;
    envGroup.add(tent);
  });

  // 3. Shu & Wei Army Flags
  const shuBannerTex = createBannerTexture('蜀', '#1f663f', '#e5c158', '#f9e79f');
  const weiBannerTex = createBannerTexture('魏', '#1f3b6e', '#d6dde8', '#f2f5fa');

  const animatedFlags = [];

  const shuFlagCoords = [
    { x: -14, z: 32, rotY: 0.2 },
    { x: 0, z: 37, rotY: 0 },
    { x: 14, z: 32, rotY: -0.2 },
  ];

  const weiFlagCoords = [
    { x: -14, z: -32, rotY: Math.PI - 0.2 },
    { x: 0, z: -37, rotY: Math.PI },
    { x: 14, z: -32, rotY: Math.PI + 0.2 },
  ];

  shuFlagCoords.forEach(({ x, z, rotY }, idx) => {
    const flag = createArmyFlag(shuBannerTex, 0x276e47);
    flag.group.position.set(x, getTerrainHeight(x, z), z);
    flag.group.rotation.y = rotY;
    envGroup.add(flag.group);
    animatedFlags.push({ banner: flag.banner, phase: idx * 1.1 });
  });

  weiFlagCoords.forEach(({ x, z, rotY }, idx) => {
    const flag = createArmyFlag(weiBannerTex, 0x26467a);
    flag.group.position.set(x, getTerrainHeight(x, z), z);
    flag.group.rotation.y = rotY;
    envGroup.add(flag.group);
    animatedFlags.push({ banner: flag.banner, phase: idx * 1.1 + 2.2 });
  });

  return {
    group: envGroup,
    update(elapsed) {
      for (let i = 0; i < animatedFlags.length; i++) {
        const f = animatedFlags[i];
        f.banner.rotation.y = Math.sin(elapsed * 2.2 + f.phase) * 0.16;
      }
    },
  };
}
