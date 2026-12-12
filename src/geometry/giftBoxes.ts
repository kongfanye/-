import * as THREE from 'three';
import type { GiftBoxRecord } from '../types';
import { mergeCleanGeometries } from '../utils/geometry';
import { createPRNG } from '../utils/prng';

interface GiftPalette {
  wrapHex: string;
  ribbonHex: string;
  wrapRoughness: number;
}

const LUXURY_GIFT_PALETTES: GiftPalette[] = [
  { wrapHex: '#7d1922', ribbonHex: '#e3c07d', wrapRoughness: 0.52 }, // Velvet Crimson & Champagne Gold
  { wrapHex: '#173b2a', ribbonHex: '#ebd6ad', wrapRoughness: 0.48 }, // Heritage Pine & Warm Ivory Satin
  { wrapHex: '#efe5d4', ribbonHex: '#8a1e28', wrapRoughness: 0.60 }, // Warm Parchment & Ruby Satin
  { wrapHex: '#18293e', ribbonHex: '#dcc599', wrapRoughness: 0.46 }, // Prussian Midnight & Brushed Gold
  { wrapHex: '#b38946', ribbonHex: '#173a29', wrapRoughness: 0.36 }, // Antique Gold Foil & Forest Ribbon
  { wrapHex: '#5c1f28', ribbonHex: '#e8dfd1', wrapRoughness: 0.55 }, // Mulled Wine & Silk Cream
];

/**
 * Builds a flat 3D ribbon strip along a 3D curve with a given ribbon width and thickness.
 */
function buildRibbonStrip(
  curve: THREE.CatmullRomCurve3,
  segments: number,
  ribbonWidth: number,
  ribbonThickness: number
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(segments, false);
  const hw = ribbonWidth * 0.5;
  const ht = ribbonThickness * 0.5;

  // Rectangular ribbon cross-section: 4 corners
  const profile: [number, number][] = [
    [-hw, -ht],
    [hw, -ht],
    [hw, ht],
    [-hw, ht],
  ];

  const positions: number[] = [];
  const indices: number[] = [];
  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  const B = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    curve.getPointAt(u, P);
    N.copy(frames.normals[i]);
    B.copy(frames.binormals[i]);

    // Pinch width at central knot (u near 0 or 1 for loops)
    const pinch = 0.42 + 0.58 * Math.sin(u * Math.PI);
    const curW = pinch;

    for (let k = 0; k < 4; k++) {
      const px = profile[k][0] * curW;
      const py = profile[k][1];
      positions.push(
        P.x + px * B.x + py * N.x,
        P.y + px * B.y + py * N.y,
        P.z + px * B.z + py * N.z
      );
    }
  }

  for (let i = 0; i < segments; i++) {
    const base = i * 4;
    const next = (i + 1) * 4;
    for (let k = 0; k < 4; k++) {
      const kNext = (k + 1) % 4;
      const a = base + k;
      const b = next + k;
      const c = next + kNext;
      const d = base + kNext;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  const nonIdx = geom.toNonIndexed();
  nonIdx.computeVertexNormals();
  geom.dispose();
  return nonIdx;
}

/**
 * Builds a lush 3D multi-loop physical satin bow (6-8 folded loops + central knot + 2 flowing tails)
 * seated cleanly on top of a gift lid at y = topY.
 */
function buildPhysicalRibbonBow(
  topY: number,
  bowScale: number,
  ribbonWidth: number,
  lidHalfSpan: number,
  rng: () => number
): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const loopCount = 6;

  for (let i = 0; i < loopCount; i++) {
    const tier = i < 4 ? 0 : 1; // 4 broad lower loops + 2 perkier upper loops
    const baseAngle =
      (i < 4 ? (i / 4) * Math.PI * 2 + 0.35 : ((i - 4) / 2) * Math.PI + 1.1) +
      (rng() - 0.5) * 0.22;

    const loopReach = bowScale * (tier === 0 ? 1.05 : 0.76);
    const loopLift = bowScale * (tier === 0 ? 0.52 : 0.78);
    const cosA = Math.cos(baseAngle);
    const sinA = Math.sin(baseAngle);
    const perpX = -sinA * bowScale * 0.22;
    const perpZ = cosA * bowScale * 0.22;

    const pts = [
      new THREE.Vector3(0, topY + 0.008, 0),
      new THREE.Vector3(
        cosA * loopReach * 0.52 + perpX,
        topY + loopLift * 0.92,
        sinA * loopReach * 0.52 + perpZ
      ),
      new THREE.Vector3(
        cosA * loopReach,
        topY + loopLift * 0.45,
        sinA * loopReach
      ),
      new THREE.Vector3(
        cosA * loopReach * 0.48 - perpX,
        topY + 0.014,
        sinA * loopReach * 0.48 - perpZ
      ),
      new THREE.Vector3(0, topY + 0.008, 0),
    ];

    const loopCurve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    parts.push(buildRibbonStrip(loopCurve, 18, ribbonWidth * 0.95, 0.0045));
  }

  // Central pleated satin knot pillow
  const knot = new THREE.SphereGeometry(ribbonWidth * 0.62, 10, 8);
  knot.scale(1.1, 0.72, 1.1);
  knot.translate(0, topY + ribbonWidth * 0.36, 0);
  parts.push(knot.toNonIndexed());

  // Two rippling satin ribbon tails draping gracefully across the lid
  for (const side of [-1, 1]) {
    const tailAngle = side === -1 ? 0.58 : -0.72;
    const tx = Math.cos(tailAngle);
    const tz = Math.sin(tailAngle);
    const reach = Math.min(lidHalfSpan * 0.92, bowScale * 1.45);

    const tailPts = [
      new THREE.Vector3(0, topY + 0.010, 0),
      new THREE.Vector3(tx * reach * 0.38, topY + 0.024, tz * reach * 0.38),
      new THREE.Vector3(tx * reach * 0.72, topY + 0.009, tz * reach * 0.72),
      new THREE.Vector3(tx * reach, topY + 0.014, tz * reach),
    ];
    const tailCurve = new THREE.CatmullRomCurve3(tailPts);
    parts.push(buildRibbonStrip(tailCurve, 12, ribbonWidth * 0.85, 0.004));
  }

  return parts;
}

/**
 * Builds a single beveled box or cylindrical hatbox mesh pair (wrap + satin ribbon/bow),
 * merged into a single draw call per gift box using vertex colors + subtle surface contrast,
 * OR 2 clean materials shared across all gifts. Wait: merging wrap & ribbon separately per box
 * is 28 meshes, whereas merging wrap+ribbon with vertex colors + a per-vertex roughness/sheen
 * or keeping 1 wrap mesh + 1 ribbon mesh? Even 14 boxes × 2 = 28 draw calls gives ~42 total draw calls (<80),
 * AND we can do even better: 1 single Group per box with 2 shared-material meshes = 28 draw calls,
 * OR 1 merged vertex-colored mesh per box = 14 draw calls! Let's check visual quality:
 * Separate `wrapMat` (velvet matte roughness 0.55) vs `ribbonMat` (silk satin sheen metalness 0.35, roughness 0.24, clearcoat 0.6)
 * looks DRAMATICALLY richer in material closeup! And 14 boxes × 2 meshes = 28 draw calls -> total scene Draw Calls ~42, well under 80!
 */
function createSingleGiftBoxGeometry(
  archetype: 'square' | 'wide' | 'hatbox',
  w: number,
  h: number,
  d: number,
  palette: GiftPalette,
  rng: () => number
): THREE.BufferGeometry {
  const wrapParts: THREE.BufferGeometry[] = [];
  const ribbonParts: THREE.BufferGeometry[] = [];

  const lidHeight = Math.min(0.068, h * 0.24);
  const lidOverhang = 0.012;
  const ribbonW = Math.min(w, d) * 0.16;
  const eps = 0.0035; // clean offset preventing any z-fighting

  if (archetype === 'hatbox') {
    const radius = w * 0.5;
    const bodyCyl = new THREE.CylinderGeometry(radius, radius, h - lidHeight * 0.4, 36);
    bodyCyl.translate(0, (h - lidHeight * 0.4) * 0.5, 0);
    wrapParts.push(bodyCyl);

    const lidR = radius + lidOverhang;
    const lidCyl = new THREE.CylinderGeometry(lidR, lidR, lidHeight, 36);
    lidCyl.translate(0, h - lidHeight * 0.5, 0);
    wrapParts.push(lidCyl);

    // Crossed satin ribbon straps wrapping around cylindrical hatbox
    for (const rotY of [0, Math.PI * 0.5]) {
      const topCross = new THREE.BoxGeometry(ribbonW, eps * 2, lidR * 2 + eps);
      topCross.rotateY(rotY);
      topCross.translate(0, h + eps, 0);
      ribbonParts.push(topCross);

      for (const s of [-1, 1]) {
        const sideBody = new THREE.BoxGeometry(ribbonW, h - lidHeight, eps * 2);
        sideBody.translate(0, (h - lidHeight) * 0.5, s * (radius + eps));
        sideBody.rotateY(rotY);
        ribbonParts.push(sideBody);

        const sideLid = new THREE.BoxGeometry(ribbonW, lidHeight + eps, eps * 2);
        sideLid.translate(0, h - lidHeight * 0.5, s * (lidR + eps));
        sideLid.rotateY(rotY);
        ribbonParts.push(sideLid);
      }
    }
  } else {
    // Beveled couture box body + overhanging beveled lid via ExtrudeGeometry
    const makeBeveledBox = (bw: number, bh: number, bd: number, yCenter: number) => {
      const bevel = 0.008;
      const shape = new THREE.Shape();
      const hw = bw * 0.5 - bevel;
      const hd = bd * 0.5 - bevel;
      shape.moveTo(-hw, -hd - bevel);
      shape.lineTo(hw, -hd - bevel);
      shape.quadraticCurveTo(hw + bevel, -hd - bevel, hw + bevel, -hd);
      shape.lineTo(hw + bevel, hd);
      shape.quadraticCurveTo(hw + bevel, hd + bevel, hw, hd + bevel);
      shape.lineTo(-hw, hd + bevel);
      shape.quadraticCurveTo(-hw - bevel, hd + bevel, -hw - bevel, hd);
      shape.lineTo(-hw - bevel, -hd);
      shape.quadraticCurveTo(-hw - bevel, -hd - bevel, -hw, -hd - bevel);

      const ext = new THREE.ExtrudeGeometry(shape, {
        depth: bh - bevel * 2,
        bevelEnabled: true,
        bevelThickness: bevel,
        bevelSize: bevel * 0.7,
        bevelSegments: 2,
      });
      ext.rotateX(Math.PI * 0.5);
      ext.translate(0, yCenter + (bh - bevel * 2) * 0.5, 0);
      return ext;
    };

    const bodyH = h - lidHeight * 0.55;
    wrapParts.push(makeBeveledBox(w, bodyH, d, bodyH * 0.5));
    const lw = w + lidOverhang * 2;
    const ld = d + lidOverhang * 2;
    wrapParts.push(makeBeveledBox(lw, lidHeight, ld, h - lidHeight * 0.5));

    // Crossed satin ribbons hugging body and stepping cleanly over the overhanging lid
    // Band along Z
    const topBandZ = new THREE.BoxGeometry(ribbonW, eps * 2, ld + eps * 2);
    topBandZ.translate(0, h + eps, 0);
    ribbonParts.push(topBandZ);

    const topBandX = new THREE.BoxGeometry(lw + eps * 2, eps * 2, ribbonW);
    topBandX.translate(0, h + eps * 1.4, 0);
    ribbonParts.push(topBandX);

    for (const s of [-1, 1]) {
      // Front/Back ribbon panels
      const bodyFB = new THREE.BoxGeometry(ribbonW, h - lidHeight, eps * 2);
      bodyFB.translate(0, (h - lidHeight) * 0.5, s * (d * 0.5 + eps));
      ribbonParts.push(bodyFB);

      const lidFB = new THREE.BoxGeometry(ribbonW, lidHeight + eps, eps * 2);
      lidFB.translate(0, h - lidHeight * 0.5, s * (ld * 0.5 + eps));
      ribbonParts.push(lidFB);

      // Left/Right ribbon panels
      const bodyLR = new THREE.BoxGeometry(eps * 2, h - lidHeight, ribbonW);
      bodyLR.translate(s * (w * 0.5 + eps), (h - lidHeight) * 0.5, 0);
      ribbonParts.push(bodyLR);

      const lidLR = new THREE.BoxGeometry(eps * 2, lidHeight + eps, ribbonW);
      lidLR.translate(s * (lw * 0.5 + eps), h - lidHeight * 0.5, 0);
      ribbonParts.push(lidLR);
    }
  }

  // Crown the lid with a physical 3D multi-loop satin bow
  const bowScale = Math.min(w, d) * 0.34;
  const lidHalfSpan = Math.min(w, d) * 0.5;
  ribbonParts.push(...buildPhysicalRibbonBow(h + eps, bowScale, ribbonW, lidHalfSpan, rng));

  const wrapGeom = mergeCleanGeometries(wrapParts, false);
  const ribbonGeom = mergeCleanGeometries(ribbonParts, false);

  // Bake palette color AND surface mask (0 = velvet wrap, 1 = satin ribbon/bow) into 1 unified mesh per gift box!
  const tagAndColor = (
    geom: THREE.BufferGeometry,
    hex: string,
    isRibbon: number,
    aoBottom: boolean
  ) => {
    const col = new THREE.Color(hex);
    const count = geom.attributes.position.count;
    const colArr = new Float32Array(count * 3);
    const maskArr = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const py = geom.attributes.position.getY(i);
      const ao = aoBottom
        ? THREE.MathUtils.clamp(0.72 + (py / Math.max(0.2, h)) * 0.34, 0.7, 1.05)
        : 1.0;
      colArr[i * 3] = col.r * ao;
      colArr[i * 3 + 1] = col.g * ao;
      colArr[i * 3 + 2] = col.b * ao;
      maskArr[i] = isRibbon;
    }
    geom.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    geom.setAttribute('aRibbonMask', new THREE.BufferAttribute(maskArr, 1));
  };

  tagAndColor(wrapGeom, palette.wrapHex, 0.0, true);
  tagAndColor(ribbonGeom, palette.ribbonHex, 1.0, false);

  // Merge wrap + ribbon into 1 single BufferGeometry (halves Gift Draw Calls from 24 to 12!)
  const totalVerts = wrapGeom.attributes.position.count + ribbonGeom.attributes.position.count;
  const mergedPos = new Float32Array(totalVerts * 3);
  const mergedNorm = new Float32Array(totalVerts * 3);
  const mergedCol = new Float32Array(totalVerts * 3);
  const mergedMask = new Float32Array(totalVerts);

  const wPos = wrapGeom.attributes.position.array as Float32Array;
  const rPos = ribbonGeom.attributes.position.array as Float32Array;
  mergedPos.set(wPos, 0);
  mergedPos.set(rPos, wPos.length);

  const wNorm = wrapGeom.attributes.normal.array as Float32Array;
  const rNorm = ribbonGeom.attributes.normal.array as Float32Array;
  mergedNorm.set(wNorm, 0);
  mergedNorm.set(rNorm, wNorm.length);

  const wCol = wrapGeom.attributes.color.array as Float32Array;
  const rCol = ribbonGeom.attributes.color.array as Float32Array;
  mergedCol.set(wCol, 0);
  mergedCol.set(rCol, wCol.length);

  const wMask = wrapGeom.attributes.aRibbonMask.array as Float32Array;
  const rMask = ribbonGeom.attributes.aRibbonMask.array as Float32Array;
  mergedMask.set(wMask, 0);
  mergedMask.set(rMask, wMask.length);

  wrapGeom.dispose();
  ribbonGeom.dispose();

  const unifiedGiftGeom = new THREE.BufferGeometry();
  unifiedGiftGeom.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
  unifiedGiftGeom.setAttribute('normal', new THREE.BufferAttribute(mergedNorm, 3));
  unifiedGiftGeom.setAttribute('color', new THREE.BufferAttribute(mergedCol, 3));
  unifiedGiftGeom.setAttribute('aRibbonMask', new THREE.BufferAttribute(mergedMask, 1));
  unifiedGiftGeom.computeBoundingSphere();

  return unifiedGiftGeom;
}

export function createGiftBoxes(
  getSnowHeight: (x: number, z: number) => number,
  getSnowNormal: (x: number, z: number) => THREE.Vector3,
  getLowestBranchY: (x: number, z: number) => number
): {
  group: THREE.Group;
  batchedMesh: THREE.BatchedMesh;
  records: GiftBoxRecord[];
} {
  const rng = createPRNG(991225);
  const container = new THREE.Group();
  container.name = 'GiftBoxesCluster';

  // Unified Dual-Surface PBR Material: Velvet Matte Wrap (aRibbonMask=0) + Silk Clearcoat Satin Ribbon (aRibbonMask=1)
  const unifiedGiftMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.54,
    metalness: 0.05,
    clearcoat: 0.55,
    clearcoatRoughness: 0.20,
  });
  unifiedGiftMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nattribute float aRibbonMask;\nvarying float vRibbonMask;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\nvRibbonMask = aRibbonMask;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vRibbonMask;`)
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>\nroughnessFactor = mix(0.56, 0.20, vRibbonMask);`
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>\nmetalnessFactor = mix(0.04, 0.42, vRibbonMask);`
      );
  };
  unifiedGiftMat.customProgramCacheKey = () => 'unified-couture-gift-v1';

  const pendingBoxes: {
    geom: THREE.BufferGeometry;
    pos: THREE.Vector3;
    quat: THREE.Quaternion;
    rotY: number;
    boundR: number;
    h: number;
    accentColor: THREE.Color;
  }[] = [];

  const targetCount = 12;
  const archetypes: ('square' | 'wide' | 'hatbox')[] = ['square', 'wide', 'hatbox'];

  let attempts = 0;
  while (pendingBoxes.length < targetCount && attempts < 450) {
    attempts++;
    const idx = pendingBoxes.length;
    const archetype = archetypes[idx % archetypes.length];
    const palette = LUXURY_GIFT_PALETTES[idx % LUXURY_GIFT_PALETTES.length];

    let w: number;
    let d: number;
    let h: number;
    if (archetype === 'square') {
      w = 0.34 + rng() * 0.16;
      d = w * (0.92 + rng() * 0.16);
      h = 0.28 + rng() * 0.17;
    } else if (archetype === 'wide') {
      w = 0.44 + rng() * 0.18;
      d = 0.30 + rng() * 0.12;
      h = 0.19 + rng() * 0.12;
    } else {
      w = 0.36 + rng() * 0.14;
      d = w;
      h = 0.24 + rng() * 0.14;
    }

    const boundR = Math.hypot(w * 0.5, d * 0.5) + 0.025;
    const angle = (idx / targetCount) * Math.PI * 2 + (rng() - 0.5) * 0.55;
    const radialDist = 1.06 + boundR + rng() * 1.45;
    const x = Math.cos(angle) * radialDist;
    const z = Math.sin(angle) * radialDist;

    if (radialDist - boundR < 0.90) continue;

    let overlaps = false;
    for (const other of pendingBoxes) {
      const dist = Math.hypot(x - other.pos.x, z - other.pos.z);
      if (dist < boundR + other.boundR + 0.08) {
        overlaps = true;
        break;
      }
    }
    if (overlaps) continue;

    const groundY = getSnowHeight(x, z) - 0.012;
    const totalGiftTopY = groundY + h + bowHeightEstimate(w, d);
    const branchClearY = getLowestBranchY(x, z);
    if (totalGiftTopY > branchClearY - 0.045) {
      continue;
    }

    const geom = createSingleGiftBoxGeometry(archetype, w, h, d, palette, rng);
    const normal = getSnowNormal(x, z);
    const blendedUp = new THREE.Vector3(0, 1, 0).lerp(normal, 0.65).normalize();
    const qSlope = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), blendedUp);
    const rotY = rng() * Math.PI * 2;
    const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
    const quat = new THREE.Quaternion().multiplyQuaternions(qSlope, qYaw);

    pendingBoxes.push({
      geom,
      pos: new THREE.Vector3(x, groundY, z),
      quat,
      rotY,
      boundR,
      h,
      accentColor: new THREE.Color(palette.ribbonHex),
    });
  }

  // Pack all placed couture gift boxes into a single WebGL2 BatchedMesh (1 Draw Call!)
  let totalVertices = 0;
  for (const pb of pendingBoxes) {
    totalVertices += pb.geom.attributes.position.count;
  }

  const batchedMesh = new THREE.BatchedMesh(
    Math.max(1, pendingBoxes.length),
    Math.max(3, totalVertices),
    Math.max(3, totalVertices),
    unifiedGiftMat
  );
  batchedMesh.name = 'BatchedCoutureGiftBoxes';
  batchedMesh.castShadow = true;
  batchedMesh.receiveShadow = true;
  batchedMesh.frustumCulled = false;

  const records: GiftBoxRecord[] = [];
  const mat4 = new THREE.Matrix4();
  const unitScale = new THREE.Vector3(1, 1, 1);

  pendingBoxes.forEach((pb, idx) => {
    const geomId = batchedMesh.addGeometry(pb.geom);
    const instId = batchedMesh.addInstance(geomId);
    mat4.compose(pb.pos, pb.quat, unitScale);
    batchedMesh.setMatrixAt(instId, mat4);
    pb.geom.dispose();

    records.push({
      id: idx,
      batchInstanceId: instId,
      basePosition: pb.pos,
      baseQuaternion: pb.quat,
      baseRotationY: pb.rotY,
      boundingRadius: pb.boundR,
      height: pb.h,
      tiltX: 0,
      tiltZ: 0,
      velX: 0,
      velZ: 0,
      bounceY: 0,
      velY: 0,
      accentColor: pb.accentColor,
    });
  });

  container.add(batchedMesh);
  return { group: container, batchedMesh, records };
}

function bowHeightEstimate(w: number, d: number): number {
  return Math.min(w, d) * 0.34 * 0.82;
}
