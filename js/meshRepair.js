/*
 * Copyright (c) 2026 CNCKitchen (Stefan Hermann) and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/**
 * T-junction resolution for the export mesh.
 *
 * Decimation can leave T-junctions: a long edge A→B on one triangle, with one or
 * more vertices sitting *on* segment AB that belong only to the triangles on the
 * other side (e.g. across a sharp-edge split seam, where the two patches decimate
 * to different edge lengths). Edge AB then has a single adjacent face → it reads
 * as an open edge and the mesh is "not watertight", even though there's no visible
 * gap. No vertex-weld tolerance can fix this (the on-edge vertices are genuinely
 * distinct points, not coincident with A or B).
 *
 * The fix is topological, not positional: find every vertex that lies on another
 * triangle's edge and split that edge to insert it, restoring shared topology.
 * This seals the mesh WITHOUT adding or removing geometry (no holes, no overlaps).
 *
 * @param {THREE.BufferGeometry} geometry  non-indexed input (decimate output)
 * @param {object} [opts]
 * @param {number} [opts.weldQuant=1e4]  export weld grid (vertices within 1/quant merge)
 * @param {number} [opts.onSegTol=0.02]  max perpendicular distance (mm) to treat a vertex as lying on an edge.
 *        Must comfortably exceed the harvest flatness tolerance (decimation collapses
 *        regions flat only to within ~harvestTol mm, so the collapsed long edge is a
 *        chord that the on-edge vertices deviate from by up to ~harvestTol). 2µm — the
 *        old value — was *below* the 5µm default harvestTol, so borderline-flat
 *        T-junctions slipped through. 20µm catches them with margin while staying far
 *        too small to wrongly split unrelated geometry (the weld grid is 100µm).
 * @param {number} [opts.maxIters=16]    cascade-split iteration cap
 * @returns {THREE.BufferGeometry}  repaired non-indexed geometry
 */
import { THREE } from './threeCompat.js';
import { QuantizedPointMap, IntPairMap } from './meshIndex.js';

/**
 * Count open (1-face) and non-manifold (3+-face) edges of a non-indexed geometry,
 * welding positions at grid Q first (matches the app's watertight check at 1e4).
 * Cheap — used to verify the repair from inside the live export.
 * @returns {{open:number, nonManifold:number, tris:number}}
 */
export function countEdgeDefects(geometry, Q = 1e4) {
  const p = geometry.attributes.position.array, n = p.length / 9;
  const vmap = new QuantizedPointMap(Q, Math.min(n * 3, 1 << 22)), id = new Int32Array(n * 3);
  for (let i = 0; i < n * 3; i++) {
    id[i] = vmap.getOrSet(p[i*3], p[i*3+1], p[i*3+2], vmap.size);
  }
  // Exact integer pair keys over typed arrays. The previous implementation
  // packed each edge as `x * 4294967296 + y` into a JS number and counted in a
  // Map, which failed twice on large exports:
  //
  //   * float64 holds x * 2^32 + y exactly only up to x = 2^21 = 2,097,152
  //     vertices. Beyond that distinct edges share a key and their incidence
  //     counts add, so the `> 2` test fires on a perfectly manifold mesh —
  //     measured on a torus that is manifold by construction, 2.52 M vertices
  //     reported 210,422 phantom non-manifold edges and 3.74 M reported
  //     819,608. Exports were being declared broken when they were fine.
  //   * a JS Map throws past V8's ~16.7 M entry cap, i.e. above ~11 M
  //     triangles, which the pipeline can now reach.
  const edges = new IntPairMap(Math.max(16, n * 2));
  let nE = 0;
  let counts = new Int32Array(n * 3 + 16);
  for (let t = 0; t < n; t++) {
    const a = id[t*3], b = id[t*3+1], c = id[t*3+2];
    if (a === b || b === c || a === c) continue;
    for (let e = 0; e < 3; e++) {
      const x = e === 0 ? a : e === 1 ? b : c;
      const y = e === 0 ? b : e === 1 ? c : a;
      const lo = x < y ? x : y, hi = x < y ? y : x;
      const s = edges.getOrSet(lo, hi, nE);
      if (edges.inserted) {
        if (nE >= counts.length) {
          const g = new Int32Array(counts.length * 2); g.set(counts); counts = g;
        }
        nE++;
      }
      counts[s]++;
    }
  }
  let open = 0, nonManifold = 0;
  for (let i = 0; i < nE; i++) { if (counts[i] === 1) open++; else if (counts[i] > 2) nonManifold++; }
  return { open, nonManifold, tris: n };
}

/**
 * Count triangles a slicer / our own importer would delete as degenerate
 * (area² < 1e-24 mm², i.e. area < 1e-12 mm²). Each such triangle, once removed,
 * punches a hole — so a nonzero count on the export means the file is watertight
 * only on paper. Should be 0 after resolveTJunctions.
 * @returns {number}
 */
export function countAreaSlivers(geometry) {
  const p = geometry.attributes.position.array, n = p.length / 9;
  let s = 0;
  for (let t = 0; t < n; t++) {
    const b = t * 9;
    const ux = p[b+3]-p[b], uy = p[b+4]-p[b+1], uz = p[b+5]-p[b+2];
    const vx = p[b+6]-p[b], vy = p[b+7]-p[b+1], vz = p[b+8]-p[b+2];
    const a2 = (uy*vz-uz*vy)**2 + (uz*vx-ux*vz)**2 + (ux*vy-uy*vx)**2;
    if (a2 < 1e-24) s++;
  }
  return s;
}

export function resolveTJunctions(geometry, opts = {}) {
  const Q       = opts.weldQuant ?? 1e4;
  const onTol   = opts.onSegTol  ?? 0.02;
  const maxIters = opts.maxIters ?? 16;
  const onTol2  = onTol * onTol;

  const pos  = geometry.attributes.position.array;
  const nTri = pos.length / 9;

  // ── Weld vertices at the export grid, SNAPPING coords onto that grid ─────────
  const vmap = new QuantizedPointMap(Q, Math.min(Math.ceil(nTri * 0.6) + 16, 1 << 22));
  let vCap = Math.max(256, Math.ceil(nTri * 0.6) + 16);
  let vx = new Float64Array(vCap);
  let vy = new Float64Array(vCap);
  let vz = new Float64Array(vCap);
  let vCount = 0;
  const vid = new Int32Array(nTri * 3);
  for (let i = 0; i < nTri * 3; i++) {
    const x = pos[i*3], y = pos[i*3+1], z = pos[i*3+2];
    const id = vmap.getOrSet(x, y, z, vCount);
    if (vmap.inserted) {
      if (vCount >= vCap) {
        vCap = Math.ceil(vCap * 1.5) + 16;
        const gx = new Float64Array(vCap); gx.set(vx); vx = gx;
        const gy = new Float64Array(vCap); gy.set(vy); vy = gy;
        const gz = new Float64Array(vCap); gz.set(vz); vz = gz;
      }
      vx[vCount] = Math.round(x*Q)/Q;
      vy[vCount] = Math.round(y*Q)/Q;
      vz[vCount] = Math.round(z*Q)/Q;
      vCount++;
    }
    vid[i] = id;
  }

  // Faces stored flat in Int32Array (3 vertex ids per face), dropping degenerates.
  const DEGEN_AREA2 = 1e-18;
  let faces = new Int32Array(nTri * 3);
  let faceCount = 0;
  for (let t = 0; t < nTri; t++) {
    const a = vid[t*3], b = vid[t*3+1], c = vid[t*3+2];
    if (a === b || b === c || a === c) continue;
    const ux = vx[b]-vx[a], uy = vy[b]-vy[a], uz = vz[b]-vz[a];
    const wx = vx[c]-vx[a], wy = vy[c]-vy[a], wz = vz[c]-vz[a];
    const cx = uy*wz - uz*wy, cy = uz*wx - ux*wz, cz = ux*wy - uy*wx;
    if (cx*cx + cy*cy + cz*cz < DEGEN_AREA2) continue;
    const o = faceCount * 3;
    faces[o] = a; faces[o+1] = b; faces[o+2] = c;
    faceCount++;
  }

  const isBVert = new Uint8Array(vCount);
  const bvList = new Int32Array(vCount);

  for (let iter = 0; iter < maxIters; iter++) {
    const eMap = new IntPairMap(Math.max(16, Math.ceil(faceCount * 1.55)));
    let nE = 0;
    let eCap = Math.max(16, Math.ceil(faceCount * 1.6) + 16);
    let eLo = new Int32Array(eCap);
    let eHi = new Int32Array(eCap);
    let eCnt = new Int32Array(eCap);
    const edgeSlot = (a, b) => {
      const lo = a < b ? a : b, hi = a < b ? b : a;
      const s = eMap.getOrSet(lo, hi, nE);
      if (eMap.inserted) {
        if (nE >= eCap) {
          eCap = Math.ceil(eCap * 1.5) + 16;
          const grow = (o) => { const g = new Int32Array(eCap); g.set(o); return g; };
          eLo = grow(eLo); eHi = grow(eHi); eCnt = grow(eCnt);
        }
        eLo[nE] = lo; eHi[nE] = hi; nE++;
      }
      return s;
    };
    const edgeCount = (a, b) => {
      const lo = a < b ? a : b, hi = a < b ? b : a;
      const s = eMap.get(lo, hi);
      return s === -1 ? 0 : eCnt[s];
    };

    for (let fi = 0; fi < faceCount; fi++) {
      const o = fi * 3;
      const a = faces[o], b = faces[o+1], c = faces[o+2];
      eCnt[edgeSlot(a, b)]++;
      eCnt[edgeSlot(b, c)]++;
      eCnt[edgeSlot(c, a)]++;
    }

    // Collect boundary vertices (incident to at least one 1-face edge).
    let bvCount = 0;
    let bMinX = Infinity, bMinY = Infinity, bMinZ = Infinity;
    let bMaxX = -Infinity, bMaxY = -Infinity, bMaxZ = -Infinity;
    let bEdgeLenSum = 0, bEdgeCount = 0;
    for (let s = 0; s < nE; s++) {
      if (eCnt[s] !== 1) continue;
      const u = eLo[s], v = eHi[s];
      const dx = vx[v] - vx[u], dy = vy[v] - vy[u], dz = vz[v] - vz[u];
      bEdgeLenSum += Math.sqrt(dx*dx + dy*dy + dz*dz);
      bEdgeCount++;
      if (!isBVert[u]) {
        isBVert[u] = 1;
        bvList[bvCount++] = u;
        const x = vx[u], y = vy[u], z = vz[u];
        if (x < bMinX) bMinX = x; if (x > bMaxX) bMaxX = x;
        if (y < bMinY) bMinY = y; if (y > bMaxY) bMaxY = y;
        if (z < bMinZ) bMinZ = z; if (z > bMaxZ) bMaxZ = z;
      }
      if (!isBVert[v]) {
        isBVert[v] = 1;
        bvList[bvCount++] = v;
        const x = vx[v], y = vy[v], z = vz[v];
        if (x < bMinX) bMinX = x; if (x > bMaxX) bMaxX = x;
        if (y < bMinY) bMinY = y; if (y > bMaxY) bMaxY = y;
        if (z < bMinZ) bMinZ = z; if (z > bMaxZ) bMaxZ = z;
      }
    }
    if (bvCount === 0) break;

    // Reset bitmap for next iteration (only touched entries).
    for (let i = 0; i < bvCount; i++) isBVert[bvList[i]] = 0;

    // Build a 3D spatial hash over boundary vertices when bvCount is large so
    // each boundary edge tests only nearby cells instead of scanning all O(B)
    // vertices. Guaranteed exact: cellSize >= 2 * onTol ensures every vertex
    // within onTol of segment AB lies in the padded AABB or in a 3x3x3 cell
    // neighbourhood of sample points spaced <= cellSize along AB.
    const useGrid = bvCount > 64;
    let cellSize = 0, invCell = 0;
    let cellMap = null, cellStart = null, cellVerts = null, cellStamp = null;
    let cellEpoch = 0;
    if (useGrid) {
      const bDiag = Math.hypot(bMaxX - bMinX, bMaxY - bMinY, bMaxZ - bMinZ);
      const avgEdge = bEdgeCount > 0 ? bEdgeLenSum / bEdgeCount : 0;
      cellSize = Math.max(onTol * 4, avgEdge * 2, bDiag / 64, 1e-4);
      invCell = 1 / cellSize;
      cellMap = new QuantizedPointMap(1, bvCount);
      const bvCell = new Int32Array(bvCount);
      let nCells = 0;
      for (let i = 0; i < bvCount; i++) {
        const u = bvList[i];
        const ix = Math.floor(vx[u] * invCell);
        const iy = Math.floor(vy[u] * invCell);
        const iz = Math.floor(vz[u] * invCell);
        const cid = cellMap.getOrSet(ix, iy, iz, nCells);
        if (cellMap.inserted) nCells++;
        bvCell[i] = cid;
      }
      cellStart = new Int32Array(nCells + 1);
      for (let i = 0; i < bvCount; i++) cellStart[bvCell[i] + 1]++;
      for (let c = 0; c < nCells; c++) cellStart[c + 1] += cellStart[c];
      cellVerts = new Int32Array(bvCount);
      const cellCur = new Int32Array(nCells);
      for (let i = 0; i < bvCount; i++) {
        const cid = bvCell[i];
        cellVerts[cellStart[cid] + cellCur[cid]++] = bvList[i];
      }
      cellStamp = new Uint32Array(nCells);
    }

    // For each boundary edge, find boundary vertices lying on its segment.
    const splits = new Map(); // faceIndex → { a, b, mids:[vertex…] }
    let didSplit = false;
    let extraFaces = 0;
    const found = [];

    const checkVertex = (c, a, b, ax, ay, az, ex, ey, ez, invElen2) => {
      if (c === a || c === b) return;
      const cx = vx[c]-ax, cy = vy[c]-ay, cz = vz[c]-az;
      const tp = (cx*ex + cy*ey + cz*ez) * invElen2;
      if (tp <= 1e-4 || tp >= 1 - 1e-4) return;          // strictly between A and B
      const px = cx - tp*ex, py = cy - tp*ey, pz = cz - tp*ez;
      if (px*px + py*py + pz*pz < onTol2) found.push([tp, c]);
    };

    for (let fi = 0; fi < faceCount; fi++) {
      const o = fi * 3;
      const f0 = faces[o], f1 = faces[o+1], f2 = faces[o+2];
      for (let e = 0; e < 3; e++) {
        const a = e === 0 ? f0 : e === 1 ? f1 : f2;
        const b = e === 0 ? f1 : e === 1 ? f2 : f0;
        if (edgeCount(a, b) !== 1) continue;               // only boundary edges
        const ax = vx[a], ay = vy[a], az = vz[a];
        const bx = vx[b], by = vy[b], bz = vz[b];
        const ex = bx-ax, ey = by-ay, ez = bz-az;
        const elen2 = ex*ex + ey*ey + ez*ez;
        if (elen2 < 1e-20) continue;
        const invElen2 = 1 / elen2;
        found.length = 0;

        if (!useGrid) {
          for (let i = 0; i < bvCount; i++) {
            checkVertex(bvList[i], a, b, ax, ay, az, ex, ey, ez, invElen2);
          }
        } else {
          const ix0 = Math.floor((Math.min(ax, bx) - onTol) * invCell);
          const ix1 = Math.floor((Math.max(ax, bx) + onTol) * invCell);
          const iy0 = Math.floor((Math.min(ay, by) - onTol) * invCell);
          const iy1 = Math.floor((Math.max(ay, by) + onTol) * invCell);
          const iz0 = Math.floor((Math.min(az, bz) - onTol) * invCell);
          const iz1 = Math.floor((Math.max(az, bz) + onTol) * invCell);
          const spanX = ix1 - ix0 + 1, spanY = iy1 - iy0 + 1, spanZ = iz1 - iz0 + 1;
          if (spanX * spanY * spanZ <= 27) {
            for (let ix = ix0; ix <= ix1; ix++) {
              for (let iy = iy0; iy <= iy1; iy++) {
                for (let iz = iz0; iz <= iz1; iz++) {
                  const cid = cellMap.get(ix, iy, iz);
                  if (cid === -1) continue;
                  for (let k = cellStart[cid], kend = cellStart[cid + 1]; k < kend; k++) {
                    checkVertex(cellVerts[k], a, b, ax, ay, az, ex, ey, ez, invElen2);
                  }
                }
              }
            }
          } else {
            // Long edge: march along AB in steps <= cellSize and check 3x3x3 cell neighbourhood
            // with epoch stamp dedup so each occupied cell is scanned at most once.
            cellEpoch++;
            const steps = Math.max(1, Math.ceil(Math.sqrt(elen2) * invCell));
            const invSteps = 1 / steps;
            for (let st = 0; st <= steps; st++) {
              const t = st * invSteps;
              const cx = Math.floor((ax + ex * t) * invCell);
              const cy = Math.floor((ay + ey * t) * invCell);
              const cz = Math.floor((az + ez * t) * invCell);
              for (let dx = -1; dx <= 1; dx++) {
                for (let dy = -1; dy <= 1; dy++) {
                  for (let dz = -1; dz <= 1; dz++) {
                    const cid = cellMap.get(cx + dx, cy + dy, cz + dz);
                    if (cid === -1 || cellStamp[cid] === cellEpoch) continue;
                    cellStamp[cid] = cellEpoch;
                    for (let k = cellStart[cid], kend = cellStart[cid + 1]; k < kend; k++) {
                      checkVertex(cellVerts[k], a, b, ax, ay, az, ex, ey, ez, invElen2);
                    }
                  }
                }
              }
            }
          }
        }

        if (found.length) {
          found.sort((p, q) => p[0] - q[0]);
          const mids = new Int32Array(found.length);
          for (let i = 0; i < found.length; i++) mids[i] = found[i][1];
          splits.set(fi, { a, b, mids });
          extraFaces += found.length;
          didSplit = true;
          break; // one split site per face per pass; cascades handled by iteration
        }
      }
    }
    if (!didSplit) break;

    // Apply: replace each split face with a fan from its apex over the split edge.
    const nextFaces = new Int32Array((faceCount + extraFaces) * 3);
    let nf = 0;
    for (let fi = 0; fi < faceCount; fi++) {
      const o = fi * 3;
      const f0 = faces[o], f1 = faces[o+1], f2 = faces[o+2];
      const sp = splits.get(fi);
      if (!sp) {
        const no = nf * 3;
        nextFaces[no] = f0; nextFaces[no+1] = f1; nextFaces[no+2] = f2;
        nf++;
        continue;
      }
      const { a, b, mids } = sp;
      const apex = f0 !== a && f0 !== b ? f0 : f1 !== a && f1 !== b ? f1 : f2;
      // Preserve winding: walk the base in the direction the face traverses it.
      const dirAB = (f0 === a && f1 === b) || (f1 === a && f2 === b) || (f2 === a && f0 === b);
      const mLen = mids.length;
      if (dirAB) {
        let prev = a;
        for (let s = 0; s < mLen; s++) {
          const cur = mids[s];
          const no = nf * 3;
          nextFaces[no] = prev; nextFaces[no+1] = cur; nextFaces[no+2] = apex;
          nf++;
          prev = cur;
        }
        const no = nf * 3;
        nextFaces[no] = prev; nextFaces[no+1] = b; nextFaces[no+2] = apex;
        nf++;
      } else {
        let prev = b;
        for (let s = mLen - 1; s >= 0; s--) {
          const cur = mids[s];
          const no = nf * 3;
          nextFaces[no] = prev; nextFaces[no+1] = cur; nextFaces[no+2] = apex;
          nf++;
          prev = cur;
        }
        const no = nf * 3;
        nextFaces[no] = prev; nextFaces[no+1] = a; nextFaces[no+2] = apex;
        nf++;
      }
    }
    faces = nextFaces;
    faceCount = nf;
  }

  // ── Rebuild non-indexed soup with flat normals ──────────────────────────────
  const out = new Float32Array(faceCount * 9);
  const nrm = new Float32Array(faceCount * 9);
  for (let i = 0; i < faceCount; i++) {
    const o = i * 3;
    const f0 = faces[o], f1 = faces[o+1], f2 = faces[o+2];
    const ax = vx[f0], ay = vy[f0], az = vz[f0];
    const bx = vx[f1], by = vy[f1], bz = vz[f1];
    const cx = vx[f2], cy = vy[f2], cz = vz[f2];
    const b9 = i * 9;
    out[b9]   = ax; out[b9+1] = ay; out[b9+2] = az;
    out[b9+3] = bx; out[b9+4] = by; out[b9+5] = bz;
    out[b9+6] = cx; out[b9+7] = cy; out[b9+8] = cz;
    const ux = bx-ax, uy = by-ay, uz = bz-az, vvx = cx-ax, vvy = cy-ay, vvz = cz-az;
    let nxx = uy*vvz - uz*vvy, nyy = uz*vvx - ux*vvz, nzz = ux*vvy - uy*vvx;
    const len = Math.sqrt(nxx*nxx + nyy*nyy + nzz*nzz) || 1;
    nxx /= len; nyy /= len; nzz /= len;
    nrm[b9]   = nrm[b9+3] = nrm[b9+6] = nxx;
    nrm[b9+1] = nrm[b9+4] = nrm[b9+7] = nyy;
    nrm[b9+2] = nrm[b9+5] = nrm[b9+8] = nzz;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(out, 3));
  g.setAttribute('normal',   new THREE.BufferAttribute(nrm, 3));
  return g;
}

/**
 * Needle cleanup before refinement.
 *
 * A needle is a long triangle whose short edge is a tiny fraction of its long
 * ones (CAD exports leave them, e.g. a 67 mm strip 0.35 µm wide at its foot).
 * Refinement fills it with vertices in a strip narrower than the refinement
 * spacing: with longest edge L split down to refineLength, the strip of width w
 * is cut into about L / refineLength parts across, so distinct new vertices can
 * lie only w · refineLength / L apart. Below the 10 nm weld cell of subdivision
 * and displacement they merge, and the needle turns into degenerate triangles,
 * non-manifold edges and a visible scar along its length.
 *
 * In every triangle that will be refined (longest edge L > refineLength), each
 * edge shorter than `cell · safety · L / refineLength` (micrometres) is
 * collapsed: both ends move onto one of them. The triangles that become
 * degenerate are dropped. A flat triangle without a short edge (a cap: two
 * acute angles, one near 180°) is left alone; it would need an edge flip.
 *
 * Returns null when there is no needle, or when the collapse would leave an
 * edge with more than two faces the input did not have (then the input is
 * used unchanged).
 *
 * @param {Float32Array} positions  non-indexed triangle soup (9 floats per triangle)
 * @param {number} refineLength     the refinement's maximum edge length (mm)
 * @param {number} [cell=1e-5]      weld cell of subdivision/displacement (mm)
 * @param {number} [safety=4]       margin over the weld cell
 * @returns {{ positions: Float32Array, keep: Uint32Array, collapsed: number } | null}
 *          keep: the kept input triangle per output triangle, for the per-face and
 *          per-corner arrays that index the input
 */
export function collapseNeedleEdges(positions, refineLength, cell = 1e-5, safety = 4) {
  const corners = Math.floor(positions.length / 3);
  const tris = Math.floor(corners / 3);
  if (!(refineLength > 0) || tris === 0) return null;

  // Weld the corners on the subdivision grid (1e5 = the 10 nm cell).
  const map = new QuantizedPointMap(1 / cell, Math.min(corners, 1 << 22));
  const id = new Int32Array(corners);
  let nv = 0;
  for (let c = 0; c < corners; c++) {
    id[c] = map.getOrSet(positions[c * 3], positions[c * 3 + 1], positions[c * 3 + 2], nv);
    if (map.inserted) nv++;
  }

  const parent = new Int32Array(nv);
  for (let v = 0; v < nv; v++) parent[v] = v;
  const find = (v) => { while (parent[v] !== v) { parent[v] = parent[parent[v]]; v = parent[v]; } return v; };

  const len = (a, b) => Math.hypot(positions[a * 3] - positions[b * 3],
    positions[a * 3 + 1] - positions[b * 3 + 1], positions[a * 3 + 2] - positions[b * 3 + 2]);
  let collapsed = 0;
  for (let t = 0; t < tris; t++) {
    const c = t * 3;
    const e0 = len(c, c + 1), e1 = len(c + 1, c + 2), e2 = len(c + 2, c);
    const L = Math.max(e0, e1, e2);
    if (L <= refineLength) continue;                  // not refined: no needle problem
    const limit = cell * safety * L / refineLength;
    const es = [[e0, c, c + 1], [e1, c + 1, c + 2], [e2, c + 2, c]];
    for (const [e, a, b] of es) {
      if (e >= limit) continue;
      const ra = find(id[a]), rb = find(id[b]);
      if (ra === rb) continue;
      parent[rb] = ra;
      collapsed++;
    }
  }
  if (collapsed === 0) return null;

  // Rebuild: merged corners take their root's position; degenerate triangles go.
  const rootCorner = new Int32Array(nv).fill(-1);
  for (let c = 0; c < corners; c++) if (find(id[c]) === id[c] && rootCorner[id[c]] < 0) rootCorner[id[c]] = c;
  const keepList = [];
  for (let t = 0; t < tris; t++) {
    const a = find(id[t * 3]), b = find(id[t * 3 + 1]), c = find(id[t * 3 + 2]);
    if (a !== b && b !== c && a !== c) keepList.push(t);
  }
  const keep = Uint32Array.from(keepList);
  const out = new Float32Array(keep.length * 9);
  for (let k = 0; k < keep.length; k++) {
    for (let j = 0; j < 3; j++) {
      const c = keep[k] * 3 + j;
      const r = find(id[c]);
      const src = r === id[c] ? c : rootCorner[r];
      out[k * 9 + j * 3] = positions[src * 3];
      out[k * 9 + j * 3 + 1] = positions[src * 3 + 1];
      out[k * 9 + j * 3 + 2] = positions[src * 3 + 2];
    }
  }

  // Safety: the collapse must not add edges with three or more faces.
  const overfull = (triIds, rootOf) => {
    const edges = new IntPairMap(Math.min(triIds.length * 3, 1 << 23));
    const count = new Uint8Array(triIds.length * 3 + 1);
    let next = 0, bad = 0;
    for (const t of triIds) {
      for (let j = 0; j < 3; j++) {
        const a = rootOf(t * 3 + j), b = rootOf(t * 3 + (j + 1) % 3);
        const slot = edges.getOrSet(Math.min(a, b), Math.max(a, b), next);
        if (edges.inserted) next++;
        if (++count[slot] === 3) bad++;
      }
    }
    return bad;
  };
  const all = { length: tris, [Symbol.iterator]: function* () { for (let t = 0; t < tris; t++) yield t; } };
  if (overfull(keep, (c) => find(id[c])) > overfull(all, (c) => id[c])) return null;

  return { positions: out, keep, collapsed };
}

/**
 * The pipeline input with the triangles `keep` lists (collapseNeedleEdges): new
 * positions, and every per-face and per-corner array cut down to match.
 */
export function remapPipelineInput(input, positions, keep) {
  const perCorner = (arr) => {
    if (!arr) return arr;
    const out = new arr.constructor(keep.length * 3);
    for (let k = 0; k < keep.length; k++) for (let j = 0; j < 3; j++) out[k * 3 + j] = arr[keep[k] * 3 + j];
    return out;
  };
  const perFace = (arr) => {
    if (!arr) return arr;
    const out = new arr.constructor(keep.length);
    for (let k = 0; k < keep.length; k++) out[k] = arr[keep[k]];
    return out;
  };
  return {
    ...input,
    positions,
    faceWeights: perCorner(input.faceWeights),
    softExclude: perCorner(input.softExclude),
    layers: Array.isArray(input.layers)
      ? input.layers.map((l) => ({ ...l, hardFaces: perFace(l.hardFaces), exclude: perCorner(l.exclude) }))
      : input.layers,
  };
}
