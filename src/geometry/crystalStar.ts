import * as THREE from 'three';
import { mergeCleanGeometries } from '../utils/geometry';

export interface CrystalStarResult {
  group: THREE.Group;
  outerCrystalMesh: THREE.Mesh;
  goldFiligreeMesh: THREE.Mesh;
  innerCoreMesh: THREE.Mesh;
  haloRingMesh: THREE.Mesh;
  starLight: THREE.PointLight;
  centerWorldY: number;
  update: (elapsed: number, morphProgress: number, audioTreble: number) => void;
}

/**
 * Creates a single hollow 3D faceted diamond star point (镂空棱柱星芒)
 * composed of 4 beveled crystal struts framing an open see-through diamond window,
 * plus 2 lateral depth ribs so it reads as a rich 3D architectural jewel from every angle.
 */
function createHollowCrystalPoint(
  length: number,
  baseHalfWidth: number,
  strutRadius: number,
  dir: THREE.Vector3,
  upHint: THREE.Vector3
): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];

  const tip = new THREE.Vector3(0, length, 0);
  const elbowLeft = new THREE.Vector3(-baseHalfWidth, length * 0.34, 0);
  const elbowRight = new THREE.Vector3(baseHalfWidth, length * 0.34, 0);
  const elbowFront = new THREE.Vector3(0, length * 0.30, baseHalfWidth * 0.68);
  const elbowBack = new THREE.Vector3(0, length * 0.30, -baseHalfWidth * 0.68);
  const rootLeft = new THREE.Vector3(-baseHalfWidth * 0.42, 0.04, 0);
  const rootRight = new THREE.Vector3(baseHalfWidth * 0.42, 0.04, 0);
  const rootFront = new THREE.Vector3(0, 0.04, baseHalfWidth * 0.34);
  const rootBack = new THREE.Vector3(0, 0.04, -baseHalfWidth * 0.34);

  const addStrut = (a: THREE.Vector3, b: THREE.Vector3, rA: number, rB: number) => {
    const delta = new THREE.Vector3().subVectors(b, a);
    const len = delta.length();
    // 6-sided faceted crystal prism strut
    const cyl = new THREE.CylinderGeometry(rB, rA, len, 6, 1, false);
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      delta.clone().normalize()
    );
    const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
    cyl.applyMatrix4(m);
    parts.push(cyl.toNonIndexed());
  };

  // Outer hollow diamond frame (Left & Right faceted crystal blades)
  addStrut(rootLeft, elbowLeft, strutRadius * 1.15, strutRadius * 1.05);
  addStrut(elbowLeft, tip, strutRadius * 1.05, strutRadius * 0.32);
  addStrut(rootRight, elbowRight, strutRadius * 1.15, strutRadius * 1.05);
  addStrut(elbowRight, tip, strutRadius * 1.05, strutRadius * 0.32);

  // 3D front/back hollow cage facets (leaving clear open diamond core!)
  addStrut(rootFront, elbowFront, strutRadius * 0.92, strutRadius * 0.85);
  addStrut(elbowFront, tip, strutRadius * 0.85, strutRadius * 0.28);
  addStrut(rootBack, elbowBack, strutRadius * 0.92, strutRadius * 0.85);
  addStrut(elbowBack, tip, strutRadius * 0.85, strutRadius * 0.28);

  // Delicate cross-bridge jewel girdle connecting the 4 elbows
  addStrut(elbowLeft, elbowFront, strutRadius * 0.58, strutRadius * 0.58);
  addStrut(elbowFront, elbowRight, strutRadius * 0.58, strutRadius * 0.58);
  addStrut(elbowRight, elbowBack, strutRadius * 0.58, strutRadius * 0.58);
  addStrut(elbowBack, elbowLeft, strutRadius * 0.58, strutRadius * 0.58);

  // Orient point from +Y to target direction
  const zAxis = new THREE.Vector3().crossVectors(dir, upHint);
  if (zAxis.lengthSq() < 1e-5) {
    zAxis.set(0, 0, 1);
  } else {
    zAxis.normalize();
  }
  const xAxis = new THREE.Vector3().crossVectors(dir, zAxis).normalize();
  const rotMat = new THREE.Matrix4().makeBasis(xAxis, dir.clone().normalize(), zAxis);

  for (const p of parts) {
    p.applyMatrix4(rotMat);
  }
  return parts;
}

/**
 * Multi-layered hollow geometric crystal star topper (多层镂空几何水晶星):
 * - Layer 1: 8-pointed hollow faceted Moravian crystal lattice + 4 3D Z-axis points
 * - Layer 2: Nested sacred-geometry brushed gold filigree cage + fluted finial socket + 8 golden rays
 * - Layer 3: Counter-rotating cut diamond glowing core + tilted astrolabe crystal halo ring
 */
export function createCrystalStarTopper(
  apexY = 7.66,
  crystalMaterial?: THREE.Material,
  goldMaterial?: THREE.Material,
  coreMaterial?: THREE.Material
): CrystalStarResult {
  const starCenterY = apexY + 0.42; // Star heart at ~8.08m, finial socket clasps 7.60..7.78m

  const crystalParts: THREE.BufferGeometry[] = [];
  const goldParts: THREE.BufferGeometry[] = [];

  // 1. Outer 8-Pointed Hollow Crystal Star (XY primary plane)
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const isCardinal = i % 2 === 0;
    const length = isCardinal ? 0.42 : 0.30;
    const halfWidth = isCardinal ? 0.092 : 0.068;
    const strutR = isCardinal ? 0.013 : 0.010;

    const dir = new THREE.Vector3(Math.sin(angle), Math.cos(angle), 0).normalize();
    const pts = createHollowCrystalPoint(
      length,
      halfWidth,
      strutR,
      dir,
      new THREE.Vector3(0, 0, 1)
    );
    crystalParts.push(...pts);
  }

  // Front & back 3D dimensional hollow crystal points (+Z, -Z, and 4 subtle 3D diagonals)
  const zDirs = [
    { dir: new THREE.Vector3(0, 0, 1), len: 0.27, hw: 0.064 },
    { dir: new THREE.Vector3(0, 0, -1), len: 0.27, hw: 0.064 },
    { dir: new THREE.Vector3(0.55, 0.55, 0.62).normalize(), len: 0.21, hw: 0.048 },
    { dir: new THREE.Vector3(-0.55, 0.55, 0.62).normalize(), len: 0.21, hw: 0.048 },
    { dir: new THREE.Vector3(0.55, 0.55, -0.62).normalize(), len: 0.21, hw: 0.048 },
    { dir: new THREE.Vector3(-0.55, 0.55, -0.62).normalize(), len: 0.21, hw: 0.048 },
  ];
  for (const zd of zDirs) {
    crystalParts.push(
      ...createHollowCrystalPoint(zd.len, zd.hw, 0.0085, zd.dir, new THREE.Vector3(0, 1, 0))
    );
  }

  // 2. Middle Layer: Sacred Geometry Brushed-Gold Filigree Octahedral Cage & Ray Spikes
  const cageRadius = 0.145;
  const octVerts = [
    new THREE.Vector3(cageRadius, 0, 0),
    new THREE.Vector3(-cageRadius, 0, 0),
    new THREE.Vector3(0, cageRadius, 0),
    new THREE.Vector3(0, -cageRadius, 0),
    new THREE.Vector3(0, 0, cageRadius),
    new THREE.Vector3(0, 0, -cageRadius),
  ];
  const octEdges: [number, number][] = [
    [2, 0], [2, 1], [2, 4], [2, 5],
    [3, 0], [3, 1], [3, 4], [3, 5],
    [0, 4], [4, 1], [1, 5], [5, 0],
  ];
  for (const [ia, ib] of octEdges) {
    const a = octVerts[ia];
    const b = octVerts[ib];
    const d = new THREE.Vector3().subVectors(b, a);
    const bar = new THREE.CylinderGeometry(0.0055, 0.0055, d.length(), 6);
    const q = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      d.clone().normalize()
    );
    bar.applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5),
        q,
        new THREE.Vector3(1, 1, 1)
      )
    );
    goldParts.push(bar.toNonIndexed());
  }

  // 8 Golden sunburst filigree needles nestled in the 22.5-deg valleys between crystal points
  for (let i = 0; i < 8; i++) {
    const angle = ((i + 0.5) / 8) * Math.PI * 2;
    const rayLen = 0.245;
    const ray = new THREE.ConeGeometry(0.009, rayLen, 6);
    ray.translate(0, rayLen * 0.5 + 0.05, 0);
    ray.rotateZ(-angle);
    goldParts.push(ray);

    const bead = new THREE.OctahedronGeometry(0.015, 0);
    bead.translate(Math.sin(angle) * (rayLen + 0.06), Math.cos(angle) * (rayLen + 0.06), 0);
    goldParts.push(bead);
  }

  // Fluted Brass Finial Socket connecting star heart seamlessly down onto the fir leader shoot
  // Star center is at local y = 0; apexY is at local y = -0.42
  const stemUpper = new THREE.CylinderGeometry(0.018, 0.028, 0.16, 12);
  stemUpper.translate(0, -0.24, 0);
  goldParts.push(stemUpper);

  const finialCollarRing = new THREE.TorusGeometry(0.033, 0.009, 8, 20);
  finialCollarRing.rotateX(Math.PI * 0.5);
  finialCollarRing.translate(0, -0.32, 0);
  goldParts.push(finialCollarRing);

  const socketCone = new THREE.CylinderGeometry(0.026, 0.046, 0.18, 12);
  socketCone.translate(0, -0.41, 0);
  goldParts.push(socketCone);

  // 3. Inner Counter-Rotating Cut Diamond Core + Astrolabe Halo Ring
  const coreGeomA = new THREE.OctahedronGeometry(0.078, 0);
  coreGeomA.scale(1.0, 1.38, 1.0);
  const coreGeomB = new THREE.OctahedronGeometry(0.068, 0);
  coreGeomB.rotateY(Math.PI * 0.25);
  const coreGeom = mergeCleanGeometries([coreGeomA, coreGeomB], false);

  // Equatorial crystal & gold astrolabe halo ring with 12 micro-jewels
  const haloParts: THREE.BufferGeometry[] = [];
  const ringTorus = new THREE.TorusGeometry(0.215, 0.0055, 8, 48);
  haloParts.push(ringTorus);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const gem = new THREE.OctahedronGeometry(i % 3 === 0 ? 0.016 : 0.010, 0);
    gem.translate(Math.cos(a) * 0.215, Math.sin(a) * 0.215, 0);
    haloParts.push(gem);
  }
  const haloGeom = mergeCleanGeometries(haloParts, false);

  const outerCrystalGeom = mergeCleanGeometries(crystalParts, false);
  const goldFiligreeGeom = mergeCleanGeometries(goldParts, false);

  const defaultCrystalMat =
    crystalMaterial ??
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#eef4fc'),
      emissive: new THREE.Color('#ffd384'),
      emissiveIntensity: 0.16,
      roughness: 0.05,
      metalness: 0.24,
      ior: 1.62,
      reflectivity: 1.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 2.35,
      transparent: true,
      opacity: 0.88,
    });

  const defaultGoldMat =
    goldMaterial ??
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#e6c072'),
      emissive: new THREE.Color('#5c3d10'),
      emissiveIntensity: 0.12,
      roughness: 0.22,
      metalness: 0.92,
    });

  const defaultCoreMat =
    coreMaterial ??
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#fff4d8'),
      emissive: new THREE.Color('#ffba4c'),
      emissiveIntensity: 1.65,
      roughness: 0.15,
      metalness: 0.1,
    });

  const outerCrystalMesh = new THREE.Mesh(outerCrystalGeom, defaultCrystalMat);
  outerCrystalMesh.name = 'CrystalStarOuterLattice';

  const goldFiligreeMesh = new THREE.Mesh(goldFiligreeGeom, defaultGoldMat);
  goldFiligreeMesh.name = 'CrystalStarGoldFiligree';

  const innerCoreMesh = new THREE.Mesh(coreGeom, defaultCoreMat);
  innerCoreMesh.name = 'CrystalStarDiamondCore';

  const haloRingMesh = new THREE.Mesh(haloGeom, defaultGoldMat);
  haloRingMesh.name = 'CrystalStarAstrolabeRing';
  haloRingMesh.rotation.x = Math.PI * 0.32;
  haloRingMesh.rotation.y = Math.PI * 0.14;

  const starLight = new THREE.PointLight('#ffd28a', 0.92, 8.5, 1.7);
  starLight.position.set(0, 0, 0);

  const group = new THREE.Group();
  group.name = 'CrystalStarTopper';
  group.position.set(0, starCenterY, 0);
  group.add(outerCrystalMesh, goldFiligreeMesh, innerCoreMesh, haloRingMesh, starLight);

  const update = (elapsed: number, morphProgress: number, audioTreble: number) => {
    // Counter-rotating inner sacred core & astrolabe ring
    innerCoreMesh.rotation.y = elapsed * 0.85;
    innerCoreMesh.rotation.z = Math.sin(elapsed * 1.1) * 0.15;

    haloRingMesh.rotation.z = -elapsed * 0.52;
    haloRingMesh.rotation.x = Math.PI * 0.32 + Math.sin(elapsed * 0.7) * 0.18;

    // Gentle regal breathing rotation on outer crystal star
    outerCrystalMesh.rotation.y = Math.sin(elapsed * 0.35) * 0.12 + morphProgress * elapsed * 0.35;

    // In Galaxy Nebula mode, the crystal star descends gently to become the luminous galactic nucleus!
    const targetY = THREE.MathUtils.lerp(starCenterY, 4.08, morphProgress);
    group.position.y = targetY;
    const scaleBoost = 1.0 + morphProgress * 0.56 + audioTreble * 0.08;
    innerCoreMesh.scale.setScalar(1.0 + audioTreble * 0.16);
    group.scale.setScalar(scaleBoost);
  };

  return {
    group,
    outerCrystalMesh,
    goldFiligreeMesh,
    innerCoreMesh,
    haloRingMesh,
    starLight,
    centerWorldY: starCenterY,
    update,
  };
}
