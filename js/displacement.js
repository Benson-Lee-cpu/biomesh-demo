/*
 * Copyright (c) 2026 CNCKitchen (Stefan Hermann) and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { THREE } from './threeCompat.js';
import { computeUV, getCubicBlendWeightsInto, scaleMmToRelative, isStampActive, stampFrame, stampUV,
         isRotateAroundZ } from './mapping.js';
import { QuantizedPointMap } from './meshIndex.js';

// ── Sharp-crease handling (see _findCreases / _creaseMoves) ─────────────────
// Buffer normals within this angle belong to the same smooth group
// (subdivision splits groups at 30°, and copies of one group are identical).
const CREASE_GROUP_COS = Math.cos(20 * Math.PI / 180);
// A position is mitred when two of its groups meet at this angle or more.
// Gentler facet breaks (coarse cylinders, chamfers) stay on the smooth path,
// whose groove is small there (1 − cos(φ/2): 3 % at 30°, 10 % at 50°) and
// whose blend-normal smoothing keeps the projection continuous across them.
const SHARP_CREASE_COS = Math.cos(50 * Math.PI / 180);
const MAX_GROUPS = 6;
// Acute wedges: the exact mitre runs away (h / cos(φ/2) → ∞ toward a knife
// edge), so the move is capped at this multiple of the largest group height.
const MITER_LIMIT = 2;
// Weight pulling the mitre toward the smooth-normal move. Only decides the
// directions the face planes leave free (along the edge line; the open side
// of a thin plate) — too small to shift a mitred corner noticeably.
const MITER_RIDGE = 0.01;

/**
 * Apply displacement to every vertex of a non-indexed BufferGeometry.
 *
 * For each vertex:
 *   1. Compute UV with the same math used in the GLSL preview shader (mapping.js).
 *   2. Bilinear-sample the greyscale ImageData at that UV.
 *   3. Move the vertex along its normal by:  (grey − 0.5) × 2 × amplitude
 *      so 50% grey = no displacement, white = outward, black = inward.
 *
 * Single-texture entry point (the legacy pipeline input). The per-layer
 * exclusion comes from the geometry's `excludeWeight` (hard mask + angle
 * mask, threaded through subdivision) and `softExclude` (soft-brush paint)
 * attributes. See applyDisplacementLayers for several textures at once.
 *
 * @param {THREE.BufferGeometry} geometry  – non-indexed (from subdivide())
 * @param {ImageData}            imageData – raw pixel data from Canvas2D
 * @param {number}               imgWidth
 * @param {number}               imgHeight
 * @param {object}               settings  – { mappingMode, scaleU, scaleV, amplitude, offsetU, offsetV }
 * @param {object}               bounds    – { min, max, center, size } (THREE.Vector3)
 * @param {function}             [onProgress]
 * @returns {THREE.BufferGeometry}  new non-indexed geometry with displaced positions
 */
export function applyDisplacement(geometry, imageData, imgWidth, imgHeight, settings, bounds, onProgress, opts = null) {
  return applyDisplacementLayers(
    geometry,
    [{ imageData, imgWidth, imgHeight, settings, legacy: true }],
    settings, bounds, onProgress, opts
  );
}

/**
 * Displace with several texture layers composited per vertex.
 *
 * Every layer samples its own height map with its own projection settings;
 * the per-vertex heights are then combined in layer order. A layer covers
 * the layers below it where its mask lets it through ("over"), or adds to
 * them when `blendAdd` is set. With one layer this is exactly the
 * single-texture displacement.
 *
 * Shared across layers (from `settings` / the geometry): the angle masks,
 * overhang protection, blend-normal smoothing, and the `excludeWeight`
 * attribute, which marks faces no layer textures (plus angle-masked faces)
 * — those are pinned in every layer.
 *
 * @param {THREE.BufferGeometry} geometry  – non-indexed (from subdivide())
 * @param {Array<object>} layers  in composition order (first = bottom):
 *   imageData, imgWidth, imgHeight
 *   settings   per-layer projection/displacement settings (mappingMode,
 *              scaleU/V, offsetU/V, rotation, amplitude, symmetricDisplacement,
 *              mappingBlend, seamBandWidth, capAngle, cylinder*, boundaryFalloff,
 *              boundaryFalloffCurve)
 *   exclude    Float32Array|null  per-corner exclusion amount on `geometry`
 *              (1 = untextured, 0 = full texture; between = soft brush)
 *   hardFaces  Uint8Array|null    per-triangle flag: fully untextured by the
 *              layer's hard mask (their positions pin the layer's boundary)
 *   blendAdd   boolean            add to the layers below instead of covering them
 *   stampDepth object|null        a stamp layer's occlusion depth map
 *              (mapping.js buildStampDepth): only the surface nearest the stamp gets it
 *   legacy     boolean            read the mask from the geometry's
 *              excludeWeight / softExclude attributes instead
 * @param {object} settings  global settings (bottomAngleLimit, topAngleLimit,
 *                           noDownwardZ, blendNormalSmoothing)
 * @param {object} bounds
 * @param {function} [onProgress]
 * @param {object}   [opts]      optional { skipNormals?: boolean }
 * @returns {THREE.BufferGeometry}
 */
export function applyDisplacementLayers(geometry, layers, settings, bounds, onProgress, opts = null) {
  const posAttr = geometry.attributes.position;
  const nrmAttr = geometry.attributes.normal;
  const count   = posAttr.count;
  const skipNormals = !!(opts && opts.skipNormals);

  const newPos = new Float32Array(count * 3);
  const newNrm = skipNormals ? null : new Float32Array(count * 3);

  const tmpPos  = new THREE.Vector3();
  const tmpNrm  = new THREE.Vector3();

  // 10 nm vertex-dedup cells. Must match subdivision.js QUANTISE so the
  // displacement pipeline sees the same vertex-uniqueness that subdivision
  // produced — coarser cells (1e4) collapsed real fillet vertices on small
  // models, creating needle artifacts and non-manifold edges.
  const QUANT = 1e5;

  // ── WHY GAPS HAPPEN ────────────────────────────────────────────────────────
  // The mesh is non-indexed (unrolled): every triangle has its own copy of
  // each vertex.  At a shared edge two triangles have the same position but
  // different face normals.  Displacing each copy along its own face normal
  // moves them to DIFFERENT final positions → crack / gap.
  //
  // THE FIX: every copy of the same position must arrive at the exact same
  // displaced point.  We achieve this by computing a single *smooth* (area-
  // weighted average) normal per unique position and using that both for the
  // texture UV lookup and for the displacement direction.  All copies of the
  // same position then move by the same vector → watertight result.
  //
  // Moving along the averaged normal would round every hard edge off: a
  // vertex on a 90° cube edge travels 45° outward, so it ends up only
  // h·cos 45° ≈ 0.71 h from each face while its neighbours sit at h — a
  // notched groove along the edge. Vertices on sharp creases are therefore
  // mitred instead (see _findCreases / _creaseMoves): still one vector per
  // position, so still watertight.

  // ── Vertex dedup pass: position → numeric ID (allocation-free hash table) ─
  // Record unique positions directly when boundary falloff needs them, or a
  // compact firstCorner index (4 B/unique vert) otherwise, so Pass 2 iterates
  // sequentially over 0..uniqueCount-1 instead of scanning all 3×F corners.
  const posArr = !posAttr.isInterleavedBufferAttribute ? posAttr.array : null;
  const nrmArr = nrmAttr && !nrmAttr.isInterleavedBufferAttribute ? nrmAttr.array : null;
  const needIdPositions = layers.some(l => (l.settings.boundaryFalloff ?? 0) > 0);
  const _dedupMap = new QuantizedPointMap(QUANT, Math.min(Math.max(64, Math.ceil(count / 4)), 1 << 22));
  let _nextId = 0;
  const vertexId = new Uint32Array(count);
  let idCap = Math.max(1024, Math.ceil(count / 5));
  let idPosX = needIdPositions ? new Float64Array(idCap) : null;
  let idPosY = needIdPositions ? new Float64Array(idCap) : null;
  let idPosZ = needIdPositions ? new Float64Array(idCap) : null;
  let firstCorner = needIdPositions ? null : new Uint32Array(idCap);
  for (let i = 0; i < count; i++) {
    const x = posArr ? posArr[i * 3]     : posAttr.getX(i);
    const y = posArr ? posArr[i * 3 + 1] : posAttr.getY(i);
    const z = posArr ? posArr[i * 3 + 2] : posAttr.getZ(i);
    const id = _dedupMap.getOrSet(x, y, z, _nextId);
    if (_dedupMap.inserted) {
      if (_nextId >= idCap) {
        idCap = Math.ceil(idCap * 1.5) + 16;
        if (needIdPositions) {
          const growF64 = (old) => { const n = new Float64Array(idCap); n.set(old); return n; };
          idPosX = growF64(idPosX); idPosY = growF64(idPosY); idPosZ = growF64(idPosZ);
        } else {
          const grown = new Uint32Array(idCap); grown.set(firstCorner); firstCorner = grown;
        }
      }
      if (needIdPositions) {
        idPosX[id] = x; idPosY[id] = y; idPosZ[id] = z;
      } else {
        firstCorner[id] = i;
      }
      _nextId++;
    }
    vertexId[i] = id;
  }
  const uniqueCount = _nextId;

  // Welded positions on a crease, with one normal per smooth group meeting
  // there (null when the mesh has none — the rest of the pass then runs
  // exactly as it did before creases were handled).
  let creases = nrmAttr ? _findCreases(nrmAttr, vertexId, uniqueCount) : null;

  // ── Pass 1: accumulate area-weighted smooth normals per unique position ───
  // Flat arrays indexed by vertex dedup ID (replaces Map<string, ...>)
  const smoothNrmX = new Float64Array(uniqueCount);
  const smoothNrmY = new Float64Array(uniqueCount);
  const smoothNrmZ = new Float64Array(uniqueCount);

  // zoneArea: per-axis face area for cubic mapping (replaces zoneAreaMap),
  // one set per cubic layer (the blend weights are per-layer settings).
  const cubicLayers = layers.filter(l => l.settings.mappingMode === 6);
  for (const l of cubicLayers) {
    l._zoneAreaX = new Float64Array(uniqueCount);
    l._zoneAreaY = new Float64Array(uniqueCount);
    l._zoneAreaZ = new Float64Array(uniqueCount);
    l._sideNrm = _sideNormalFn(l.settings);
  }

  // maskedFrac: [maskedArea, totalArea] per unique vertex (replaces maskedFracMap)
  const maskedFracMasked = new Float64Array(uniqueCount);
  const maskedFracTotal  = new Float64Array(uniqueCount);

  // Optional per-vertex exclusion weights threaded through by subdivision.js.
  // A face's user-exclusion flag = average of its 3 vertex weights > 0.99.
  const ewAttr = geometry.attributes.excludeWeight || null;
  // Positions that belong to at least one user-excluded face. Kept separate
  // from maskedFrac so that user-excluded faces do NOT bleed reduced
  // displacement into adjacent faces via shared vertices (maskedFrac is only
  // for angle-based blending): an excluded face's own positions are pinned,
  // its neighbours' other positions are not.
  const excludedPos = ewAttr ? new Uint8Array(uniqueCount) : null;

  // Per-layer mask state on the welded vertices. Copies of one position can
  // disagree where hard mask meets soft paint; the most-masked copy wins (the
  // same rule as the seal below), so every copy is displaced identically and
  // the result stays watertight.
  //   _softMax  Float32Array|null  max exclusion amount over a position's copies
  //   _hardPos  Uint8Array|null    position belongs to a face the layer's hard
  //                                mask excludes (pins the layer's boundary)
  //   _texPos   Uint8Array|null    position belongs to a face the layer textures
  //                                (only with a Smooth Mask: a pinned position
  //                                that also has one lies ON the mask boundary)
  for (const l of layers) {
    if (l.legacy) {
      const seAttr = geometry.attributes.softExclude || null;
      l._seAttr = seAttr;
      l._softMax = seAttr ? new Float32Array(uniqueCount) : null;
      l._hardPos = null; // the legacy layer's hard mask IS excludedPos
    } else {
      l._seAttr = null;
      l._softMax = l.exclude ? new Float32Array(uniqueCount) : null;
      l._hardPos = l.hardFaces ? new Uint8Array(uniqueCount) : null;
    }
    // The same per crease group, so a sharp edge between a face the layer
    // textures and one it leaves alone can hold only the latter at 0.
    l._hardGroup = l._hardPos && creases ? new Uint8Array(creases.groupCount) : null;
    l._texPos = (l.settings.boundaryFalloff ?? 0) > 0 ? new Uint8Array(uniqueCount) : null;
  }

  const ewArr = ewAttr && !ewAttr.isInterleavedBufferAttribute ? ewAttr.array : null;
  const hasCubic = cubicLayers.length > 0;
  const singleLayer = layers.length === 1 ? layers[0] : null;
  // Precompute cosine angle-mask thresholds: acos(|nz|/area) <= limit ⟺ |nz| >= cos(limit) * area.
  // Eliminates one Math.acos() transcendental call + division per triangle.
  const bottomLimit    = settings.bottomAngleLimit || 0;
  const topLimit       = settings.topAngleLimit || 0;
  const hasBottomLimit = bottomLimit > 0;
  const hasTopLimit    = topLimit > 0;
  const hasAngleLimit  = hasBottomLimit || hasTopLimit;
  const cosBottomLimit = hasBottomLimit ? (bottomLimit >= 90 ? -1 : Math.cos(bottomLimit * Math.PI / 180)) : 2;
  const cosTopLimit    = hasTopLimit    ? (topLimit >= 90    ? -1 : Math.cos(topLimit    * Math.PI / 180)) : 2;

  for (let t = 0; t < count; t += 3) {
    const t3 = t * 3;
    const ax = posArr ? posArr[t3]     : posAttr.getX(t);
    const ay = posArr ? posArr[t3 + 1] : posAttr.getY(t);
    const az = posArr ? posArr[t3 + 2] : posAttr.getZ(t);
    const bx = posArr ? posArr[t3 + 3] : posAttr.getX(t + 1);
    const by = posArr ? posArr[t3 + 4] : posAttr.getY(t + 1);
    const bz = posArr ? posArr[t3 + 5] : posAttr.getZ(t + 1);
    const cx = posArr ? posArr[t3 + 6] : posAttr.getX(t + 2);
    const cy = posArr ? posArr[t3 + 7] : posAttr.getY(t + 2);
    const cz = posArr ? posArr[t3 + 8] : posAttr.getZ(t + 2);

    const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
    const fnx = e1y * e2z - e1z * e2y;
    const fny = e1z * e2x - e1x * e2z;
    const fnz = e1x * e2y - e1y * e2x;

    // Determine if this face is masked (used to build the per-vertex blend weight).
    const faceArea = Math.sqrt(fnx * fnx + fny * fny + fnz * fnz);
    let angleMasked = false;
    if (hasAngleLimit) {
      if (faceArea > 1e-12) {
        angleMasked = fnz < 0
          ? (hasBottomLimit && -fnz >= cosBottomLimit * faceArea)
          : (hasTopLimit    &&  fnz >= cosTopLimit    * faceArea);
      } else {
        angleMasked = hasTopLimit && topLimit >= 90;
      }
    }
    const userExcluded = ewAttr
      ? ((ewArr ? (ewArr[t] + ewArr[t + 1] + ewArr[t + 2]) : (ewAttr.getX(t) + ewAttr.getX(t + 1) + ewAttr.getX(t + 2))) / 3) > 0.99
      : false;
    const faceMasked = angleMasked;

    if (hasCubic) {
      if (faceArea > 1e-12) {
        const invA = 1 / faceArea;
        const ux = fnx * invA, uy = fny * invA, uz = fnz * invA;
        for (let ci = 0; ci < cubicLayers.length; ci++) {
          const l = cubicLayers[ci];
          const cubicBlend = l.settings.mappingBlend ?? 0;
          const cubicBandWidth = l.settings.seamBandWidth ?? 0.35;
          const w = getCubicBlendWeightsInto(l._sideNrm(ux, uy, uz), cubicBlend, cubicBandWidth, _cwTmp);
          l._czX = w.x * faceArea;
          l._czY = w.y * faceArea;
          l._czZ = w.z * faceArea;
        }
      } else {
        for (let ci = 0; ci < cubicLayers.length; ci++) {
          const l = cubicLayers[ci];
          l._czX = 0; l._czY = 0; l._czZ = 0;
        }
      }
    }

    let cenX = 0, cenY = 0, cenZ = 0;
    if (creases) {
      cenX = (ax + bx + cx) / 3; cenY = (ay + by + cy) / 3; cenZ = (az + bz + cz) / 3;
    }

    const fIdx = (t / 3) | 0;
    for (let v = 0; v < 3; v++) {
      const idx = t + v;
      const vid = vertexId[idx];
      if (userExcluded && excludedPos) excludedPos[vid] = 1;
      if (singleLayer) {
        if (singleLayer._softMax) {
          const se = singleLayer.legacy ? singleLayer._seAttr.getX(idx) : singleLayer.exclude[idx];
          if (se > singleLayer._softMax[vid]) singleLayer._softMax[vid] = se;
        }
        if (singleLayer._hardPos && singleLayer.hardFaces[fIdx]) singleLayer._hardPos[vid] = 1;
        if (singleLayer._texPos && !userExcluded && !(singleLayer.hardFaces && singleLayer.hardFaces[fIdx])) singleLayer._texPos[vid] = 1;
      } else {
        for (let li = 0; li < layers.length; li++) {
          const l = layers[li];
          if (l._softMax) {
            const se = l.legacy ? l._seAttr.getX(idx) : l.exclude[idx];
            if (se > l._softMax[vid]) l._softMax[vid] = se;
          }
          if (l._hardPos && l.hardFaces[fIdx]) l._hardPos[vid] = 1;
          if (l._texPos && !userExcluded && !(l.hardFaces && l.hardFaces[fIdx])) l._texPos[vid] = 1;
        }
      }
      const nrmBase = idx * 3;
      const nx = nrmArr ? nrmArr[nrmBase]     : nrmAttr.getX(idx);
      const ny = nrmArr ? nrmArr[nrmBase + 1] : nrmAttr.getY(idx);
      const nz = nrmArr ? nrmArr[nrmBase + 2] : nrmAttr.getZ(idx);
      smoothNrmX[vid] += nx * faceArea;
      smoothNrmY[vid] += ny * faceArea;
      smoothNrmZ[vid] += nz * faceArea;
      if (hasCubic) {
        for (let ci = 0; ci < cubicLayers.length; ci++) {
          const l = cubicLayers[ci];
          if (l._czX > 1e-12 || l._czY > 1e-12 || l._czZ > 1e-12) {
            l._zoneAreaX[vid] += l._czX;
            l._zoneAreaY[vid] += l._czY;
            l._zoneAreaZ[vid] += l._czZ;
          }
        }
      }
      if (faceMasked) maskedFracMasked[vid] += faceArea;
      maskedFracTotal[vid] += faceArea;
      if (creases && creases.slotOf[vid] >= 0) {
        const k = creases.start[creases.slotOf[vid]] + creases.groupOf[idx];
        const px = v === 0 ? ax : v === 1 ? bx : cx;
        const py = v === 0 ? ay : v === 1 ? by : cy;
        const pz = v === 0 ? az : v === 1 ? bz : cz;
        creases.nrmX[k] += nx * faceArea;
        creases.nrmY[k] += ny * faceArea;
        creases.nrmZ[k] += nz * faceArea;
        creases.inX[k] += cenX - px;
        creases.inY[k] += cenY - py;
        creases.inZ[k] += cenZ - pz;
        creases.area[k] += faceArea;
        if (faceMasked) creases.masked[k] += faceArea;
        if (userExcluded) creases.excluded[k] = 1;
        for (let li = 0; li < layers.length; li++) {
          const l = layers[li];
          if (l._hardGroup && l.hardFaces[fIdx]) l._hardGroup[k] = 1;
        }
      }
    }
  }
  if (creases && !_finishCreases(creases)) creases = null;

  // Normalise each accumulated normal — also remember the pre-normalisation
  // magnitude relative to the total face area at that position. A ratio near
  // 1 means all neighbouring face normals point the same way (the smooth
  // normal is a reliable surface direction); near 0 means opposing normals
  // cancelled out (knife-edge / thin plate). The cubic sampler uses the ratio
  // to decide whether the smooth normal can drive blend weights or whether
  // the per-face zoneArea fallback is needed.
  const smoothNrmReliability = new Float64Array(uniqueCount);
  for (let id = 0; id < uniqueCount; id++) {
    const len = Math.sqrt(smoothNrmX[id]*smoothNrmX[id] + smoothNrmY[id]*smoothNrmY[id] + smoothNrmZ[id]*smoothNrmZ[id]);
    const tA  = maskedFracTotal[id];
    smoothNrmReliability[id] = (len > 0 && tA > 0) ? len / tA : 0;
    const inv = len > 0 ? 1 / len : 1;
    smoothNrmX[id] *= inv; smoothNrmY[id] *= inv; smoothNrmZ[id] *= inv;
  }

  // ── Pass 1.5: Laplacian-smoothed BLEND normal ─────────────────────────────
  // The displacement direction (Pass 3) must remain the accurate per-vertex
  // smooth normal — otherwise watertight copies of the same position move
  // differently and you get cracks. But the normal used to derive
  // *projection-direction blend weights* only needs to vary slowly across
  // the surface. On organic / sculpted meshes the smooth normal still has
  // high-frequency jitter (a few degrees vertex-to-vertex). Inside the
  // blend band (where ∂w/∂n is largest) that jitter multiplies the
  // difference between two unrelated heightmap samples (hA - hB), producing
  // visible seam noise even when the underlying texture is not at fault.
  //
  // Smoothing the blend normal kills this amplification at the source. On a
  // sphere the smoothing is a no-op (already smooth); on a noisy surface it
  // damps the jitter that drives ∂w. Direction info is preserved because we
  // re-normalise after each iteration.
  //
  // The graph runs over smooth-group nodes, not bare positions: a vertex on a
  // sharp crease is one node per face group meeting there (_nodeOf), so the
  // smoothing never carries a face's normal across a hard edge. Blending the
  // neighbouring face's normal in used to tilt a band of each cube face
  // toward 45°, where the other face's projection — edge-on there, a smear —
  // got mixed into the texture. Without creases node = welded position.
  const blendNrmIters = Math.max(0, Math.floor(settings.blendNormalSmoothing ?? 0));
  const nodeCount = creases ? uniqueCount + creases.extraNodes : uniqueCount;
  const nodeOf = creases ? (i) => _nodeOf(creases, vertexId, uniqueCount, i) : (i) => vertexId[i];
  let initX = smoothNrmX, initY = smoothNrmY, initZ = smoothNrmZ;
  if (creases) {
    initX = new Float64Array(nodeCount); initX.set(smoothNrmX);
    initY = new Float64Array(nodeCount); initY.set(smoothNrmY);
    initZ = new Float64Array(nodeCount); initZ.set(smoothNrmZ);
    for (let s = 0; s < creases.count; s++) {
      if (!creases.active[s]) continue;
      for (let g = 0; g < creases.groups[s]; g++) {
        const node = _groupNode(creases, uniqueCount, s, g);
        const k = creases.start[s] + g;
        initX[node] = creases.nrmX[k]; initY[node] = creases.nrmY[k]; initZ[node] = creases.nrmZ[k];
      }
    }
  }
  let blendNrmX = initX, blendNrmY = initY, blendNrmZ = initZ;
  if (blendNrmIters > 0) {
    // Build dedup-graph adjacency in CSR form: each triangle contributes
    // 3 directed edges; we build a multigraph (duplicates keep their natural
    // weight from how often two positions share an edge — i.e., shared
    // surfaces accumulate higher coupling, which is what we want).
    // For each node id, neighbors[csrStart[id]..csrStart[id+1]) is the
    // contiguous slice of neighbour ids.
    const degree = new Uint32Array(nodeCount);
    if (creases) {
      for (let t = 0; t < count; t += 3) {
        const a = nodeOf(t), b = nodeOf(t + 1), c = nodeOf(t + 2);
        if (a !== b) { degree[a]++; degree[b]++; }
        if (b !== c) { degree[b]++; degree[c]++; }
        if (c !== a) { degree[c]++; degree[a]++; }
      }
    } else {
      for (let t = 0; t < count; t += 3) {
        const a = vertexId[t], b = vertexId[t + 1], c = vertexId[t + 2];
        if (a !== b) { degree[a]++; degree[b]++; }
        if (b !== c) { degree[b]++; degree[c]++; }
        if (c !== a) { degree[c]++; degree[a]++; }
      }
    }
    const csrStart = new Uint32Array(nodeCount + 1);
    for (let id = 0; id < nodeCount; id++) csrStart[id + 1] = csrStart[id] + degree[id];
    const totalEdges = csrStart[nodeCount];
    const neighbors = new Uint32Array(totalEdges);
    const cursor = new Uint32Array(nodeCount);
    if (creases) {
      for (let t = 0; t < count; t += 3) {
        const a = nodeOf(t), b = nodeOf(t + 1), c = nodeOf(t + 2);
        if (a !== b) { neighbors[csrStart[a] + cursor[a]++] = b; neighbors[csrStart[b] + cursor[b]++] = a; }
        if (b !== c) { neighbors[csrStart[b] + cursor[b]++] = c; neighbors[csrStart[c] + cursor[c]++] = b; }
        if (c !== a) { neighbors[csrStart[c] + cursor[c]++] = a; neighbors[csrStart[a] + cursor[a]++] = c; }
      }
    } else {
      for (let t = 0; t < count; t += 3) {
        const a = vertexId[t], b = vertexId[t + 1], c = vertexId[t + 2];
        if (a !== b) { neighbors[csrStart[a] + cursor[a]++] = b; neighbors[csrStart[b] + cursor[b]++] = a; }
        if (b !== c) { neighbors[csrStart[b] + cursor[b]++] = c; neighbors[csrStart[c] + cursor[c]++] = b; }
        if (c !== a) { neighbors[csrStart[c] + cursor[c]++] = a; neighbors[csrStart[a] + cursor[a]++] = c; }
      }
    }

    // Laplacian smoothing on a writable copy. Read from current, write to
    // next, swap. Each iteration: average over neighbours, re-normalise.
    let curX = new Float64Array(initX);
    let curY = new Float64Array(initY);
    let curZ = new Float64Array(initZ);
    let nxtX = new Float64Array(nodeCount);
    let nxtY = new Float64Array(nodeCount);
    let nxtZ = new Float64Array(nodeCount);

    for (let iter = 0; iter < blendNrmIters; iter++) {
      for (let id = 0; id < nodeCount; id++) {
        const s = csrStart[id], e = csrStart[id + 1];
        if (e === s) {
          nxtX[id] = curX[id]; nxtY[id] = curY[id]; nxtZ[id] = curZ[id];
          continue;
        }
        let sx = 0, sy = 0, sz = 0;
        for (let k = s; k < e; k++) {
          const nb = neighbors[k];
          sx += curX[nb]; sy += curY[nb]; sz += curZ[nb];
        }
        const inv = 1 / (e - s);
        sx *= inv; sy *= inv; sz *= inv;
        const len = Math.sqrt(sx*sx + sy*sy + sz*sz);
        if (len > 1e-12) {
          const r = 1 / len;
          nxtX[id] = sx * r; nxtY[id] = sy * r; nxtZ[id] = sz * r;
        } else {
          // Neighbour normals cancelled (knife-edge) — keep current.
          nxtX[id] = curX[id]; nxtY[id] = curY[id]; nxtZ[id] = curZ[id];
        }
      }
      const tx = curX, ty = curY, tz = curZ;
      curX = nxtX; curY = nxtY; curZ = nxtZ;
      nxtX = tx;   nxtY = ty;   nxtZ = tz;
    }
    blendNrmX = curX; blendNrmY = curY; blendNrmZ = curZ;
  }
  if (creases) creases.groupOf = null; // per corner; only the graph above needed it

  // ── Composite displacement per unique position ────────────────────────────
  // Layers are folded in one at a time: sample the layer's height map at
  // every welded vertex, then combine it with what the layers below already
  // produced. Per-layer scratch arrays are released after each fold.
  const acc = new Float64Array(uniqueCount);
  // The same, per smooth group of every crease position: each group is
  // sampled with its own face normal (so each face's texture runs straight
  // up to the edge) and composited like any other position.
  const groupAcc = creases ? new Float64Array(creases.groupCount) : null;

  for (let li = 0; li < layers.length; li++) {
    const layer = layers[li];
    const lset = layer.settings;
    const { imageData, imgWidth, imgHeight } = layer;

    // Texture aspect correction so non-square textures keep their proportions.
    // The shorter axis gets aspect > 1 so it tiles faster, making each tile
    // proportionally shorter in world-space to match the texture's content.
    const tmax = Math.max(imgWidth, imgHeight, 1);
    const aspectU = tmax / Math.max(imgWidth, 1);
    const aspectV = tmax / Math.max(imgHeight, 1);
    const settingsWithAspect = { ...lset, textureAspectU: aspectU, textureAspectV: aspectV };

    // Positions this layer pins at zero: faces no layer textures / angle-
    // masked faces (excludedPos, from excludeWeight) plus the layer's own
    // hard mask. The legacy layer's hard mask is excludedPos itself.
    const hardPos = layer._hardPos;
    const isPinned = (id) => (excludedPos && excludedPos[id] === 1) || (hardPos && hardPos[id] === 1);

    // The Smooth Mask ramps up from the mask boundary: positions where a face
    // the layer leaves alone meets one it textures — not every pinned position.
    // Inside a masked region, a pinned position can lie closer than the falloff
    // distance to a textured face without sharing an edge with it (through a
    // thin wall, issue #150); counting it carved dents into that face. Same
    // boundary as the preview (computeBoundaryFalloff in main.js).
    const texPos = layer._texPos;
    const onMaskBoundary = (id) => isPinned(id) && (texPos === null || texPos[id] === 1);
    const falloffArr = _buildFalloffField(
      lset, uniqueCount, maskedFracMasked, maskedFracTotal, isPinned, onMaskBoundary, idPosX, idPosY, idPosZ);

    // ── Pass 2 + Fold (fused sequential loop over unique vertices 0..uniqueCount-1) ─
    // Iterating sequentially by vid cuts loop iterations ~6× vs scanning all corners,
    // eliminates dispCacheSet / dispCacheVal / dispCacheCov allocations, improves L1
    // prefetching, and skips texture sampling for pinned or fully-masked vertices.
    const groupGrey = creases ? new Float64Array(creases.groupCount) : null;

    // Stamp layer: one image, no tiling. Coverage (footprint × facing) is
    // sampled alongside the grey and scales both the displacement and how
    // much the layer covers the ones below. Facing uses the unsmoothed
    // normal (a crease group's own normal), so the cut-off follows the real
    // surface instead of bleeding past hard edges.
    const stamp = isStampActive(lset) ? stampFrame(settingsWithAspect, bounds) : null;
    if (stamp && layer.stampDepth) stamp.depth = layer.stampDepth;   // occlusion (mapping.js buildStampDepth)
    const groupCov = stamp && creases ? new Float64Array(creases.groupCount) : null;

    const imgData = imageData.data;
    const mode = lset.mappingMode;
    const isCubic = !stamp && mode === 6;
    const isTriplanar = !stamp && mode === 5;
    const md = Math.max(bounds.size.x, bounds.size.y, bounds.size.z, 1e-6);
    const invMd = 1 / md;
    const minX = bounds.min.x, minY = bounds.min.y, minZ = bounds.min.z;
    const cenX = bounds.center.x, cenY = bounds.center.y;
    const halfSx = 0.5 * bounds.size.x, halfSy = 0.5 * bounds.size.y;
    const relScale = scaleMmToRelative(isCubic ? 6 : 5, lset, bounds);
    const invScaleU = aspectU / relScale.u;
    const invScaleV = aspectV / relScale.v;
    const offU = lset.offsetU ?? 0;
    const offV = lset.offsetV ?? 0;
    const rotRad = (lset.rotation ?? 0) * Math.PI / 180;
    const cosR = Math.cos(rotRad);
    const sinR = Math.sin(rotRad);
    const hasRot = (cosR !== 1 || sinR !== 0);
    const aroundZ = isRotateAroundZ(lset);
    const sideCos = aroundZ ? 1 : cosR;
    const sideSin = aroundZ ? 0 : sinR;
    const hasSideRot = !aroundZ && hasRot;
    const cubicBlend = lset.mappingBlend ?? 0;
    const cubicBandWidth = lset.seamBandWidth ?? 0.35;
    // Normal used for the cubic blend weights: the Z-rotated one when the
    // layer rotates its side projections around Z (identity otherwise).
    const sideNrm = _sideNormalFn(lset);

    const sampleBoxGrey = (px, py, pz, wX, wY, wZ, fx, fy, fz) => _boxProjectGrey(
      imgData, imgWidth, imgHeight, px, py, pz, wX, wY, wZ, fx, fy, fz,
      minX, minY, minZ, cenX, cenY, halfSx, halfSy, invMd,
      invScaleU, invScaleV, offU, offV, cosR, sinR, hasRot, sideCos, sideSin, hasSideRot, aroundZ);

    const sampleTriplanarGrey = (px, py, pz, nx, ny, nz) => {
      let sideX, sideY, snx, sny;
      if (aroundZ) {
        const rx = px - cenX, ry = py - cenY;
        sideX = cosR * rx - sinR * ry + halfSx;
        sideY = sinR * rx + cosR * ry + halfSy;
        snx = cosR * nx - sinR * ny;
        sny = sinR * nx + cosR * ny;
      } else {
        sideX = px - minX; sideY = py - minY;
        snx = nx; sny = ny;
      }
      const ax = Math.abs(snx), ay = Math.abs(sny), az = Math.abs(nz);
      const ax2 = ax * ax, ay2 = ay * ay, az2 = az * az;
      const bx = ax2 * ax2, by = ay2 * ay2, bz = az2 * az2;
      const invSum = 1 / (bx + by + bz + 1e-6);
      const wX = bx * invSum, wY = by * invSum, wZ = bz * invSum;
      let grey = 0;
      if (wZ > 0) {
        let rawU = (px - minX) * invMd;
        if (nz < 0) rawU = -rawU;
        let u = rawU * invScaleU + offU;
        let v = (py - minY) * invMd * invScaleV + offV;
        if (hasRot) {
          u -= 0.5; v -= 0.5;
          const ru = cosR * u - sinR * v;
          const rv = sinR * u + cosR * v;
          u = ru + 0.5; v = rv + 0.5;
        }
        grey += sampleBilinear(imgData, imgWidth, imgHeight, u, v) * wZ;
      }
      if (wY > 0) {
        let rawU = sideX * invMd;
        if (sny > 0) rawU = -rawU;
        let u = rawU * invScaleU + offU;
        let v = (pz - minZ) * invMd * invScaleV + offV;
        if (hasSideRot) {
          u -= 0.5; v -= 0.5;
          const ru = sideCos * u - sideSin * v;
          const rv = sideSin * u + sideCos * v;
          u = ru + 0.5; v = rv + 0.5;
        }
        grey += sampleBilinear(imgData, imgWidth, imgHeight, u, v) * wY;
      }
      if (wX > 0) {
        let rawU = sideY * invMd;
        if (snx < 0) rawU = -rawU;
        let u = rawU * invScaleU + offU;
        let v = (pz - minZ) * invMd * invScaleV + offV;
        if (hasSideRot) {
          u -= 0.5; v -= 0.5;
          const ru = sideCos * u - sideSin * v;
          const rv = sideSin * u + sideCos * v;
          u = ru + 0.5; v = rv + 0.5;
        }
        grey += sampleBilinear(imgData, imgWidth, imgHeight, u, v) * wX;
      }
      return grey;
    };

    const softMax = layer._softMax;
    const symmetric = !!lset.symmetricDisplacement;
    const amplitude = lset.amplitude;
    const blendAdd = !!layer.blendAdd;
    const creaseSlot = creases ? creases.slotOf : null;
    const zaXArr = isCubic ? layer._zoneAreaX : null;
    const zaYArr = isCubic ? layer._zoneAreaY : null;
    const zaZArr = isCubic ? layer._zoneAreaZ : null;

    for (let vid = 0; vid < uniqueCount; vid++) {
      let px, py, pz;
      if (needIdPositions) {
        px = idPosX[vid]; py = idPosY[vid]; pz = idPosZ[vid];
      } else {
        const fc = firstCorner[vid];
        const fc3 = fc * 3;
        px = posArr ? posArr[fc3]     : posAttr.getX(fc);
        py = posArr ? posArr[fc3 + 1] : posAttr.getY(fc);
        pz = posArr ? posArr[fc3 + 2] : posAttr.getZ(fc);
      }

      // Crease position: one sample per face group meeting here, each with
      // that group's (smoothed) blend normal and its own normal for the
      // mirror decisions — never the averaged edge normal.
      const slot = creaseSlot ? creaseSlot[vid] : -1;
      if (slot >= 0) {
        if (!isCubic && !isTriplanar) tmpPos.set(px, py, pz);
        const cStart = creases.start[slot];
        const cGroups = creases.groups[slot];
        for (let g = 0; g < cGroups; g++) {
          const k = cStart + g;
          const node = _groupNode(creases, uniqueCount, slot, g);
          if (stamp) {
            tmpNrm.set(initX[node], initY[node], initZ[node]);
            const st = stampUV(tmpPos, tmpNrm, stamp);
            groupGrey[k] = _stampGrey(imgData, imgWidth, imgHeight, st);
            groupCov[k] = st.cover;
          } else if (isCubic) {
            const w = getCubicBlendWeightsInto(
              sideNrm(blendNrmX[node], blendNrmY[node], blendNrmZ[node]), cubicBlend, cubicBandWidth, _cwTmp);
            groupGrey[k] = sampleBoxGrey(px, py, pz, w.x, w.y, w.z, creases.nrmX[k], creases.nrmY[k], creases.nrmZ[k]);
          } else if (isTriplanar) {
            groupGrey[k] = sampleTriplanarGrey(px, py, pz, blendNrmX[node], blendNrmY[node], blendNrmZ[node]);
          } else {
            tmpNrm.set(blendNrmX[node], blendNrmY[node], blendNrmZ[node]);
            groupGrey[k] = _projectedGrey(imgData, imgWidth, imgHeight, tmpPos, tmpNrm,
              mode, settingsWithAspect, bounds);
          }
        }
        continue;
      }

      // Fast skip when this vertex is pinned (or fully soft-excluded): disp === 0
      // and cover === 0, so texture sampling cannot affect acc[vid].
      const pinned = (excludedPos !== null && excludedPos[vid] === 1) || (hardPos !== null && hardPos[vid] === 1);
      const softFactor = softMax ? (1 - softMax[vid]) : 1;
      if (pinned || softFactor === 0) {
        if (li === 0) acc[vid] = 0;
        continue;
      }

      const mfTotal = maskedFracTotal[vid];
      const maskedFrac = mfTotal > 0 ? maskedFracMasked[vid] / mfTotal : 0;

      // For non-stamp layers, a fully angle-masked vertex has disp === 0 and its
      // "over" cover does not depend on grey — skip texture sampling completely.
      if (!stamp && maskedFrac >= 1) {
        if (li === 0) {
          acc[vid] = 0;
        } else if (!blendAdd) {
          acc[vid] *= (1 - softFactor);
        }
        continue;
      }

      let grey;
      let cov = 1;
      if (stamp) {
        tmpPos.set(px, py, pz);
        tmpNrm.set(smoothNrmX[vid], smoothNrmY[vid], smoothNrmZ[vid]);
        const st = stampUV(tmpPos, tmpNrm, stamp);
        grey = _stampGrey(imgData, imgWidth, imgHeight, st);
        cov = st.cover;
      } else if (isCubic) {
        let wX = 0, wY = 0, wZ = 0;
        if (smoothNrmReliability[vid] > 0.5) {
          const sn = sideNrm(blendNrmX[vid], blendNrmY[vid], blendNrmZ[vid]);
          const w = getCubicBlendWeightsInto(sn, cubicBlend, cubicBandWidth, _cwTmp);
          wX = w.x; wY = w.y; wZ = w.z;
        } else {
          const zaX = zaXArr[vid], zaY = zaYArr[vid], zaZ = zaZArr[vid];
          const total = zaX + zaY + zaZ;
          if (total > 0) { const invT = 1 / total; wX = zaX * invT; wY = zaY * invT; wZ = zaZ * invT; }
        }
        if (wX + wY + wZ > 0) {
          grey = sampleBoxGrey(px, py, pz, wX, wY, wZ, smoothNrmX[vid], smoothNrmY[vid], smoothNrmZ[vid]);
        } else {
          tmpPos.set(px, py, pz);
          tmpNrm.set(blendNrmX[vid], blendNrmY[vid], blendNrmZ[vid]);
          grey = _projectedGrey(imgData, imgWidth, imgHeight, tmpPos, tmpNrm, mode, settingsWithAspect, bounds);
        }
      } else if (isTriplanar) {
        grey = sampleTriplanarGrey(px, py, pz, blendNrmX[vid], blendNrmY[vid], blendNrmZ[vid]);
      } else {
        tmpPos.set(px, py, pz);
        tmpNrm.set(blendNrmX[vid], blendNrmY[vid], blendNrmZ[vid]);
        grey = _projectedGrey(imgData, imgWidth, imgHeight, tmpPos, tmpNrm, mode, settingsWithAspect, bounds);
      }

      const centeredGrey = symmetric ? (grey - 0.5) : grey;
      const falloffFactor = falloffArr ? falloffArr[vid] : 1.0;
      const disp = falloffFactor * (1 - maskedFrac) * centeredGrey * amplitude * softFactor * cov;
      if (li === 0) {
        acc[vid] = disp;
      } else if (blendAdd) {
        acc[vid] += disp;
      } else {
        // "Over": where this layer covers, the layers below fade out.
        const cover = softFactor * cov;
        acc[vid] = acc[vid] * (1 - cover) + disp;
      }
    }
    // Crease groups fold the same way; angle masking is per group (a face
    // group is masked or it isn't), everything else is per position.
    //
    // Pinning is per group too (issue #138): on a sharp edge between a face
    // the layer textures and one it leaves alone, only the untextured face is
    // held at height 0. _creaseMoves then puts the edge where the displaced
    // textured face meets the untextured face's own plane, so the texture
    // runs at full height right up to the edge and the untextured face just
    // grows to meet it, flat and watertight (on a 90° edge it is extended by
    // exactly the texture height). Pinning the whole position instead pulled
    // the textured face down to 0 over its last row: a bevel along the edge.
    // Its no-intrusion guard keeps concave edges pinned as before. With a
    // mask falloff the layer asked for a fade at its mask edges, so its
    // creases stay fully pinned.
    if (creases) {
      const hardGroup = layer._hardGroup;
      const perGroupPins = !(lset.boundaryFalloff > 0);
      for (let s = 0; s < creases.count; s++) {
        if (!creases.active[s]) continue;
        const vid = creases.vidOf[s];
        const posPinned = isPinned(vid);
        const falloffFactor = falloffArr ? falloffArr[vid] : 1.0;
        for (let g = 0; g < creases.groups[s]; g++) {
          const k = creases.start[s] + g;
          const pinned = posPinned && (!perGroupPins || creases.excluded[k] === 1 || (hardGroup !== null && hardGroup[k] === 1));
          if (posPinned && !pinned) creases.released[s] = 1;
          const gArea = creases.area[k];
          const maskedFrac = gArea > 0 ? creases.masked[k] / gArea : 0;
          const centeredGrey = symmetric ? (groupGrey[k] - 0.5) : groupGrey[k];
          let disp = pinned ? 0 : falloffFactor * (1 - maskedFrac) * centeredGrey * amplitude;
          if (softMax) disp *= 1 - softMax[vid];
          if (groupCov) disp *= groupCov[k];
          if (li === 0) {
            groupAcc[k] = disp;
          } else if (blendAdd) {
            groupAcc[k] += disp;
          } else {
            let cover = pinned ? 0 : (softMax ? 1 - softMax[vid] : 1);
            if (groupCov) cover *= groupCov[k];
            groupAcc[k] = groupAcc[k] * (1 - cover) + disp;
          }
        }
      }
    }

    layer._softMax = null; layer._hardPos = null; layer._hardGroup = null; layer._texPos = null;
    layer._zoneAreaX = layer._zoneAreaY = layer._zoneAreaZ = null;
    if (onProgress) onProgress(0.5 * (li + 1) / layers.length);
  }

  // ── Pass 3: displace every vertex copy by the same vector ─────────────────
  // Using the smooth normal for the displacement direction ensures all copies
  // of the same position land at exactly the same 3-D point.

  const REPORT_EVERY = 5000;
  const moves = creases ? _creaseMoves(creases, groupAcc, smoothNrmX, smoothNrmY, smoothNrmZ) : null;
  if (moves) _guardReleasedFolds(creases, moves, posAttr, vertexId, acc, smoothNrmX, smoothNrmY, smoothNrmZ);

  const bottomLimitOn = settings.bottomAngleLimit > 0;
  const topLimitOn    = settings.topAngleLimit > 0;
  const noDownwardZ   = !!settings.noDownwardZ;
  const bottomClampZ  = bounds.min.z + 1e-5;
  const creaseSlotOf  = creases ? creases.slotOf : null;

  // Precompute the final clamped 3D displacement vector ONCE per unique vertex
  // (reusing smoothNrmX/Y/Z in place, since smooth normals are no longer read
  // after _guardReleasedFolds). Cuts Pass 3 corner work to 3 additions/corner.
  for (let vid = 0; vid < uniqueCount; vid++) {
    const slot = creaseSlotOf ? creaseSlotOf[vid] : -1;
    let dx, dy, dz;
    if (slot >= 0) {
      dx = moves[slot * 3]; dy = moves[slot * 3 + 1]; dz = moves[slot * 3 + 2];
    } else {
      const disp = acc[vid];
      dx = smoothNrmX[vid] * disp; dy = smoothNrmY[vid] * disp; dz = smoothNrmZ[vid] * disp;
    }
    if (maskedFracMasked[vid] > 0) {
      if (bottomLimitOn && dz < 0) dz = 0;
      if (topLimitOn    && dz > 0) dz = 0;
    }
    if (noDownwardZ && dz < 0) dz = 0;
    smoothNrmX[vid] = dx;
    smoothNrmY[vid] = dy;
    smoothNrmZ[vid] = dz;
  }

  if (posArr && !noDownwardZ && !onProgress) {
    for (let i = 0; i < count; i++) {
      const i3 = i * 3, vid = vertexId[i];
      newPos[i3]     = posArr[i3]     + smoothNrmX[vid];
      newPos[i3 + 1] = posArr[i3 + 1] + smoothNrmY[vid];
      newPos[i3 + 2] = posArr[i3 + 2] + smoothNrmZ[vid];
    }
  } else {
    for (let i = 0; i < count; i++) {
      const i3 = i * 3, vid = vertexId[i];
      const px = posArr ? posArr[i3]     : posAttr.getX(i);
      const py = posArr ? posArr[i3 + 1] : posAttr.getY(i);
      const pz = posArr ? posArr[i3 + 2] : posAttr.getZ(i);
      newPos[i3]     = px + smoothNrmX[vid];
      newPos[i3 + 1] = py + smoothNrmY[vid];
      newPos[i3 + 2] = (noDownwardZ && pz <= bottomClampZ) ? pz : pz + smoothNrmZ[vid];
      if (onProgress && i % REPORT_EVERY === 0) onProgress(0.5 + 0.5 * i / count);
    }
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(newPos, 3));

  if (!skipNormals) {
    // Compute exact per-face normals from the displaced positions (scalar math).
    for (let t = 0; t < count; t += 3) {
      const t3 = t * 3;
      const ax = newPos[t3],     ay = newPos[t3 + 1], az = newPos[t3 + 2];
      const bx = newPos[t3 + 3], by = newPos[t3 + 4], bz = newPos[t3 + 5];
      const cx = newPos[t3 + 6], cy = newPos[t3 + 7], cz = newPos[t3 + 8];
      const eAx = bx - ax, eAy = by - ay, eAz = bz - az;
      const eBx = cx - ax, eBy = cy - ay, eBz = cz - az;
      const fnx = eAy * eBz - eAz * eBy;
      const fny = eAz * eBx - eAx * eBz;
      const fnz = eAx * eBy - eAy * eBx;
      const flen = Math.sqrt(fnx * fnx + fny * fny + fnz * fnz);
      const inv = flen > 0 ? 1 / flen : 0;
      const nx = fnx * inv, ny = fny * inv, nz = fnz * inv;
      newNrm[t3]     = newNrm[t3 + 3] = newNrm[t3 + 6] = nx;
      newNrm[t3 + 1] = newNrm[t3 + 4] = newNrm[t3 + 7] = ny;
      newNrm[t3 + 2] = newNrm[t3 + 5] = newNrm[t3 + 8] = nz;
    }
    out.setAttribute('normal', new THREE.BufferAttribute(newNrm, 3));
  }
  return out;
}

// ── Sharp creases ────────────────────────────────────────────────────────────
// Subdivision splits a position into one indexed vertex per smooth group
// (faces within 30° of each other), so at a crease the non-indexed copies of
// one welded position carry different buffer normals. Grouping them again
// gives every face that meets at a crease its own normal: it is sampled with
// that normal (Pass 2) and the position is then moved to where the displaced
// faces meet (_creaseMoves), instead of along the averaged normal.
//
// Returns null when no position has more than one group. Otherwise, per
// candidate slot s (a welded position with ≥ 2 groups; slotOf[vid] = s):
//   groups[s]           number of groups (≤ MAX_GROUPS)
//   groupOf[corner]     group of each corner at a candidate position
//   nrm*, area, masked, in*   per group k = start[s] + g: area-weighted
//                       normal sum, face area, angle-masked area, and the sum
//                       of (triangle centroid − position) — which way the
//                       group's faces lie. Filled by Pass 1.
// _finishCreases then keeps only the sharp ones.
function _findCreases(nrmAttr, vertexId, uniqueCount) {
  const count = vertexId.length;
  const nrm = nrmAttr.array;
  const first = new Int32Array(uniqueCount).fill(-1);
  const cand = new Uint8Array(uniqueCount);
  let nCand = 0;
  for (let i = 0; i < count; i++) {
    const vid = vertexId[i];
    const f = first[vid];
    if (f < 0) { first[vid] = i; continue; }
    if (cand[vid]) continue;
    const dot = nrm[i*3] * nrm[f*3] + nrm[i*3+1] * nrm[f*3+1] + nrm[i*3+2] * nrm[f*3+2];
    if (dot < CREASE_GROUP_COS) { cand[vid] = 1; nCand++; }
  }
  if (nCand === 0) return null;

  const slotOf = new Int32Array(uniqueCount).fill(-1);
  const vidOf = new Uint32Array(nCand);
  for (let vid = 0, s = 0; vid < uniqueCount; vid++) {
    if (cand[vid]) { slotOf[vid] = s; vidOf[s] = vid; s++; }
  }

  const groupOf = new Uint8Array(count);
  const groups = new Uint8Array(nCand);
  const rep = new Float32Array(nCand * MAX_GROUPS * 3);
  for (let i = 0; i < count; i++) {
    const s = slotOf[vertexId[i]];
    if (s < 0) continue;
    const nx = nrm[i*3], ny = nrm[i*3+1], nz = nrm[i*3+2];
    const base = s * MAX_GROUPS;
    let best = -1, bestDot = -Infinity;
    for (let g = 0; g < groups[s]; g++) {
      const r = (base + g) * 3;
      const dot = nx * rep[r] + ny * rep[r+1] + nz * rep[r+2];
      if (dot > bestDot) { bestDot = dot; best = g; }
    }
    // A new group unless one is within the grouping angle; past MAX_GROUPS
    // the corner joins its closest group.
    if ((best < 0 || bestDot < CREASE_GROUP_COS) && groups[s] < MAX_GROUPS) {
      best = groups[s]++;
      const r = (base + best) * 3;
      rep[r] = nx; rep[r+1] = ny; rep[r+2] = nz;
    }
    groupOf[i] = best;
  }

  // Most crease positions have two groups: store them packed, not MAX_GROUPS
  // slots each.
  const start = new Int32Array(nCand + 1);
  for (let s = 0; s < nCand; s++) start[s + 1] = start[s] + groups[s];
  const n = start[nCand];
  return {
    count: nCand, slotOf, vidOf, groupOf, groups, start, groupCount: n,
    nrmX: new Float64Array(n), nrmY: new Float64Array(n), nrmZ: new Float64Array(n),
    inX: new Float64Array(n), inY: new Float64Array(n), inZ: new Float64Array(n),
    area: new Float64Array(n), masked: new Float64Array(n),
    // 1 where a face of the group is excluded for every layer (excludeWeight:
    // the user mask and the angle masks) — the group is held at height 0.
    excluded: new Uint8Array(n),
    // Per slot: 1 where some layer pins the position but not all of its
    // groups (the edge between a textured and an untextured face moves).
    released: new Uint8Array(nCand),
    active: null, extraStart: null, extraNodes: 0,
  };
}

// Normalise the group normals, drop candidates whose groups all meet at less
// than the sharp angle (slotOf → -1: they go down the smooth path exactly as
// before), turn the accumulated in-sums into unit directions into each face,
// and number the extra smoothing nodes. Returns false when nothing is sharp.
function _finishCreases(cr) {
  cr.active = new Uint8Array(cr.count);
  cr.extraStart = new Int32Array(cr.count);
  let extra = 0, active = 0;
  for (let s = 0; s < cr.count; s++) {
    const base = cr.start[s];
    const n = cr.groups[s];
    let valid = 0;
    for (let g = 0; g < n; g++) {
      const k = base + g;
      const len = Math.sqrt(cr.nrmX[k] * cr.nrmX[k] + cr.nrmY[k] * cr.nrmY[k] + cr.nrmZ[k] * cr.nrmZ[k]);
      if (len > 0 && cr.area[k] > 0) {
        cr.nrmX[k] /= len; cr.nrmY[k] /= len; cr.nrmZ[k] /= len;
        valid++;
      } else {
        // Degenerate faces only: no plane to honour.
        cr.area[k] = 0; cr.nrmX[k] = cr.nrmY[k] = cr.nrmZ[k] = 0;
      }
    }
    let minDot = 1;
    for (let a = 0; a < n; a++) {
      const ka = base + a;
      if (!(cr.area[ka] > 0)) continue;
      for (let b = a + 1; b < n; b++) {
        const kb = base + b;
        if (!(cr.area[kb] > 0)) continue;
        const d = cr.nrmX[ka] * cr.nrmX[kb] + cr.nrmY[ka] * cr.nrmY[kb] + cr.nrmZ[ka] * cr.nrmZ[kb];
        if (d < minDot) minDot = d;
      }
    }
    if (valid < 2 || minDot > SHARP_CREASE_COS) {
      cr.slotOf[cr.vidOf[s]] = -1;
      continue;
    }
    cr.active[s] = 1;
    active++;
    cr.extraStart[s] = extra;
    extra += n - 1;

    // With exactly two faces the position sits on one crease line; measure
    // "into the face" straight across it rather than along the average
    // centroid direction, which leans along the line with the triangulation.
    let ex = 0, ey = 0, ez = 0;
    if (valid === 2) {
      let ka = -1, kb = -1;
      for (let g = 0; g < n; g++) {
        if (cr.area[base + g] > 0) { if (ka < 0) ka = base + g; else kb = base + g; }
      }
      ex = cr.nrmY[ka] * cr.nrmZ[kb] - cr.nrmZ[ka] * cr.nrmY[kb];
      ey = cr.nrmZ[ka] * cr.nrmX[kb] - cr.nrmX[ka] * cr.nrmZ[kb];
      ez = cr.nrmX[ka] * cr.nrmY[kb] - cr.nrmY[ka] * cr.nrmX[kb];
      const el = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (el > 1e-9) { ex /= el; ey /= el; ez /= el; } else { ex = ey = ez = 0; }
    }
    for (let g = 0; g < n; g++) {
      const k = base + g;
      let tx = cr.inX[k], ty = cr.inY[k], tz = cr.inZ[k];
      const tn = tx * cr.nrmX[k] + ty * cr.nrmY[k] + tz * cr.nrmZ[k];
      tx -= tn * cr.nrmX[k]; ty -= tn * cr.nrmY[k]; tz -= tn * cr.nrmZ[k];
      const te = tx * ex + ty * ey + tz * ez;
      tx -= te * ex; ty -= te * ey; tz -= te * ez;
      const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
      if (cr.area[k] > 0 && tl > 1e-12) {
        cr.inX[k] = tx / tl; cr.inY[k] = ty / tl; cr.inZ[k] = tz / tl;
      } else {
        cr.inX[k] = cr.inY[k] = cr.inZ[k] = 0;
      }
    }
  }
  cr.extraNodes = extra;
  return active > 0;
}

// Blend-smoothing node of corner i: its welded position, or — on a sharp
// crease — one node per group (group 0 keeps the position's own id).
function _nodeOf(cr, vertexId, uniqueCount, i) {
  const vid = vertexId[i];
  const s = cr.slotOf[vid];
  if (s < 0) return vid;
  const g = cr.groupOf[i];
  return g === 0 ? vid : uniqueCount + cr.extraStart[s] + g - 1;
}

function _groupNode(cr, uniqueCount, s, g) {
  return g === 0 ? cr.vidOf[s] : uniqueCount + cr.extraStart[s] + g - 1;
}

// Displacement vector of every sharp crease position (xyz per slot).
//
// Each face group g wants its displaced surface at height h_g along its own
// normal n_g. The mitred position satisfies all of them — d·n_g = h_g — which
// on a 90° cube edge is d = h_A n_A + h_B n_B: both faces keep their full
// height right up to the edge, and the edge becomes the line where the two
// displaced faces meet. Solved in the least-squares sense (more groups at
// corners) with a small pull toward the old smooth-normal move to pin the
// directions the planes leave open.
//
// Two guards keep it well-behaved where the planes' meeting line lies away
// from the original edge:
//  * no intrusion — the position may not move INTO a face it bounds (along
//    that face, away from the edge), or it would pass the face's own nearby
//    vertices and fold the surface. That happens on concave edges, on
//    obtuse convex ones where one face rises well above the other, and with
//    symmetric displacement where one face sinks. The offending component
//    is removed: a convex edge then sits on the higher face's plane, a
//    concave one stays on its original line (a crisp inside corner).
//  * mitre limit — capped at MITER_LIMIT × the largest group height, so
//    acute wedges get bevelled instead of growing long spikes.
function _creaseMoves(cr, groupAcc, snX, snY, snZ) {
  const out = new Float64Array(cr.count * 3);
  for (let s = 0; s < cr.count; s++) {
    if (!cr.active[s]) continue;
    const base = cr.start[s];
    const n = cr.groups[s];

    let hSum = 0, aSum = 0, hMax = 0;
    for (let g = 0; g < n; g++) {
      const k = base + g;
      const a = cr.area[k];
      if (!(a > 0)) continue;
      const h = groupAcc[k];
      hSum += a * h; aSum += a;
      if (Math.abs(h) > hMax) hMax = Math.abs(h);
    }
    if (hMax === 0) continue;
    const vid = cr.vidOf[s];
    const hMean = aSum > 0 ? hSum / aSum : 0;
    const d0x = snX[vid] * hMean, d0y = snY[vid] * hMean, d0z = snZ[vid] * hMean;

    let m00 = MITER_RIDGE, m01 = 0, m02 = 0, m11 = MITER_RIDGE, m12 = 0, m22 = MITER_RIDGE;
    let rx = MITER_RIDGE * d0x, ry = MITER_RIDGE * d0y, rz = MITER_RIDGE * d0z;
    for (let g = 0; g < n; g++) {
      const k = base + g;
      if (!(cr.area[k] > 0)) continue;
      const nx = cr.nrmX[k], ny = cr.nrmY[k], nz = cr.nrmZ[k], h = groupAcc[k];
      m00 += nx * nx; m01 += nx * ny; m02 += nx * nz;
      m11 += ny * ny; m12 += ny * nz; m22 += nz * nz;
      rx += h * nx; ry += h * ny; rz += h * nz;
    }
    const c00 = m11 * m22 - m12 * m12, c01 = m02 * m12 - m01 * m22, c02 = m01 * m12 - m02 * m11;
    const det = m00 * c00 + m01 * c01 + m02 * c02;
    let dx = d0x, dy = d0y, dz = d0z;
    if (Math.abs(det) > 1e-12) {
      const c11 = m00 * m22 - m02 * m02, c12 = m01 * m02 - m00 * m12, c22 = m00 * m11 - m01 * m01;
      dx = (c00 * rx + c01 * ry + c02 * rz) / det;
      dy = (c01 * rx + c11 * ry + c12 * rz) / det;
      dz = (c02 * rx + c12 * ry + c22 * rz) / det;
    }

    for (let round = 0; round < 2; round++) {
      for (let g = 0; g < n; g++) {
        const k = base + g;
        const tx = cr.inX[k], ty = cr.inY[k], tz = cr.inZ[k];
        const dt = dx * tx + dy * ty + dz * tz;
        if (dt > 0) { dx -= dt * tx; dy -= dt * ty; dz -= dt * tz; }
      }
    }

    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const lim = MITER_LIMIT * hMax;
    if (len > lim) {
      const f = lim / len;
      dx *= f; dy *= f; dz *= f;
    }
    out[s * 3] = dx; out[s * 3 + 1] = dy; out[s * 3 + 2] = dz;
  }
  return out;
}

// Released edges (issue #138) move positions that pinning used to hold still,
// within the plane of the untextured face. That face's triangles can have any
// shape (untextured regions are only refined next to the mask boundary, and
// regularizing leaves thin ones there too), and a thin triangle turns over
// when its edge points rise by different heights. So every triangle touching
// a released position is checked after the move: one that would face the
// other way halves the moves of its released corners, up to
// FOLD_GUARD_ROUNDS times, and whatever still folds then is held at 0, the
// behaviour before #138. Positions that were never pinned are not touched.
const FOLD_GUARD_ROUNDS = 6;
const FOLD_GUARD_MIN_COS = 0.05;   // a triangle tilted past ~87° counts as folded
function _guardReleasedFolds(cr, moves, posAttr, vertexId, acc, snX, snY, snZ) {
  let anyReleased = false;
  for (let s = 0; s < cr.count; s++) if (cr.released[s]) { anyReleased = true; break; }
  if (!anyReleased) return;

  // Keep the untextured faces exactly flat: the least-squares solve leaves a
  // little of its pull toward the averaged normal in d·n_g for an untextured
  // group g (up to a few hundredths of a mm at the texture's peaks). Removing
  // it moves the point onto the planes of all of them; a few passes settle a
  // corner where two untextured planes meet at other than 90°.
  for (let s = 0; s < cr.count; s++) {
    if (!cr.released[s]) continue;
    const base = cr.start[s];
    let dx = moves[s * 3], dy = moves[s * 3 + 1], dz = moves[s * 3 + 2];
    for (let round = 0; round < 3; round++) {
      for (let g = 0; g < cr.groups[s]; g++) {
        const k = base + g;
        if (cr.excluded[k] !== 1 || !(cr.area[k] > 0)) continue;
        const nx = cr.nrmX[k], ny = cr.nrmY[k], nz = cr.nrmZ[k];
        const dn = dx * nx + dy * ny + dz * nz;
        dx -= dn * nx; dy -= dn * ny; dz -= dn * nz;
      }
    }
    moves[s * 3] = dx; moves[s * 3 + 1] = dy; moves[s * 3 + 2] = dz;
  }

  const pos = posAttr.array;
  const triCount = vertexId.length / 3;
  const cand = [];
  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const s = cr.slotOf[vertexId[t * 3 + k]];
      if (s >= 0 && cr.released[s]) { cand.push(t); break; }
    }
  }

  const scale = new Float64Array(cr.count).fill(1);
  const P = new Float64Array(9);
  const place = (t) => {
    for (let k = 0; k < 3; k++) {
      const i = t * 3 + k, vid = vertexId[i], s = cr.slotOf[vid];
      let dx, dy, dz;
      if (s >= 0) {
        const f = cr.released[s] ? scale[s] : 1;
        dx = moves[s * 3] * f; dy = moves[s * 3 + 1] * f; dz = moves[s * 3 + 2] * f;
      } else {
        dx = snX[vid] * acc[vid]; dy = snY[vid] * acc[vid]; dz = snZ[vid] * acc[vid];
      }
      P[k * 3] = pos[i * 3] + dx; P[k * 3 + 1] = pos[i * 3 + 1] + dy; P[k * 3 + 2] = pos[i * 3 + 2] + dz;
    }
  };
  for (let round = 0; round <= FOLD_GUARD_ROUNDS; round++) {
    let bad = 0;
    for (const t of cand) {
      const b = t * 9;
      const ax = pos[b + 3] - pos[b], ay = pos[b + 4] - pos[b + 1], az = pos[b + 5] - pos[b + 2];
      const bx = pos[b + 6] - pos[b], by = pos[b + 7] - pos[b + 1], bz = pos[b + 8] - pos[b + 2];
      const n0x = ay * bz - az * by, n0y = az * bx - ax * bz, n0z = ax * by - ay * bx;
      const l0 = Math.sqrt(n0x * n0x + n0y * n0y + n0z * n0z);
      if (!(l0 > 1e-18)) continue;
      place(t);
      const cx = P[3] - P[0], cy = P[4] - P[1], cz = P[5] - P[2];
      const ex = P[6] - P[0], ey = P[7] - P[1], ez = P[8] - P[2];
      const n1x = cy * ez - cz * ey, n1y = cz * ex - cx * ez, n1z = cx * ey - cy * ex;
      const l1 = Math.sqrt(n1x * n1x + n1y * n1y + n1z * n1z);
      if (n0x * n1x + n0y * n1y + n0z * n1z > FOLD_GUARD_MIN_COS * l0 * l1 && l1 > 1e-18) continue;
      bad++;
      for (let k = 0; k < 3; k++) {
        const s = cr.slotOf[vertexId[t * 3 + k]];
        if (s >= 0 && cr.released[s]) scale[s] = round < FOLD_GUARD_ROUNDS ? scale[s] * 0.5 : 0;
      }
    }
    if (bad === 0) break;
  }
  for (let s = 0; s < cr.count; s++) {
    if (!cr.released[s] || scale[s] === 1) continue;
    moves[s * 3] *= scale[s]; moves[s * 3 + 1] *= scale[s]; moves[s * 3 + 2] *= scale[s];
  }
}

// ── Texture sampling helpers (Pass 2) ────────────────────────────────────────

const _cwTmp = { x: 0, y: 0, z: 0 };

/** Zero-allocation box/cubic projection using hoisted per-layer constants. */
function _boxProjectGrey(
  data, w, h, px, py, pz, wX, wY, wZ, fx, fy, fz,
  minX, minY, minZ, cenX, cenY, halfSx, halfSy, invMd,
  invScaleU, invScaleV, offU, offV, cosR, sinR, hasRot, sideCos, sideSin, hasSideRot, aroundZ
) {
  let grey = 0;
  let sideX = px - minX, sideY = py - minY, sideFx = fx, sideFy = fy;
  if ((wX > 0 || wY > 0) && aroundZ) {
    const rx = px - cenX, ry = py - cenY;
    sideX = cosR * rx - sinR * ry + halfSx;
    sideY = sinR * rx + cosR * ry + halfSy;
    sideFx = cosR * fx - sinR * fy;
    sideFy = sinR * fx + cosR * fy;
  }
  if (wX > 0) { // X-dominant → YZ projection
    let rawU = sideY * invMd;
    if (sideFx < 0) rawU = -rawU;
    let u = rawU * invScaleU + offU;
    let v = (pz - minZ) * invMd * invScaleV + offV;
    if (hasSideRot) {
      u -= 0.5; v -= 0.5;
      const ru = sideCos * u - sideSin * v;
      const rv = sideSin * u + sideCos * v;
      u = ru + 0.5; v = rv + 0.5;
    }
    grey += sampleBilinear(data, w, h, u, v) * wX;
  }
  if (wY > 0) { // Y-dominant → XZ projection
    let rawU = sideX * invMd;
    if (sideFy > 0) rawU = -rawU;
    let u = rawU * invScaleU + offU;
    let v = (pz - minZ) * invMd * invScaleV + offV;
    if (hasSideRot) {
      u -= 0.5; v -= 0.5;
      const ru = sideCos * u - sideSin * v;
      const rv = sideSin * u + sideCos * v;
      u = ru + 0.5; v = rv + 0.5;
    }
    grey += sampleBilinear(data, w, h, u, v) * wY;
  }
  if (wZ > 0) { // Z-dominant → XY projection
    let rawU = (px - minX) * invMd;
    if (fz < 0) rawU = -rawU;
    let u = rawU * invScaleU + offU;
    let v = (py - minY) * invMd * invScaleV + offV;
    if (hasRot) {
      u -= 0.5; v -= 0.5;
      const ru = cosR * u - sinR * v;
      const rv = sinR * u + cosR * v;
      u = ru + 0.5; v = rv + 0.5;
    }
    grey += sampleBilinear(data, w, h, u, v) * wZ;
  }
  return grey;
}

/**
 * Stamp grey at a stampUV result. The UV is clamped half a texel inside the
 * image (clamp-to-edge), so the bilinear blend never wraps the stamp's
 * opposite border in; the shader clamps the same way.
 */
function _stampGrey(data, w, h, st) {
  const hu = 0.5 / w, hv = 0.5 / h;
  return sampleBilinear(data, w, h,
    Math.min(Math.max(st.u, hu), 1 - hu),
    Math.min(Math.max(st.v, hv), 1 - hv));
}

/**
 * Normal → normal used for a cubic layer's blend weights: rotated about Z by
 * the layer's Rotation when it rotates its side projections around Z (so the
 * projection zones turn with the texture), the plain normal otherwise.
 */
const _snTmp = { x: 0, y: 0, z: 0 };
function _sideNormalFn(settings) {
  if (!isRotateAroundZ(settings)) {
    return (x, y, z) => { _snTmp.x = x; _snTmp.y = y; _snTmp.z = z; return _snTmp; };
  }
  const r = (settings.rotation ?? 0) * Math.PI / 180;
  const c = Math.cos(r), s = Math.sin(r);
  return (x, y, z) => { _snTmp.x = c * x - s * y; _snTmp.y = s * x + c * y; _snTmp.z = z; return _snTmp; };
}

/** Every other mode: computeUV (mapping.js) with `nrm` as the blend normal. */
function _projectedGrey(data, w, h, pos, nrm, mode, settings, bounds) {
  const uvResult = computeUV(pos, nrm, mode, settings, bounds);
  if (uvResult.triplanar) {
    let grey = 0;
    for (const s of uvResult.samples) grey += sampleBilinear(data, w, h, s.u, s.v) * s.w;
    return grey;
  }
  return sampleBilinear(data, w, h, uvResult.u, uvResult.v);
}

// ── Boundary falloff distance field ──────────────────────────────────────────
// When the layer's boundaryFalloff > 0, identify boundary positions (vertices
// adjacent to both angle-masked and unmasked faces, or on the layer's
// exclusion boundary: `onMaskBoundary`) and compute the Euclidean distance
// from every fully-textured vertex to its nearest boundary position.  The
// result is Float64Array[uniqueCount] where 0 means "at the boundary" and 1
// means "at or beyond the falloff distance" — or null when the layer has no
// falloff. `isPinned` marks the positions held at 0 anyway (no ramp needed).
function _buildFalloffField(lset, uniqueCount, maskedFracMasked, maskedFracTotal, isPinned, onMaskBoundary, idPosX, idPosY, idPosZ) {
  const boundaryFalloff = lset.boundaryFalloff ?? 0;
  if (!(boundaryFalloff > 0)) return null;

  // Collect boundary positions in a single pass, growing on demand from a
  // small fraction of uniqueCount (typically <2% of vertices sit on a mask
  // boundary) instead of allocating 3×Float64Array(uniqueCount) upfront.
  let bpCap = Math.min(uniqueCount, Math.max(256, uniqueCount >> 4));
  let bpXFull = new Float64Array(bpCap);
  let bpYFull = new Float64Array(bpCap);
  let bpZFull = new Float64Array(bpCap);
  let bpCount = 0;
  let gMinX = Infinity, gMinY = Infinity, gMinZ = Infinity;
  let gMaxX = -Infinity, gMaxY = -Infinity, gMaxZ = -Infinity;
  for (let id = 0; id < uniqueCount; id++) {
    const mfTotal = maskedFracTotal[id];
    const maskedFrac = mfTotal > 0 ? maskedFracMasked[id] / mfTotal : 0;
    if (onMaskBoundary(id) || (maskedFrac > 0 && maskedFrac < 1)) {
      if (bpCount === bpCap) {
        bpCap = Math.min(uniqueCount, bpCap * 2);
        const gx = new Float64Array(bpCap); gx.set(bpXFull); bpXFull = gx;
        const gy = new Float64Array(bpCap); gy.set(bpYFull); bpYFull = gy;
        const gz = new Float64Array(bpCap); gz.set(bpZFull); bpZFull = gz;
      }
      const x = idPosX[id], y = idPosY[id], z = idPosZ[id];
      bpXFull[bpCount] = x; bpYFull[bpCount] = y; bpZFull[bpCount] = z;
      if (x < gMinX) gMinX = x; if (x > gMaxX) gMaxX = x;
      if (y < gMinY) gMinY = y; if (y > gMaxY) gMaxY = y;
      if (z < gMinZ) gMinZ = z; if (z > gMaxZ) gMaxZ = z;
      bpCount++;
    }
  }

  if (bpCount === 0) return null;

  const bpX = bpXFull.subarray(0, bpCount);
  const bpY = bpYFull.subarray(0, bpCount);
  const bpZ = bpZFull.subarray(0, bpCount);

  const gPad = boundaryFalloff + 1e-3;
  gMinX -= gPad; gMinY -= gPad; gMinZ -= gPad;
  gMaxX += gPad; gMaxY += gPad; gMaxZ += gPad;

  const gRes = Math.max(4, Math.min(128, Math.ceil(Math.cbrt(bpCount) * 2)));
  const gDx = (gMaxX - gMinX) / gRes || 1;
  const gDy = (gMaxY - gMinY) / gRes || 1;
  const gDz = (gMaxZ - gMinZ) / gRes || 1;
  const invDx = 1 / gDx, invDy = 1 / gDy, invDz = 1 / gDz;
  const gridSize = gRes * gRes * gRes;
  const gResMax = gRes - 1;

  // CSR-style spatial grid: cellStart/cellIdx give each cell a contiguous
  // slice of boundary indices. Replaces per-cell JS arrays with flat typed
  // arrays — no per-cell allocations, tight inner loop, better prefetching.
  const cellCount = new Uint32Array(gridSize);
  const bpCell = new Uint32Array(bpCount);
  for (let i = 0; i < bpCount; i++) {
    let ix = (bpX[i] - gMinX) * invDx | 0; if (ix < 0) ix = 0; else if (ix > gResMax) ix = gResMax;
    let iy = (bpY[i] - gMinY) * invDy | 0; if (iy < 0) iy = 0; else if (iy > gResMax) iy = gResMax;
    let iz = (bpZ[i] - gMinZ) * invDz | 0; if (iz < 0) iz = 0; else if (iz > gResMax) iz = gResMax;
    const ck = (ix * gRes + iy) * gRes + iz;
    bpCell[i] = ck;
    cellCount[ck]++;
  }
  const cellStart = new Uint32Array(gridSize + 1);
  for (let c = 0; c < gridSize; c++) cellStart[c + 1] = cellStart[c] + cellCount[c];
  const cursor = new Uint32Array(gridSize);
  const cellIdx = new Uint32Array(bpCount);
  for (let i = 0; i < bpCount; i++) {
    const ck = bpCell[i];
    cellIdx[cellStart[ck] + cursor[ck]++] = i;
  }

  // How many grid cells to search in each direction to cover boundaryFalloff distance
  const searchX = Math.ceil(boundaryFalloff * invDx);
  const searchY = Math.ceil(boundaryFalloff * invDy);
  const searchZ = Math.ceil(boundaryFalloff * invDz);
  const maxDist2 = boundaryFalloff * boundaryFalloff;
  const invFalloff = 1 / boundaryFalloff;
  // Transition curve shaping the 0→1 ramp — must match applyFalloffCurve
  // in main.js and the fragment shader in previewMaterial.js.
  const falloffCurve = lset.boundaryFalloffCurve ?? 'linear';

  const falloffArr = new Float64Array(uniqueCount);
  falloffArr.fill(1); // default: full displacement
  for (let id = 0; id < uniqueCount; id++) {
    // Only compute falloff for fully-textured positions (pinned ones stay at 0)
    if (maskedFracMasked[id] > 0 || isPinned(id)) continue;

    const px = idPosX[id], py = idPosY[id], pz = idPosZ[id];
    // Exact AABB early-out: [gMin, gMax] is the boundary bbox padded by
    // boundaryFalloff + 1e-3, so any point outside is provably farther than
    // boundaryFalloff from every boundary point and stays at falloff = 1.
    if (px < gMinX || px > gMaxX || py < gMinY || py > gMaxY || pz < gMinZ || pz > gMaxZ) continue;

    let cix = (px - gMinX) * invDx | 0; if (cix < 0) cix = 0; else if (cix > gResMax) cix = gResMax;
    let ciy = (py - gMinY) * invDy | 0; if (ciy < 0) ciy = 0; else if (ciy > gResMax) ciy = gResMax;
    let ciz = (pz - gMinZ) * invDz | 0; if (ciz < 0) ciz = 0; else if (ciz > gResMax) ciz = gResMax;

    const nixLo = Math.max(0, cix - searchX), nixHi = Math.min(gResMax, cix + searchX);
    const niyLo = Math.max(0, ciy - searchY), niyHi = Math.min(gResMax, ciy + searchY);
    const nizLo = Math.max(0, ciz - searchZ), nizHi = Math.min(gResMax, ciz + searchZ);

    let minDist2 = maxDist2;
    for (let nix = nixLo; nix <= nixHi; nix++) {
      const baseX = nix * gRes;
      for (let niy = niyLo; niy <= niyHi; niy++) {
        const baseXY = (baseX + niy) * gRes;
        for (let niz = nizLo; niz <= nizHi; niz++) {
          const ck = baseXY + niz;
          const start = cellStart[ck], end = cellStart[ck + 1];
          if (start === end) continue;
          for (let k = start; k < end; k++) {
            const idx = cellIdx[k];
            const dx = px - bpX[idx], dy = py - bpY[idx], dz = pz - bpZ[idx];
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 < minDist2) minDist2 = d2;
          }
        }
      }
    }
    if (minDist2 < maxDist2) {
      const t = Math.sqrt(minDist2) * invFalloff;
      falloffArr[id] = falloffCurve === 'scurve' ? t * t * (3 - 2 * t)
                     : falloffCurve === 'ease'   ? t * t
                     : t;
    }
  }
  return falloffArr;
}

// ── Bilinear sampler ─────────────────────────────────────────────────────────

/**
 * Sample a greyscale value (0–1) from raw RGBA ImageData using
 * bilinear interpolation. UV is tiled via mod 1.
 *
 * GL-exact (June 2026): texel centers sit at (i + 0.5) / w and the bilinear
 * neighbourhood WRAPS — matching texture2D with RepeatWrapping, which is what
 * the GPU preview shader samples. The previous u * (w - 1) mapping with
 * clamped neighbours stretched each tile by one texel, so at every tile
 * boundary the texture's first and last texel column both appeared ("start
 * and end overlap") and the bilinear blend never wrapped — a visible seam
 * groove on the exported mesh that the preview (correctly wrapping on the
 * GPU) never showed.
 */
const INV_255 = 1 / 255;
function sampleBilinear(data, w, h, u, v) {
  // Ensure [0,1) — guard against floating-point edge cases (e.g. -1e-17 → 1.0)
  u = u - Math.floor(u);
  if (u >= 1) u = 0;
  v = v - Math.floor(v);
  if (v >= 1) v = 0;
  // Flip V to match WebGL/Three.js texture convention (flipY=true means
  // v=0 is the bottom of the image, but ImageData row 0 is the top).
  v = 1 - v;

  const fx = u * w - 0.5;
  const fy = v * h - 0.5;
  let x0 = Math.floor(fx);
  let y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  if (x0 < 0) x0 += w; else if (x0 >= w) x0 -= w;
  if (y0 < 0) y0 += h; else if (y0 >= h) y0 -= h;
  const x1 = x0 + 1 < w ? x0 + 1 : 0;
  const y1 = y0 + 1 < h ? y0 + 1 : 0;

  // Red channel — image is greyscale so R == G == B
  const row0 = y0 * w;
  const row1 = y1 * w;
  const v00 = data[(row0 + x0) << 2];
  const v10 = data[(row0 + x1) << 2];
  const v01 = data[(row1 + x0) << 2];
  const v11 = data[(row1 + x1) << 2];
  const omtX = 1 - tx;

  return ((v00 * omtX + v10 * tx) * (1 - ty)
        + (v01 * omtX + v11 * tx) * ty) * INV_255;
}

