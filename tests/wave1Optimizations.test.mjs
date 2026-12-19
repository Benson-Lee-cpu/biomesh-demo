/*
 * Copyright (c) 2026 CNCKitchen (Stefan Hermann) and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// Regression & correctness tests for Wave 1 pipeline optimizations:
//   - Spatial-hashed resolveTJunctions (small fallback, grid AABB, long-edge march)
//   - Slim SoAHeap + Floyd buildHeap + combined topology guards in decimation.js
//   - IntPairMap regularize + Float32 subdivision store + growable displacement arrays

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { resolveTJunctions, countEdgeDefects, countAreaSlivers } from '../js/meshRepair.js';
import { decimate } from '../js/decimation.js';
import { regularizeMesh } from '../js/regularize.js';
import { subdivide } from '../js/subdivision.js';
import { runExportPipeline } from '../js/exportPipeline.js';

function makeNonIndexedFromTris(tris) {
  const pos = new Float32Array(tris.length * 9);
  for (let t = 0; t < tris.length; t++) {
    for (let v = 0; v < 3; v++) {
      pos[t * 9 + v * 3]     = tris[t][v][0];
      pos[t * 9 + v * 3 + 1] = tris[t][v][1];
      pos[t * 9 + v * 3 + 2] = tris[t][v][2];
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Build a closed box where the +Z top face is split into an N×N grid (creating
 * N-1 T-junction vertices along each of the 4 top edges), while the 4 side
 * faces each remain just 2 large unsplit triangles. When N >= 20, there are
 * > 64 boundary vertices, exercising the 3D spatial hash + long-edge march
 * path of resolveTJunctions().
 */
function makeBoxWithTJunctions(N, size = 40) {
  const tris = [];
  const s = size;
  const step = s / N;

  // Top face (z = s): N×N grid, outward normal +Z (CCW from +Z)
  for (let ix = 0; ix < N; ix++) {
    for (let iy = 0; iy < N; iy++) {
      const x0 = ix * step, x1 = (ix + 1) * step;
      const y0 = iy * step, y1 = (iy + 1) * step;
      tris.push([[x0, y0, s], [x1, y0, s], [x1, y1, s]]);
      tris.push([[x0, y0, s], [x1, y1, s], [x0, y1, s]]);
    }
  }

  // Bottom face (z = 0): 2 tris, outward normal -Z
  tris.push([[0, 0, 0], [s, s, 0], [s, 0, 0]]);
  tris.push([[0, 0, 0], [0, s, 0], [s, s, 0]]);

  // 4 side faces: 2 large tris each, creating long edges spanning all N top segments
  // Front (y = 0), normal -Y
  tris.push([[0, 0, 0], [s, 0, 0], [s, 0, s]]);
  tris.push([[0, 0, 0], [s, 0, s], [0, 0, s]]);
  // Back (y = s), normal +Y
  tris.push([[s, s, 0], [0, s, 0], [0, s, s]]);
  tris.push([[s, s, 0], [0, s, s], [s, s, s]]);
  // Left (x = 0), normal -X
  tris.push([[0, s, 0], [0, 0, 0], [0, 0, s]]);
  tris.push([[0, s, 0], [0, 0, s], [0, s, s]]);
  // Right (x = s), normal +X
  tris.push([[s, 0, 0], [s, s, 0], [s, s, s]]);
  tris.push([[s, 0, 0], [s, s, s], [s, 0, s]]);

  return makeNonIndexedFromTris(tris);
}

test('resolveTJunctions closes small box with T-junctions (direct path <= 64 boundary verts)', () => {
  const geo = makeBoxWithTJunctions(4);
  const before = countEdgeDefects(geo);
  assert.ok(before.open > 0, 'input should have open edges from T-junctions');

  const repaired = resolveTJunctions(geo);
  const after = countEdgeDefects(repaired);
  assert.equal(after.open, 0);
  assert.equal(after.nonManifold, 0);
  assert.equal(countAreaSlivers(repaired), 0);
  repaired.dispose();
  geo.dispose();
});

test('resolveTJunctions closes large box with long-edge T-junctions (spatial hash + march path > 64 boundary verts)', () => {
  const geo = makeBoxWithTJunctions(30); // 4 * 30 = 120 boundary verts > 64
  const before = countEdgeDefects(geo);
  assert.ok(before.open > 100, 'input should have >100 open edges from T-junctions');

  const repaired = resolveTJunctions(geo);
  const after = countEdgeDefects(repaired);
  assert.equal(after.open, 0);
  assert.equal(after.nonManifold, 0);
  assert.equal(countAreaSlivers(repaired), 0);
  repaired.dispose();
  geo.dispose();
});

test('decimate preserves watertightness, target budget, and locked faces', async () => {
  const box = new THREE.BoxGeometry(30, 30, 30, 14, 14, 14).toNonIndexed();
  const triCount = box.attributes.position.count / 3;
  assert.ok(triCount > 2000);

  // Lock all faces on +Z (z == 15)
  const pos = box.attributes.position.array;
  const locked = new Uint8Array(triCount);
  let lockedCount = 0;
  for (let f = 0; f < triCount; f++) {
    if (pos[f * 9 + 2] > 14.99 && pos[f * 9 + 5] > 14.99 && pos[f * 9 + 8] > 14.99) {
      locked[f] = 1;
      lockedCount++;
    }
  }

  const target = lockedCount + 120;
  const out = await decimate(box, target, null, false, undefined, locked);
  const outTris = out.attributes.position.count / 3;
  assert.ok(outTris >= lockedCount, 'must retain at least all locked faces');
  assert.ok(outTris <= target + 4, `should approach target (${outTris} vs ${target})`);

  const defects = countEdgeDefects(out);
  assert.equal(defects.open, 0);
  assert.equal(defects.nonManifold, 0);
  out.dispose();
  box.dispose();
});

test('regularizeMesh + subdivide preserve watertight manifold', async () => {
  const box = new THREE.BoxGeometry(20, 20, 20).toNonIndexed();
  const sub = await subdivide(box, 3.0);
  const reg = regularizeMesh(sub.geometry, sub.faceParentId, 3.0);
  const defects = countEdgeDefects(reg.geometry);
  assert.equal(defects.open, 0);
  assert.equal(defects.nonManifold, 0);
  reg.geometry.dispose();
  sub.geometry.dispose();
  box.dispose();
});

test('full runExportPipeline stays watertight with falloff, regularize, and decimation', async () => {
  const geo = new THREE.BoxGeometry(30, 30, 30).toNonIndexed();
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  bb.getSize(size);
  bb.getCenter(center);

  const w = 64, h = 64;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = Math.round((0.5 + 0.5 * Math.sin(x * 0.3) * Math.cos(y * 0.3)) * 255);
      const o = (y * w + x) * 4;
      data[o] = v; data[o + 1] = v; data[o + 2] = v; data[o + 3] = 255;
    }
  }

  const res = await runExportPipeline({
    positions: new Float32Array(geo.attributes.position.array),
    imageData: { data, width: w, height: h },
    imgWidth: w,
    imgHeight: h,
    bounds: {
      min: { x: bb.min.x, y: bb.min.y, z: bb.min.z },
      max: { x: bb.max.x, y: bb.max.y, z: bb.max.z },
      center: { x: center.x, y: center.y, z: center.z },
      size: { x: size.x, y: size.y, z: size.z },
    },
    settings: {
      mappingMode: 6,
      scaleU: 10,
      scaleV: 10,
      amplitude: 0.5,
      offsetU: 0,
      offsetV: 0,
      rotation: 0,
      symmetricDisplacement: false,
      mappingBlend: 0.25,
      seamBandWidth: 0.35,
      bottomAngleLimit: 45,
      topAngleLimit: 0,
      noDownwardZ: true,
      blendNormalSmoothing: 2,
      boundaryFalloff: 2.0,
      boundaryFalloffCurve: 'scurve',
      refineLength: 1.2,
      maxTriangles: 8000,
      regularizeEnabled: true,
      regularizeSecondPassMul: 1.5,
      harvestFlatFaces: true,
      smoothBottom: true,
    },
  });

  assert.equal(res.repairStats.open, 0);
  assert.equal(res.repairStats.nonManifold, 0);
  assert.equal(res.repairStats.slivers, 0);
  assert.ok(res.positions.length / 9 <= 8000);
  geo.dispose();
});
