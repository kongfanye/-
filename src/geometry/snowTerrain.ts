import * as THREE from 'three';
import { mergeCleanGeometries } from '../utils/geometry';
import { createPRNG, fbm2D } from '../utils/prng';

export interface SnowAndSkirtResult {
  terrainMesh: THREE.Mesh;
  skirtGroup: THREE.Group;
  woodMesh: THREE.Mesh;
  brassMesh: THREE.Mesh;
  getHeightAt: (x: number, z: number) => number;
  getNormalAt: (x: number, z: number) => THREE.Vector3;
}

/**
 * Deterministic snow elevation field with natural rolling drifts,
 * a level snug seat for the vintage wooden tree collar, and a soft
 * piled snow drift hugging the outer base of the collar.
 */
export function evaluateSnowHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);

  // Inside the wooden tree collar (r < 0.75m): flat dark mulch/snow basin
  if (r < 0.68) {
    return -0.02;
  }

  // Collar footprint transition [0.68, 0.96]: snug snow bank piled ~5cm against outer staves
  const collarBank = Math.exp(-Math.pow((r - 0.84) / 0.24, 2)) * 0.065;

  // Medium & broad rolling winter drifts
  const broadDrift = fbm2D(x * 0.22 + 3.1, z * 0.22 - 1.7, 4) * 0.22;
  const fineUndulation = fbm2D(x * 0.78 - 5.4, z * 0.78 + 2.9, 3) * 0.045;

  // Attenuate broad drifts very close to the collar so gifts near the skirt sit naturally
  const nearTreeDamp = THREE.MathUtils.smoothstep(r, 0.75, 1.85);
  // Subtle gentle cradle in mid-ground, softly tapering toward distant horizon
  const clearingBowl =
    THREE.MathUtils.smoothstep(r, 4.5, 16.0) * 0.22 * (1.0 - THREE.MathUtils.smoothstep(r, 24.0, 45.0));

  return collarBank + (broadDrift + fineUndulation) * nearTreeDamp + clearingBowl;
}

export function evaluateSnowNormal(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const eps = 0.04;
  const hL = evaluateSnowHeight(x - eps, z);
  const hR = evaluateSnowHeight(x + eps, z);
  const hD = evaluateSnowHeight(x, z - eps);
  const hU = evaluateSnowHeight(x, z + eps);
  out.set(hL - hR, 2.0 * eps, hD - hU).normalize();
  return out;
}

function buildSnowTerrainGeometry(maxRadius = 46, radialRings = 96, angularSegments = 112): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const tmpNormal = new THREE.Vector3();

  // Center vertex
  const h0 = evaluateSnowHeight(0, 0);
  positions.push(0, h0, 0);
  normals.push(0, 1, 0);
  uvs.push(0.5, 0.5);

  // Concentric rings with quadratic radial bias so inner 0..5m around gifts & skirt is high-density
  for (let ir = 1; ir <= radialRings; ir++) {
    const t = ir / radialRings;
    const r = maxRadius * (0.18 * t + 0.82 * t * t);
    for (let ia = 0; ia <= angularSegments; ia++) {
      const theta = (ia / angularSegments) * Math.PI * 2;
      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r;
      const y = evaluateSnowHeight(x, z);
      evaluateSnowNormal(x, z, tmpNormal);

      positions.push(x, y, z);
      normals.push(tmpNormal.x, tmpNormal.y, tmpNormal.z);
      uvs.push(0.5 + (x / (maxRadius * 2)), 0.5 + (z / (maxRadius * 2)));
    }
  }

  const stride = angularSegments + 1;

  // Inner fan triangles around center vertex 0
  for (let ia = 0; ia < angularSegments; ia++) {
    const v1 = 1 + ia;
    const v2 = 1 + ia + 1;
    indices.push(0, v2, v1);
  }

  // Quad strips between concentric rings
  for (let ir = 1; ir < radialRings; ir++) {
    const ringStartA = 1 + (ir - 1) * stride;
    const ringStartB = 1 + ir * stride;
    for (let ia = 0; ia < angularSegments; ia++) {
      const a0 = ringStartA + ia;
      const a1 = ringStartA + ia + 1;
      const b0 = ringStartB + ia;
      const b1 = ringStartB + ia + 1;

      indices.push(a0, b1, b0);
      indices.push(a0, a1, b1);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Builds a vintage coopered walnut/aged-oak barrel tree skirt (木质复古树裙)
 * with 18 individually beveled wooden staves, top oak trim ring, dark inner bed,
 * and 2 forged antique brass hoop bands with raised dome rivets.
 */
function buildVintageWoodenSkirt(): { woodGeom: THREE.BufferGeometry; brassGeom: THREE.BufferGeometry } {
  const rng = createPRNG(1884);
  const woodParts: THREE.BufferGeometry[] = [];
  const brassParts: THREE.BufferGeometry[] = [];

  const staveCount = 18;
  const rBottom = 0.79;
  const rTop = 0.66;
  const height = 0.42;
  const thickness = 0.052;
  const tiltAngle = Math.atan2(rBottom - rTop, height);
  const slantLength = Math.hypot(rBottom - rTop, height);

  for (let i = 0; i < staveCount; i++) {
    const angle = (i / staveCount) * Math.PI * 2;
    const midRadius = (rBottom + rTop) * 0.5;
    const arcWidth = ((2 * Math.PI * midRadius) / staveCount) * 0.935;
    const staveHeightJitter = (rng() - 0.5) * 0.008;

    // Beveled wooden stave via extruded rounded rectangle cross-section
    const shape = new THREE.Shape();
    const hw = arcWidth * 0.5;
    const ht = thickness * 0.5;
    const bevel = 0.007;

    shape.moveTo(-hw + bevel, -ht);
    shape.lineTo(hw - bevel, -ht);
    shape.lineTo(hw, -ht + bevel);
    shape.lineTo(hw, ht - bevel);
    shape.lineTo(hw - bevel, ht);
    shape.lineTo(-hw + bevel, ht);
    shape.lineTo(-hw, ht - bevel);
    shape.lineTo(-hw, -ht + bevel);
    shape.closePath();

    const extrude = new THREE.ExtrudeGeometry(shape, {
      depth: slantLength + staveHeightJitter,
      bevelEnabled: true,
      bevelThickness: 0.005,
      bevelSize: 0.004,
      bevelSegments: 2,
      steps: 1,
    });

    // Orient extrude along upward-inward coopered slant
    extrude.translate(0, 0, -(slantLength + staveHeightJitter) * 0.5);
    extrude.rotateX(-Math.PI * 0.5 - tiltAngle);

    // Subtle per-stave walnut tone variation via vertex colors
    const shade = 0.84 + rng() * 0.30;
    const colors = new Float32Array(extrude.attributes.position.count * 3);
    const c = new THREE.Color().setHSL(0.068 + (rng() - 0.5) * 0.012, 0.46, 0.21 * shade);
    for (let v = 0; v < extrude.attributes.position.count; v++) {
      const py = extrude.attributes.position.getY(v);
      // Darker ambient occlusion near snow base
      const ao = THREE.MathUtils.clamp(0.68 + (py + 0.22) * 0.85, 0.58, 1.08);
      colors[v * 3] = c.r * ao;
      colors[v * 3 + 1] = c.g * ao;
      colors[v * 3 + 2] = c.b * ao;
    }
    extrude.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3(
      Math.sin(angle) * midRadius,
      height * 0.5 - 0.015,
      Math.cos(angle) * midRadius
    );
    const rot = new THREE.Euler(0, angle, 0);
    mat4.compose(pos, new THREE.Quaternion().setFromEuler(rot), new THREE.Vector3(1, 1, 1));
    extrude.applyMatrix4(mat4);
    woodParts.push(extrude);
  }

  // Dark inner soil/bark mulch bed inside collar so trunk sits grounded
  const innerBed = new THREE.CylinderGeometry(rTop - 0.04, rTop - 0.02, 0.08, 28);
  innerBed.translate(0, 0.25, 0);
  const bedColors = new Float32Array(innerBed.attributes.position.count * 3);
  for (let v = 0; v < innerBed.attributes.position.count; v++) {
    bedColors[v * 3] = 0.08;
    bedColors[v * 3 + 1] = 0.055;
    bedColors[v * 3 + 2] = 0.04;
  }
  innerBed.setAttribute('color', new THREE.BufferAttribute(bedColors, 3));
  woodParts.push(innerBed);

  // Two forged antique brass hoops + dome rivets around the coopered staves
  const hoopHeights = [0.12, 0.31];
  for (const hy of hoopHeights) {
    const tH = hy / height;
    const rHoop = THREE.MathUtils.lerp(rBottom, rTop, tH) + thickness * 0.5 + 0.005;

    const hoopRing = new THREE.TorusGeometry(rHoop, 0.013, 10, 48);
    hoopRing.rotateX(Math.PI * 0.5);
    hoopRing.scale(1, 1.35, 1);
    hoopRing.translate(0, hy, 0);
    brassParts.push(hoopRing);

    // 18 raised brass rivets centered on each stave
    for (let i = 0; i < staveCount; i++) {
      const angle = (i / staveCount) * Math.PI * 2;
      const rivet = new THREE.SphereGeometry(0.012, 10, 8);
      rivet.scale(1.0, 1.0, 0.65);
      rivet.rotateY(angle);
      rivet.translate(
        Math.sin(angle) * (rHoop + 0.011),
        hy,
        Math.cos(angle) * (rHoop + 0.011)
      );
      brassParts.push(rivet);
    }
  }

  // Front heritage brass plaque / clasp buckle
  const plaque = new THREE.BoxGeometry(0.11, 0.065, 0.022);
  plaque.translate(0, 0.215, THREE.MathUtils.lerp(rBottom, rTop, 0.52) + thickness * 0.5 + 0.012);
  brassParts.push(plaque);

  const woodGeom = mergeCleanGeometries(woodParts, true);
  const brassGeom = mergeCleanGeometries(brassParts, false);

  return { woodGeom, brassGeom };
}

export function createSnowTerrainAndSkirt(
  snowMaterial?: THREE.Material,
  woodMaterial?: THREE.Material,
  brassMaterial?: THREE.Material
): SnowAndSkirtResult {
  const terrainGeom = buildSnowTerrainGeometry();
  const defaultSnowMat =
    snowMaterial ??
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#dfe8f2'),
      roughness: 0.78,
      metalness: 0.04,
    });

  const terrainMesh = new THREE.Mesh(terrainGeom, defaultSnowMat);
  terrainMesh.name = 'SnowTerrain';
  terrainMesh.receiveShadow = true;

  const { woodGeom, brassGeom } = buildVintageWoodenSkirt();
  const defaultWoodMat =
    woodMaterial ??
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.06,
    });
  const defaultBrassMat =
    brassMaterial ??
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#c89d54'),
      roughness: 0.32,
      metalness: 0.86,
    });

  const woodMesh = new THREE.Mesh(woodGeom, defaultWoodMat);
  woodMesh.name = 'TreeSkirtWood';
  woodMesh.castShadow = true;
  woodMesh.receiveShadow = true;

  const brassMesh = new THREE.Mesh(brassGeom, defaultBrassMat);
  brassMesh.name = 'TreeSkirtBrass';
  brassMesh.castShadow = true;
  brassMesh.receiveShadow = true;

  const skirtGroup = new THREE.Group();
  skirtGroup.name = 'VintageTreeSkirt';
  skirtGroup.add(woodMesh, brassMesh);

  return {
    terrainMesh,
    skirtGroup,
    woodMesh,
    brassMesh,
    getHeightAt: evaluateSnowHeight,
    getNormalAt: (x: number, z: number) => evaluateSnowNormal(x, z),
  };
}
