import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Safely converts an indexed or non-indexed BufferGeometry into a uniform
 * non-indexed BufferGeometry WITHOUT destroying existing smooth analytical normals
 * (such as on SphereGeometry, LatheGeometry, CylinderGeometry, TorusGeometry).
 */
export function toCleanNonIndexed(
  geom: THREE.BufferGeometry,
  keepColor = false
): THREE.BufferGeometry {
  // Compute normals BEFORE converting to non-indexed if missing, preserving smooth vertex normals!
  if (!geom.getAttribute('normal')) {
    geom.computeVertexNormals();
  }

  const out = geom.index !== null ? geom.toNonIndexed() : geom.clone();
  if (geom.index !== null) {
    geom.dispose();
  }

  const keep = new Set(['position', 'normal']);
  if (keepColor) keep.add('color');

  for (const attrName of Object.keys(out.attributes)) {
    if (!keep.has(attrName)) {
      out.deleteAttribute(attrName);
    }
  }

  return out;
}

export function mergeCleanGeometries(
  parts: THREE.BufferGeometry[],
  keepColor = false
): THREE.BufferGeometry {
  const normalized = parts.map((p) => toCleanNonIndexed(p, keepColor));
  const merged = mergeGeometries(normalized, false);
  normalized.forEach((g) => g.dispose());
  if (!merged) {
    throw new Error('mergeCleanGeometries failed to merge geometry array');
  }
  // Do NOT call merged.computeVertexNormals() here — each part already has smooth or beveled normals!
  return merged;
}
