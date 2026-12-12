import type * as THREE from 'three';

export type LightingPresetId = 'hearth' | 'aurora' | 'vintage' | 'frost';

export type WishOrnamentStyle = 'bauble' | 'snowflake' | 'polaroid';

export type CameraViewPreset =
  | 'panorama'
  | 'closeup'
  | 'star'
  | 'nebula'
  | 'wish'
  | 'base';

export interface LightingPresetConfig {
  id: LightingPresetId;
  name: string;
  subtitle: string;
  exposure: number;
  bloomStrength: number;
  bloomThreshold: number;
  bloomRadius: number;
  skyTopColor: string;
  skyHorizonColor: string;
  fogColor: string;
  fogDensity: number;
  keyLightColor: string;
  keyLightIntensity: number;
  fillLightColor: string;
  fillLightIntensity: number;
  hearthLightColor: string;
  hearthLightIntensity: number;
  rimLightColor: string;
  rimLightIntensity: number;
  bulbPalette: [string, string, string, string];
  frostAmount: number;
  auroraIntensity: number;
}

export interface BranchAnchor {
  id: number;
  position: THREE.Vector3;
  branchDir: THREE.Vector3;
  heightNorm: number;
  radialDist: number;
  azimuth: number;
  occupied: boolean;
}

export interface WishOrnamentData {
  id: string;
  style: WishOrnamentStyle;
  message: string;
  author: string;
  imageDataUrl?: string;
  colorHex: string;
  anchorIndex: number;
  createdAt: number;
}

export interface PerformanceMetrics {
  fps: number;
  frameTimeMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

export interface AudioSpectrumData {
  bass: number;
  lowMid: number;
  highMid: number;
  treble: number;
  energy: number;
  bins: Uint8Array;
}

export interface GiftBoxRecord {
  id: number;
  batchInstanceId: number;
  basePosition: THREE.Vector3;
  baseQuaternion: THREE.Quaternion;
  baseRotationY: number;
  boundingRadius: number;
  height: number;
  tiltX: number;
  tiltZ: number;
  velX: number;
  velZ: number;
  bounceY: number;
  velY: number;
  accentColor: THREE.Color;
}
