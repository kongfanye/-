import * as THREE from 'three';

/**
 * Deterministic fast 32-bit PRNG (Mulberry32) so procedural tree, snow drifts,
 * ornaments, and gift placements reproduce consistently across runs.
 */
export function createPRNG(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash3(x: number, y: number, z: number): number {
  const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123;
  return h - Math.floor(h);
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Smooth 3D value noise [-1, 1] for organic terrain snowdrifts, bark displacement,
 * and branch perturbations.
 */
export function valueNoise3D(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);

  const fx = fade(x - ix);
  const fy = fade(y - iy);
  const fz = fade(z - iz);

  const n000 = hash3(ix, iy, iz);
  const n100 = hash3(ix + 1, iy, iz);
  const n010 = hash3(ix, iy + 1, iz);
  const n110 = hash3(ix + 1, iy + 1, iz);
  const n001 = hash3(ix, iy, iz + 1);
  const n101 = hash3(ix + 1, iy, iz + 1);
  const n011 = hash3(ix, iy + 1, iz + 1);
  const n111 = hash3(ix + 1, iy + 1, iz + 1);

  const nx00 = lerp(n000, n100, fx);
  const nx10 = lerp(n010, n110, fx);
  const nx01 = lerp(n001, n101, fx);
  const nx11 = lerp(n011, n111, fx);

  const nxy0 = lerp(nx00, nx10, fy);
  const nxy1 = lerp(nx01, nx11, fy);

  return lerp(nxy0, nxy1, fz) * 2.0 - 1.0;
}

export function fbm2D(x: number, z: number, octaves = 4): number {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1.0;
  let norm = 0;

  for (let i = 0; i < octaves; i++) {
    value += amplitude * valueNoise3D(x * frequency, 13.7 * i, z * frequency);
    norm += amplitude;
    amplitude *= 0.5;
    frequency *= 2.05;
  }
  return value / norm;
}

/**
 * Maps any tree element (heightNorm, azimuth, random seed) onto a 3-arm
 * logarithmic spiral galaxy nebula target position for smooth GPU morphing.
 */
export function computeNebulaPosition(
  rng: () => number,
  armHint?: number,
  out = new THREE.Vector3()
): { pos: THREE.Vector3; armPhase: number } {
  const arms = 3;
  const armIndex = armHint !== undefined ? armHint % arms : Math.floor(rng() * arms);
  // Radial distribution leaving a 0.64m inner jewel eye so the Crystal Star core shines visibly!
  const u = rng();
  const radius = 0.64 + Math.pow(u, 1.30) * 6.45;
  const spinAngle = radius * 1.32;
  const armBaseAngle = (armIndex / arms) * Math.PI * 2;
  const scatterAngle = (rng() - 0.5) * (0.42 + 0.25 / (0.35 + radius * 0.4));
  const theta = armBaseAngle + spinAngle + scatterAngle;

  // Vertical galactic disc thickness: thicker bulge at core, thin warped disc outside
  const bulgeSigma = 0.95 * Math.exp(-radius * 0.42) + 0.16;
  const gauss = (rng() + rng() + rng() - 1.5) * 0.9;
  const discWarp = Math.sin(theta * 2.0 + radius * 0.5) * 0.18 * (radius / 6.5);
  const y = 4.0 + gauss * bulgeSigma + discWarp;

  // Tilt galaxy plane slightly (~18 deg) so it looks dramatic from hero camera
  const rawX = Math.cos(theta) * radius;
  const rawZ = Math.sin(theta) * radius;
  const tilt = 0.31;
  const tiltedY = (y - 4.0) * Math.cos(tilt) - rawZ * Math.sin(tilt) + 4.05;
  const tiltedZ = (y - 4.0) * Math.sin(tilt) + rawZ * Math.cos(tilt);

  out.set(rawX, tiltedY, tiltedZ);
  const armPhase = (armIndex / arms) + u * 0.33;
  return { pos: out, armPhase };
}
