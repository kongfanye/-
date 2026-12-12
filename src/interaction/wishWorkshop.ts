import * as THREE from 'three';
import type { BranchAnchor, WishOrnamentData, WishOrnamentStyle } from '../types';
import { mergeCleanGeometries } from '../utils/geometry';
import { computeNebulaPosition, createPRNG } from '../utils/prng';

const STORAGE_KEY = 'noel_lumiere_wishes_v1';

interface WishRuntimeEntry {
  data: WishOrnamentData;
  group: THREE.Group;
  anchorPos: THREE.Vector3;
  nebulaPos: THREE.Vector3;
  // Parabolic launch trajectory state
  flightProgress: number; // 0..1 (1 = landed on branch)
  flightStartPos: THREE.Vector3;
  // Damped pendulum swing after landing
  angleX: number;
  angleZ: number;
  velX: number;
  velZ: number;
  texturesToDispose: THREE.Texture[];
}

export interface WishWorkshopSystem {
  group: THREE.Group;
  getWishes: () => WishOrnamentData[];
  getWishById: (id: string) => WishOrnamentData | undefined;
  getInteractiveMeshes: () => THREE.Object3D[];
  createAndLaunchWish: (
    input: {
      style: WishOrnamentStyle;
      message: string;
      author: string;
      colorHex: string;
      imageDataUrl?: string;
      preferredWorldPos?: THREE.Vector3;
    },
    launchOrigin: THREE.Vector3
  ) => WishOrnamentData;
  removeWish: (id: string) => void;
  update: (dt: number, elapsed: number, morphProgress: number) => void;
}

/**
 * Renders a crisp high-DPI Polaroid or Wish Medallion CanvasTexture
 * supporting uploaded photos OR procedural starry winter illustration + serif blessing text.
 */
function buildPolaroidCanvasTexture(wish: WishOrnamentData): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 620;
  const ctx = canvas.getContext('2d')!;

  const drawFrameAndCaption = (photoImg?: HTMLImageElement) => {
    // Warm museum ivory Polaroid paper stock
    ctx.fillStyle = '#f6f0e4';
    ctx.fillRect(0, 0, 512, 620);

    // Subtle paper border shadow
    ctx.strokeStyle = 'rgba(180, 156, 118, 0.38)';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, 496, 604);

    const px = 34;
    const py = 34;
    const pw = 444;
    const ph = 430;

    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, pw, ph);
    ctx.clip();

    if (photoImg && photoImg.complete && photoImg.naturalWidth > 0) {
      // Center-crop cover draw
      const imgAspect = photoImg.naturalWidth / photoImg.naturalHeight;
      const boxAspect = pw / ph;
      let dw = pw;
      let dh = ph;
      let dx = px;
      let dy = py;
      if (imgAspect > boxAspect) {
        dw = ph * imgAspect;
        dx = px - (dw - pw) * 0.5;
      } else {
        dh = pw / imgAspect;
        dy = py - (dh - ph) * 0.5;
      }
      ctx.drawImage(photoImg, dx, dy, dw, dh);
    } else {
      // Procedural golden night fir & starlight illustration for text-only blessings
      const grad = ctx.createLinearGradient(0, py, 0, py + ph);
      grad.addColorStop(0, '#0c1829');
      grad.addColorStop(1, '#1d324a');
      ctx.fillStyle = grad;
      ctx.fillRect(px, py, pw, ph);

      // Decorative champagne geometric star & snow dots
      ctx.fillStyle = wish.colorHex || '#e5c384';
      for (let s = 0; s < 36; s++) {
        const sx = px + ((s * 97 + 31) % pw);
        const sy = py + ((s * 67 + 19) % (ph - 80));
        ctx.beginPath();
        ctx.arc(sx, sy, (s % 3) + 1.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Stylized blessing quote inside the dark velvet card frame
      ctx.fillStyle = '#f8f1e4';
      ctx.font = '600 30px Georgia, "Noto Serif SC", serif';
      ctx.textAlign = 'center';
      wrapCanvasText(ctx, `“${wish.message}”`, px + pw / 2, py + 195, pw - 64, 42);
    }
    ctx.restore();

    // Inner gold hairline photo rim
    ctx.strokeStyle = 'rgba(196, 160, 98, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(px, py, pw, ph);

    // Lower Polaroid margin handwritten/editorial caption & signature
    ctx.fillStyle = '#2b241d';
    ctx.font = '600 24px Georgia, "Noto Serif SC", serif';
    ctx.textAlign = 'center';
    const shortLine =
      wish.message.length > 18 ? `${wish.message.slice(0, 18)}…` : wish.message;
    ctx.fillText(shortLine, 256, 520);

    ctx.fillStyle = '#7b664b';
    ctx.font = '500 17px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(`— ${wish.author || '冬夜旅人'} · NOËL`, 256, 566);
  };

  drawFrameAndCaption();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  if (wish.imageDataUrl) {
    const img = new Image();
    img.onload = () => {
      drawFrameAndCaption(img);
      tex.needsUpdate = true;
    };
    img.src = wish.imageDataUrl;
  }

  return tex;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  startY: number,
  maxWidth: number,
  lineHeight: number
): void {
  const chars = Array.from(text);
  let line = '';
  let y = startY;
  let lineCount = 0;
  for (let i = 0; i < chars.length; i++) {
    const testLine = line + chars[i];
    if (ctx.measureText(testLine).width > maxWidth && line.length > 0) {
      ctx.fillText(line, x, y);
      line = chars[i];
      y += lineHeight;
      lineCount++;
      if (lineCount >= 3) break;
    } else {
      line = testLine;
    }
  }
  if (line && lineCount < 4) {
    ctx.fillText(line, x, y);
  }
}

/**
 * Builds 6-pointed 3D Faceted Crystal Snowflake geometry centered at y = -0.11 below pivot (0,0,0).
 */
let cachedSnowflakeGeom: THREE.BufferGeometry | null = null;
function getCrystalSnowflakeGeometry(): THREE.BufferGeometry {
  if (cachedSnowflakeGeom) return cachedSnowflakeGeom;
  const parts: THREE.BufferGeometry[] = [];

  const ring = new THREE.TorusGeometry(0.011, 0.0024, 6, 14);
  ring.translate(0, -0.010, 0);
  parts.push(ring);

  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const arm = new THREE.BoxGeometry(0.012, 0.19, 0.012);
    arm.rotateZ(angle);
    arm.translate(0, -0.115, 0);
    parts.push(arm);

    // Two dendritic V-branches along each snowflake arm
    for (const rDist of [0.048, 0.076]) {
      for (const side of [-1, 1]) {
        const barb = new THREE.BoxGeometry(0.008, 0.044, 0.009);
        barb.translate(0, 0.022, 0);
        barb.rotateZ(angle + side * 0.68);
        barb.translate(-Math.sin(angle) * rDist, -0.115 + Math.cos(angle) * rDist, 0);
        parts.push(barb);
      }
    }
  }

  const centerGem = new THREE.OctahedronGeometry(0.032, 0);
  centerGem.scale(1, 1, 0.55);
  centerGem.translate(0, -0.115, 0);
  parts.push(centerGem);

  cachedSnowflakeGeom = mergeCleanGeometries(parts, false);
  return cachedSnowflakeGeom;
}

function buildWish3DObject(wish: WishOrnamentData): {
  group: THREE.Group;
  textures: THREE.Texture[];
} {
  const group = new THREE.Group();
  group.name = `WishOrnament_${wish.id}`;
  group.userData = { wishId: wish.id };
  const textures: THREE.Texture[] = [];
  const accent = new THREE.Color(wish.colorHex || '#e5c384');

  if (wish.style === 'polaroid') {
    const tex = buildPolaroidCanvasTexture(wish);
    textures.push(tex);

    // Golden hanging thread + clip at top pivot (0,0,0)
    const clip = new THREE.Mesh(
      new THREE.BoxGeometry(0.032, 0.024, 0.014),
      new THREE.MeshStandardMaterial({
        color: '#e6c278',
        metalness: 0.92,
        roughness: 0.22,
      })
    );
    clip.position.set(0, -0.018, 0);

    // 3D Polaroid Frame Card + Front Photo/Blessing Face
    const cardMat = new THREE.MeshStandardMaterial({
      color: '#f4ede0',
      roughness: 0.62,
      metalness: 0.04,
    });
    const frontMat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.36,
      metalness: 0.04,
      emissive: new THREE.Color('#fff5e4'),
      emissiveMap: tex,
      emissiveIntensity: 0.16,
    });

    const cardMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.175, 0.212, 0.009),
      [cardMat, cardMat, cardMat, cardMat, frontMat, frontMat]
    );
    cardMesh.position.set(0, -0.132, 0);
    cardMesh.castShadow = true;

    group.add(clip, cardMesh);
  } else if (wish.style === 'snowflake') {
    const flakeMat = new THREE.MeshPhysicalMaterial({
      color: accent.clone().lerp(new THREE.Color('#eef7ff'), 0.62),
      emissive: accent,
      emissiveIntensity: 0.34,
      roughness: 0.06,
      metalness: 0.26,
      reflectivity: 1.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 2.25,
      transparent: true,
      opacity: 0.90,
    });
    const mesh = new THREE.Mesh(getCrystalSnowflakeGeometry(), flakeMat);
    mesh.castShadow = true;
    group.add(mesh);
  } else {
    // Heirloom Wish Glass Bauble with Glowing Equator Ring
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.022, 0.022, 16),
      new THREE.MeshStandardMaterial({
        color: '#e8c47a',
        metalness: 0.94,
        roughness: 0.20,
      })
    );
    cap.position.set(0, -0.022, 0);

    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.082, 28, 20),
      new THREE.MeshPhysicalMaterial({
        color: accent,
        emissive: accent,
        emissiveIntensity: 0.24,
        roughness: 0.09,
        metalness: 0.65,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
      })
    );
    sphere.position.set(0, -0.106, 0);
    sphere.castShadow = true;

    const girdle = new THREE.Mesh(
      new THREE.TorusGeometry(0.083, 0.0045, 8, 32),
      new THREE.MeshStandardMaterial({
        color: '#f5d796',
        emissive: '#e5b85c',
        emissiveIntensity: 0.45,
        metalness: 0.92,
        roughness: 0.18,
      })
    );
    girdle.rotation.x = Math.PI * 0.5;
    girdle.position.set(0, -0.106, 0);

    group.add(cap, sphere, girdle);
  }

  return { group, textures };
}

export function createWishWorkshopSystem(
  anchors: BranchAnchor[],
  onFlightTrailSpark: (pos: THREE.Vector3, col: THREE.Color) => void,
  onWishLanded: (pos: THREE.Vector3, col: THREE.Color) => void
): WishWorkshopSystem {
  const rng = createPRNG(202612);
  const container = new THREE.Group();
  container.name = 'WishOrnamentsLayer';

  const entries: WishRuntimeEntry[] = [];
  const scratchTrailColor = new THREE.Color('#ffe094');
  const scratchPos = new THREE.Vector3();

  // Pick a prominent front-facing or nearest unoccupied branch anchor
  const claimBestAnchor = (preferredWorldPos?: THREE.Vector3, requestedIdx?: number): number => {
    if (
      requestedIdx !== undefined &&
      requestedIdx >= 0 &&
      requestedIdx < anchors.length
    ) {
      anchors[requestedIdx].occupied = true;
      return requestedIdx;
    }

    let bestIdx = 0;
    let bestScore = Infinity;

    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      if (a.occupied || a.heightNorm < 0.14 || a.heightNorm > 0.84) continue;

      // Ensure at least 22cm separation from any already-occupied ornament anchor!
      let nearOccupied = false;
      for (let j = 0; j < anchors.length; j++) {
        if (anchors[j].occupied && a.position.distanceToSquared(anchors[j].position) < 0.048) {
          nearOccupied = true;
          break;
        }
      }
      if (nearOccupied) continue;

      let score: number;
      if (preferredWorldPos) {
        score = a.position.distanceTo(preferredWorldPos);
      } else {
        const frontBias = -a.position.z * 0.65;
        const midHeightBias = Math.abs(a.heightNorm - 0.42) * 1.8;
        score = frontBias + midHeightBias + Math.random() * 0.25;
      }

      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    anchors[bestIdx].occupied = true;
    return bestIdx;
  };

  const persistWishes = () => {
    try {
      const serialized = JSON.stringify(entries.map((e) => e.data));
      localStorage.setItem(STORAGE_KEY, serialized);
    } catch {
      // Ignore quota errors gracefully
    }
  };

  const mountWishEntry = (
    data: WishOrnamentData,
    animateFlight: boolean,
    launchOrigin?: THREE.Vector3
  ) => {
    const anchor = anchors[Math.min(Math.max(0, data.anchorIndex), anchors.length - 1)];
    const { group, textures } = buildWish3DObject(data);
    const { pos: nebPos } = computeNebulaPosition(rng);

    const entry: WishRuntimeEntry = {
      data,
      group,
      anchorPos: anchor.position.clone(),
      nebulaPos: nebPos.clone(),
      flightProgress: animateFlight ? 0.0 : 1.0,
      flightStartPos: launchOrigin ? launchOrigin.clone() : anchor.position.clone(),
      angleX: animateFlight ? 0.42 : 0.0,
      angleZ: animateFlight ? -0.25 : 0.0,
      velX: 0,
      velZ: 0,
      texturesToDispose: textures,
    };

    group.position.copy(animateFlight && launchOrigin ? launchOrigin : anchor.position);
    // Face slightly outward away from trunk
    group.rotation.y = Math.atan2(anchor.position.x, anchor.position.z);
    container.add(group);
    entries.push(entry);
  };

  // Load persisted wishes from localStorage (or seed 2 curated heirloom wishes on first visit)
  let loaded: WishOrnamentData[] | null = null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        loaded = parsed;
      }
    }
  } catch {
    loaded = null;
  }

  if (loaded && loaded.length > 0) {
    for (const w of loaded) {
      claimBestAnchor(undefined, w.anchorIndex);
      mountWishEntry(w, false);
    }
  } else {
    const seedAIdx = claimBestAnchor(new THREE.Vector3(0.55, 3.1, 1.55));
    const seedBIdx = claimBestAnchor(new THREE.Vector3(-0.75, 3.8, 1.35));
    const defaults: WishOrnamentData[] = [
      {
        id: 'wish-heirloom-1',
        style: 'polaroid',
        message: '愿凛冬散尽，星河长明，岁岁常欢愉',
        author: 'Lumière Atelier',
        colorHex: '#e5c384',
        anchorIndex: seedAIdx,
        createdAt: Date.now() - 3600_000,
      },
      {
        id: 'wish-heirloom-2',
        style: 'snowflake',
        message: '雪落松枝静，炉火映归人',
        author: 'Nordic Winter',
        colorHex: '#9fd6ff',
        anchorIndex: seedBIdx,
        createdAt: Date.now() - 1800_000,
      },
    ];
    for (const d of defaults) {
      mountWishEntry(d, false);
    }
    persistWishes();
  }

  const createAndLaunchWish: WishWorkshopSystem['createAndLaunchWish'] = (
    input,
    launchOrigin
  ) => {
    const anchorIndex = claimBestAnchor(input.preferredWorldPos);
    const wish: WishOrnamentData = {
      id: `wish-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      style: input.style,
      message: input.message.trim() || '平安喜乐，万事胜意',
      author: input.author.trim() || '冬夜许愿人',
      colorHex: input.colorHex || '#e5c384',
      imageDataUrl: input.imageDataUrl,
      anchorIndex,
      createdAt: Date.now(),
    };
    mountWishEntry(wish, true, launchOrigin);
    persistWishes();
    return wish;
  };

  const removeWish = (id: string) => {
    const idx = entries.findIndex((e) => e.data.id === id);
    if (idx === -1) return;
    const [removed] = entries.splice(idx, 1);
    if (anchors[removed.data.anchorIndex]) {
      anchors[removed.data.anchorIndex].occupied = false;
    }
    container.remove(removed.group);
    removed.texturesToDispose.forEach((t) => t.dispose());
    persistWishes();
  };

  let trailAccum = 0;

  const update = (dt: number, elapsed: number, morphProgress: number) => {
    trailAccum += dt;
    const emitTrailNow = trailAccum > 0.032;
    if (emitTrailNow) trailAccum = 0;

    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];

      // 1. Parabolic Arc Trajectory Animation onto Target Branch Node!
      if (e.flightProgress < 1.0) {
        e.flightProgress = Math.min(1.0, e.flightProgress + dt * 0.92);
        const t = e.flightProgress;
        // Ease-out cubic horizontal + graceful parabolic arc lift
        const ease = 1.0 - Math.pow(1.0 - t, 2.4);
        scratchPos.lerpVectors(e.flightStartPos, e.anchorPos, ease);
        scratchPos.y += Math.sin(t * Math.PI) * 1.35;

        e.group.position.copy(scratchPos);
        e.group.rotation.y += dt * 4.2 * (1.0 - t);
        const scaleGrow = THREE.MathUtils.lerp(0.45, 1.0, Math.min(1.0, t * 1.6));
        e.group.scale.setScalar(scaleGrow);

        if (emitTrailNow) {
          onFlightTrailSpark(scratchPos, scratchTrailColor);
        }

        if (e.flightProgress >= 1.0) {
          // Landed on branch! Impart realistic pendulum swing & burst!
          e.group.scale.setScalar(1.0);
          e.group.rotation.y = Math.atan2(e.anchorPos.x, e.anchorPos.z);
          e.velX = 3.8;
          e.velZ = -2.4;
          onWishLanded(e.anchorPos, new THREE.Color(e.data.colorHex));
        }
        continue;
      }

      // 2. Landed Damped Pendulum Swing + Smooth Galaxy Nebula Morphing
      const accX = -68.0 * Math.sin(e.angleX) - 2.6 * e.velX;
      const accZ = -68.0 * Math.sin(e.angleZ) - 2.6 * e.velZ;
      e.velX += accX * dt;
      e.velZ += accZ * dt;
      e.angleX += e.velX * dt;
      e.angleZ += e.velZ * dt;

      const gentleBreeze = Math.sin(elapsed * 1.4 + i * 1.9) * 0.045;
      const baseYaw = Math.atan2(e.anchorPos.x, e.anchorPos.z);

      if (morphProgress > 0.0005) {
        const m = morphProgress * morphProgress * (3 - 2 * morphProgress);
        const rGal = Math.hypot(e.nebulaPos.x, e.nebulaPos.z);
        const ang = elapsed * (0.22 + 0.36 / (0.65 + rGal * 0.45));
        const rx = e.nebulaPos.x * Math.cos(ang) - e.nebulaPos.z * Math.sin(ang);
        const rz = e.nebulaPos.x * Math.sin(ang) + e.nebulaPos.z * Math.cos(ang);
        e.group.position.set(
          THREE.MathUtils.lerp(e.anchorPos.x, rx, m),
          THREE.MathUtils.lerp(e.anchorPos.y, e.nebulaPos.y, m),
          THREE.MathUtils.lerp(e.anchorPos.z, rz, m)
        );
      } else {
        e.group.position.copy(e.anchorPos);
      }

      e.group.rotation.set(
        (e.angleX + gentleBreeze) * (1.0 - morphProgress),
        baseYaw + morphProgress * elapsed * 0.6,
        (e.angleZ + gentleBreeze * 0.6) * (1.0 - morphProgress)
      );
    }
  };

  return {
    group: container,
    getWishes: () => entries.map((e) => e.data),
    getWishById: (id) => entries.find((e) => e.data.id === id)?.data,
    getInteractiveMeshes: () => entries.map((e) => e.group),
    createAndLaunchWish,
    removeWish,
    update,
  };
}
