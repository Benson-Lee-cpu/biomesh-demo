/*
 * Model transform utilities:
 *  - Exact mm / % model scaling with uniform-lock support
 *  - Bambu Studio-style planar face detection & Lay-on-Face quaternion math
 */

import * as THREE from 'three';

export const MIN_DIM_MM    = 0.1;
export const MAX_DIM_MM    = 10000;
export const MIN_SCALE_PCT = 1;
export const MAX_SCALE_PCT = 10000;

/**
 * Compute target per-axis scale factors, target dimensions (mm), and relative
 * vertex multipliers given an edit to one axis (in mm or %).
 *
 * @param {{
 *   baseSize: { x: number, y: number, z: number },
 *   currentScale: { x: number, y: number, z: number },
 *   changedAxis: 'x' | 'y' | 'z',
 *   value: number,
 *   mode: 'mm' | 'pct',
 *   uniform: boolean,
 * }} params
 */
export function computeTargetScale({
  baseSize,
  currentScale,
  changedAxis,
  value,
  mode = 'mm',
  uniform = true,
}) {
  const safeBase = {
    x: Math.max(Number(baseSize?.x) || 0, 1e-6),
    y: Math.max(Number(baseSize?.y) || 0, 1e-6),
    z: Math.max(Number(baseSize?.z) || 0, 1e-6),
  };
  const cur = {
    x: Math.max(Number(currentScale?.x) || 1, 1e-6),
    y: Math.max(Number(currentScale?.y) || 1, 1e-6),
    z: Math.max(Number(currentScale?.z) || 1, 1e-6),
  };

  if (!Number.isFinite(value) || value <= 0) {
    return {
      scale: { ...cur },
      size: {
        x: safeBase.x * cur.x,
        y: safeBase.y * cur.y,
        z: safeBase.z * cur.z,
      },
      factor: { x: 1, y: 1, z: 1 },
    };
  }

  let targetRatio;
  if (mode === 'pct') {
    const clampedPct = Math.max(MIN_SCALE_PCT, Math.min(MAX_SCALE_PCT, value));
    targetRatio = clampedPct / 100;
  } else {
    const clampedMm = Math.max(MIN_DIM_MM, Math.min(MAX_DIM_MM, value));
    targetRatio = clampedMm / safeBase[changedAxis];
    targetRatio = Math.max(MIN_SCALE_PCT / 100, Math.min(MAX_SCALE_PCT / 100, targetRatio));
  }

  const nextScale = uniform
    ? { x: targetRatio, y: targetRatio, z: targetRatio }
    : { ...cur, [changedAxis]: targetRatio };

  // Ensure no axis drops below MIN_DIM_MM or exceeds MAX_DIM_MM when uniform-scaling
  if (uniform) {
    const minBase = Math.min(safeBase.x, safeBase.y, safeBase.z);
    const maxBase = Math.max(safeBase.x, safeBase.y, safeBase.z);
    const minAllowed = MIN_DIM_MM / Math.max(minBase, 1e-6);
    const maxAllowed = MAX_DIM_MM / Math.max(maxBase, 1e-6);
    if (minAllowed <= maxAllowed) {
      const s = Math.max(minAllowed, Math.min(maxAllowed, nextScale.x));
      nextScale.x = nextScale.y = nextScale.z = s;
    }
  } else {
    const b = safeBase[changedAxis];
    const clampedMm = Math.max(MIN_DIM_MM, Math.min(MAX_DIM_MM, b * nextScale[changedAxis]));
    nextScale[changedAxis] = clampedMm / b;
  }

  return {
    scale: nextScale,
    size: {
      x: safeBase.x * nextScale.x,
      y: safeBase.y * nextScale.y,
      z: safeBase.z * nextScale.z,
    },
    factor: {
      x: nextScale.x / cur.x,
      y: nextScale.y / cur.y,
      z: nextScale.z / cur.z,
    },
  };
}

/**
 * Scale a BufferGeometry's vertices in-place around its bounding-box center
 * by (fx, fy, fz), recompute normals and bounds, and invalidate stale faceNormal.
 */
export function scaleGeometryPositions(geometry, fx, fy, fz) {
  if (!geometry?.attributes?.position) return null;
  geometry.computeBoundingBox();
  const center = new THREE.Vector3();
  geometry.boundingBox.getCenter(center);

  const pos = geometry.attributes.position.array;
  for (let i = 0; i < pos.length; i += 3) {
    pos[i]     = (pos[i]     - center.x) * fx + center.x;
    pos[i + 1] = (pos[i + 1] - center.y) * fy + center.y;
    pos[i + 2] = (pos[i + 2] - center.z) * fz + center.z;
  }
  geometry.attributes.position.needsUpdate = true;

  if (geometry.attributes.faceNormal) {
    geometry.deleteAttribute('faceNormal');
  }
  if (geometry.attributes.smoothNormal) {
    geometry.deleteAttribute('smoothNormal');
  }
  geometry.computeVertexNormals();
  if (geometry.attributes.normal) {
    geometry.attributes.normal.needsUpdate = true;
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry.boundingBox;
}

/**
 * Compute the rotation quaternion that aligns `faceNormal` onto the print bed (-Z).
 * Handles the exact 180-degree antiparallel (+Z -> -Z) case deterministically.
 */
export function computeLayOnFaceQuaternion(faceNormal) {
  const n = faceNormal.clone();
  if (n.lengthSq() < 1e-12) return new THREE.Quaternion();
  n.normalize();
  const target = new THREE.Vector3(0, 0, -1);
  const dot = n.dot(target);
  if (dot > 1 - 1e-6) return new THREE.Quaternion();
  if (dot < -1 + 1e-6) {
    return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
  }
  return new THREE.Quaternion().setFromUnitVectors(n, target);
}

/**
 * Build simple triangle-to-triangle adjacency for non-indexed or indexed
 * BufferGeometry when an adjacency table is not supplied by the caller.
 */
function _buildSimpleAdjacency(pos, index, triCount, diag) {
  const qScale = 1 / Math.max(diag * 1e-5, 1e-6);
  const vertMap = new Map();
  const triVerts = new Int32Array(triCount * 3);
  let nextVid = 0;

  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const vi = index ? index[t * 3 + k] : t * 3 + k;
      const x = Math.round(pos[vi * 3] * qScale);
      const y = Math.round(pos[vi * 3 + 1] * qScale);
      const z = Math.round(pos[vi * 3 + 2] * qScale);
      const key = `${x},${y},${z}`;
      let id = vertMap.get(key);
      if (id === undefined) {
        id = nextVid++;
        vertMap.set(key, id);
      }
      triVerts[t * 3 + k] = id;
    }
  }

  const edgeMap = new Map();
  const adj = Array.from({ length: triCount }, () => []);
  for (let t = 0; t < triCount; t++) {
    const v0 = triVerts[t * 3];
    const v1 = triVerts[t * 3 + 1];
    const v2 = triVerts[t * 3 + 2];
    const edges = [[v0, v1], [v1, v2], [v2, v0]];
    for (let e = 0; e < 3; e++) {
      const a = edges[e][0], b = edges[e][1];
      const ek = a < b ? `${a}_${b}` : `${b}_${a}`;
      const list = edgeMap.get(ek);
      if (list === undefined) {
        edgeMap.set(ek, [t]);
      } else {
        for (let j = 0; j < list.length; j++) {
          const other = list[j];
          adj[t].push(other);
          adj[other].push(t);
        }
        list.push(t);
      }
    }
  }
  return adj;
}

/**
 * Detect planar candidate faces on a mesh (Bambu Studio "Lay on Face" style).
 *
 * Groups connected coplanar triangles into flat face patches, evaluates whether
 * each face sits on the outer support envelope (convex hull resting face), and
 * returns the top candidate faces along with a per-triangle lookup table.
 *
 * @param {THREE.BufferGeometry} geometry
 * @param {{
 *   adjacency?: Array<ArrayLike<number>>,
 *   angleTolDeg?: number,
 *   minAreaRatio?: number,
 *   maxFaces?: number,
 * }} [options]
 * @returns {{
 *   faces: Array<{
 *     id: number,
 *     triIndices: number[],
 *     normal: THREE.Vector3,
 *     center: THREE.Vector3,
 *     area: number,
 *     isHullFace: boolean,
 *     isBottom: boolean,
 *   }>,
 *   triToFaceId: Int32Array,
 * }}
 */
export function detectPlanarFaces(geometry, options = {}) {
  const posAttr = geometry?.attributes?.position;
  if (!posAttr) return { faces: [], triToFaceId: new Int32Array(0) };

  const pos = posAttr.array;
  const index = geometry.index ? geometry.index.array : null;
  const triCount = index ? Math.floor(index.length / 3) : Math.floor(pos.length / 9);
  if (triCount === 0) return { faces: [], triToFaceId: new Int32Array(0) };

  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const diag = box.min.distanceTo(box.max) || 1;
  const minZ = box.min.z;

  const angleTolDeg  = options.angleTolDeg  ?? 2.0;
  const cosTol       = Math.cos((angleTolDeg * Math.PI) / 180);
  const planeDistTol = Math.max(1e-3, diag * 0.0025);
  const hullTol      = Math.max(5e-3, diag * 0.008);
  const minHullRatio = options.minHullAreaRatio ?? 0.0015;
  const minAreaRatio = options.minAreaRatio ?? 0.006;
  const maxFaces     = options.maxFaces ?? 64;

  // Per-triangle normals, areas, centroids
  const triNormals = new Float32Array(triCount * 3);
  const triAreas   = new Float32Array(triCount);
  const triCenters = new Float32Array(triCount * 3);
  let totalArea = 0;

  for (let t = 0; t < triCount; t++) {
    const i0 = (index ? index[t * 3]     : t * 3)     * 3;
    const i1 = (index ? index[t * 3 + 1] : t * 3 + 1) * 3;
    const i2 = (index ? index[t * 3 + 2] : t * 3 + 2) * 3;

    const ax = pos[i0], ay = pos[i0 + 1], az = pos[i0 + 2];
    const bx = pos[i1], by = pos[i1 + 1], bz = pos[i1 + 2];
    const cx = pos[i2], cy = pos[i2 + 1], cz = pos[i2 + 2];

    const abx = bx - ax, aby = by - ay, abz = bz - az;
    const acx = cx - ax, acy = cy - ay, acz = cz - az;

    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-12) {
      const inv = 1 / len;
      triNormals[t * 3]     = nx * inv;
      triNormals[t * 3 + 1] = ny * inv;
      triNormals[t * 3 + 2] = nz * inv;
      const area = 0.5 * len;
      triAreas[t] = area;
      totalArea += area;
    }
    triCenters[t * 3]     = (ax + bx + cx) / 3;
    triCenters[t * 3 + 1] = (ay + by + cy) / 3;
    triCenters[t * 3 + 2] = (az + bz + cz) / 3;
  }

  if (totalArea <= 1e-12) {
    return { faces: [], triToFaceId: new Int32Array(triCount).fill(-1) };
  }

  const adj = (options.adjacency && options.adjacency.length === triCount)
    ? options.adjacency
    : _buildSimpleAdjacency(pos, index, triCount, diag);

  // Connected-component BFS for coplanar patches
  const visited = new Uint8Array(triCount);
  const queue = new Int32Array(triCount);
  const rawPatches = [];

  for (let seed = 0; seed < triCount; seed++) {
    if (visited[seed] || triAreas[seed] <= 1e-12) continue;
    visited[seed] = 1;

    const snx = triNormals[seed * 3];
    const sny = triNormals[seed * 3 + 1];
    const snz = triNormals[seed * 3 + 2];
    const planeD = snx * triCenters[seed * 3] + sny * triCenters[seed * 3 + 1] + snz * triCenters[seed * 3 + 2];

    let head = 0, tail = 0;
    queue[tail++] = seed;

    const tris = [];
    let areaSum = 0;
    let wnx = 0, wny = 0, wnz = 0;
    let wcx = 0, wcy = 0, wcz = 0;

    while (head < tail) {
      const cur = queue[head++];
      tris.push(cur);
      const a = triAreas[cur];
      areaSum += a;
      wnx += triNormals[cur * 3]     * a;
      wny += triNormals[cur * 3 + 1] * a;
      wnz += triNormals[cur * 3 + 2] * a;
      wcx += triCenters[cur * 3]     * a;
      wcy += triCenters[cur * 3 + 1] * a;
      wcz += triCenters[cur * 3 + 2] * a;

      const neighbors = adj[cur];
      if (!neighbors) continue;
      for (let j = 0; j < neighbors.length; j++) {
        const entry = neighbors[j];
        const nb = typeof entry === 'number' ? entry : entry.neighbor;
        if (visited[nb] || triAreas[nb] <= 1e-12) continue;

        const dot = snx * triNormals[nb * 3] + sny * triNormals[nb * 3 + 1] + snz * triNormals[nb * 3 + 2];
        if (dot < cosTol) continue;

        // Check coplanarity via triangle centroid distance to seed plane
        const nbD = snx * triCenters[nb * 3] + sny * triCenters[nb * 3 + 1] + snz * triCenters[nb * 3 + 2];
        if (Math.abs(nbD - planeD) > planeDistTol) continue;

        visited[nb] = 1;
        queue[tail++] = nb;
      }
    }

    if (areaSum < totalArea * minHullRatio) continue;
    const nLen = Math.hypot(wnx, wny, wnz);
    if (nLen <= 1e-12) continue;

    rawPatches.push({
      triIndices: tris,
      normal: new THREE.Vector3(wnx / nLen, wny / nLen, wnz / nLen),
      center: new THREE.Vector3(wcx / areaSum, wcy / areaSum, wcz / areaSum),
      area: areaSum,
      isHullFace: false,
      isBottom: false,
    });
  }

  // Sample vertices for fast outer-envelope (convex hull resting) test.
  // For meshes up to 20k vertices check all; for giant meshes stride uniformly.
  const vertCount = pos.length / 3;
  const stride = vertCount > 20000 ? Math.floor(vertCount / 15000) : 1;

  // Sort by area descending first and only test top 256 patches for hull status
  rawPatches.sort((a, b) => b.area - a.area);
  const testLimit = Math.min(rawPatches.length, 256);

  const kept = [];
  for (let p = 0; p < testLimit; p++) {
    const patch = rawPatches[p];
    const nx = patch.normal.x, ny = patch.normal.y, nz = patch.normal.z;
    const patchD = nx * patch.center.x + ny * patch.center.y + nz * patch.center.z;

    let maxProj = -Infinity;
    for (let v = 0; v < vertCount; v += stride) {
      const proj = nx * pos[v * 3] + ny * pos[v * 3 + 1] + nz * pos[v * 3 + 2];
      if (proj > maxProj) maxProj = proj;
    }

    const isHullFace = maxProj <= patchD + hullTol;
    const ratio = patch.area / totalArea;
    if (!isHullFace && ratio < minAreaRatio) continue;

    patch.isHullFace = isHullFace;
    patch.isBottom = nz < -0.998 && Math.abs(patch.center.z - minZ) <= hullTol;
    kept.push(patch);
  }

  // Prioritize outer resting faces (Bambu Studio style), then larger area
  kept.sort((a, b) => {
    if (a.isHullFace !== b.isHullFace) return a.isHullFace ? -1 : 1;
    return b.area - a.area;
  });

  const finalFaces = kept.slice(0, maxFaces).map((patch, idx) => ({
    id: idx,
    triIndices: patch.triIndices,
    normal: patch.normal,
    center: patch.center,
    area: patch.area,
    isHullFace: patch.isHullFace,
    isBottom: patch.isBottom,
  }));

  const triToFaceId = new Int32Array(triCount).fill(-1);
  for (let f = 0; f < finalFaces.length; f++) {
    const tris = finalFaces[f].triIndices;
    for (let j = 0; j < tris.length; j++) {
      triToFaceId[tris[j]] = f;
    }
  }

  return { faces: finalFaces, triToFaceId };
}

/**
 * Build a non-indexed BufferGeometry covering a set of detected planar faces
 * (either all candidate faces except the hovered one, or a single hovered face).
 *
 * @param {THREE.BufferGeometry} geometry
 * @param {Array<{ id: number, triIndices: number[], normal: THREE.Vector3 }>} faces
 * @param {{ excludeFaceId?: number, onlyFaceId?: number, normalOffset?: number }} [opts]
 * @returns {THREE.BufferGeometry|null}
 */
export function buildPlanarOverlayGeometry(geometry, faces, opts = {}) {
  if (!geometry?.attributes?.position || !faces?.length) return null;
  const { excludeFaceId = -1, onlyFaceId = -1, normalOffset = 0 } = opts;
  const pos = geometry.attributes.position.array;
  const index = geometry.index ? geometry.index.array : null;

  let triTotal = 0;
  for (let f = 0; f < faces.length; f++) {
    const face = faces[f];
    if (onlyFaceId >= 0 && face.id !== onlyFaceId) continue;
    if (excludeFaceId >= 0 && face.id === excludeFaceId) continue;
    triTotal += face.triIndices.length;
  }
  if (triTotal === 0) return null;

  const out = new Float32Array(triTotal * 9);
  let ptr = 0;
  for (let f = 0; f < faces.length; f++) {
    const face = faces[f];
    if (onlyFaceId >= 0 && face.id !== onlyFaceId) continue;
    if (excludeFaceId >= 0 && face.id === excludeFaceId) continue;
    const ox = face.normal.x * normalOffset;
    const oy = face.normal.y * normalOffset;
    const oz = face.normal.z * normalOffset;
    const tris = face.triIndices;
    for (let j = 0; j < tris.length; j++) {
      const t = tris[j];
      for (let k = 0; k < 3; k++) {
        const vi = (index ? index[t * 3 + k] : t * 3 + k) * 3;
        out[ptr++] = pos[vi]     + ox;
        out[ptr++] = pos[vi + 1] + oy;
        out[ptr++] = pos[vi + 2] + oz;
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(out, 3));
  return geo;
}
