import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BranchAnchor } from '../types';
import { computeNebulaPosition, createPRNG, valueNoise3D } from '../utils/prng';

export interface FirTreeBuildResult {
  group: THREE.Group;
  woodMesh: THREE.Mesh;
  needlesMesh: THREE.InstancedMesh;
  needleCount: number;
  anchors: BranchAnchor[];
  spiralPathPoints: THREE.Vector3[];
  apexY: number;
  getLowestBranchYAt: (x: number, z: number) => number;
}

interface ShootSegment {
  curve: THREE.CatmullRomCurve3;
  length: number;
  baseRadius: number;
  tipRadius: number;
  order: 0 | 1 | 2 | 3; // 0: trunk, 1: primary bough, 2: secondary lateral, 3: tertiary twig
  heightNorm: number;
  exposure: number;
  azimuth: number;
}

/**
 * Sculpted 3D diamond-cross-section pine needle geometry (8 triangles, true 3D normals)
 * growing along +Z from petiole (0,0,0) to pointed drooping tip (0, -0.035, 1.0).
 */
function createPineNeedle3DGeometry(): THREE.BufferGeometry {
  const base = [0, 0, 0];
  const midTop = [0, 0.038, 0.42];
  const midRight = [0.052, 0.008, 0.42];
  const midBottom = [0, -0.024, 0.42];
  const midLeft = [-0.052, 0.008, 0.42];
  const tip = [0, -0.028, 1.0];

  const tris = [
    // Top-Right facet (+X, +Y outward normal)
    ...base, ...midTop, ...midRight,
    ...midTop, ...tip, ...midRight,
    // Bottom-Right facet (+X, -Y outward normal)
    ...base, ...midRight, ...midBottom,
    ...midRight, ...tip, ...midBottom,
    // Bottom-Left facet (-X, -Y outward normal)
    ...base, ...midBottom, ...midLeft,
    ...midBottom, ...tip, ...midLeft,
    // Top-Left facet (-X, +Y outward normal)
    ...base, ...midLeft, ...midTop,
    ...midLeft, ...tip, ...midTop,
  ];

  const geom = new THREE.BufferGeometry();
  const posAttr = new THREE.Float32BufferAttribute(tris, 3);
  geom.setAttribute('position', posAttr);

  // Local UV.y = longitudinal progress along needle [0..1] for SSS tip translucency & AO
  const uvs = new Float32Array((tris.length / 3) * 2);
  for (let i = 0; i < tris.length / 3; i++) {
    const z = tris[i * 3 + 2];
    const x = tris[i * 3];
    uvs[i * 2] = x * 8.0 + 0.5;
    uvs[i * 2 + 1] = z;
  }
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds a tapered woody branch/trunk tube along a 3D CatmullRomCurve3 with bark ridges
 * and vertex-color ambient occlusion.
 */
function buildTaperedWoodTube(
  curve: THREE.CatmullRomCurve3,
  tubularSegments: number,
  radialSegments: number,
  rStart: number,
  rEnd: number,
  isTrunk: boolean
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const barkBase = new THREE.Color('#3b2618');
  const barkShoot = new THREE.Color('#573b24');
  const tmpColor = new THREE.Color();
  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  const B = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const u = i / tubularSegments;
    curve.getPointAt(u, P);
    N.copy(frames.normals[i]);
    B.copy(frames.binormals[i]);

    // Natural root flare near trunk base
    let radius = THREE.MathUtils.lerp(rStart, rEnd, Math.pow(u, 0.86));
    if (isTrunk && u < 0.14) {
      radius *= 1.0 + Math.pow(1.0 - u / 0.14, 2.0) * 0.42;
    }

    tmpColor.copy(barkBase).lerp(barkShoot, isTrunk ? u * 0.35 : 0.45 + u * 0.55);
    const ao = isTrunk ? THREE.MathUtils.lerp(0.62, 0.95, u) : THREE.MathUtils.lerp(0.58, 1.0, u);

    for (let j = 0; j <= radialSegments; j++) {
      const v = (j / radialSegments) * Math.PI * 2;
      const sin = Math.sin(v);
      const cos = Math.cos(v);

      let rDisplaced = radius;
      if (isTrunk) {
        const furrow = Math.sin(v * 7.0 + u * 11.0) * 0.06 + valueNoise3D(cos * 3.0, u * 14.0, sin * 3.0) * 0.08;
        rDisplaced *= 1.0 + furrow;
      }

      const vx = P.x + rDisplaced * (cos * N.x + sin * B.x);
      const vy = P.y + rDisplaced * (cos * N.y + sin * B.y);
      const vz = P.z + rDisplaced * (cos * N.z + sin * B.z);

      positions.push(vx, vy, vz);
      colors.push(tmpColor.r * ao, tmpColor.g * ao, tmpColor.b * ao);
    }
  }

  const stride = radialSegments + 1;
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geom.setIndex(indices);
  const nonIdx = geom.toNonIndexed();
  nonIdx.computeVertexNormals();
  geom.dispose();
  return nonIdx;
}

/**
 * Parametric Botanical Nordmann Fir Generator (Abies nordmanniana):
 * - Tapering organic trunk + 19 primary whorls + inter-whorl shoots + secondary & tertiary fronds
 * - ~54,000 3D pine needles in a single InstancedMesh with gravity curve, forward phyllotaxis,
 *   inner-to-outer density gradient, SSS/frost metadata, and spiral galaxy morph targets.
 */
export function createBotanicalFirTree(
  targetNeedleCount = 54000,
  woodMaterial?: THREE.Material,
  needleMaterial?: THREE.Material
): FirTreeBuildResult {
  const rng = createPRNG(20261225);
  const apexY = 7.66;
  const lowestWhorlY = 0.94;
  const topWhorlY = 7.36;

  // 1. Central Trunk with subtle organic curvature
  const trunkPts: THREE.Vector3[] = [];
  const trunkSteps = 14;
  for (let i = 0; i <= trunkSteps; i++) {
    const t = i / trunkSteps;
    const y = t * apexY;
    const swayAmplitude = Math.sin(t * Math.PI) * 0.045;
    const sx = Math.sin(t * 4.2 + 0.4) * swayAmplitude;
    const sz = Math.cos(t * 3.6 + 1.1) * swayAmplitude;
    trunkPts.push(new THREE.Vector3(sx, y, sz));
  }
  const trunkCurve = new THREE.CatmullRomCurve3(trunkPts);

  const woodGeoms: THREE.BufferGeometry[] = [];
  woodGeoms.push(buildTaperedWoodTube(trunkCurve, 28, 10, 0.165, 0.016, true));

  const shoots: ShootSegment[] = [];
  const anchors: BranchAnchor[] = [];
  const lowestBoughSamples: { x: number; y: number; z: number }[] = [];

  // Envelope radius R(h) for classic rich Nordmann Fir silhouette
  const evaluateBoughRadius = (hNorm: number): number => {
    const clamped = THREE.MathUtils.clamp(hNorm, 0, 1);
    const bell = 0.93 + 0.13 * Math.sin(clamped * Math.PI * 0.95);
    return 2.52 * Math.pow(1.0 - clamped * 0.905, 0.88) * bell;
  };

  // 2. Hierarchical Branching: 19 Main Whorls + Inter-whorl infill shoots
  const whorlCount = 19;
  const goldenAngle = 2.39996323;

  for (let w = 0; w < whorlCount; w++) {
    const hNorm = w / (whorlCount - 1);
    // Slightly denser vertical spacing toward crown
    const yWhorl = THREE.MathUtils.lerp(lowestWhorlY, topWhorlY, Math.pow(hNorm, 0.96));
    const uTrunk = yWhorl / apexY;
    const trunkOrigin = trunkCurve.getPointAt(uTrunk);

    const branchCount = Math.round(THREE.MathUtils.lerp(8, 5, hNorm));
    const whorlBaseAngle = w * goldenAngle;

    for (let b = 0; b < branchCount; b++) {
      const azimuth =
        whorlBaseAngle + (b / branchCount) * Math.PI * 2 + (rng() - 0.5) * 0.18;
      const dirX = Math.cos(azimuth);
      const dirZ = Math.sin(azimuth);

      const maxR = evaluateBoughRadius(hNorm) * (0.90 + rng() * 0.18);

      // Gravity droop profile: rises slightly leaving trunk, bows gracefully mid-bough,
      // and turns gently upward at the fresh growing tip!
      const droopFactor = THREE.MathUtils.lerp(0.32, 0.05, hNorm);
      const tipCurlUp = THREE.MathUtils.lerp(0.11, 0.07, hNorm);

      const p0 = trunkOrigin.clone();
      const p1 = new THREE.Vector3(
        trunkOrigin.x + dirX * maxR * 0.28,
        yWhorl + 0.05 - droopFactor * 0.22,
        trunkOrigin.z + dirZ * maxR * 0.28
      );
      const p2 = new THREE.Vector3(
        trunkOrigin.x + dirX * maxR * 0.64,
        yWhorl - droopFactor * 0.88 + (rng() - 0.5) * 0.04,
        trunkOrigin.z + dirZ * maxR * 0.64
      );
      const p3 = new THREE.Vector3(
        trunkOrigin.x + dirX * maxR * 0.88,
        yWhorl - droopFactor * 1.02 + tipCurlUp * 0.35,
        trunkOrigin.z + dirZ * maxR * 0.88
      );
      const p4 = new THREE.Vector3(
        trunkOrigin.x + dirX * maxR,
        yWhorl - droopFactor * 0.92 + tipCurlUp,
        trunkOrigin.z + dirZ * maxR
      );

      const primaryCurve = new THREE.CatmullRomCurve3([p0, p1, p2, p3, p4]);
      const rBase = THREE.MathUtils.lerp(0.036, 0.011, hNorm);
      const rTip = THREE.MathUtils.lerp(0.006, 0.003, hNorm);

      woodGeoms.push(buildTaperedWoodTube(primaryCurve, 8, 5, rBase, rTip, false));

      shoots.push({
        curve: primaryCurve,
        length: maxR,
        baseRadius: rBase,
        tipRadius: rTip,
        order: 1,
        heightNorm: hNorm,
        exposure: 0.55 + 0.45 * hNorm,
        azimuth,
      });

      if (w <= 2) {
        for (let s = 2; s <= 10; s++) {
          const sp = primaryCurve.getPointAt(s / 10);
          lowestBoughSamples.push({ x: sp.x, y: sp.y, z: sp.z });
        }
      }

      // Record sturdy outer branch underside anchors for ornaments (keep above y=1.28m so ornaments clear all gifts below)
      const anchorTs = hNorm < 0.78 ? [0.62, 0.84] : [0.76];
      for (const at of anchorTs) {
        const pt = primaryCurve.getPointAt(at);
        if (pt.y < 1.28) continue;
        const tan = primaryCurve.getTangentAt(at);
        anchors.push({
          id: anchors.length,
          position: pt.clone().add(new THREE.Vector3(0, -0.022, 0)),
          branchDir: tan.clone(),
          heightNorm: hNorm,
          radialDist: Math.hypot(pt.x, pt.z),
          azimuth,
          occupied: false,
        });
      }

      // 3. Secondary Lateral Branches (羽状侧枝) sprouting in opposite pairs along primary bough
      const pairCount = Math.max(2, Math.round(THREE.MathUtils.lerp(6, 2, hNorm)));
      for (let p = 0; p < pairCount; p++) {
        const tAttach = 0.20 + (p / pairCount) * 0.68 + (rng() - 0.5) * 0.03;
        const originSec = primaryCurve.getPointAt(tAttach);
        const tangentPri = primaryCurve.getTangentAt(tAttach).normalize();
        const lateralRight = new THREE.Vector3()
          .crossVectors(tangentPri, new THREE.Vector3(0, 1, 0))
          .normalize();

        for (const side of [-1, 1]) {
          const secLen = maxR * (1.0 - tAttach * 0.68) * (0.36 + rng() * 0.12);
          if (secLen < 0.11) continue;

          // Sweep 46 deg forward along primary bough + slight upward dihedral fan
          const spreadAngle = (0.76 + (rng() - 0.5) * 0.14) * side;
          const secDir = tangentPri
            .clone()
            .multiplyScalar(Math.cos(spreadAngle))
            .addScaledVector(lateralRight, Math.sin(spreadAngle))
            .add(new THREE.Vector3(0, 0.10, 0))
            .normalize();

          const sp1 = originSec
            .clone()
            .addScaledVector(secDir, secLen * 0.52)
            .add(new THREE.Vector3(0, -secLen * 0.08, 0));
          const sp2 = originSec
            .clone()
            .addScaledVector(secDir, secLen)
            .add(new THREE.Vector3(0, -secLen * 0.11 + 0.022, 0));

          const secCurve = new THREE.CatmullRomCurve3([originSec.clone(), sp1, sp2]);

          if (secLen > 0.20) {
            woodGeoms.push(
              buildTaperedWoodTube(secCurve, 4, 4, rBase * 0.45, 0.0028, false)
            );
          }

          shoots.push({
            curve: secCurve,
            length: secLen,
            baseRadius: rBase * 0.45,
            tipRadius: 0.0028,
            order: 2,
            heightNorm: hNorm,
            exposure: THREE.MathUtils.clamp(tAttach * 0.85 + 0.25, 0.25, 1.0),
            azimuth,
          });

          // Occasional outer ornament anchor on strong lower/mid secondary tips
          if (p >= pairCount - 2 && hNorm < 0.72 && rng() > 0.48) {
            const sTip = secCurve.getPointAt(0.84);
            if (sTip.y >= 1.28) {
              anchors.push({
                id: anchors.length,
                position: sTip.clone().add(new THREE.Vector3(0, -0.018, 0)),
                branchDir: secDir.clone(),
                heightNorm: hNorm,
                radialDist: Math.hypot(sTip.x, sTip.z),
                azimuth: Math.atan2(sTip.z, sTip.x),
                occupied: false,
              });
            }
          }

          // 4. Tertiary Fan Twigs (三级小枝) for plush Nordmann fir foliage fullness
          if (secLen > 0.26) {
            const twigPairs = secLen > 0.52 ? 2 : 1;
            for (let tw = 0; tw < twigPairs; tw++) {
              const tTwig = 0.34 + tw * 0.34;
              const twOrigin = secCurve.getPointAt(tTwig);
              const twTan = secCurve.getTangentAt(tTwig).normalize();
              const twLat = new THREE.Vector3()
                .crossVectors(twTan, new THREE.Vector3(0, 1, 0))
                .normalize();

              for (const twSide of [-1, 1]) {
                const twLen = secLen * 0.46 * (1.0 - tTwig * 0.4);
                const twDir = twTan
                  .clone()
                  .multiplyScalar(0.74)
                  .addScaledVector(twLat, 0.67 * twSide)
                  .add(new THREE.Vector3(0, 0.08, 0))
                  .normalize();
                const twEnd = twOrigin
                  .clone()
                  .addScaledVector(twDir, twLen)
                  .add(new THREE.Vector3(0, -twLen * 0.07, 0));
                const twCurve = new THREE.CatmullRomCurve3([twOrigin.clone(), twEnd]);
                shoots.push({
                  curve: twCurve,
                  length: twLen,
                  baseRadius: 0.0035,
                  tipRadius: 0.002,
                  order: 3,
                  heightNorm: hNorm,
                  exposure: THREE.MathUtils.clamp(tAttach + 0.25, 0.35, 1.0),
                  azimuth,
                });
              }
            }
          }
        }
      }
    }

    // Inter-whorl short interior shoots between whorls so trunk core looks lushly clothed
    if (w < whorlCount - 1) {
      const yMid = yWhorl + ((topWhorlY - lowestWhorlY) / whorlCount) * 0.5;
      const uMid = THREE.MathUtils.clamp(yMid / apexY, 0.05, 0.97);
      const midOrigin = trunkCurve.getPointAt(uMid);
      const interCount = 3;
      for (let ic = 0; ic < interCount; ic++) {
        const ia = whorlBaseAngle + goldenAngle * 0.5 + (ic / interCount) * Math.PI * 2;
        const iLen = evaluateBoughRadius(hNorm) * (0.42 + rng() * 0.16);
        const iEnd = new THREE.Vector3(
          midOrigin.x + Math.cos(ia) * iLen,
          yMid - iLen * 0.14,
          midOrigin.z + Math.sin(ia) * iLen
        );
        const iMid = midOrigin.clone().lerp(iEnd, 0.52).add(new THREE.Vector3(0, -0.03, 0));
        const iCurve = new THREE.CatmullRomCurve3([midOrigin.clone(), iMid, iEnd]);
        shoots.push({
          curve: iCurve,
          length: iLen,
          baseRadius: 0.008,
          tipRadius: 0.003,
          order: 2,
          heightNorm: hNorm,
          exposure: 0.32,
          azimuth: ia,
        });
      }
    }
  }

  // Apical Crown Spire Shoots leading gracefully into Crystal Star socket (7.15m -> 7.66m)
  const spireOrigin = trunkCurve.getPointAt(0.935);
  const spireTop = trunkCurve.getPointAt(0.998);
  const leaderCurve = new THREE.CatmullRomCurve3([spireOrigin.clone(), spireTop.clone()]);
  shoots.push({
    curve: leaderCurve,
    length: 1.65, // boosted foliage weight so leader spire is densely clothed in upward fir needles!
    baseRadius: 0.016,
    tipRadius: 0.009,
    order: 3,
    heightNorm: 0.98,
    exposure: 1.0,
    azimuth: 0,
  });
  // Add 10 steep upward-hugging crown shoots around y = 7.22..7.58m to form a plush natural spire tip
  for (let cs = 0; cs < 10; cs++) {
    const tCrown = 0.938 + (cs / 10) * 0.052;
    const cOrig = trunkCurve.getPointAt(tCrown);
    const cAngle = cs * goldenAngle;
    const cSpan = THREE.MathUtils.lerp(0.24, 0.07, cs / 9);
    const cLift = THREE.MathUtils.lerp(0.16, 0.11, cs / 9);
    const cTip = new THREE.Vector3(
      cOrig.x + Math.cos(cAngle) * cSpan,
      cOrig.y + cLift,
      cOrig.z + Math.sin(cAngle) * cSpan
    );
    shoots.push({
      curve: new THREE.CatmullRomCurve3([cOrig.clone(), cOrig.clone().lerp(cTip, 0.5), cTip]),
      length: 0.75,
      baseRadius: 0.008,
      tipRadius: 0.003,
      order: 3,
      heightNorm: 0.96 + (cs / 10) * 0.03,
      exposure: 1.0,
      azimuth: cAngle,
    });
  }

  // Merge all trunk & branch wood into 1 single draw call
  const mergedWoodGeom = mergeGeometries(woodGeoms, false);
  woodGeoms.forEach((g) => g.dispose());

  const defaultWoodMat =
    woodMaterial ??
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.02,
    });
  const woodMesh = new THREE.Mesh(mergedWoodGeom, defaultWoodMat);
  woodMesh.name = 'FirTrunkAndBranches';
  woodMesh.castShadow = true;
  woodMesh.receiveShadow = true;

  // 5. Distribute ~54,000 Instanced 3D Pine Needles across all shoots proportionally to weighted foliage length
  const shootWeights = shoots.map((s) => {
    const orderMultiplier = s.order === 1 ? 0.72 : s.order === 2 ? 1.32 : 1.55;
    // Slightly denser needles on outer/mid shoots
    return s.length * orderMultiplier;
  });
  const totalWeight = shootWeights.reduce((acc, v) => acc + v, 0);

  // Pre-calculate exact total needle count
  const perShootCounts = shootWeights.map((w) =>
    Math.max(8, Math.round((w / totalWeight) * targetNeedleCount))
  );
  const actualNeedleCount = perShootCounts.reduce((acc, c) => acc + c, 0);

  const needleGeom = createPineNeedle3DGeometry();
  const needleMetaArray = new Float32Array(actualNeedleCount * 4);
  const nebulaTargetArray = new Float32Array(actualNeedleCount * 4);

  const defaultNeedleMat =
    needleMaterial ??
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#1d4d30'),
      roughness: 0.56,
      metalness: 0.04,
    });

  const needlesMesh = new THREE.InstancedMesh(needleGeom, defaultNeedleMat, actualNeedleCount);
  needlesMesh.name = 'InstancedFirNeedles';
  // Woody boughs & ornaments cast tree shadows onto snow/gifts; skipping 40k sub-cm needles in shadow pass halves vertex cost & prevents shadow acne
  needlesMesh.castShadow = false;
  needlesMesh.receiveShadow = true;
  needlesMesh.frustumCulled = false; // stays visible during galaxy nebula expansion

  const dummyMat = new THREE.Matrix4();
  const qOrient = new THREE.Quaternion();
  const vScale = new THREE.Vector3();
  const ptOnShoot = new THREE.Vector3();
  const shootTangent = new THREE.Vector3();
  const shootRight = new THREE.Vector3();
  const shootUp = new THREE.Vector3();
  const needleDir = new THREE.Vector3();
  const needleUp = new THREE.Vector3();
  const needleRight = new THREE.Vector3();
  const rotBasis = new THREE.Matrix4();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const nebulaVec = new THREE.Vector3();

  let cursor = 0;

  for (let si = 0; si < shoots.length; si++) {
    const s = shoots[si];
    const count = perShootCounts[si];
    // Primary branches have bare woody inner 18% near trunk; lateral twigs have needles end-to-end
    const tStart = s.order === 1 ? 0.16 : 0.03;

    for (let ni = 0; ni < count; ni++) {
      const rawFrac = (ni + rng() * 0.75) / count;
      // Gentle tip-ward density bias so outer growing shoot buds are densely clothed in needles
      const frac = 1.0 - Math.pow(1.0 - rawFrac, 1.16);
      const t = THREE.MathUtils.clamp(tStart + frac * (1.0 - tStart), 0.01, 1.0);

      s.curve.getPointAt(t, ptOnShoot);
      s.curve.getTangentAt(t, shootTangent).normalize();

      shootRight.crossVectors(shootTangent, worldUp);
      if (shootRight.lengthSq() < 1e-4) {
        shootRight.set(1, 0, 0);
      } else {
        shootRight.normalize();
      }
      shootUp.crossVectors(shootRight, shootTangent).normalize();

      // Nordmann fir pectinate phyllotaxis:
      // Needles sprout predominantly in lush left/right upper-lateral ranks + upper crown rows,
      // sweeping forward 35..54 deg toward shoot tip!
      const rankPattern = ni % 5;
      let lateralSign = rankPattern % 2 === 0 ? 1 : -1;
      let elevationAngle: number;
      if (rankPattern < 2) {
        // Lower-lateral lush rank
        elevationAngle = 0.08 + rng() * 0.25;
      } else if (rankPattern < 4) {
        // Upper-lateral V-rank
        elevationAngle = 0.45 + rng() * 0.42;
      } else {
        // Top-forward ridge needle
        lateralSign = (rng() - 0.5) * 0.7;
        elevationAngle = 0.85 + rng() * 0.35;
      }

      const forwardSweep = 0.62 + rng() * 0.22; // cos-like forward bias along shoot
      const spreadMag = Math.sqrt(Math.max(0.05, 1.0 - forwardSweep * forwardSweep));

      needleDir
        .copy(shootTangent)
        .multiplyScalar(forwardSweep)
        .addScaledVector(shootRight, lateralSign * Math.cos(elevationAngle) * spreadMag)
        .addScaledVector(shootUp, Math.sin(elevationAngle) * spreadMag)
        // Subtle gravity sag on longer lower needles
        .addScaledVector(worldUp, -0.09 * (1.0 - s.heightNorm * 0.5))
        .normalize();

      // Offset needle base slightly out to bark surface
      const rWood = THREE.MathUtils.lerp(s.baseRadius, s.tipRadius, t);
      ptOnShoot.addScaledVector(needleDir, rWood * 0.65);

      // Construct orthonormal basis where +Z = needleDir and +Y faces generally upward so top facets catch snow!
      needleRight.crossVectors(worldUp, needleDir);
      if (needleRight.lengthSq() < 1e-5) {
        needleRight.set(1, 0, 0);
      } else {
        needleRight.normalize();
      }
      needleUp.crossVectors(needleDir, needleRight).normalize();

      // Slight natural roll twist (±16 deg)
      const roll = (rng() - 0.5) * 0.55;
      if (Math.abs(roll) > 0.01) {
        const cosR = Math.cos(roll);
        const sinR = Math.sin(roll);
        const rx = needleRight.x * cosR + needleUp.x * sinR;
        const ry = needleRight.y * cosR + needleUp.y * sinR;
        const rz = needleRight.z * cosR + needleUp.z * sinR;
        needleUp.set(
          needleUp.x * cosR - needleRight.x * sinR,
          needleUp.y * cosR - needleRight.y * sinR,
          needleUp.z * cosR - needleRight.z * sinR
        );
        needleRight.set(rx, ry, rz);
      }

      rotBasis.makeBasis(needleRight, needleUp, needleDir);
      qOrient.setFromRotationMatrix(rotBasis);

      // Botanical scale: slightly fuller needles on lower/mid boughs, finer delicate needles near top crown & shoot tips
      const tipTaper = 1.0 - Math.pow(t, 3.5) * 0.32;
      const crownTaper = THREE.MathUtils.lerp(1.16, 0.78, s.heightNorm);
      const needleLen = (0.098 + rng() * 0.048) * tipTaper * crownTaper;
      const needleThickness = needleLen * (1.12 + rng() * 0.28);

      vScale.set(needleThickness, needleThickness, needleLen);
      dummyMat.compose(ptOnShoot, qOrient, vScale);
      needlesMesh.setMatrixAt(cursor, dummyMat);

      // Per-needle botanical & shader metadata
      const radialNorm = THREE.MathUtils.clamp(
        Math.hypot(ptOnShoot.x, ptOnShoot.z) / Math.max(0.35, evaluateBoughRadius(s.heightNorm)),
        0,
        1
      );
      const shelterExposure = THREE.MathUtils.clamp(
        s.exposure * (0.35 + 0.65 * radialNorm) * (0.75 + 0.35 * (needleUp.y * 0.5 + 0.5)),
        0.05,
        1.0
      );

      needleMetaArray[cursor * 4] = s.heightNorm;
      needleMetaArray[cursor * 4 + 1] = radialNorm; // 0 = old inner dark pine, 1 = fresh emerald outer tip
      needleMetaArray[cursor * 4 + 2] = rng(); // sparkle & wind phase seed
      needleMetaArray[cursor * 4 + 3] = shelterExposure; // frost & snow accumulation weight

      // Precompute 3-arm spiral galaxy nebula target for smooth GPU morphing
      const armHint = Math.floor(((s.azimuth % (Math.PI * 2)) + Math.PI * 2) / ((Math.PI * 2) / 3));
      const { pos: nebPos, armPhase } = computeNebulaPosition(rng, armHint, nebulaVec);
      nebulaTargetArray[cursor * 4] = nebPos.x;
      nebulaTargetArray[cursor * 4 + 1] = nebPos.y;
      nebulaTargetArray[cursor * 4 + 2] = nebPos.z;
      nebulaTargetArray[cursor * 4 + 3] = armPhase;

      cursor++;
    }
  }

  needlesMesh.instanceMatrix.needsUpdate = true;
  needleGeom.setAttribute('aNeedleMeta', new THREE.InstancedBufferAttribute(needleMetaArray, 4));
  needleGeom.setAttribute(
    'aNebulaTarget',
    new THREE.InstancedBufferAttribute(nebulaTargetArray, 4)
  );

  // 6. Generate graceful 9.5-turn Spiral Garland Path nestled organically inside outer bough tips!
  const spiralPathPoints: THREE.Vector3[] = [];
  const spiralTurns = 9.5;
  const spiralSamples = 260;
  for (let i = 0; i <= spiralSamples; i++) {
    const u = i / spiralSamples;
    const hNorm = Math.pow(u, 0.95);
    const yBase = THREE.MathUtils.lerp(1.26, 7.22, hNorm);
    const theta = u * spiralTurns * Math.PI * 2 + 0.6;
    const scallopCount = spiralTurns * 6.5;
    const catenarySag =
      Math.pow(Math.sin(u * scallopCount * Math.PI), 2) *
      THREE.MathUtils.lerp(0.09, 0.025, hNorm);
    const rOuter = evaluateBoughRadius(hNorm) * 0.81 - catenarySag * 0.25;

    spiralPathPoints.push(
      new THREE.Vector3(
        Math.cos(theta) * rOuter,
        yBase - catenarySag - THREE.MathUtils.lerp(0.16, 0.03, hNorm),
        Math.sin(theta) * rOuter
      )
    );
  }

  const group = new THREE.Group();
  group.name = 'BotanicalFirTree';
  group.add(woodMesh, needlesMesh);

  // Exact clearance query at (x, z) so gift boxes underneath NEVER intersect lowest drooping branches!
  const getLowestBranchYAt = (x: number, z: number): number => {
    const r = Math.hypot(x, z);
    if (r > 2.68) return 99.0; // Completely outside canopy drip-line
    let minY = 99.0;
    for (const s of lowestBoughSamples) {
      const distXZ = Math.hypot(x - s.x, z - s.z);
      if (distXZ < 0.55) {
        // Account for drooping needles extending ~8cm below branch wood
        minY = Math.min(minY, s.y - 0.085);
      }
    }
    return minY === 99.0 ? 0.68 : minY;
  };

  return {
    group,
    woodMesh,
    needlesMesh,
    needleCount: actualNeedleCount,
    anchors,
    spiralPathPoints,
    apexY,
    getLowestBranchYAt,
  };
}
