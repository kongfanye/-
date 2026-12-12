import * as THREE from 'three';
import type { GiftBoxRecord } from '../types';
import type {
  OrnamentInstanceState,
  OrnamentsAndGarlandResult,
} from '../geometry/ornamentsAndLights';

export interface InteractionCallbacks {
  onOrnamentHit?: (worldPos: THREE.Vector3, isBell: boolean, strength: number) => void;
  onGiftHit?: (worldPos: THREE.Vector3, giftId: number) => void;
  onWishOrnamentClick?: (wishId: string) => void;
  onTreeBranchDoubleClick?: (worldPos: THREE.Vector3) => void;
}

export interface PhysicsAndBurstSystem {
  stardustPoints: THREE.Points;
  emitStardustBurst: (origin: THREE.Vector3, color?: THREE.Color, count?: number) => void;
  registerWishMeshes: (meshes: THREE.Object3D[]) => void;
  triggerOrnamentImpulseAt: (worldPos: THREE.Vector3, radius: number, strength: number) => void;
  update: (
    dt: number,
    elapsed: number,
    morphProgress: number,
    windStrength: number,
    windAngle: number
  ) => void;
  dispose: () => void;
}

/**
 * Zero-GC Damped Spherical Spring-Pendulum Physics + Gift Micro-Bounce +
 * Pre-allocated Ring-Buffer GPU Stardust Burst Particle System.
 */
export function createPhysicsAndBurstSystem(
  canvas: HTMLCanvasElement,
  camera: THREE.Camera,
  ornamentsResult: OrnamentsAndGarlandResult,
  giftBatchedMesh: THREE.BatchedMesh,
  giftRecords: GiftBoxRecord[],
  treeCanopyColliderMesh: THREE.Object3D,
  callbacks: InteractionCallbacks = {}
): PhysicsAndBurstSystem {
  const states: OrnamentInstanceState[] = ornamentsResult.ornamentStates;

  // 1. Pre-allocated GPU Ring-Buffer Stardust Particle Pool (520 particles, 1 Draw Call, 0 GC!)
  const maxParticles = 520;
  const pPositions = new Float32Array(maxParticles * 3);
  const pVelocities = new Float32Array(maxParticles * 3);
  const pColors = new Float32Array(maxParticles * 3);
  const pLife = new Float32Array(maxParticles * 2); // x: currentAge, y: maxLifetime (0 = inactive)

  const stardustGeom = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pPositions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(pColors, 3);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  const lifeAttr = new THREE.BufferAttribute(pLife, 2);
  lifeAttr.setUsage(THREE.DynamicDrawUsage);

  stardustGeom.setAttribute('position', posAttr);
  stardustGeom.setAttribute('color', colAttr);
  stardustGeom.setAttribute('aLife', lifeAttr);

  const stardustMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute vec2 aLife;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vLifeNorm;

      void main() {
        vColor = color;
        if (aLife.y <= 0.001 || aLife.x >= aLife.y) {
          vLifeNorm = 1.0;
          gl_PointSize = 0.0;
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        vLifeNorm = clamp(aLife.x / aLife.y, 0.0, 1.0);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float sizeCurve = sin((1.0 - vLifeNorm) * 3.14159 * 0.85);
        gl_PointSize = clamp((58.0 * sizeCurve * uPixelRatio) / max(0.4, -mv.z), 2.0, 36.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vLifeNorm;

      void main() {
        if (vLifeNorm >= 1.0) discard;
        vec2 p = (gl_PointCoord - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        // 4-point star glint + soft warm halo
        float crossStar = exp(-abs(p.x) * 8.0) * exp(-abs(p.y) * 2.2)
                        + exp(-abs(p.y) * 8.0) * exp(-abs(p.x) * 2.2);
        float core = exp(-r * r * 5.0);
        float fade = pow(1.0 - vLifeNorm, 1.35);
        float intensity = (core * 0.9 + crossStar * 0.65) * fade;
        gl_FragColor = vec4(vColor * (1.1 + core * 0.6) * intensity, clamp(intensity, 0.0, 1.0));
      }
    `,
  });

  const stardustPoints = new THREE.Points(stardustGeom, stardustMat);
  stardustPoints.name = 'InteractiveStardustBursts';
  stardustPoints.frustumCulled = false;

  let ringCursor = 0;
  let activeParticlesExist = false;
  const defaultGold = new THREE.Color('#ffd984');

  const emitStardustBurst = (
    origin: THREE.Vector3,
    color: THREE.Color = defaultGold,
    count = 28
  ) => {
    activeParticlesExist = true;
    for (let i = 0; i < count; i++) {
      const idx = ringCursor;
      ringCursor = (ringCursor + 1) % maxParticles;

      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 0.45 + Math.random() * 1.65;

      pPositions[idx * 3] = origin.x + (Math.random() - 0.5) * 0.04;
      pPositions[idx * 3 + 1] = origin.y + (Math.random() - 0.5) * 0.04;
      pPositions[idx * 3 + 2] = origin.z + (Math.random() - 0.5) * 0.04;

      pVelocities[idx * 3] = Math.sin(phi) * Math.cos(theta) * speed;
      pVelocities[idx * 3 + 1] = Math.cos(phi) * speed + 0.55;
      pVelocities[idx * 3 + 2] = Math.sin(phi) * Math.sin(theta) * speed;

      const mixGold = Math.random() * 0.45;
      pColors[idx * 3] = THREE.MathUtils.lerp(color.r, 1.0, mixGold);
      pColors[idx * 3 + 1] = THREE.MathUtils.lerp(color.g, 0.92, mixGold);
      pColors[idx * 3 + 2] = THREE.MathUtils.lerp(color.b, 0.68, mixGold);

      pLife[idx * 2] = 0.001;
      pLife[idx * 2 + 1] = 0.65 + Math.random() * 0.75;
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    lifeAttr.needsUpdate = true;
  };

  // Pre-allocated scratch objects for zero-GC physics & raycasting
  const raycaster = new THREE.Raycaster();
  const pointerNDC = new THREE.Vector2();
  const prevPointerNDC = new THREE.Vector2();
  const pointerVelNDC = new THREE.Vector2();
  let hasPrevPointer = false;
  let lastHoverCheckTime = 0;

  const scratchMat4 = new THREE.Matrix4();
  const scratchQuat = new THREE.Quaternion();
  const scratchEuler = new THREE.Euler();
  const scratchPos = new THREE.Vector3();
  const scratchScale = new THREE.Vector3();
  const scratchBobPos = new THREE.Vector3();
  const scratchBobPosB = new THREE.Vector3();
  const scratchRayPt = new THREE.Vector3();
  const scratchHitPos = new THREE.Vector3();
  const scratchQSlope = new THREE.Quaternion();
  const scratchQTilt = new THREE.Quaternion();

  // Store initial ornament scales & yaw angles so matrix updates preserve exact scale & yaw
  const baseScales = new Float32Array(states.length);
  const baseYaws = new Float32Array(states.length);
  for (let i = 0; i < states.length; i++) {
    const st = states[i];
    const mesh =
      st.meshType === 'bauble'
        ? ornamentsResult.baublesMesh
        : st.meshType === 'finial'
          ? ornamentsResult.finialsMesh
          : ornamentsResult.bellsMesh;
    mesh.getMatrixAt(st.localIndex, scratchMat4);
    scratchMat4.decompose(scratchPos, scratchQuat, scratchScale);
    baseScales[i] = scratchScale.x;
    scratchEuler.setFromQuaternion(scratchQuat);
    baseYaws[i] = scratchEuler.y;
  }

  let wishMeshes: THREE.Object3D[] = [];
  const unitGiftScale = new THREE.Vector3(1, 1, 1);

  const triggerOrnamentImpulseAt = (
    worldPos: THREE.Vector3,
    radius: number,
    strength: number
  ) => {
    for (let i = 0; i < states.length; i++) {
      const st = states[i];
      const dx = st.pivot.x - worldPos.x;
      const dy = st.pivot.y - st.stringLength - worldPos.y;
      const dz = st.pivot.z - worldPos.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < radius) {
        const falloff = (1.0 - dist / radius) * strength;
        const norm = Math.max(0.05, Math.hypot(dx, dz));
        st.velZ += (dx / norm) * falloff * 5.2;
        st.velX -= (dz / norm) * falloff * 5.2;
      }
    }
  };

  // Pointer hover brushing: sweeps ray past ornaments & gifts to impart gentle wind/touch swing!
  const onPointerMove = (ev: PointerEvent) => {
    if (
      longPressTimer !== null &&
      Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y) > 10
    ) {
      clearLongPress();
    }
    const now = performance.now();
    if (now - lastHoverCheckTime < 28) return; // Throttle hover ray checks to ~35Hz for ultra-low CPU
    lastHoverCheckTime = now;

    const rect = canvas.getBoundingClientRect();
    pointerNDC.x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    pointerNDC.y = -((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;

    if (!hasPrevPointer) {
      prevPointerNDC.copy(pointerNDC);
      hasPrevPointer = true;
      return;
    }

    pointerVelNDC.subVectors(pointerNDC, prevPointerNDC);
    prevPointerNDC.copy(pointerNDC);

    const speed = pointerVelNDC.length();
    if (speed < 0.003) return;

    raycaster.setFromCamera(pointerNDC, camera);
    const ray = raycaster.ray;

    // Check closest approach of 3D cursor ray to every hanging ornament (< 0.24m brush zone)
    let brushedCount = 0;
    for (let i = 0; i < states.length; i++) {
      const st = states[i];
      scratchBobPos.set(st.pivot.x, st.pivot.y - st.stringLength, st.pivot.z);
      ray.closestPointToPoint(scratchBobPos, scratchRayPt);
      const dSq = scratchBobPos.distanceToSquared(scratchRayPt);
      if (dSq < 0.058) {
        const impulse = THREE.MathUtils.clamp(speed * 18.0, 0.25, 1.85) * (1.0 - Math.sqrt(dSq) / 0.24);
        st.velZ += (pointerVelNDC.x * 4.2 + (Math.random() - 0.5)) * impulse;
        st.velX += (pointerVelNDC.y * 3.5 + (Math.random() - 0.5)) * impulse;
        if (brushedCount === 0 && impulse > 0.65) {
          emitStardustBurst(scratchBobPos, st.baseColor, 8);
          callbacks.onOrnamentHit?.(scratchBobPos, st.meshType === 'bell', impulse * 0.45);
        }
        brushedCount++;
      }
    }

    // Subtle hover nudge on gift boxes too
    for (let gi = 0; gi < giftRecords.length; gi++) {
      const g = giftRecords[gi];
      scratchBobPos.set(g.basePosition.x, g.basePosition.y + g.height * 0.5, g.basePosition.z);
      ray.closestPointToPoint(scratchBobPos, scratchRayPt);
      if (scratchBobPos.distanceToSquared(scratchRayPt) < g.boundingRadius * g.boundingRadius * 0.85) {
        g.velZ -= pointerVelNDC.x * 1.4;
        g.velX += pointerVelNDC.y * 1.4;
      }
    }
  };

  let pointerDownPos = { x: 0, y: 0 };
  let longPressTimer: number | null = null;
  let longPressTriggered = false;

  const clearLongPress = () => {
    if (longPressTimer !== null) {
      window.clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  };

  const onPointerDown = (ev: PointerEvent) => {
    pointerDownPos = { x: ev.clientX, y: ev.clientY };
    longPressTriggered = false;
    clearLongPress();

    if (ev.pointerType === 'touch') {
      const cx = ev.clientX;
      const cy = ev.clientY;
      longPressTimer = window.setTimeout(() => {
        const rect = canvas.getBoundingClientRect();
        pointerNDC.x = ((cx - rect.left) / Math.max(1, rect.width)) * 2 - 1;
        pointerNDC.y = -((cy - rect.top) / Math.max(1, rect.height)) * 2 + 1;
        raycaster.setFromCamera(pointerNDC, camera);
        const hits = raycaster.intersectObject(treeCanopyColliderMesh, true);
        if (hits.length > 0) {
          longPressTriggered = true;
          callbacks.onTreeBranchDoubleClick?.(hits[0].point.clone());
        }
      }, 520);
    }
  };

  const onPointerUp = (ev: PointerEvent) => {
    clearLongPress();
    if (longPressTriggered) {
      longPressTriggered = false;
      return;
    }
    // Ignore orbit camera drag gestures (> 9px movement)
    if (Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y) > 9) {
      return;
    }

    const rect = canvas.getBoundingClientRect();
    pointerNDC.x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    pointerNDC.y = -((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    raycaster.setFromCamera(pointerNDC, camera);

    // 1. Priority 1: Check Custom Wish Ornaments
    if (wishMeshes.length > 0) {
      const wishHits = raycaster.intersectObjects(wishMeshes, true);
      if (wishHits.length > 0) {
        let obj: THREE.Object3D | null = wishHits[0].object;
        while (obj && !obj.userData?.wishId) {
          obj = obj.parent;
        }
        if (obj?.userData?.wishId) {
          emitStardustBurst(wishHits[0].point, defaultGold, 30);
          callbacks.onWishOrnamentClick?.(String(obj.userData.wishId));
          return;
        }
      }
    }

    // 2. Priority 2: Check Instanced Ornaments (Baubles, Finials, Bells)
    const ornamentMeshes = [
      ornamentsResult.baublesMesh,
      ornamentsResult.finialsMesh,
      ornamentsResult.bellsMesh,
    ];
    const ornHits = raycaster.intersectObjects(ornamentMeshes, false);
    if (ornHits.length > 0) {
      const hit = ornHits[0];
      const hitMesh = hit.object;
      const instId = hit.instanceId ?? -1;
      const mType =
        hitMesh === ornamentsResult.baublesMesh
          ? 'bauble'
          : hitMesh === ornamentsResult.finialsMesh
            ? 'finial'
            : 'bell';
      const st = states.find((s) => s.meshType === mType && s.localIndex === instId);
      if (st) {
        // Strong click swing + neighbor collision ripple + stardust burst!
        st.velX += (Math.random() - 0.5) * 6.8 + 2.4;
        st.velZ += (Math.random() - 0.5) * 6.8;
        scratchHitPos.copy(hit.point);
        triggerOrnamentImpulseAt(scratchHitPos, 0.52, 0.72);
        emitStardustBurst(scratchHitPos, st.baseColor, 34);
        callbacks.onOrnamentHit?.(scratchHitPos, mType === 'bell', 1.0);
        return;
      }
    }

    // 3. Priority 3: Check Batched Gift Boxes via WebGL2 BatchedMesh batchId
    const giftHits = raycaster.intersectObject(giftBatchedMesh, false);
    if (giftHits.length > 0) {
      const hitBatchId = (giftHits[0] as THREE.Intersection & { batchId?: number }).batchId;
      const rec =
        hitBatchId !== undefined
          ? giftRecords.find((r) => r.batchInstanceId === hitBatchId)
          : undefined;
      if (rec) {
        rec.velY = 1.45;
        rec.velX += (Math.random() - 0.5) * 4.8;
        rec.velZ += (Math.random() - 0.5) * 4.8;
        scratchHitPos.set(
          rec.basePosition.x,
          rec.basePosition.y + rec.height + 0.06,
          rec.basePosition.z
        );
        emitStardustBurst(scratchHitPos, rec.accentColor, 38);
        callbacks.onGiftHit?.(scratchHitPos, rec.id);
        return;
      }
    }
  };

  const onDoubleClick = (ev: MouseEvent) => {
    const rect = canvas.getBoundingClientRect();
    pointerNDC.x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    pointerNDC.y = -((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    raycaster.setFromCamera(pointerNDC, camera);

    const hits = raycaster.intersectObject(treeCanopyColliderMesh, true);
    if (hits.length > 0) {
      callbacks.onTreeBranchDoubleClick?.(hits[0].point.clone());
    }
  };

  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('dblclick', onDoubleClick);

  const update = (
    dt: number,
    elapsed: number,
    morphProgress: number,
    windStrength: number,
    windAngle: number
  ) => {
    const gravity = 9.81;
    const damping = 2.65;
    const windCos = Math.cos(windAngle);
    const windSin = Math.sin(windAngle);

    // 1. Update Spherical Damped Pendulum Physics & Galaxy Nebula Morphing on all Ornaments
    let baublesDirty = false;
    let finialsDirty = false;
    let bellsDirty = false;

    for (let i = 0; i < states.length; i++) {
      const st = states[i];

      // Ambient winter breeze gentle torque
      const windGust =
        Math.sin(elapsed * 1.65 + st.phase + st.pivot.y * 0.7) * windStrength * 0.45;
      const targetRestZ = windCos * windGust * 0.12;
      const targetRestX = windSin * windGust * 0.12;

      const omegaSq = gravity / Math.max(0.07, st.stringLength);
      const accX = -omegaSq * Math.sin(st.angleX - targetRestX) - damping * st.velX;
      const accZ = -omegaSq * Math.sin(st.angleZ - targetRestZ) - damping * st.velZ;

      st.velX += accX * dt;
      st.velZ += accZ * dt;
      st.angleX = THREE.MathUtils.clamp(st.angleX + st.velX * dt, -0.78, 0.78);
      st.angleZ = THREE.MathUtils.clamp(st.angleZ + st.velZ * dt, -0.78, 0.78);

      const isMoving =
        Math.abs(st.velX) > 0.0008 ||
        Math.abs(st.velZ) > 0.0008 ||
        Math.abs(st.angleX) > 0.0008 ||
        Math.abs(st.angleZ) > 0.0008 ||
        morphProgress > 0.0005 ||
        windStrength > 0.01;

      if (!isMoving) continue;

      // Neighbor micro-collision elastic bounce when swinging vigorously
      if (morphProgress < 0.05 && (Math.abs(st.angleX) > 0.12 || Math.abs(st.angleZ) > 0.12)) {
        scratchBobPos.set(
          st.pivot.x + Math.sin(st.angleZ) * st.stringLength,
          st.pivot.y - Math.cos(st.angleX) * Math.cos(st.angleZ) * st.stringLength,
          st.pivot.z - Math.sin(st.angleX) * st.stringLength
        );
        for (let j = i + 1; j < states.length; j++) {
          const other = states[j];
          if (Math.abs(st.pivot.y - other.pivot.y) > 0.32) continue;
          scratchBobPosB.set(
            other.pivot.x + Math.sin(other.angleZ) * other.stringLength,
            other.pivot.y - Math.cos(other.angleX) * Math.cos(other.angleZ) * other.stringLength,
            other.pivot.z - Math.sin(other.angleX) * other.stringLength
          );
          const minDist = st.radius + other.radius + 0.02;
          const distSq = scratchBobPos.distanceToSquared(scratchBobPosB);
          if (distSq < minDist * minDist && distSq > 1e-5) {
            const dist = Math.sqrt(distSq);
            const push = ((minDist - dist) / dist) * 4.5;
            const nx = scratchBobPos.x - scratchBobPosB.x;
            const nz = scratchBobPos.z - scratchBobPosB.z;
            st.velZ += nx * push;
            st.velX -= nz * push;
            other.velZ -= nx * push;
            other.velX += nz * push;
          }
        }
      }

      // Compose pivot + pendulum rotation (and smooth Galaxy Spiral Nebula morph if morphProgress > 0)
      scratchPos.copy(st.pivot);
      if (morphProgress > 0.0005) {
        const m = morphProgress * morphProgress * (3 - 2 * morphProgress);
        const rGal = Math.hypot(st.nebulaPos.x, st.nebulaPos.z);
        const ang = elapsed * (0.22 + 0.36 / (0.65 + rGal * 0.45));
        const rx = st.nebulaPos.x * Math.cos(ang) - st.nebulaPos.z * Math.sin(ang);
        const rz = st.nebulaPos.x * Math.sin(ang) + st.nebulaPos.z * Math.cos(ang);
        const swirl = Math.sin(m * Math.PI) * 0.85;
        scratchPos.set(
          THREE.MathUtils.lerp(st.pivot.x, rx, m) + Math.cos(elapsed + st.phase) * swirl,
          THREE.MathUtils.lerp(st.pivot.y, st.nebulaPos.y, m),
          THREE.MathUtils.lerp(st.pivot.z, rz, m) + Math.sin(elapsed + st.phase) * swirl
        );
      }

      scratchEuler.set(
        st.angleX * (1.0 - morphProgress),
        baseYaws[i] + morphProgress * elapsed * 0.8,
        st.angleZ * (1.0 - morphProgress)
      );
      scratchQuat.setFromEuler(scratchEuler);
      scratchScale.setScalar(baseScales[i] * (1.0 - morphProgress * 0.25));
      scratchMat4.compose(scratchPos, scratchQuat, scratchScale);

      if (st.meshType === 'bauble') {
        ornamentsResult.baublesMesh.setMatrixAt(st.localIndex, scratchMat4);
        baublesDirty = true;
      } else if (st.meshType === 'finial') {
        ornamentsResult.finialsMesh.setMatrixAt(st.localIndex, scratchMat4);
        finialsDirty = true;
      } else {
        ornamentsResult.bellsMesh.setMatrixAt(st.localIndex, scratchMat4);
        bellsDirty = true;
      }
    }

    if (baublesDirty) ornamentsResult.baublesMesh.instanceMatrix.needsUpdate = true;
    if (finialsDirty) ornamentsResult.finialsMesh.instanceMatrix.needsUpdate = true;
    if (bellsDirty) ornamentsResult.bellsMesh.instanceMatrix.needsUpdate = true;

    // 2. Update Damped Spring Micro-Bounce & Wobble on Gift Boxes
    for (let gi = 0; gi < giftRecords.length; gi++) {
      const g = giftRecords[gi];
      const active =
        Math.abs(g.velY) > 0.0005 ||
        g.bounceY > 0.0005 ||
        Math.abs(g.velX) > 0.0005 ||
        Math.abs(g.velZ) > 0.0005 ||
        Math.abs(g.tiltX) > 0.0005 ||
        Math.abs(g.tiltZ) > 0.0005;
      if (!active) continue;

      g.velY -= 14.5 * dt;
      g.bounceY += g.velY * dt;
      if (g.bounceY < 0) {
        g.bounceY = 0;
        if (Math.abs(g.velY) > 0.25) {
          g.velY = -g.velY * 0.36; // Crisp cushioned snow bounce!
        } else {
          g.velY = 0;
        }
      }

      const accTX = -48.0 * g.tiltX - 6.5 * g.velX;
      const accTZ = -48.0 * g.tiltZ - 6.5 * g.velZ;
      g.velX += accTX * dt;
      g.velZ += accTZ * dt;
      g.tiltX += g.velX * dt;
      g.tiltZ += g.velZ * dt;

      scratchPos.set(
        g.basePosition.x,
        g.basePosition.y + g.bounceY,
        g.basePosition.z
      );
      scratchEuler.set(g.tiltX, 0, g.tiltZ);
      scratchQTilt.setFromEuler(scratchEuler);
      scratchQSlope.multiplyQuaternions(g.baseQuaternion, scratchQTilt);
      scratchMat4.compose(scratchPos, scratchQSlope, unitGiftScale);
      giftBatchedMesh.setMatrixAt(g.batchInstanceId, scratchMat4);
    }

    // 3. Update Stardust Burst Particles (zero allocations)
    if (activeParticlesExist) {
      let stillAlive = false;
      for (let i = 0; i < maxParticles; i++) {
        const maxL = pLife[i * 2 + 1];
        if (maxL <= 0.001) continue;
        const age = pLife[i * 2] + dt;
        if (age >= maxL) {
          pLife[i * 2] = maxL;
          pLife[i * 2 + 1] = 0;
          continue;
        }
        stillAlive = true;
        pLife[i * 2] = age;

        // Air drag + gentle buoyant gravity
        pVelocities[i * 3] *= 1.0 - dt * 1.6;
        pVelocities[i * 3 + 1] = pVelocities[i * 3 + 1] * (1.0 - dt * 1.2) - 1.35 * dt;
        pVelocities[i * 3 + 2] *= 1.0 - dt * 1.6;

        pPositions[i * 3] += pVelocities[i * 3] * dt;
        pPositions[i * 3 + 1] += pVelocities[i * 3 + 1] * dt;
        pPositions[i * 3 + 2] += pVelocities[i * 3 + 2] * dt;
      }
      posAttr.needsUpdate = true;
      lifeAttr.needsUpdate = true;
      activeParticlesExist = stillAlive;
    }
  };

  const dispose = () => {
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('dblclick', onDoubleClick);
    stardustGeom.dispose();
    stardustMat.dispose();
  };

  return {
    stardustPoints,
    emitStardustBurst,
    registerWishMeshes: (meshes) => {
      wishMeshes = meshes;
    },
    triggerOrnamentImpulseAt,
    update,
    dispose,
  };
}
