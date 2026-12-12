import * as THREE from 'three';
import type { BranchAnchor } from '../types';
import { mergeCleanGeometries, toCleanNonIndexed } from '../utils/geometry';
import { computeNebulaPosition, createPRNG } from '../utils/prng';

export interface OrnamentInstanceState {
  index: number;
  meshType: 'bauble' | 'finial' | 'bell';
  localIndex: number;
  pivot: THREE.Vector3;
  stringLength: number;
  radius: number;
  baseColor: THREE.Color;
  nebulaPos: THREE.Vector3;
  // Damped 2D spherical pendulum state (Stage 3 physics)
  angleX: number;
  angleZ: number;
  velX: number;
  velZ: number;
  phase: number;
}

export interface OrnamentsAndGarlandResult {
  group: THREE.Group;
  baublesMesh: THREE.InstancedMesh;
  finialsMesh: THREE.InstancedMesh;
  bellsMesh: THREE.InstancedMesh;
  garlandWireMesh: THREE.Mesh;
  bulbsMesh: THREE.InstancedMesh;
  bokehHaloPoints: THREE.Points;
  ornamentStates: OrnamentInstanceState[];
  bulbCount: number;
  updateBulbPalette: (hexPalette: [string, string, string, string]) => void;
}

/**
 * Classic blown-glass sphere bauble with fluted brass crown cap & hanging ring,
 * centered so local (0, 0, 0) is the top hook pivot!
 */
function createBaubleGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const ring = new THREE.TorusGeometry(0.011, 0.0025, 8, 16);
  ring.translate(0, -0.010, 0);
  parts.push(ring);

  const cap = new THREE.CylinderGeometry(0.016, 0.020, 0.018, 16);
  cap.translate(0, -0.024, 0);
  parts.push(cap);

  const sphere = new THREE.SphereGeometry(0.068, 28, 20);
  sphere.translate(0, -0.095, 0);
  parts.push(sphere);

  return mergeCleanGeometries(parts, false);
}

/**
 * Vintage European teardrop finial ornament with local (0,0,0) at top hook pivot.
 */
function createFinialDropGeometry(): THREE.BufferGeometry {
  const lathePts: THREE.Vector2[] = [
    new THREE.Vector2(0.001, -0.010),
    new THREE.Vector2(0.014, -0.022),
    new THREE.Vector2(0.012, -0.036),
    new THREE.Vector2(0.046, -0.078),
    new THREE.Vector2(0.052, -0.105),
    new THREE.Vector2(0.032, -0.145),
    new THREE.Vector2(0.012, -0.182),
    new THREE.Vector2(0.001, -0.215),
  ];
  const lathe = new THREE.LatheGeometry(lathePts, 24);
  return toCleanNonIndexed(lathe, false);
}

/**
 * Heritage sleigh/chapel brass bell ornament with clapper pearl at bottom, pivot at (0,0,0).
 */
function createBellGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const bellProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.002, -0.012),
    new THREE.Vector2(0.014, -0.024),
    new THREE.Vector2(0.026, -0.045),
    new THREE.Vector2(0.034, -0.075),
    new THREE.Vector2(0.054, -0.112),
    new THREE.Vector2(0.048, -0.114),
  ];
  const bellBody = new THREE.LatheGeometry(bellProfile, 24);
  parts.push(bellBody);

  const clapper = new THREE.SphereGeometry(0.014, 12, 10);
  clapper.translate(0, -0.114, 0);
  parts.push(clapper);

  return mergeCleanGeometries(parts, false);
}

export function createOrnamentsAndGarland(
  anchors: BranchAnchor[],
  spiralPathPoints: THREE.Vector3[],
  baubleMaterial?: THREE.Material,
  finialMaterial?: THREE.Material,
  bellMaterial?: THREE.Material,
  bulbMaterial?: THREE.Material,
  bokehMaterial?: THREE.Material
): OrnamentsAndGarlandResult {
  const rng = createPRNG(771225);
  const group = new THREE.Group();
  group.name = 'OrnamentsAndLightGarland';

  // Filter ornament anchors with strict minimum 3D spacing (>= 0.25m) so NO two ornaments ever collide or clip!
  const selectedAnchors: BranchAnchor[] = [];
  const shuffled = [...anchors].sort(() => rng() - 0.5);

  for (const cand of shuffled) {
    if (selectedAnchors.length >= 165) break;
    let tooClose = false;
    for (const chosen of selectedAnchors) {
      if (cand.position.distanceTo(chosen.position) < 0.25) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) {
      cand.occupied = true;
      selectedAnchors.push(cand);
    }
  }

  const ornamentColors = [
    new THREE.Color('#9e1b26'), // Ruby Glass
    new THREE.Color('#e0ba73'), // Champagne Gold
    new THREE.Color('#d8dfe8'), // Frosted Silver Mercury Glass
    new THREE.Color('#1d4b38'), // Emerald Lacquer
    new THREE.Color('#c87d4b'), // Warm Copper Amber
    new THREE.Color('#233c5c'), // Midnight Sapphire
  ];

  const baubleAnchors: BranchAnchor[] = [];
  const finialAnchors: BranchAnchor[] = [];
  const bellAnchors: BranchAnchor[] = [];

  selectedAnchors.forEach((a, idx) => {
    const mod = idx % 7;
    if (mod < 4) baubleAnchors.push(a);
    else if (mod < 6) finialAnchors.push(a);
    else bellAnchors.push(a);
  });

  const defaultOrnamentMat = () =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#ffffff'),
      roughness: 0.12,
      metalness: 0.72,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });

  const baublesMesh = new THREE.InstancedMesh(
    createBaubleGeometry(),
    baubleMaterial ?? defaultOrnamentMat(),
    Math.max(1, baubleAnchors.length)
  );
  baublesMesh.name = 'InstancedGlassBaubles';
  baublesMesh.castShadow = true;
  baublesMesh.frustumCulled = false;

  const finialsMesh = new THREE.InstancedMesh(
    createFinialDropGeometry(),
    finialMaterial ?? defaultOrnamentMat(),
    Math.max(1, finialAnchors.length)
  );
  finialsMesh.name = 'InstancedGlassFinials';
  finialsMesh.castShadow = true;
  finialsMesh.frustumCulled = false;

  const bellsMesh = new THREE.InstancedMesh(
    createBellGeometry(),
    bellMaterial ??
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#e7c37a'),
        roughness: 0.20,
        metalness: 0.92,
        clearcoat: 0.8,
        clearcoatRoughness: 0.14,
      }),
    Math.max(1, bellAnchors.length)
  );
  bellsMesh.name = 'InstancedBrassBells';
  bellsMesh.castShadow = true;
  bellsMesh.frustumCulled = false;

  const ornamentStates: OrnamentInstanceState[] = [];
  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const scaleVec = new THREE.Vector3();

  const populateMesh = (
    mesh: THREE.InstancedMesh,
    list: BranchAnchor[],
    meshType: 'bauble' | 'finial' | 'bell'
  ) => {
    list.forEach((anchor, localIdx) => {
      // Scale slightly smaller toward the top spire for natural architectural proportion
      const s = THREE.MathUtils.lerp(1.12, 0.72, anchor.heightNorm) * (0.92 + rng() * 0.16);
      scaleVec.setScalar(s);
      quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI * 2);
      mat4.compose(anchor.position, quat, scaleVec);
      mesh.setMatrixAt(localIdx, mat4);

      const col =
        meshType === 'bell'
          ? new THREE.Color('#ecc982').offsetHSL((rng() - 0.5) * 0.02, 0, (rng() - 0.5) * 0.06)
          : ornamentColors[Math.floor(rng() * ornamentColors.length)].clone();
      mesh.setColorAt(localIdx, col);

      const { pos: nebPos } = computeNebulaPosition(rng);
      ornamentStates.push({
        index: ornamentStates.length,
        meshType,
        localIndex: localIdx,
        pivot: anchor.position.clone(),
        stringLength: meshType === 'finial' ? 0.16 * s : 0.10 * s,
        radius: 0.075 * s,
        baseColor: col,
        nebulaPos: nebPos.clone(),
        angleX: 0,
        angleZ: 0,
        velX: 0,
        velZ: 0,
        phase: rng() * Math.PI * 2,
      });
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };

  populateMesh(baublesMesh, baubleAnchors, 'bauble');
  populateMesh(finialsMesh, finialAnchors, 'finial');
  populateMesh(bellsMesh, bellAnchors, 'bell');

  // 2. Spiral Light Garland Wire + 560 Fairy Light Bulbs + Volumetric Bokeh Halo Particles
  const spiralCurve = new THREE.CatmullRomCurve3(spiralPathPoints);
  const wireGeom = new THREE.TubeGeometry(spiralCurve, 320, 0.0045, 5, false);
  const wireMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#223024'),
    roughness: 0.65,
    metalness: 0.25,
  });
  const garlandWireMesh = new THREE.Mesh(wireGeom, wireMat);
  garlandWireMesh.name = 'SpiralGarlandWire';

  const bulbCount = 560;
  const bulbGeom = new THREE.SphereGeometry(0.017, 10, 8);
  bulbGeom.scale(0.85, 1.35, 0.85);

  const bulbMeta = new Float32Array(bulbCount * 4); // x: heightNorm, y: freqBand [0..1], z: phase, w: paletteIdx
  const bulbNebula = new Float32Array(bulbCount * 4);

  const defaultBulbMat =
    bulbMaterial ??
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#fff2d6'),
      emissive: new THREE.Color('#ffb84d'),
      emissiveIntensity: 1.4,
      roughness: 0.2,
    });

  const bulbsMesh = new THREE.InstancedMesh(bulbGeom, defaultBulbMat, bulbCount);
  bulbsMesh.name = 'SpiralFairyBulbs';
  bulbsMesh.frustumCulled = false;

  const haloPositions = new Float32Array(bulbCount * 3);
  const haloColors = new Float32Array(bulbCount * 3);

  const pt = new THREE.Vector3();
  const initialPalette: [string, string, string, string] = [
    '#ffcf78',
    '#ffaa44',
    '#ffe7b8',
    '#ff8833',
  ];
  const paletteColors = initialPalette.map((h) => new THREE.Color(h));

  for (let i = 0; i < bulbCount; i++) {
    const u = i / (bulbCount - 1);
    spiralCurve.getPointAt(u, pt);
    // Slight organic dangle off the spiral cord
    const jitterAngle = i * 2.1;
    pt.x += Math.cos(jitterAngle) * 0.014;
    pt.y -= 0.012 + (i % 2) * 0.006;
    pt.z += Math.sin(jitterAngle) * 0.014;

    scaleVec.setScalar(0.9 + rng() * 0.35);
    quat.identity();
    mat4.compose(pt, quat, scaleVec);
    bulbsMesh.setMatrixAt(i, mat4);

    const pIdx = i % 4;
    const c = paletteColors[pIdx];
    bulbsMesh.setColorAt(i, c);

    haloPositions[i * 3] = pt.x;
    haloPositions[i * 3 + 1] = pt.y;
    haloPositions[i * 3 + 2] = pt.z;

    haloColors[i * 3] = c.r;
    haloColors[i * 3 + 1] = c.g;
    haloColors[i * 3 + 2] = c.b;

    bulbMeta[i * 4] = THREE.MathUtils.clamp((pt.y - 0.8) / 6.8, 0, 1);
    bulbMeta[i * 4 + 1] = (i % 16) / 15.0; // FFT frequency band mapping
    bulbMeta[i * 4 + 2] = rng() * Math.PI * 2; // Twinkle phase
    bulbMeta[i * 4 + 3] = pIdx / 3.0;

    const { pos: nebPos, armPhase } = computeNebulaPosition(rng, i % 3);
    bulbNebula[i * 4] = nebPos.x;
    bulbNebula[i * 4 + 1] = nebPos.y;
    bulbNebula[i * 4 + 2] = nebPos.z;
    bulbNebula[i * 4 + 3] = armPhase;
  }

  bulbsMesh.instanceMatrix.needsUpdate = true;
  if (bulbsMesh.instanceColor) bulbsMesh.instanceColor.needsUpdate = true;
  bulbGeom.setAttribute('aBulbMeta', new THREE.InstancedBufferAttribute(bulbMeta, 4));
  bulbGeom.setAttribute('aNebulaTarget', new THREE.InstancedBufferAttribute(bulbNebula, 4));

  const haloGeom = new THREE.BufferGeometry();
  haloGeom.setAttribute('position', new THREE.BufferAttribute(haloPositions, 3));
  haloGeom.setAttribute('color', new THREE.BufferAttribute(haloColors, 3));
  haloGeom.setAttribute('aBulbMeta', new THREE.BufferAttribute(bulbMeta, 4));
  haloGeom.setAttribute('aNebulaTarget', new THREE.BufferAttribute(bulbNebula, 4));

  const defaultBokehMat =
    bokehMaterial ??
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 color;
        varying vec3 vColor;
        void main() {
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(180.0 / max(1.0, -mv.z), 4.0, 42.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv) * 2.0;
          if (d > 1.0) discard;
          float glow = pow(1.0 - d, 2.4) * 0.45;
          gl_FragColor = vec4(vColor * glow, glow);
        }
      `,
    });

  const bokehHaloPoints = new THREE.Points(haloGeom, defaultBokehMat);
  bokehHaloPoints.name = 'VolumetricBokehHalos';
  bokehHaloPoints.frustumCulled = false;

  const updateBulbPalette = (hexPalette: [string, string, string, string]) => {
    const cols = hexPalette.map((h) => new THREE.Color(h));
    const colorAttr = haloGeom.getAttribute('color') as THREE.BufferAttribute;
    for (let i = 0; i < bulbCount; i++) {
      const c = cols[i % 4];
      bulbsMesh.setColorAt(i, c);
      colorAttr.setXYZ(i, c.r, c.g, c.b);
    }
    if (bulbsMesh.instanceColor) bulbsMesh.instanceColor.needsUpdate = true;
    colorAttr.needsUpdate = true;
  };

  group.add(
    baublesMesh,
    finialsMesh,
    bellsMesh,
    garlandWireMesh,
    bulbsMesh,
    bokehHaloPoints
  );

  return {
    group,
    baublesMesh,
    finialsMesh,
    bellsMesh,
    garlandWireMesh,
    bulbsMesh,
    bokehHaloPoints,
    ornamentStates,
    bulbCount,
    updateBulbPalette,
  };
}
