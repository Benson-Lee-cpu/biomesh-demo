/*
 * Copyright (c) 2026 CNCKitchen (Stefan Hermann) and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/**
 * QEM (Quadric Error Metric) mesh decimation.
 *
 * Algorithm: Garland & Heckbert 1997, with the three safety guards from
 * PrusaSlicer's QuadricEdgeCollapse.cpp that eliminate holes, spikes and
 * non-manifold edges:
 *
 *   Guard 1 – Boundary edge protection
 *     Never collapse an edge shared by < 2 active faces.
 *     The primary cause of holes in open STL meshes.
 *
 *   Guard 2 – Link-condition (non-manifold / pinch prevention)
 *     Common neighbours of v1/v2 must equal exactly the apex vertices of
 *     their shared triangles.  Extra common neighbours mean collapsing would
 *     fuse disconnected surface regions → non-manifold edge.
 *
 *   Guard 3 – Normal-flip rejection
 *     Recompute every affected face normal after the hypothetical collapse.
 *     dot(original, new) < 0.2 (~78°) → reject.  Eliminates spikes / pits.
 *
 * Crease preservation (Garland & Heckbert §3.2):
 *   Edges where adjacent face normals diverge by more than CREASE_COS receive
 *   high-weight penalty planes added to both endpoint quadrics.  This raises
 *   the QEM cost of any collapse that would move a vertex off a sharp feature,
 *   ensuring smooth regions are decimated first while creases are kept intact.
 *
 * Performance notes:
 *   - Struct-of-arrays typed-array heap avoids per-entry object allocation.
 *   - Numeric edge keys (v_lo * MAX_V + v_hi) replace template strings.
 *   - Vertex deduplication uses a numeric spatial-grid Map instead of strings.
 *   - Link-violation check uses a module-level Set with packed keys for O(1)
 *     duplicate-face lookup.
 *   - Progress callback fires at most every 512 collapses.
 *
 * @param {THREE.BufferGeometry} geometry        non-indexed input
 * @param {number}               targetTriangles desired output face count
 * @param {function}             [onProgress]    callback(0–1)
 * @param {boolean}              [harvestFlat]   continue past the target to
 *   collapse the remaining near-zero-cost (flat) edges (default true)
 * @param {number}               [harvestTol]    absolute per-collapse surface-
 *   deviation tolerance in mm for harvesting; harvestCeil = harvestTol²
 * @param {Uint8Array|null}      [lockedFaces]   per-face lock flags in the input's
 *   face order (preserve-untextured beta); locked faces and every vertex they
 *   touch are left completely untouched. If locked faces alone reach the
 *   triangle target the run degrades to harvest-only and the returned
 *   geometry carries userData.lockedOverBudget = true.
 * @returns {THREE.BufferGeometry}
 */

import { THREE } from './threeCompat.js';
import { QuantizedPointMap, IntPairMap } from './meshIndex.js';

// Vertex-weld quantisation for buildIndexed. 1e6 → 1 nm cells, finer than the
// float32 resolution of the incoming positions, so it behaves as exact-float
// welding: bit-identical shared vertices (the pipeline moves watertight copies
// by the same vector, so they stay identical) merge, while genuinely distinct
// fine-feature vertices stay separate.
//
// The earlier 1e4 (0.1 µm) was far too coarse: on a real subdivided+displaced
// mesh (dots texture, 0.35 mm edges) it fused ~10k distinct vertices, leaving the
// pre-decimation mesh with 10,548 non-manifold edges; decimating that produced
// hundreds of open edges and thousands of non-manifold edges. At 1e6 the same
// mesh is fully manifold pre-decimation (0 non-manifold) and decimates to 0 open
// edges. (1e5 was an intermediate improvement but still fused ~100 vertices at
// fine resolution.) Measured, not estimated.
//
const QUANT_DEFAULT = 1e6;
const FLIP_DOT      = 0.2;  // cos ~78° — reject collapse if new normal deviates more
const FLIP_DOT_SQ   = FLIP_DOT * FLIP_DOT;
const CREASE_COS    = 0.5;  // cos 60° — edges sharper than this are treated as creases
const CREASE_WEIGHT = 1e4;  // quadric penalty weight for crease edges

// ── Flat-face harvesting (continue past the triangle target) ─────────────────
// When the collapse loop reaches targetTriangles it would normally stop, leaving
// behind flat faces that cost almost nothing to remove. With harvesting enabled
// we keep collapsing past the target while each collapse's QEM error stays below
// an ABSOLUTE tolerance (harvestCeil = harvestTol², a squared-distance bound),
// then stop. Because the heap is cost-ordered, harvesting ends the instant the
// cheapest remaining collapse exceeds the tolerance.
//
// Why absolute and not relative to the crossing cost: an earlier version scaled
// the band as c_stop × factor. But when the limit is reached while a large flat
// surplus still remains — the case with the MOST flat faces to shed — the
// crossing cost c_stop ≈ 0 (measured ~3e-11), so c_stop × factor also collapses
// to ≈0 and harvests almost nothing. An absolute error bound is regime-
// independent: it converges to the same flat-removed mesh no matter where the
// triangle target happened to land.
//
// harvestTol is an upper bound (mm) on the per-collapse surface deviation; the
// real deviation is smaller, since the cost sums squared distances over all
// incident faces. 0.005 mm ≈ a few microns — far below FDM resolution.
const DEFAULT_HARVEST_TOL = 0.005;  // mm; harvestCeil = tol²

// Time-based yield: only yield every ~100ms of wall time instead of every N iterations.
// In foreground tabs setTimeout(0) costs ~4ms; in background tabs it's throttled to ~1s.
// By yielding based on elapsed time we get ~10 yields per second in foreground (smooth progress)
// and minimal extra delay in background (~10 yields × 1s = ~10s overhead instead of ~200s).
let _lastYieldTime = 0;
function _shouldYield() {
  const now = performance.now();
  if (now - _lastYieldTime < 100) return false;
  _lastYieldTime = now;
  return true;
}
function _yieldFrame() {
  return new Promise(r => setTimeout(r, 0));
}

// ── Public API ───────────────────────────────────────────────────────────────

export async function decimate(geometry, targetTriangles, onProgress, harvestFlat = true, harvestTol = DEFAULT_HARVEST_TOL, lockedFaces = null, releaseInput = false) {
  const { positions, faces, vertCount, faceCount } = buildIndexed(geometry);

  // buildIndexed is the ONLY reader of `geometry`; everything below works off
  // the indexed copy and buildOutput allocates fresh arrays. When the caller
  // has no further use for the input (it disposes it the moment we return),
  // dropping the attributes here releases the non-indexed position+normal
  // buffers — 72 B per input triangle — for the whole collapse loop, which is
  // by far the longest-lived phase of the pipeline. dispose() alone cannot do
  // this: it frees GPU resources, not the JS typed arrays.
  if (releaseInput) {
    geometry.deleteAttribute('position');
    geometry.deleteAttribute('normal');
  }

  // Already at/under the target: nothing to decimate. But if harvesting is on we
  // still run — there may be flat faces collapsible for free even below the limit.
  if (faceCount <= targetTriangles && !harvestFlat) return buildOutput(positions, faces, faceCount);

  // Preserve-untextured (beta): a vertex touching any locked (untextured) face
  // may neither move nor be removed, so edges with a locked endpoint are never
  // pushed onto the heap. This also pins the textured/untextured boundary ring,
  // so no T-junctions can open against the locked region. lockedFaces uses the
  // same face order as the non-indexed input geometry.
  let lockedVert = null;
  let lockedFaceCount = 0;
  if (lockedFaces) {
    lockedVert = new Uint8Array(vertCount);
    for (let f = 0; f < faceCount; f++) {
      if (!lockedFaces[f]) continue;
      lockedFaceCount++;
      lockedVert[faces[f * 3]]     = 1;
      lockedVert[faces[f * 3 + 1]] = 1;
      lockedVert[faces[f * 3 + 2]] = 1;
    }
  }
  // When the locked faces alone meet or exceed the triangle target, the target
  // is unreachable without touching untextured geometry. Chasing it anyway
  // would grind the textured region down to its guard limit, so instead drop
  // straight to error-bounded harvesting (or bail entirely when harvesting is
  // off) and flag the overrun so the caller can warn the user.
  const lockedOverBudget = lockedVert !== null && faceCount > targetTriangles
    && lockedFaceCount >= targetTriangles;
  if (lockedOverBudget && !harvestFlat) {
    if (onProgress) onProgress(1);
    const out = buildOutput(positions, faces, faceCount);
    out.userData.lockedOverBudget = true;
    return out;
  }

  // Per-vertex error quadrics (10 doubles = upper triangle of symmetric 4×4).
  // initQuadrics populates unit face normals into flat Float32Arrays reused by
  // addCreaseQuadrics (avoids recomputing every triangle's normal 3× per edge).
  const quadrics = new Float64Array(vertCount * 10);
  const fNrmX = new Float32Array(faceCount);
  const fNrmY = new Float32Array(faceCount);
  const fNrmZ = new Float32Array(faceCount);
  initQuadrics(quadrics, positions, faces, faceCount, fNrmX, fNrmY, fNrmZ);
  const initEdges = addCreaseQuadrics(quadrics, positions, faces, faceCount, fNrmX, fNrmY, fNrmZ);

  // Doubly-linked vertex-face incidence (typed arrays — faster than Set<number>)
  const { vfHead, slotVert, slotNext, slotPrev, slotLive } =
    buildLinkedAdj(faces, faceCount, vertCount);

  const active  = new Uint8Array(vertCount).fill(1);
  // Per-vertex version counter: incremented whenever a vertex's quadric or
  // position changes.  Heap entries carry the versions at push time; any
  // entry whose versions no longer match is stale and is skipped.
  const version = new Uint32Array(vertCount);
  // Epoch stamp for neighbour deduplication — O(1) "clear" via epoch++
  const nbStamp = new Uint32Array(vertCount);
  let   epoch   = 1;
  // Separate epoch-stamp array for the link-condition check (Guard 2).
  const lkStamp = new Uint32Array(vertCount);
  let   lkEpoch = 1;
  let   activeFaces = faceCount;

  // Seed min-heap directly from the unique-edge list already built by
  // addCreaseQuadrics — eliminates a second 1.5 F IntPairMap and ~3 F hash
  // lookups. Seeding order over faces/edges is identical (first-occurrence).
  const heap = new SoAHeap(Math.min(Math.ceil(faceCount * 1.6) + 16, 1 << 26));
  const { edgeVa, edgeVb, edgeCount } = initEdges;
  if (lockedVert) {
    for (let ei = 0; ei < edgeCount; ei++) {
      const va = edgeVa[ei], vb = edgeVb[ei];
      if (lockedVert[va] || lockedVert[vb]) continue;
      pushEdgeRaw(heap, quadrics, positions, version, va, vb);
    }
  } else {
    for (let ei = 0; ei < edgeCount; ei++) {
      pushEdgeRaw(heap, quadrics, positions, version, edgeVa[ei], edgeVb[ei]);
    }
  }
  // Release temporary unique-edge arrays before heapify / collapse loop.
  initEdges.edgeVa = null;
  initEdges.edgeVb = null;
  heap.buildHeap();

  const initFaces  = activeFaces;
  // Progress denominator: triangles to remove to reach the target. When already
  // at/under the target (harvest-only run), there is no meaningful endpoint, so
  // fall back to initFaces to keep the reported fraction sane (monotonic, ≤1).
  const toRemove   = Math.max(1, initFaces - targetTriangles);
  let   lastProg   = 0;
  let   iterations = 0;
  let   compactFloor = 0;

  // Flat-face harvesting: once the target is reached, keep collapsing while each
  // collapse's QEM error stays below the absolute tolerance (harvestTol²).
  const harvestCeil   = harvestTol * harvestTol;
  let   reachedTarget = lockedOverBudget; // over-budget lock → harvest-only from the start

  while (heap.size() > 0) {
    // Termination / harvest gate. On reaching the target we either stop (feature
    // off) or enter harvest mode and keep collapsing below the error tolerance.
    if (activeFaces <= targetTriangles) {
      if (!harvestFlat) break;
      reachedTarget = true;
    }

    // Pop cheapest LIVE entry within the cost ceiling (skips stale entries
    // directly inside the heap without bouncing through pop* fields).
    if (!heap.popValid(active, version, reachedTarget ? harvestCeil : Infinity)) break;

    // Gate performance.now() check to every 256 live pops so we don't invoke
    // the native clock syscall excessively during decimation.
    if ((++iterations & 255) === 0 && _shouldYield()) {
      await _yieldFrame();
      if (onProgress) {
        const p = Math.min(1, (initFaces - activeFaces) / toRemove);
        if (p - lastProg > 0.005) { onProgress(p); lastProg = p; }
      }
    }

    const v1 = heap.popV1, v2 = heap.popV2;

    // ── Guards 0+1+2 combined (stale, boundary, non-manifold, link-condition) ─
    lkEpoch += 2;  // +2 so ep and ep+1 never collide with the next call
    if (hasTopologyViolation(faces, vfHead, slotNext, v1, v2, lkStamp, lkEpoch)) continue;

    // Recompute exact Float64 optimal placement only for edges that pass
    // staleness and topology guards (avoids storing 24 B/entry in SoAHeap).
    computePlacement(quadrics, positions, v1, v2);
    const px = _s[0], py = _s[1], pz = _s[2];

    // ── Guard 3: Normal-flip rejection ───────────────────────────────────────
    if (checkFlipped(positions, vfHead, slotNext, faces, v1, v2, px, py, pz)) continue; // Guard 3a
    if (checkFlipped(positions, vfHead, slotNext, faces, v2, v1, px, py, pz)) continue; // Guard 3b

    // ── Collapse: keep v1 at new position, remove v2 ─────────────────────────
    positions[v1 * 3]     = px;
    positions[v1 * 3 + 1] = py;
    positions[v1 * 3 + 2] = pz;
    mergeQuadric(quadrics, v1, v2);
    version[v1]++;  // v1's quadric and position changed — invalidate old heap entries

    // Walk v2's face list; read sNext BEFORE modifying the list.
    let s = vfHead[v2];
    while (s >= 0) {
      const f3    = ((s / 3) | 0) * 3;
      const sNext = slotNext[s]; // must be read before any list modification
      if (faces[f3] >= 0) {
        // Exact invariant: slot s owns corner s, so faces[s] === v2.
        faces[s] = v1;
        const fa = faces[f3], fb = faces[f3 + 1], fc = faces[f3 + 2];
        if (fa === fb || fb === fc || fa === fc) {
          // Degenerate: unlink all 3 slots from their current vertex lists
          for (let k = 0; k < 3; k++) {
            const sk = f3 + k;
            if (slotLive[sk]) { _unlinkSlot(sk, vfHead, slotNext, slotPrev, slotVert); slotLive[sk] = 0; }
          }
          faces[f3] = faces[f3 + 1] = faces[f3 + 2] = -1;
          activeFaces--;
        } else {
          // Surviving: move the v2-slot (s) into v1's list; other 2 slots stay put
          _moveSlot(s, v1, vfHead, slotNext, slotPrev, slotVert);
        }
      }
      s = sNext;
    }
    // After the loop vfHead[v2] === -1 (all slots moved or freed)
    active[v2] = 0;

    // Re-push edges for v1's updated neighbourhood (stamp dedup — no new Set).
    // Every slot in vfHead[v1] belongs to a live face and holds v1 at index sv.
    epoch++;
    for (let sv = vfHead[v1]; sv >= 0; sv = slotNext[sv]) {
      const f3 = ((sv / 3) | 0) * 3;
      const k = sv - f3;
      let o1, o2;
      if (k === 0)      { o1 = faces[f3 + 1]; o2 = faces[f3 + 2]; }
      else if (k === 1) { o1 = faces[f3 + 2]; o2 = faces[f3]; }
      else              { o1 = faces[f3];     o2 = faces[f3 + 1]; }
      if (nbStamp[o1] !== epoch) {
        nbStamp[o1] = epoch;
        if (active[o1] && !(lockedVert && lockedVert[o1])) pushEdge(heap, quadrics, positions, version, v1, o1);
      }
      if (nbStamp[o2] !== epoch) {
        nbStamp[o2] = epoch;
        if (active[o2] && !(lockedVert && lockedVert[o2])) pushEdge(heap, quadrics, positions, version, v1, o2);
      }
    }

    // Periodically strip stale entries if lazy deletion bloats the heap relative
    // to the remaining active face count (amortised O(1) via compactFloor).
    const hSize = heap.size();
    if (hSize > compactFloor && hSize > Math.max(65536, activeFaces * 3)) {
      heap.compact(active, version);
      compactFloor = Math.ceil(heap.size() * 1.6) + 4096;
    }
  }

  if (onProgress) onProgress(1);
  const out = buildOutput(positions, faces, faceCount);
  if (lockedOverBudget) out.userData.lockedOverBudget = true;
  return out;
}

// ── Linked-list vertex-face incidence ────────────────────────────────────────
// Replaces the old Array<Set<number>> adjacency.  For each face f and vertex
// position k, slot s = f*3+k tracks face f in vertex v = faces[f*3+k]'s list.
//
//   vfHead[v]       → first slot for vertex v  (-1 = empty)
//   slotVert[s]     → vertex that currently owns slot s
//   slotNext[s]     → next slot in vertex's list  (-1 = end)
//   slotPrev[s]     → prev slot in vertex's list  (-1 = head)
//   slotLive[s]     → 1 while slot s is linked into some vertex's list
//
// Two Int32Arrays that used to live here are gone, saving 8 B per face slot
// (24 B/triangle) on top of the reduced allocation churn:
//
//   slotFace[s]     – redundant: slots are assigned s = f*3+k and never
//                     renumbered, so the owning face is always (s/3)|0.
//   faceSlot[f*3+k] – only ever held `s` (== f*3+k) or -1, i.e. one bit of
//                     information; it is now the Uint8Array slotLive above.

function buildLinkedAdj(faces, faceCount, vertCount) {
  const S        = faceCount * 3;
  const vfHead   = new Int32Array(vertCount).fill(-1);
  const slotVert = new Int32Array(S);
  const slotNext = new Int32Array(S).fill(-1);
  const slotPrev = new Int32Array(S).fill(-1);
  const slotLive = new Uint8Array(S);
  for (let f = 0; f < faceCount; f++) {
    if (faces[f * 3] < 0) continue;
    for (let k = 0; k < 3; k++) {
      const v = faces[f * 3 + k];
      const s = f * 3 + k;
      slotVert[s] = v;
      const h = vfHead[v];
      slotNext[s] = h;
      slotPrev[s] = -1;
      if (h >= 0) slotPrev[h] = s;
      vfHead[v] = s;
      slotLive[s] = 1;
    }
  }
  return { vfHead, slotVert, slotNext, slotPrev, slotLive };
}

// Remove slot s from its current vertex's list (slotVert[s] identifies the vertex).
function _unlinkSlot(s, vfHead, slotNext, slotPrev, slotVert) {
  const v = slotVert[s], p = slotPrev[s], n = slotNext[s];
  if (p < 0) vfHead[v] = n; else slotNext[p] = n;
  if (n >= 0) slotPrev[n] = p;
}

// Move slot s from its current vertex's list to vertex nv's list.
function _moveSlot(s, nv, vfHead, slotNext, slotPrev, slotVert) {
  _unlinkSlot(s, vfHead, slotNext, slotPrev, slotVert);
  const h = vfHead[nv];
  slotNext[s] = h;
  slotPrev[s] = -1;
  if (h >= 0) slotPrev[h] = s;
  vfHead[nv] = s;
  slotVert[s] = nv;
}

// ── Guards 0+1+2 combined: stale, boundary, non-manifold & link-condition ───
// Walks vfHead[v1] once (instead of 3 times) and vfHead[v2] once.
// Returns true if collapsing (v1, v2) would violate any topology invariant:
//   - shared < 2: stale edge (0) or boundary edge (1, Guard 1)
//   - shared > 2: already non-manifold edge
//   - any common 1-ring neighbour of v1 and v2 other than the shared-face
//     apexes (Guard 2, Dey et al. link condition).
// lkStamp[w] === ep      → w is a 1-ring neighbour of v1 (non-apex)
// lkStamp[w] === ep + 1  → w is a legal shared-face apex (never demoted to ep)
function hasTopologyViolation(faces, vfHead, slotNext, v1, v2, lkStamp, ep) {
  const epApex = ep + 1;
  let shared = 0;
  for (let s = vfHead[v1]; s >= 0; s = slotNext[s]) {
    const f3 = ((s / 3) | 0) * 3;
    const k = s - f3;
    let o1, o2;
    if (k === 0)      { o1 = faces[f3 + 1]; o2 = faces[f3 + 2]; }
    else if (k === 1) { o1 = faces[f3 + 2]; o2 = faces[f3]; }
    else              { o1 = faces[f3];     o2 = faces[f3 + 1]; }
    if (o1 === v2) {
      if (++shared > 2) return true;
      lkStamp[o2] = epApex;
    } else if (o2 === v2) {
      if (++shared > 2) return true;
      lkStamp[o1] = epApex;
    } else {
      if (lkStamp[o1] !== epApex) lkStamp[o1] = ep;
      if (lkStamp[o2] !== epApex) lkStamp[o2] = ep;
    }
  }
  if (shared < 2) return true;
  // v1 is never stamped with `ep` above, so checking lkStamp === ep directly
  // skips v1 and any shared-face apex (stamped epApex) without extra branches.
  for (let s = vfHead[v2]; s >= 0; s = slotNext[s]) {
    const f3 = ((s / 3) | 0) * 3;
    const k = s - f3;
    let o1, o2;
    if (k === 0)      { o1 = faces[f3 + 1]; o2 = faces[f3 + 2]; }
    else if (k === 1) { o1 = faces[f3 + 2]; o2 = faces[f3]; }
    else              { o1 = faces[f3];     o2 = faces[f3 + 1]; }
    if (lkStamp[o1] === ep || lkStamp[o2] === ep) return true;
  }
  return false;
}

// ── Guard 3: Normal-flip rejection ──────────────────────────────────────────
// Fully inlined — no array allocations, no sqrt calls.
// Squared-dot comparison replaces the normalized dot product:
//   dot(on_norm, nn_norm) < FLIP_DOT
//   ⟺  rawDot < 0  OR  rawDot² < FLIP_DOT² · |on|² · |nn|²

function checkFlipped(positions, vfHead, slotNext, faces, vc, vo, npx, npy, npz) {
  const vcx = positions[vc * 3], vcy = positions[vc * 3 + 1], vcz = positions[vc * 3 + 2];
  for (let s = vfHead[vc]; s >= 0; s = slotNext[s]) {
    const f3 = ((s / 3) | 0) * 3;
    const k = s - f3;
    // Cyclic order (vc, v1, v2) directly from slot offset k (faces[s] === vc).
    let v1, v2;
    if (k === 0)      { v1 = faces[f3 + 1]; v2 = faces[f3 + 2]; }
    else if (k === 1) { v1 = faces[f3 + 2]; v2 = faces[f3]; }
    else              { v1 = faces[f3];     v2 = faces[f3 + 1]; }
    if (v1 === vo || v2 === vo) continue;
    const p1x = positions[v1 * 3], p1y = positions[v1 * 3 + 1], p1z = positions[v1 * 3 + 2];
    const ex = positions[v2 * 3] - p1x, ey = positions[v2 * 3 + 1] - p1y, ez = positions[v2 * 3 + 2] - p1z;
    const ox = p1x - vcx, oy = p1y - vcy, oz = p1z - vcz;
    const onx = oy * ez - oz * ey;
    const ony = oz * ex - ox * ez;
    const onz = ox * ey - oy * ex;
    const nx = p1x - npx, ny = p1y - npy, nz = p1z - npz;
    const nnx = ny * ez - nz * ey;
    const nny = nz * ex - nx * ez;
    const nnz = nx * ey - ny * ex;
    // Squared-dot flip test (avoids sqrt + division)
    const rawDot = onx * nnx + ony * nny + onz * nnz;
    if (rawDot < 0) return true;
    if (rawDot * rawDot < FLIP_DOT_SQ * (onx * onx + ony * ony + onz * onz) * (nnx * nnx + nny * nny + nnz * nnz)) return true;
  }
  return false;
}

// ── Quadric helpers ──────────────────────────────────────────────────────────
// Symmetric 4×4 quadric stored as 10 upper-triangle values per vertex.

// ── Crease-edge quadric preservation (Garland & Heckbert §3.2) ─────────────
// For each interior edge whose two adjacent faces form a dihedral angle sharper
// than CREASE_COS, inject two penalty planes into both endpoint vertices.
// Each penalty plane is perpendicular to one adjacent face and passes through
// the crease edge, constraining the vertex to stay on the crease line.
// The high CREASE_WEIGHT ensures these edges have far higher QEM cost than
// smooth-surface edges and are therefore collapsed last (or not at all).

function addCreaseQuadrics(quadrics, positions, faces, faceCount, fNrmX, fNrmY, fNrmZ) {
  // Edge table over typed arrays: IntPairMap (12 B/slot vs QuantizedPointMap's
  // 28 B/slot) assigns each unique (va,vb) edge a sequential index in
  // FIRST-OCCURRENCE order. Arrays start near Euler's 1.55×faceCount and grow
  // on demand if an open/non-manifold mesh exceeds the initial capacity.
  let edgeCap = Math.max(16, Math.ceil(faceCount * 1.55) + 16);
  const edgeIdx = new IntPairMap(Math.min(Math.ceil(faceCount * 1.5), 1 << 22));
  let edgeVa  = new Int32Array(edgeCap);
  let edgeVb  = new Int32Array(edgeCap);
  let edgeF0  = new Int32Array(edgeCap);
  let edgeF1  = new Int32Array(edgeCap);
  let edgeNum = new Uint8Array(edgeCap); // 1, 2, or 3 (= "more than 2, skip")
  let edgeCount = 0;
  for (let f = 0; f < faceCount; f++) {
    const f3 = f * 3;
    const f0 = faces[f3];
    if (f0 < 0) continue;
    const f1 = faces[f3 + 1], f2 = faces[f3 + 2];
    for (let e = 0; e < 3; e++) {
      const va = e === 0 ? f0 : e === 1 ? f1 : f2;
      const vb = e === 0 ? f1 : e === 1 ? f2 : f0;
      const lo = va < vb ? va : vb, hi = va < vb ? vb : va;
      const ei = edgeIdx.getOrSet(lo, hi, edgeCount);
      if (edgeIdx.inserted) {
        if (edgeCount >= edgeCap) {
          edgeCap = Math.ceil(edgeCap * 1.5) + 16;
          const growI32 = (old) => { const n = new Int32Array(edgeCap); n.set(old); return n; };
          edgeVa = growI32(edgeVa);
          edgeVb = growI32(edgeVb);
          edgeF0 = growI32(edgeF0);
          edgeF1 = growI32(edgeF1);
          const nn = new Uint8Array(edgeCap); nn.set(edgeNum); edgeNum = nn;
        }
        edgeVa[ei] = va; edgeVb[ei] = vb; edgeF0[ei] = f; edgeNum[ei] = 1;
        edgeCount++;
      } else if (edgeNum[ei] === 1) {
        edgeF1[ei] = f; edgeNum[ei] = 2;
      } else {
        // 3rd+ incidence: non-manifold edge — never feeds crease quadrics.
        edgeNum[ei] = 3;
      }
    }
  }

  const sqrtW = Math.sqrt(CREASE_WEIGHT);

  for (let ei = 0; ei < edgeCount; ei++) {
    if (edgeNum[ei] !== 2) continue; // boundary (1 face) or non-manifold (>2) — skip
    const f0 = edgeF0[ei];
    const f1 = edgeF1[ei];
    const n0x = fNrmX[f0], n0y = fNrmY[f0], n0z = fNrmZ[f0];
    const n1x = fNrmX[f1], n1y = fNrmY[f1], n1z = fNrmZ[f1];

    if (n0x*n1x + n0y*n1y + n0z*n1z >= CREASE_COS) continue; // smooth — skip

    const va = edgeVa[ei];
    const vb = edgeVb[ei];

    // Normalised edge direction
    const ex = positions[vb*3]   - positions[va*3];
    const ey = positions[vb*3+1] - positions[va*3+1];
    const ez = positions[vb*3+2] - positions[va*3+2];
    const elen = Math.sqrt(ex*ex + ey*ey + ez*ez) || 1;
    const edx = ex / elen, edy = ey / elen, edz = ez / elen;

    // Add one penalty plane per adjacent face-normal (n0 first, then n1 —
    // same order as the old destructured-pair loop).
    for (let pi = 0; pi < 2; pi++) {
      const nx = pi === 0 ? n0x : n1x, ny = pi === 0 ? n0y : n1y, nz = pi === 0 ? n0z : n1z;
      // Penalty plane normal = normalize(face_normal × edge_dir)
      // This plane contains the edge and is perpendicular to the face,
      // so it constrains the vertex to lie on the crease line.
      let px = ny*edz - nz*edy;
      let py = nz*edx - nx*edz;
      let pz = nx*edy - ny*edx;
      const plen = Math.sqrt(px*px + py*py + pz*pz);
      if (plen < 1e-10) continue; // edge parallel to face normal — degenerate
      px /= plen; py /= plen; pz /= plen;
      const d = -(px*positions[va*3] + py*positions[va*3+1] + pz*positions[va*3+2]);
      // Scale by sqrtW: addPlaneQ accumulates (a²,ab,…) so scaling inputs by √w yields w×(a²,ab,…)
      addPlaneQ(quadrics, va, px*sqrtW, py*sqrtW, pz*sqrtW, d*sqrtW);
      addPlaneQ(quadrics, vb, px*sqrtW, py*sqrtW, pz*sqrtW, d*sqrtW);
    }
  }
  return { edgeVa, edgeVb, edgeCount };
}

function initQuadrics(quadrics, positions, faces, faceCount, fNrmX, fNrmY, fNrmZ) {
  for (let f = 0; f < faceCount; f++) {
    const f3 = f * 3;
    const fa = faces[f3];
    if (fa < 0) continue;
    const fb = faces[f3 + 1], fc = faces[f3 + 2];
    const ax = positions[fa * 3], ay = positions[fa * 3 + 1], az = positions[fa * 3 + 2];
    const ux = positions[fb * 3] - ax, uy = positions[fb * 3 + 1] - ay, uz = positions[fb * 3 + 2] - az;
    const vx = positions[fc * 3] - ax, vy = positions[fc * 3 + 1] - ay, vz = positions[fc * 3 + 2] - az;
    const cnx = uy * vz - uz * vy, cny = uz * vx - ux * vz, cnz = ux * vy - uy * vx;
    const len = Math.sqrt(cnx * cnx + cny * cny + cnz * cnz) || 1;
    const inv = 1 / len;
    const nx = cnx * inv, ny = cny * inv, nz = cnz * inv;
    fNrmX[f] = nx; fNrmY[f] = ny; fNrmZ[f] = nz;
    const d = -(nx * ax + ny * ay + nz * az);
    addPlaneQ(quadrics, fa, nx, ny, nz, d);
    addPlaneQ(quadrics, fb, nx, ny, nz, d);
    addPlaneQ(quadrics, fc, nx, ny, nz, d);
  }
}

function addPlaneQ(q, v, a, b, c, d) {
  const o = v * 10;
  q[o]   += a*a; q[o+1] += a*b; q[o+2] += a*c; q[o+3] += a*d;
                 q[o+4] += b*b; q[o+5] += b*c; q[o+6] += b*d;
                                q[o+7] += c*c; q[o+8] += c*d;
                                               q[o+9] += d*d;
}

function mergeQuadric(q, v1, v2) {
  const o1 = v1 * 10, o2 = v2 * 10;
  for (let i = 0; i < 10; i++) q[o1 + i] += q[o2 + i];
}

const _s = new Float64Array(3);

// Fused quadric solver + placement cost: loads q[o1] + q[o2] into 10 local
// registers ONCE, solves the 3×3 linear system (or evaluates endpoints +
// midpoint directly from those registers), writes optimal (px,py,pz) to _s,
// and returns the exact QEM error.
function computePlacement(q, positions, v1, v2) {
  const o1 = v1 * 10, o2 = v2 * 10;
  const a00 = q[o1]   + q[o2];
  const a01 = q[o1+1] + q[o2+1];
  const a02 = q[o1+2] + q[o2+2];
  const a03 = q[o1+3] + q[o2+3];
  const a11 = q[o1+4] + q[o2+4];
  const a12 = q[o1+5] + q[o2+5];
  const a13 = q[o1+6] + q[o2+6];
  const a22 = q[o1+7] + q[o2+7];
  const a23 = q[o1+8] + q[o2+8];
  const a33 = q[o1+9] + q[o2+9];

  // Symmetric cofactors of the 3×3 SPD upper-left block A.
  // Because A = Σ w_k n_k n_kᵀ is PSD, diagonals are ≥ 0 and |a_ij| ≤ max(a00, a11, a22).
  const c00 = a11*a22 - a12*a12;
  const c01 = a02*a12 - a01*a22;
  const c02 = a01*a12 - a11*a02;
  const det = a00*c00 + a01*c01 + a02*c02;
  const maxEl = a00 > a11 ? (a00 > a22 ? a00 : a22) : (a11 > a22 ? a11 : a22);
  const threshold = maxEl * maxEl * maxEl * 1e-10;

  if (det >= threshold && det >= 1e-30 || -det >= threshold && -det >= 1e-30) {
    const c11 = a00*a22 - a02*a02;
    const c12 = a01*a02 - a00*a12;
    const c22 = a00*a11 - a01*a01;
    const negInv = -1 / det;
    const px = negInv * (c00*a03 + c01*a13 + c02*a23);
    const py = negInv * (c01*a03 + c11*a13 + c12*a23);
    const pz = negInv * (c02*a03 + c12*a13 + c22*a23);
    _s[0] = px; _s[1] = py; _s[2] = pz;
    return px * (a00*px + 2 * (a01*py + a02*pz + a03))
         + py * (a11*py + 2 * (a12*pz + a13))
         + pz * (a22*pz + 2 * a23) + a33;
  }

  const p1x = positions[v1*3], p1y = positions[v1*3+1], p1z = positions[v1*3+2];
  const p2x = positions[v2*3], p2y = positions[v2*3+1], p2z = positions[v2*3+2];
  const mx = (p1x + p2x) * 0.5;
  const my = (p1y + p2y) * 0.5;
  const mz = (p1z + p2z) * 0.5;
  const e1 = p1x * (a00*p1x + 2 * (a01*p1y + a02*p1z + a03))
           + p1y * (a11*p1y + 2 * (a12*p1z + a13))
           + p1z * (a22*p1z + 2 * a23) + a33;
  const e2 = p2x * (a00*p2x + 2 * (a01*p2y + a02*p2z + a03))
           + p2y * (a11*p2y + 2 * (a12*p2z + a13))
           + p2z * (a22*p2z + 2 * a23) + a33;
  const em = mx  * (a00*mx  + 2 * (a01*my  + a02*mz  + a03))
           + my  * (a11*my  + 2 * (a12*mz  + a13))
           + mz  * (a22*mz  + 2 * a23) + a33;
  const eMin = e1 < e2 ? (e1 < em ? e1 : em) : (e2 < em ? e2 : em);
  const eTol = eMin * 1e-2 + 1e-12;
  if      (em <= eMin + eTol) { _s[0] = mx;  _s[1] = my;  _s[2] = mz;  return em; }
  else if (e1 <= e2)          { _s[0] = p1x; _s[1] = p1y; _s[2] = p1z; return e1; }
  else                        { _s[0] = p2x; _s[1] = p2y; _s[2] = p2z; return e2; }
}

// Fused cost-only QEM evaluation + edge-length tiebreaker for heap pushes:
// avoids writing _s and loads positions[v1/v2] only once even on singular edges.
function edgeCollapseCost(q, positions, v1, v2) {
  const o1 = v1 * 10, o2 = v2 * 10;
  const a00 = q[o1]   + q[o2];
  const a01 = q[o1+1] + q[o2+1];
  const a02 = q[o1+2] + q[o2+2];
  const a03 = q[o1+3] + q[o2+3];
  const a11 = q[o1+4] + q[o2+4];
  const a12 = q[o1+5] + q[o2+5];
  const a13 = q[o1+6] + q[o2+6];
  const a22 = q[o1+7] + q[o2+7];
  const a23 = q[o1+8] + q[o2+8];
  const a33 = q[o1+9] + q[o2+9];

  const p1x = positions[v1*3], p1y = positions[v1*3+1], p1z = positions[v1*3+2];
  const p2x = positions[v2*3], p2y = positions[v2*3+1], p2z = positions[v2*3+2];
  const dx = p2x - p1x, dy = p2y - p1y, dz = p2z - p1z;
  const tie = (dx*dx + dy*dy + dz*dz) * 1e-8;

  const c00 = a11*a22 - a12*a12;
  const c01 = a02*a12 - a01*a22;
  const c02 = a01*a12 - a11*a02;
  const det = a00*c00 + a01*c01 + a02*c02;
  const maxEl = a00 > a11 ? (a00 > a22 ? a00 : a22) : (a11 > a22 ? a11 : a22);
  const threshold = maxEl * maxEl * maxEl * 1e-10;

  if (det >= threshold && det >= 1e-30 || -det >= threshold && -det >= 1e-30) {
    const c11 = a00*a22 - a02*a02;
    const c12 = a01*a02 - a00*a12;
    const c22 = a00*a11 - a01*a01;
    const negInv = -1 / det;
    const px = negInv * (c00*a03 + c01*a13 + c02*a23);
    const py = negInv * (c01*a03 + c11*a13 + c12*a23);
    const pz = negInv * (c02*a03 + c12*a13 + c22*a23);
    return px * (a00*px + 2 * (a01*py + a02*pz + a03))
         + py * (a11*py + 2 * (a12*pz + a13))
         + pz * (a22*pz + 2 * a23) + a33 + tie;
  }

  const mx = (p1x + p2x) * 0.5;
  const my = (p1y + p2y) * 0.5;
  const mz = (p1z + p2z) * 0.5;
  const e1 = p1x * (a00*p1x + 2 * (a01*p1y + a02*p1z + a03))
           + p1y * (a11*p1y + 2 * (a12*p1z + a13))
           + p1z * (a22*p1z + 2 * a23) + a33;
  const e2 = p2x * (a00*p2x + 2 * (a01*p2y + a02*p2z + a03))
           + p2y * (a11*p2y + 2 * (a12*p2z + a13))
           + p2z * (a22*p2z + 2 * a23) + a33;
  const em = mx  * (a00*mx  + 2 * (a01*my  + a02*mz  + a03))
           + my  * (a11*my  + 2 * (a12*mz  + a13))
           + mz  * (a22*mz  + 2 * a23) + a33;
  const eMin = e1 < e2 ? (e1 < em ? e1 : em) : (e2 < em ? e2 : em);
  const eTol = eMin * 1e-2 + 1e-12;
  if      (em <= eMin + eTol) return em + tie;
  else if (e1 <= e2)          return e1 + tie;
  else                        return e2 + tie;
}

function pushEdge(heap, quadrics, positions, version, v1, v2) {
  heap.push(edgeCollapseCost(quadrics, positions, v1, v2),
            v1, v2, version[v1], version[v2]);
}

function pushEdgeRaw(heap, quadrics, positions, version, v1, v2) {
  heap.pushRaw(edgeCollapseCost(quadrics, positions, v1, v2),
               v1, v2, version[v1], version[v2]);
}

// ── Indexed <-> Non-indexed conversion ──────────────────────────────────────

// Spatial-hash vertex deduplication via the shared integer-keyed point map
// (open addressing over typed arrays — no BigInt boxing, no Map overhead).
// Same 1e6 weld grid as before: QuantizedPointMap keys on Math.round(c*QUANT),
// which groups identically to the old offset-packed BigInt keys.
function buildIndexed(geometry) {
  const QUANT = QUANT_DEFAULT;
  const posAttr = geometry.attributes.position;
  const n = posAttr.count;
  const posArr = !posAttr.isInterleavedBufferAttribute ? posAttr.array : null;

  // `positions` grows on demand instead of being allocated at the vertex-slot
  // count n. A closed manifold welds 3 F corners down to ~F/2 vertices, i.e.
  // n/6, so starting at n/5 with 1.5× growth avoids 6× overallocation.
  let   posCap    = Math.max(1024, Math.ceil(n / 5));
  let   positions = new Float64Array(posCap * 3);
  const faces     = new Int32Array(n);
  let   vertCount = 0;

  // Hint the welded vertex count, not the corner count.
  const vertMap = new QuantizedPointMap(QUANT, Math.min(Math.ceil(n / 4), 1 << 22));

  for (let i = 0; i < n; i++) {
    const x = posArr ? posArr[i * 3]     : posAttr.getX(i);
    const y = posArr ? posArr[i * 3 + 1] : posAttr.getY(i);
    const z = posArr ? posArr[i * 3 + 2] : posAttr.getZ(i);
    const idx = vertMap.getOrSet(x, y, z, vertCount);
    if (vertMap.inserted) {
      if (vertCount >= posCap) {
        posCap = Math.ceil(posCap * 1.5) + 16;
        const grown = new Float64Array(posCap * 3);
        grown.set(positions);
        positions = grown;
      }
      vertCount++;
      positions[idx * 3]     = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;
    }
    faces[i] = idx;
  }

  const faceCount = n / 3;
  // Copy (not subarray) so the growth slack is released with the old buffer.
  return { positions: positions.slice(0, vertCount * 3), faces, vertCount, faceCount };
}

// (adjacency helpers replaced by buildLinkedAdj and _unlinkSlot/_moveSlot above)

function buildOutput(positions, faces, faceCount) {
  let activeFaces = 0;
  for (let f = 0; f < faceCount; f++) {
    if (faces[f * 3] >= 0) activeFaces++;
  }

  const posArray = new Float32Array(activeFaces * 9);
  let out = 0;
  for (let f = 0; f < faceCount; f++) {
    if (faces[f * 3] < 0) continue;
    for (let v = 0; v < 3; v++) {
      const vi = faces[f * 3 + v];
      posArray[out++] = positions[vi * 3];
      posArray[out++] = positions[vi * 3 + 1];
      posArray[out++] = positions[vi * 3 + 2];
    }
  }

  // Compute exact per-face normals from the final positions so winding order
  // always agrees with the stored normals (computeVertexNormals averages across
  // shared positions and can flip normals on excluded surfaces).
  const nrmArray = new Float32Array(posArray.length);
  for (let i = 0; i < posArray.length; i += 9) {
    const ax = posArray[i],   ay = posArray[i+1], az = posArray[i+2];
    const bx = posArray[i+3], by = posArray[i+4], bz = posArray[i+5];
    const cx = posArray[i+6], cy = posArray[i+7], cz = posArray[i+8];
    const ux = bx-ax, uy = by-ay, uz = bz-az;
    const vx = cx-ax, vy = cy-ay, vz = cz-az;
    const nx = uy*vz - uz*vy, ny = uz*vx - ux*vz, nz = ux*vy - uy*vx;
    const len = Math.sqrt(nx*nx + ny*ny + nz*nz) || 1;
    nrmArray[i]   = nrmArray[i+3] = nrmArray[i+6] = nx / len;
    nrmArray[i+1] = nrmArray[i+4] = nrmArray[i+7] = ny / len;
    nrmArray[i+2] = nrmArray[i+5] = nrmArray[i+8] = nz / len;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
  geo.setAttribute('normal',   new THREE.BufferAttribute(nrmArray, 3));
  return geo;
}

// ── Struct-of-arrays 4-ary Min-Heap ──────────────────────────────────────────
// 0-indexed quaternary (d = 4) heap storing cost (Float64) separately from a
// single packed Uint32Array(cap * 4) for (v1, v2, ver1, ver2) = 24 B/entry.
// Keeping costA separate places all 4 child costs in one 32-byte L1 cache line
// during sifting, while packing the 4 integer fields into one contiguous 16-byte
// slot cuts per-level metadata cache-line touches from 4 streams down to 1.
const SOA_GROW = 1.5;
class SoAHeap {
  constructor(initialCap = 65536) {
    const cap  = Math.max(8, (initialCap | 0) + 4);
    this._cap  = cap;
    this._len  = 0;
    this._cost = new Float64Array(cap);
    this._meta = new Uint32Array(cap * 4);
    // Last popped entry fields (avoids scratch array slot indexing)
    this.popCost = 0;
    this.popV1   = 0;
    this.popV2   = 0;
    this.popVer1 = 0;
    this.popVer2 = 0;
  }

  size() { return this._len; }

  // Append without maintaining heap order; call buildHeap() once after bulk seeding.
  pushRaw(cost, v1, v2, ver1, ver2) {
    const i = this._len++;
    if (i >= this._cap) this._grow();
    this._cost[i] = cost;
    const m = i << 2;
    const meta = this._meta;
    meta[m] = v1; meta[m + 1] = v2; meta[m + 2] = ver1; meta[m + 3] = ver2;
  }

  // Floyd's O(n) bottom-up 4-ary heap construction.
  buildHeap() {
    for (let i = (this._len - 2) >> 2; i >= 0; i--) this._sinkDown(i);
  }

  push(cost, v1, v2, ver1, ver2) {
    let idx = this._len++;
    if (idx >= this._cap) this._grow();
    const costA = this._cost, meta = this._meta;
    while (idx > 0) {
      const parent = (idx - 1) >> 2;
      const pCost = costA[parent];
      if (pCost <= cost) break;
      costA[idx] = pCost;
      const d = idx << 2, s = parent << 2;
      meta[d] = meta[s]; meta[d + 1] = meta[s + 1]; meta[d + 2] = meta[s + 2]; meta[d + 3] = meta[s + 3];
      idx = parent;
    }
    costA[idx] = cost;
    const m = idx << 2;
    meta[m] = v1; meta[m + 1] = v2; meta[m + 2] = ver1; meta[m + 3] = ver2;
  }

  // Pops minimum into popCost/popV1/popV2/popVer1/popVer2. Returns false if empty.
  pop() {
    const len = this._len;
    if (len === 0) return false;
    const costA = this._cost, meta = this._meta;
    this.popCost = costA[0];
    this.popV1   = meta[0];
    this.popV2   = meta[1];
    this.popVer1 = meta[2];
    this.popVer2 = meta[3];
    const last = len - 1;
    this._len = last;
    if (last > 0) this._sinkDownWith(last, costA[last], meta[last << 2], meta[(last << 2) + 1], meta[(last << 2) + 2], meta[(last << 2) + 3]);
    return true;
  }

  // Pops the cheapest LIVE entry with cost <= maxCost directly inside the heap,
  // skipping stale lazy-deleted roots without writing pop* fields or leaving
  // the hot typed-array loop.
  popValid(active, version, maxCost) {
    let len = this._len;
    const costA = this._cost, meta = this._meta;
    while (len > 0) {
      const topCost = costA[0];
      if (topCost > maxCost) {
        this._len = len;
        return false;
      }
      const u = meta[0], v = meta[1], vu = meta[2], vv = meta[3];
      const live = active[u] && active[v] && version[u] === vu && version[v] === vv;
      const last = --len;
      if (last > 0) {
        const l4 = last << 2;
        const cost = costA[last];
        const mv1 = meta[l4], mv2 = meta[l4 + 1], mver1 = meta[l4 + 2], mver2 = meta[l4 + 3];
        const fullLimit = last - 4;
        let idx = 0;
        while (true) {
          const c0 = (idx << 2) + 1;
          if (c0 <= fullLimit) {
            let minIdx = c0, minCost = costA[c0];
            const c1Cost = costA[c0 + 1];
            if (c1Cost < minCost) { minCost = c1Cost; minIdx = c0 + 1; }
            const c2Cost = costA[c0 + 2];
            if (c2Cost < minCost) { minCost = c2Cost; minIdx = c0 + 2; }
            const c3Cost = costA[c0 + 3];
            if (c3Cost < minCost) { minCost = c3Cost; minIdx = c0 + 3; }
            if (minCost >= cost) break;
            costA[idx] = minCost;
            const d = idx << 2, s = minIdx << 2;
            meta[d] = meta[s]; meta[d + 1] = meta[s + 1]; meta[d + 2] = meta[s + 2]; meta[d + 3] = meta[s + 3];
            idx = minIdx;
          } else {
            if (c0 >= last) break;
            let minIdx = c0, minCost = costA[c0];
            for (let c = c0 + 1; c < last; c++) {
              const cc = costA[c];
              if (cc < minCost) { minCost = cc; minIdx = c; }
            }
            if (minCost >= cost) break;
            costA[idx] = minCost;
            const d = idx << 2, s = minIdx << 2;
            meta[d] = meta[s]; meta[d + 1] = meta[s + 1]; meta[d + 2] = meta[s + 2]; meta[d + 3] = meta[s + 3];
            idx = minIdx;
            break;
          }
        }
        costA[idx] = cost;
        const d = idx << 2;
        meta[d] = mv1; meta[d + 1] = mv2; meta[d + 2] = mver1; meta[d + 3] = mver2;
      }
      if (live) {
        this._len    = len;
        this.popCost = topCost;
        this.popV1   = u;
        this.popV2   = v;
        this.popVer1 = vu;
        this.popVer2 = vv;
        return true;
      }
    }
    this._len = 0;
    return false;
  }

  // Strip stale entries in-place and restore 4-ary min-heap order in O(n).
  compact(active, version) {
    const n = this._len;
    const costA = this._cost, meta = this._meta;
    let w = 0;
    for (let r = 0; r < n; r++) {
      const r4 = r << 2;
      const u = meta[r4], v = meta[r4 + 1];
      if (!active[u] || !active[v] || version[u] !== meta[r4 + 2] || version[v] !== meta[r4 + 3]) continue;
      if (w !== r) {
        costA[w] = costA[r];
        const w4 = w << 2;
        meta[w4] = u; meta[w4 + 1] = v; meta[w4 + 2] = meta[r4 + 2]; meta[w4 + 3] = meta[r4 + 3];
      }
      w++;
    }
    this._len = w;
    this.buildHeap();
  }

  _sinkDown(idx) {
    const m = idx << 2;
    const meta = this._meta;
    this._sinkDownAt(idx, this._len, this._cost[idx], meta[m], meta[m + 1], meta[m + 2], meta[m + 3]);
  }

  _sinkDownWith(n, cost, v1, v2, ver1, ver2) {
    this._sinkDownAt(0, n, cost, v1, v2, ver1, ver2);
  }

  _sinkDownAt(idx, n, cost, v1, v2, ver1, ver2) {
    const costA = this._cost, meta = this._meta;
    const fullLimit = n - 4;
    while (true) {
      const c0 = (idx << 2) + 1;
      if (c0 <= fullLimit) {
        let minIdx = c0, minCost = costA[c0];
        const c1Cost = costA[c0 + 1];
        if (c1Cost < minCost) { minCost = c1Cost; minIdx = c0 + 1; }
        const c2Cost = costA[c0 + 2];
        if (c2Cost < minCost) { minCost = c2Cost; minIdx = c0 + 2; }
        const c3Cost = costA[c0 + 3];
        if (c3Cost < minCost) { minCost = c3Cost; minIdx = c0 + 3; }
        if (minCost >= cost) break;
        costA[idx] = minCost;
        const d = idx << 2, s = minIdx << 2;
        meta[d] = meta[s]; meta[d + 1] = meta[s + 1]; meta[d + 2] = meta[s + 2]; meta[d + 3] = meta[s + 3];
        idx = minIdx;
      } else {
        if (c0 >= n) break;
        let minIdx = c0, minCost = costA[c0];
        for (let c = c0 + 1; c < n; c++) {
          const cc = costA[c];
          if (cc < minCost) { minCost = cc; minIdx = c; }
        }
        if (minCost >= cost) break;
        costA[idx] = minCost;
        const d = idx << 2, s = minIdx << 2;
        meta[d] = meta[s]; meta[d + 1] = meta[s + 1]; meta[d + 2] = meta[s + 2]; meta[d + 3] = meta[s + 3];
        idx = minIdx;
        break; // partial child group guarantees minIdx is a leaf
      }
    }
    costA[idx] = cost;
    const d = idx << 2;
    meta[d] = v1; meta[d + 1] = v2; meta[d + 2] = ver1; meta[d + 3] = ver2;
  }

  _grow() {
    const newCap = Math.ceil(this._cap * SOA_GROW) + 4;
    const nc = new Float64Array(newCap); nc.set(this._cost); this._cost = nc;
    const nm = new Uint32Array(newCap * 4); nm.set(this._meta); this._meta = nm;
    this._cap = newCap;
  }
}
