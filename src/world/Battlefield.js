import * as THREE from 'three';

export const BATTLEFIELD_SIZE = 240;
export const BATTLEFIELD_HALF_SIZE = BATTLEFIELD_SIZE * 0.5;

/**
 * Deterministic terrain height function shared across the battlefield,
 * environment props, mounted commander, soldier instances, and camera clamping.
 *
 * Keeps the central valley gently sloped for clear army sightlines while
 * rising smoothly into low-poly foothills along the outer flanks.
 */
export function getTerrainHeight(x, z) {
  const gentleRoll =
    Math.sin(x * 0.032) * 1.15 +
    Math.cos(z * 0.028) * 1.05 +
    Math.sin((x + z) * 0.019) * 0.85;

  const detail = Math.cos(x * 0.085 - z * 0.07) * 0.28;

  // Raise outer flanks subtly like a natural river-valley battlefield
  const distFromCenter = Math.hypot(x, z);
  const rimFactor = Math.max(0, (distFromCenter - 58) / 62);
  const flankRise = rimFactor * rimFactor * 5.2;

  return gentleRoll + detail + flankRise;
}

/**
 * Creates the low-poly sloped grassland battlefield mesh.
 */
export function createBattlefield() {
  const segments = 64;
  const geometry = new THREE.PlaneGeometry(
    BATTLEFIELD_SIZE,
    BATTLEFIELD_SIZE,
    segments,
    segments
  );
  geometry.rotateX(-Math.PI / 2);

  const posAttr = geometry.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const color = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = getTerrainHeight(x, z);
    posAttr.setY(i, y);

    // Subtle procedural grassland + central worn dirt road tint
    const roadDist = Math.abs(x - Math.sin(z * 0.025) * 6);
    const roadBlend = Math.max(0, 1 - roadDist / 11);

    // Base grassland green varied by elevation
    const elevationTint = THREE.MathUtils.clamp((y + 2.5) / 9, 0, 1);
    color.setRGB(
      0.27 + elevationTint * 0.12,
      0.44 + elevationTint * 0.11,
      0.21 + elevationTint * 0.05
    );

    if (roadBlend > 0) {
      // Blend toward dry packed-earth tone along the center valley
      color.lerp(new THREE.Color(0.54, 0.47, 0.34), roadBlend * 0.42);
    }

    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
    flatShading: true,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'BattlefieldTerrain';
  mesh.receiveShadow = true;

  return mesh;
}
