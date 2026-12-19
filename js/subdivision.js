/*
 * Copyright (c) 2026 CNCKitchen (Stefan Hermann) and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/**
 * Edge-based adaptive mesh subdivision.
 *
 * Subdivides until every edge is ≤ maxEdgeLength.  A hard safety cap of
 * SAFETY_CAP triangles prevents OOM on very fine settings; the caller
 * (export pipeline) hands the result to the QEM decimator which then trims
 * it to the user-requested budget.
 *
 * @param {THREE.BufferGeometry} geometry   – non-indexed input from STLLoader
 * @param {number} maxEdgeLength            – maximum allowed edge length (same unit as STL)
 * @param {function} [onProgress]           – optional callback(fraction 0–1)
 * @returns {{ geometry: THREE.BufferGeometry, safetyCapHit: boolean }}
 */

import { THREE } from './threeCompat.js';
import { QuantizedPointMap, IntPairMap } from './meshIndex.js';

// 10 nm vertex-dedup cells. Below 1e5 (1e4 = 0.1 µm) small-fillet meshes have
// distinct fillet vertices that round to the same key and merge incorrectly,
// producing zero-length edges and non-manifold artifacts after displacement.
// 1e5 still tolerates float32 round-trip noise (~1e-4 mm worst case at metre
// scales) so well-formed inputs continue to dedup cleanly.
const QUANTISE   = 1e5;
// Absolute OOM guard for the pipeline downstream of subdivide (displacement
// copy, QEM decimation working set).  Historically fixed at 16M, which was
// also a hard ceiling from V8's ~16.7M hash-table entry cap in the old
// edge-marking Set — that structure is gone (integer hash map, no entry cap),
// so the guard is now purely about memory.
//
// Measured pipeline peak (3DBenchy + dots, June 2026): ~145 bytes per
// subdivided triangle — 16M ≈ 2.9 GB, 32M ≈ 4.3 GB (29M measured at 4.25 GB,
// completing watertight in ~2 min).  32M therefore fits comfortably on
// ≥16 GB machines.  navigator.deviceMemory (Chrome/Edge, available on the
// page and in workers, reports 8 for ANY machine with ≥8 GB) gates the
// higher cap; browsers without the API (Safari, Firefox) and Node keep the
// long-proven 16M.  Since the pipeline moved into the export worker, blowing
// past available memory surfaces as a clean error alert instead of killing
// the tab, so the worst case at 32M on a marginal machine is a retry at a
// coarser setting.  The Smart recommender targets a conservative ~4M either
// way; only manual resolution-slider drags approach these caps.
const SAFETY_CAP = (typeof navigator !== 'undefined' && navigator.deviceMemory >= 8)
  ? 32_000_000
  : 16_000_000;

// ── Growable typed vertex store ──────────────────────────────────────────────
// Shared by the indexers (which build it) and the subdivision passes (which
// append midpoint vertices via getMidpoint). pos/nrm hold xyz triples per
// vertex; wgt (exclusion weights) and canon (canonical position ids, accurate
// mode only) are optional. Arrays are reallocated on growth, so long-lived
// references must re-read store fields after any append — cached references
// remain valid for READS of pre-growth entries (values are copied).
function makeVertStore(initialCap, hasWeights, hasCanon) {
  return {
    cap: initialCap,
    count: 0,
    pos: new Float64Array(initialCap * 3),
    nrm: new Float32Array(initialCap * 3),
    wgt: hasWeights ? new Float32Array(initialCap) : null,
    canon: hasCanon ? new Int32Array(initialCap) : null,
    grow() {
      this.reserve(this.cap * 2);
    },
    reserve(minCount) {
      if (minCount <= this.cap) return;
      let newCap = this.cap;
      while (newCap < minCount) newCap *= 2;
      this.cap = newCap;
      const np = new Float64Array(newCap * 3); np.set(this.pos); this.pos = np;
      const nn = new Float32Array(newCap * 3); nn.set(this.nrm); this.nrm = nn;
      if (this.wgt)   { const nw = new Float32Array(newCap); nw.set(this.wgt);   this.wgt = nw; }
      if (this.canon) { const nc = new Int32Array(newCap);   nc.set(this.canon); this.canon = nc; }
    },
  };
}

// ── Public entry point ───────────────────────────────────────────────────────

export async function subdivide(geometry, maxEdgeLength, onProgress, faceWeights = null, { fast = false } = {}) {
  // Derive per-face exclusion BEFORE toIndexed so we use the untouched
  // non-indexed weights (toIndexed uses MAX-merge which can push boundary
  // vertices to weight 1.0 even on included triangles).
  let initialFaceExcluded = null;
  if (faceWeights) {
    const triCount = faceWeights.length / 3;
    initialFaceExcluded = new Uint8Array(triCount);
    for (let i = 0; i < triCount; i++) {
      // Non-indexed vertex i*3 belongs to face i; weight > 0.99 → excluded
      if (faceWeights[i * 3] > 0.99) initialFaceExcluded[i] = 1;
    }
  }

  // Fast mode (preview): simple position-merge, index-based edge keys.
  // Accurate mode (export): cluster-based sharp-edge splitting + canonIdx.
  const indexed = fast
    ? toIndexedFast(geometry, faceWeights)
    : toIndexed(geometry, faceWeights);
  const { verts, indices } = indexed;
  const posCanonMap = indexed.posCanonMap || null;

  const maxIterations = 12;
  let currentIndices = indices;
  let currentFaceExcluded = initialFaceExcluded;
  let safetyCapHit = false;

  // Track which original face each subdivided face descends from.
  const initialTriCount = indices.length / 3;
  let currentFaceParentId = new Int32Array(initialTriCount);
  for (let i = 0; i < initialTriCount; i++) currentFaceParentId[i] = i;

  for (let iter = 0; iter < maxIterations; iter++) {
    const triCount = currentIndices.length / 3;
    if (triCount >= SAFETY_CAP) {
      safetyCapHit = true;
      break;
    }

    const { newIndices, newFaceExcluded, newFaceParentId, changed, capped } = subdividePass(
      verts, currentIndices, maxEdgeLength, SAFETY_CAP, currentFaceExcluded,
      posCanonMap, currentFaceParentId
    );
    currentIndices = newIndices;
    if (newFaceExcluded) currentFaceExcluded = newFaceExcluded;
    if (newFaceParentId) currentFaceParentId = newFaceParentId;

    if (capped || newIndices.length / 3 >= SAFETY_CAP) safetyCapHit = true;

    // Report POST-pass state only when a progress listener is attached.
    if (onProgress) {
      const positions = verts.pos; // re-read: the pass may have grown the store
      let maxEdgeLenSq = 0;
      for (let t = 0; t < currentIndices.length; t += 3) {
        const a = currentIndices[t], b = currentIndices[t + 1], c = currentIndices[t + 2];
        const ab = edgeLenSq(positions, a, b);
        const bc = edgeLenSq(positions, b, c);
        const ca = edgeLenSq(positions, c, a);
        if (ab > maxEdgeLenSq) maxEdgeLenSq = ab;
        if (bc > maxEdgeLenSq) maxEdgeLenSq = bc;
        if (ca > maxEdgeLenSq) maxEdgeLenSq = ca;
      }
      const longestEdge = Math.sqrt(maxEdgeLenSq);
      const newTriCount = newIndices.length / 3;
      onProgress(Math.min(0.95, (iter + 1) / maxIterations), newTriCount, longestEdge);
    }
    // Yield once per subdivision pass (not per iteration) — keeps background tabs fast
    await new Promise(r => setTimeout(r, 0));
    if (!changed || safetyCapHit) break;
  }

  return {
    geometry: toNonIndexed(verts, currentIndices, currentFaceExcluded),
    safetyCapHit,
    faceParentId: currentFaceParentId,
  };
}

// ── One subdivision pass ──────────────────────────────────────────────────────
//
// Uses a two-step approach to eliminate T-junctions:
//
//  Step 1 – scan ALL triangles and mark every edge whose squared length
//            exceeds maxSq.  Because this is global, both triangles that
//            share an edge always agree on whether to split it.
//
//  Step 2 – rebuild the index list.  Each triangle is handled according to
//            how many of its three edges are marked:
//
//    0 edges → keep as-is
//    1 edge  → 2 sub-triangles  (bisect the one long edge)
//    2 edges → 3 sub-triangles  (fan from the vertex opposite the short edge)
//    3 edges → 4 sub-triangles  (classic 1→4 midpoint subdivision – most regular)
//
// The 2- and 3-edge cases are new compared to the old single-edge split and
// produce significantly more regular results.  Thin slivers with one very
// long edge still produce chains of thin children (unavoidable without moving
// vertices off the surface), but the mesh is now crack-free in all cases.

function subdividePass(verts, indices, maxEdgeLength, safetyCap, faceExcluded = null, posCanonMap = null, faceParentId = null) {
  const maxSq = maxEdgeLength * maxEdgeLength;
  // Midpoint cache keyed by the RAW (unordered) parent-vertex pair — sharp-edge
  // cluster copies of the same position get their own midpoints (different
  // normals), exactly as before.
  // Both tables below are keyed on a pair of vertex ids, so they use the
  // Int32-keyed IntPairMap (12 B/slot) rather than QuantizedPointMap's
  // 3 × Float64 layout (28 B/slot) — on dense passes these are the largest
  // structures in the subdivider after the index buffers themselves.
  // Dynamic sizing hint (~1.5× triangle count = 0.5× indices.length) prevents
  // repeated full-table rehashes on dense passes while staying small on coarse ones.
  const edgeHint = Math.min(Math.max(1 << 12, Math.ceil(indices.length * 0.5)), 1 << 23);
  const midCache = new IntPairMap(edgeHint);

  // verts.pos/canon are safe to cache for reads of pre-pass vertices: growth
  // reallocates but copies, and steps 1/1.5 only touch pre-pass indices.
  const positions = verts.pos;
  const canonIdx  = verts.canon;

  // When canonIdx is available (accurate/export mode), use position-canonical
  // edge keys so split-vertex faces on both sides of a sharp edge see the same
  // split decision.  Otherwise (fast/preview mode) use simple index-based keys.
  const splitEdges = new IntPairMap(edgeHint);

  // ── Step 1: globally mark edges that need splitting ─────────────────────
  let touchesIncluded = null;
  if (faceExcluded) {
    touchesIncluded = new Uint8Array(verts.count);
    if (canonIdx) {
      for (let t = 0, f = 0; t < indices.length; t += 3, f++) {
        if (faceExcluded[f]) continue;
        touchesIncluded[canonIdx[indices[t]]] = 1;
        touchesIncluded[canonIdx[indices[t + 1]]] = 1;
        touchesIncluded[canonIdx[indices[t + 2]]] = 1;
      }
    } else {
      for (let t = 0, f = 0; t < indices.length; t += 3, f++) {
        if (faceExcluded[f]) continue;
        touchesIncluded[indices[t]] = 1;
        touchesIncluded[indices[t + 1]] = 1;
        touchesIncluded[indices[t + 2]] = 1;
      }
    }
  }
  if (canonIdx) {
    for (let t = 0, f = 0; t < indices.length; t += 3, f++) {
      const a = indices[t], b = indices[t + 1], c = indices[t + 2];
      const ca = canonIdx[a], cb = canonIdx[b], cc = canonIdx[c];
      if (faceExcluded && faceExcluded[f] && !touchesIncluded[ca] && !touchesIncluded[cb] && !touchesIncluded[cc]) continue;
      if (edgeLenSq(positions, a, b) > maxSq) {
        if (ca < cb) splitEdges.getOrSet(ca, cb, 1); else splitEdges.getOrSet(cb, ca, 1);
      }
      if (edgeLenSq(positions, b, c) > maxSq) {
        if (cb < cc) splitEdges.getOrSet(cb, cc, 1); else splitEdges.getOrSet(cc, cb, 1);
      }
      if (edgeLenSq(positions, c, a) > maxSq) {
        if (cc < ca) splitEdges.getOrSet(cc, ca, 1); else splitEdges.getOrSet(ca, cc, 1);
      }
    }
  } else {
    for (let t = 0, f = 0; t < indices.length; t += 3, f++) {
      const a = indices[t], b = indices[t + 1], c = indices[t + 2];
      if (faceExcluded && faceExcluded[f] && !touchesIncluded[a] && !touchesIncluded[b] && !touchesIncluded[c]) continue;
      if (edgeLenSq(positions, a, b) > maxSq) {
        if (a < b) splitEdges.getOrSet(a, b, 1); else splitEdges.getOrSet(b, a, 1);
      }
      if (edgeLenSq(positions, b, c) > maxSq) {
        if (b < c) splitEdges.getOrSet(b, c, 1); else splitEdges.getOrSet(c, b, 1);
      }
      if (edgeLenSq(positions, c, a) > maxSq) {
        if (c < a) splitEdges.getOrSet(c, a, 1); else splitEdges.getOrSet(a, c, 1);
      }
    }
  }

  if (splitEdges.size === 0) return { newIndices: indices, newFaceExcluded: faceExcluded, newFaceParentId: faceParentId, changed: false };

  // ── Step 1.5: predict the post-split triangle count & cache 3-bit masks ──
  // Each parent's child count is fully determined by how many of its edges
  // are marked in splitEdges (0→1, 1→2, 2→3, 3→4). Caching the 3-bit split
  // mask (bit 0 = AB, bit 1 = BC, bit 2 = CA) lets Step 2 skip all 3 hash
  // lookups per triangle.
  const triCount = indices.length / 3;
  const splitMask = new Uint8Array(triCount);
  let predictedTris = 0;
  if (canonIdx) {
    for (let t = 0, f = 0; t < indices.length; t += 3, f++) {
      const ca = canonIdx[indices[t]], cb = canonIdx[indices[t + 1]], cc = canonIdx[indices[t + 2]];
      const sAB = (ca < cb ? splitEdges.get(ca, cb) : splitEdges.get(cb, ca)) !== -1 ? 1 : 0;
      const sBC = (cb < cc ? splitEdges.get(cb, cc) : splitEdges.get(cc, cb)) !== -1 ? 2 : 0;
      const sCA = (cc < ca ? splitEdges.get(cc, ca) : splitEdges.get(ca, cc)) !== -1 ? 4 : 0;
      const m = sAB | sBC | sCA;
      splitMask[f] = m;
      predictedTris += m === 0 ? 1 : (m === 7 ? 4 : ((m & (m - 1)) === 0 ? 2 : 3));
    }
  } else {
    for (let t = 0, f = 0; t < indices.length; t += 3, f++) {
      const a = indices[t], b = indices[t + 1], c = indices[t + 2];
      const sAB = (a < b ? splitEdges.get(a, b) : splitEdges.get(b, a)) !== -1 ? 1 : 0;
      const sBC = (b < c ? splitEdges.get(b, c) : splitEdges.get(c, b)) !== -1 ? 2 : 0;
      const sCA = (c < a ? splitEdges.get(c, a) : splitEdges.get(a, c)) !== -1 ? 4 : 0;
      const m = sAB | sBC | sCA;
      splitMask[f] = m;
      predictedTris += m === 0 ? 1 : (m === 7 ? 4 : ((m & (m - 1)) === 0 ? 2 : 3));
    }
  }
  if (predictedTris > safetyCap) {
    // Coarser-than-requested mesh, but watertight.  Caller flags via `capped`.
    return { newIndices: indices, newFaceExcluded: faceExcluded, newFaceParentId: faceParentId, changed: false, capped: true };
  }

  // ── Step 2: rebuild index list ───────────────────────────────────────────
  // Pre-reserve vertex store and posCanonMap once for all midpoints this pass
  // will create (eliminates repeated mid-pass reallocations and rehashes).
  const newMidEst = splitEdges.size;
  verts.reserve(verts.count + newMidEst);
  if (posCanonMap) posCanonMap.reserve(posCanonMap.size + newMidEst);

  // predictedTris is exact, so the output buffers are allocated once at their
  // final size (no push-array growth churn).
  const nextIndices = new Uint32Array(predictedTris * 3);
  const nextFaceExcluded = faceExcluded ? new Uint8Array(predictedTris) : null;
  const nextFaceParentId = faceParentId ? new Int32Array(predictedTris) : null;
  let wi = 0; // index write cursor (vertex slots)
  let fi = 0; // face write cursor

  for (let t = 0, fIdx = 0; t < indices.length; t += 3, fIdx++) {
    const a = indices[t], b = indices[t + 1], c = indices[t + 2];
    const excl = faceExcluded ? faceExcluded[fIdx] : 0;
    const pid  = faceParentId ? faceParentId[fIdx] : 0;
    const mask = splitMask[fIdx];

    if (mask === 0) {
      // ── 0-split: keep triangle ─────────────────────────────────────────
      nextIndices[wi++] = a; nextIndices[wi++] = b; nextIndices[wi++] = c;
      if (nextFaceExcluded) nextFaceExcluded[fi] = excl;
      if (nextFaceParentId) nextFaceParentId[fi] = pid;
      fi++;

    } else if (mask === 7) {
      // ── 3-split: 1→4 regular midpoint subdivision ──────────────────────
      const mAB = getMidpoint(verts, midCache, a, b, posCanonMap);
      const mBC = getMidpoint(verts, midCache, b, c, posCanonMap);
      const mCA = getMidpoint(verts, midCache, c, a, posCanonMap);
      nextIndices[wi++] = a;   nextIndices[wi++] = mAB; nextIndices[wi++] = mCA;
      nextIndices[wi++] = mAB; nextIndices[wi++] = b;   nextIndices[wi++] = mBC;
      nextIndices[wi++] = mCA; nextIndices[wi++] = mBC; nextIndices[wi++] = c;
      nextIndices[wi++] = mAB; nextIndices[wi++] = mBC; nextIndices[wi++] = mCA;
      for (let k = 0; k < 4; k++) {
        if (nextFaceExcluded) nextFaceExcluded[fi] = excl;
        if (nextFaceParentId) nextFaceParentId[fi] = pid;
        fi++;
      }

    } else if ((mask & (mask - 1)) === 0) {
      // ── 1-split: bisect the one marked edge → 2 sub-triangles ──────────
      if (mask === 1) {                  // sAB
        const m = getMidpoint(verts, midCache, a, b, posCanonMap);
        nextIndices[wi++] = a; nextIndices[wi++] = m; nextIndices[wi++] = c;
        nextIndices[wi++] = m; nextIndices[wi++] = b; nextIndices[wi++] = c;
      } else if (mask === 2) {           // sBC
        const m = getMidpoint(verts, midCache, b, c, posCanonMap);
        nextIndices[wi++] = a; nextIndices[wi++] = b; nextIndices[wi++] = m;
        nextIndices[wi++] = a; nextIndices[wi++] = m; nextIndices[wi++] = c;
      } else {                           // mask === 4: sCA
        const m = getMidpoint(verts, midCache, c, a, posCanonMap);
        nextIndices[wi++] = a; nextIndices[wi++] = b; nextIndices[wi++] = m;
        nextIndices[wi++] = m; nextIndices[wi++] = b; nextIndices[wi++] = c;
      }
      for (let k = 0; k < 2; k++) {
        if (nextFaceExcluded) nextFaceExcluded[fi] = excl;
        if (nextFaceParentId) nextFaceParentId[fi] = pid;
        fi++;
      }

    } else {
      // ── 2-split: 3 sub-triangles, fan from the untouched-edge vertex ───
      if (mask === 6) {                  // !sAB (sBC + sCA): fan from C
        const mBC = getMidpoint(verts, midCache, b, c, posCanonMap);
        const mCA = getMidpoint(verts, midCache, c, a, posCanonMap);
        nextIndices[wi++] = a;   nextIndices[wi++] = b;   nextIndices[wi++] = mBC;
        nextIndices[wi++] = a;   nextIndices[wi++] = mBC; nextIndices[wi++] = mCA;
        nextIndices[wi++] = c;   nextIndices[wi++] = mCA; nextIndices[wi++] = mBC;
      } else if (mask === 5) {           // !sBC (sAB + sCA): fan from A
        const mAB = getMidpoint(verts, midCache, a, b, posCanonMap);
        const mCA = getMidpoint(verts, midCache, c, a, posCanonMap);
        nextIndices[wi++] = a;   nextIndices[wi++] = mAB; nextIndices[wi++] = mCA;
        nextIndices[wi++] = mAB; nextIndices[wi++] = b;   nextIndices[wi++] = c;
        nextIndices[wi++] = mAB; nextIndices[wi++] = c;   nextIndices[wi++] = mCA;
      } else {                           // mask === 3: !sCA (sAB + sBC): fan from B
        const mAB = getMidpoint(verts, midCache, a, b, posCanonMap);
        const mBC = getMidpoint(verts, midCache, b, c, posCanonMap);
        nextIndices[wi++] = b;   nextIndices[wi++] = mBC; nextIndices[wi++] = mAB;
        nextIndices[wi++] = a;   nextIndices[wi++] = mAB; nextIndices[wi++] = mBC;
        nextIndices[wi++] = a;   nextIndices[wi++] = mBC; nextIndices[wi++] = c;
      }
      for (let k = 0; k < 3; k++) {
        if (nextFaceExcluded) nextFaceExcluded[fi] = excl;
        if (nextFaceParentId) nextFaceParentId[fi] = pid;
        fi++;
      }
    }
  }

  return { newIndices: nextIndices, newFaceExcluded: nextFaceExcluded, newFaceParentId: nextFaceParentId, changed: true };
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function edgeLenSq(pos, a, b) {
  const dx = pos[a*3]   - pos[b*3];
  const dy = pos[a*3+1] - pos[b*3+1];
  const dz = pos[a*3+2] - pos[b*3+2];
  return dx*dx + dy*dy + dz*dz;
}

function getMidpoint(verts, cache, a, b, posCanonMap) {
  const lo = a < b ? a : b, hi = a < b ? b : a;
  const cached = cache.get(lo, hi);
  if (cached !== -1) return cached;

  const pos = verts.pos, nrm = verts.nrm;

  // Midpoint position
  const mx = (pos[a*3]   + pos[b*3])   / 2;
  const my = (pos[a*3+1] + pos[b*3+1]) / 2;
  const mz = (pos[a*3+2] + pos[b*3+2]) / 2;

  // Midpoint normal (average + normalise)
  const nx = nrm[a*3]   + nrm[b*3];
  const ny = nrm[a*3+1] + nrm[b*3+1];
  const nz = nrm[a*3+2] + nrm[b*3+2];
  const nl = Math.sqrt(nx*nx + ny*ny + nz*nz) || 1;

  const idx = verts.count;
  if (idx === verts.cap) verts.grow();
  verts.pos[idx*3] = mx; verts.pos[idx*3+1] = my; verts.pos[idx*3+2] = mz;
  verts.nrm[idx*3] = nx / nl; verts.nrm[idx*3+1] = ny / nl; verts.nrm[idx*3+2] = nz / nl;
  if (verts.wgt) verts.wgt[idx] = (verts.wgt[a] + verts.wgt[b]) / 2;

  // Maintain canonical position ids when in accurate (export) mode.
  if (verts.canon) {
    verts.canon[idx] = posCanonMap.getOrSet(mx, my, mz, idx);
  }
  verts.count = idx + 1;

  cache.getOrSet(lo, hi, idx);
  return idx;
}

// ── Fast non-indexed → indexed (preview path) ──────────────────────────────
// Simple position-only merge — no cluster detection, no sharp-edge splitting.
// Much faster than toIndexed() on high-poly meshes like the 3DBenchy.

function toIndexedFast(geometry, nonIndexedWeights = null) {
  const posAttr = geometry.attributes.position;
  const nrmAttr = geometry.attributes.normal;
  const n = posAttr.count;
  const posArr = !posAttr.isInterleavedBufferAttribute ? posAttr.array : null;
  const nrmArr = nrmAttr && !nrmAttr.isInterleavedBufferAttribute ? nrmAttr.array : null;
  const vertMap = new QuantizedPointMap(QUANTISE, Math.min(Math.max(64, Math.ceil(n / 4)), 1 << 22));
  const indices = new Uint32Array(n);
  // nrm accumulates raw normal sums during the merge and is normalised in
  // place afterwards (the pre-normalisation values are never read).
  const verts = makeVertStore(Math.max(16, Math.min(1 << 16, Math.ceil(n / 4))), !!nonIndexedWeights, false);

  for (let i = 0; i < n; i++) {
    const px = posArr ? posArr[i * 3]     : posAttr.getX(i);
    const py = posArr ? posArr[i * 3 + 1] : posAttr.getY(i);
    const pz = posArr ? posArr[i * 3 + 2] : posAttr.getZ(i);
    const nx_ = nrmArr ? nrmArr[i * 3]     : (nrmAttr ? nrmAttr.getX(i) : 0);
    const ny_ = nrmArr ? nrmArr[i * 3 + 1] : (nrmAttr ? nrmAttr.getY(i) : 0);
    const nz_ = nrmArr ? nrmArr[i * 3 + 2] : (nrmAttr ? nrmAttr.getZ(i) : 1);

    const idx = vertMap.getOrSet(px, py, pz, verts.count);
    if (vertMap.inserted) {
      if (verts.count === verts.cap) verts.grow();
      verts.pos[idx*3] = px; verts.pos[idx*3+1] = py; verts.pos[idx*3+2] = pz;
      verts.nrm[idx*3] = nx_; verts.nrm[idx*3+1] = ny_; verts.nrm[idx*3+2] = nz_;
      if (verts.wgt) verts.wgt[idx] = nonIndexedWeights[i];
      verts.count++;
    } else {
      verts.nrm[idx * 3]     += nx_;
      verts.nrm[idx * 3 + 1] += ny_;
      verts.nrm[idx * 3 + 2] += nz_;
      if (verts.wgt && nonIndexedWeights[i] > verts.wgt[idx]) {
        verts.wgt[idx] = nonIndexedWeights[i];
      }
    }
    indices[i] = idx;
  }

  normalizeStoreNormals(verts);
  return { verts, indices };
}

// Normalise accumulated normal sums in place (shared by both indexers).
function normalizeStoreNormals(verts) {
  const nrm = verts.nrm;
  for (let i = 0; i < verts.count; i++) {
    const nx = nrm[i * 3];
    const ny = nrm[i * 3 + 1];
    const nz = nrm[i * 3 + 2];
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nrm[i * 3]     = nx / len;
    nrm[i * 3 + 1] = ny / len;
    nrm[i * 3 + 2] = nz / len;
  }
}

// ── Non-indexed → indexed conversion (export path) ──────────────────────────

// nonIndexedWeights: optional Float32Array(vertexCount) where vertex i has
// weight = 1.0 if its triangle (floor(i/3)) is user-excluded, else 0.
// When multiple original vertices map to the same indexed vertex, the MAX
// weight wins (conservative: any excluded face marks the shared vertex).
function toIndexed(geometry, nonIndexedWeights = null) {
  const posAttr = geometry.attributes.position;
  const n = posAttr.count;
  const posArr = !posAttr.isInterleavedBufferAttribute ? posAttr.array : null;

  // ── Merge vertices, splitting at sharp dihedral edges ───────────────────
  // Compute each face's raw and unit normal once per triangle (no intermediate
  // faceNrmUnit/faceNrmRaw buffers). Cluster 0 at every canonical position
  // lives in flat typed arrays indexed by canonId (since the first vertex at
  // a position always has idx === canonId), so ~98% of vertices avoid Map and
  // object allocations completely; only sharp-edge splits allocate entries in
  // the sparse `extraClusters` Map.
  const SHARP_COS = Math.cos(30 * Math.PI / 180);

  const indices = new Uint32Array(n);
  const initCap = Math.max(16, Math.min(1 << 16, Math.ceil(n / 4)));
  const verts = makeVertStore(initCap, !!nonIndexedWeights, true);
  // Running unit normal of cluster 0 at canonId (indexed by vertex id, grows with verts).
  let cFnX = new Float32Array(initCap);
  let cFnY = new Float32Array(initCap);
  let cFnZ = new Float32Array(initCap);
  const growVerts = () => {
    verts.grow();
    const nx = new Float32Array(verts.cap); nx.set(cFnX); cFnX = nx;
    const ny = new Float32Array(verts.cap); ny.set(cFnY); cFnY = ny;
    const nz = new Float32Array(verts.cap); nz.set(cFnZ); cFnZ = nz;
  };
  // position → first vertex idx at that position (canonical ID)
  const posCanonMap = new QuantizedPointMap(QUANTISE, Math.min(Math.max(64, Math.ceil(n / 4)), 1 << 22));
  // canonical ID → [{idx, x, y, z}] additional smooth-group clusters (sharp edges only)
  const extraClusters = new Map();

  for (let t = 0; t < n; t += 3) {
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
    const fnRx = e1y * e2z - e1z * e2y;
    const fnRy = e1z * e2x - e1x * e2z;
    const fnRz = e1x * e2y - e1y * e2x;
    const len = Math.sqrt(fnRx * fnRx + fnRy * fnRy + fnRz * fnRz) || 1;
    const fnUx = fnRx / len, fnUy = fnRy / len, fnUz = fnRz / len;

    for (let v = 0; v < 3; v++) {
      const i = t + v;
      const px = v === 0 ? ax : (v === 1 ? bx : cx);
      const py = v === 0 ? ay : (v === 1 ? by : cy);
      const pz = v === 0 ? az : (v === 1 ? bz : cz);

      // The first vertex at a new position becomes its canonical ID.
      const canonId = posCanonMap.getOrSet(px, py, pz, verts.count);
      if (posCanonMap.inserted) {
        const idx = verts.count;   // === canonId
        if (idx === verts.cap) growVerts();
        verts.pos[idx*3] = px;   verts.pos[idx*3+1] = py;   verts.pos[idx*3+2] = pz;
        verts.nrm[idx*3] = fnRx; verts.nrm[idx*3+1] = fnRy; verts.nrm[idx*3+2] = fnRz;
        if (verts.wgt) verts.wgt[idx] = nonIndexedWeights[i];
        verts.canon[idx] = canonId;
        cFnX[idx] = fnUx; cFnY[idx] = fnUy; cFnZ[idx] = fnUz;
        verts.count++;
        indices[i] = idx;
      } else {
        // Fast path: test cluster 0 directly from flat arrays.
        const dot0 = cFnX[canonId]*fnUx + cFnY[canonId]*fnUy + cFnZ[canonId]*fnUz;
        if (dot0 >= SHARP_COS) {
          verts.nrm[canonId*3]   += fnRx;
          verts.nrm[canonId*3+1] += fnRy;
          verts.nrm[canonId*3+2] += fnRz;
          if (verts.wgt && nonIndexedWeights[i] > verts.wgt[canonId]) {
            verts.wgt[canonId] = nonIndexedWeights[i];
          }
          const sx = cFnX[canonId] + fnUx, sy = cFnY[canonId] + fnUy, sz = cFnZ[canonId] + fnUz;
          const rl = Math.sqrt(sx*sx + sy*sy + sz*sz) || 1;
          cFnX[canonId] = sx / rl; cFnY[canonId] = sy / rl; cFnZ[canonId] = sz / rl;
          indices[i] = canonId;
          continue;
        }
        // Sharp-edge fallback: check any extra clusters at this canonical position.
        let extras = extraClusters.get(canonId);
        let matched = false;
        if (extras) {
          for (let ei = 0; ei < extras.length; ei++) {
            const cl = extras[ei];
            if (cl.x*fnUx + cl.y*fnUy + cl.z*fnUz >= SHARP_COS) {
              const idx = cl.idx;
              verts.nrm[idx*3]   += fnRx;
              verts.nrm[idx*3+1] += fnRy;
              verts.nrm[idx*3+2] += fnRz;
              if (verts.wgt && nonIndexedWeights[i] > verts.wgt[idx]) {
                verts.wgt[idx] = nonIndexedWeights[i];
              }
              const sx = cl.x + fnUx, sy = cl.y + fnUy, sz = cl.z + fnUz;
              const rl = Math.sqrt(sx*sx + sy*sy + sz*sz) || 1;
              cl.x = sx / rl; cl.y = sy / rl; cl.z = sz / rl;
              indices[i] = idx;
              matched = true;
              break;
            }
          }
        }
        if (!matched) {
          const idx = verts.count;
          if (idx === verts.cap) growVerts();
          verts.pos[idx*3] = px;   verts.pos[idx*3+1] = py;   verts.pos[idx*3+2] = pz;
          verts.nrm[idx*3] = fnRx; verts.nrm[idx*3+1] = fnRy; verts.nrm[idx*3+2] = fnRz;
          if (verts.wgt) verts.wgt[idx] = nonIndexedWeights[i];
          verts.canon[idx] = canonId;
          verts.count++;
          const cl = { idx, x: fnUx, y: fnUy, z: fnUz };
          if (extras) extras.push(cl);
          else extraClusters.set(canonId, [cl]);
          indices[i] = idx;
        }
      }
    }
  }

  normalizeStoreNormals(verts);
  return { verts, indices, posCanonMap };
}

// ── Indexed → non-indexed ────────────────────────────────────────────────────

function toNonIndexed(verts, indices, faceExcluded = null) {
  const positions = verts.pos, normals = verts.nrm, weights = verts.wgt;
  const triCount  = indices.length / 3;
  const posArray  = new Float32Array(triCount * 9);
  const nrmArray  = new Float32Array(triCount * 9);
  const wgtArray  = (faceExcluded || weights) ? new Float32Array(triCount * 3) : null;

  for (let t = 0; t < triCount; t++) {
    const t3 = t * 3;
    const t9 = t * 9;
    const i0 = indices[t3] * 3, i1 = indices[t3 + 1] * 3, i2 = indices[t3 + 2] * 3;
    posArray[t9]     = positions[i0];     posArray[t9 + 1] = positions[i0 + 1]; posArray[t9 + 2] = positions[i0 + 2];
    posArray[t9 + 3] = positions[i1];     posArray[t9 + 4] = positions[i1 + 1]; posArray[t9 + 5] = positions[i1 + 2];
    posArray[t9 + 6] = positions[i2];     posArray[t9 + 7] = positions[i2 + 1]; posArray[t9 + 8] = positions[i2 + 2];

    nrmArray[t9]     = normals[i0];       nrmArray[t9 + 1] = normals[i0 + 1];   nrmArray[t9 + 2] = normals[i0 + 2];
    nrmArray[t9 + 3] = normals[i1];       nrmArray[t9 + 4] = normals[i1 + 1];   nrmArray[t9 + 5] = normals[i1 + 2];
    nrmArray[t9 + 6] = normals[i2];       nrmArray[t9 + 7] = normals[i2 + 1];   nrmArray[t9 + 8] = normals[i2 + 2];

    if (wgtArray) {
      if (faceExcluded) {
        const fw = faceExcluded[t] ? 1.0 : 0.0;
        wgtArray[t3] = wgtArray[t3 + 1] = wgtArray[t3 + 2] = fw;
      } else {
        wgtArray[t3]     = weights[indices[t3]];
        wgtArray[t3 + 1] = weights[indices[t3 + 1]];
        wgtArray[t3 + 2] = weights[indices[t3 + 2]];
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
  geo.setAttribute('normal',   new THREE.BufferAttribute(nrmArray, 3));
  if (wgtArray) geo.setAttribute('excludeWeight', new THREE.BufferAttribute(wgtArray, 1));
  return geo;
}
