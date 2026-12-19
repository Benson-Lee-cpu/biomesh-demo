import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  computeTargetScale,
  scaleGeometryPositions,
  computeLayOnFaceQuaternion,
  detectPlanarFaces,
  buildPlanarOverlayGeometry,
} from '../js/modelTransform.js';

test('computeTargetScale uniform mm edit scales all axes proportionally', () => {
  const res = computeTargetScale({
    baseSize: { x: 50, y: 25, z: 10 },
    currentScale: { x: 1, y: 1, z: 1 },
    changedAxis: 'x',
    value: 100,
    mode: 'mm',
    uniform: true,
  });
  assert.equal(res.scale.x, 2);
  assert.equal(res.scale.y, 2);
  assert.equal(res.scale.z, 2);
  assert.equal(res.size.x, 100);
  assert.equal(res.size.y, 50);
  assert.equal(res.size.z, 20);
  assert.equal(res.factor.x, 2);
});

test('computeTargetScale non-uniform mm and pct edits only affect changed axis', () => {
  const res = computeTargetScale({
    baseSize: { x: 50, y: 50, z: 50 },
    currentScale: { x: 1, y: 1, z: 1 },
    changedAxis: 'z',
    value: 150,
    mode: 'pct',
    uniform: false,
  });
  assert.equal(res.scale.x, 1);
  assert.equal(res.scale.y, 1);
  assert.equal(res.scale.z, 1.5);
  assert.equal(res.size.z, 75);
  assert.equal(res.factor.x, 1);
  assert.equal(res.factor.z, 1.5);
});

test('computeTargetScale clamps invalid or tiny values safely', () => {
  const bad = computeTargetScale({
    baseSize: { x: 50, y: 50, z: 50 },
    currentScale: { x: 1.2, y: 1.2, z: 1.2 },
    changedAxis: 'x',
    value: -5,
    mode: 'mm',
    uniform: true,
  });
  assert.deepEqual(bad.factor, { x: 1, y: 1, z: 1 });
  assert.equal(bad.scale.x, 1.2);

  const tiny = computeTargetScale({
    baseSize: { x: 50, y: 50, z: 50 },
    currentScale: { x: 1, y: 1, z: 1 },
    changedAxis: 'x',
    value: 0.001,
    mode: 'mm',
    uniform: false,
  });
  assert.ok(tiny.size.x >= 0.1 - 1e-6);
});

test('scaleGeometryPositions updates bounding box and normals accurately', () => {
  const geo = new THREE.BoxGeometry(50, 50, 50).toNonIndexed();
  const box = scaleGeometryPositions(geo, 2, 0.5, 1.5);
  const size = new THREE.Vector3();
  box.getSize(size);
  assert.ok(Math.abs(size.x - 100) < 1e-4);
  assert.ok(Math.abs(size.y - 25) < 1e-4);
  assert.ok(Math.abs(size.z - 75) < 1e-4);
  assert.ok(geo.attributes.normal.count === geo.attributes.position.count);
});

test('computeLayOnFaceQuaternion aligns arbitrary, down, and exact up (+Z) normals to -Z', () => {
  const cases = [
    new THREE.Vector3(0, 0, -1),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(1, 1, 1).normalize(),
  ];
  for (const n of cases) {
    const q = computeLayOnFaceQuaternion(n);
    const rotated = n.clone().applyQuaternion(q);
    assert.ok(Math.abs(rotated.x) < 1e-5, `expected x≈0, got ${rotated.x}`);
    assert.ok(Math.abs(rotated.y) < 1e-5, `expected y≈0, got ${rotated.y}`);
    assert.ok(Math.abs(rotated.z + 1) < 1e-5, `expected z≈-1, got ${rotated.z}`);
  }
});

test('detectPlanarFaces finds all 6 flat faces on a box and marks all as hull faces', () => {
  const geo = new THREE.BoxGeometry(50, 50, 50).toNonIndexed();
  const { faces, triToFaceId } = detectPlanarFaces(geo);
  assert.equal(faces.length, 6);
  for (const f of faces) {
    assert.equal(f.triIndices.length, 2);
    assert.equal(f.isHullFace, true);
    assert.ok(Math.abs(f.area - 2500) < 1e-2);
  }
  const bottomFaces = faces.filter(f => f.isBottom);
  assert.equal(bottomFaces.length, 1);
  assert.equal(triToFaceId.length, 12);
  for (let i = 0; i < 12; i++) {
    assert.ok(triToFaceId[i] >= 0 && triToFaceId[i] < 6);
  }

  const allOverlay = buildPlanarOverlayGeometry(geo, faces);
  assert.equal(allOverlay.attributes.position.count, 12 * 3);

  const singleOverlay = buildPlanarOverlayGeometry(geo, faces, { onlyFaceId: 0 });
  assert.equal(singleOverlay.attributes.position.count, 2 * 3);

  const restOverlay = buildPlanarOverlayGeometry(geo, faces, { excludeFaceId: 0 });
  assert.equal(restOverlay.attributes.position.count, 10 * 3);
});

test('detectPlanarFaces finds top and bottom flat caps on a cylinder', () => {
  // CylinderGeometry in Three.js is Y-up; rotate so axis is Z-up like BumpMesh
  const geo = new THREE.CylinderGeometry(20, 20, 40, 32).toNonIndexed();
  geo.rotateX(Math.PI / 2);
  const { faces } = detectPlanarFaces(geo);
  // Both circular caps should be detected as large hull faces
  const zCaps = faces.filter(f => Math.abs(f.normal.z) > 0.99 && f.isHullFace);
  assert.equal(zCaps.length, 2);
  assert.ok(zCaps.every(f => f.triIndices.length === 32));
});

test('detectPlanarFaces supports buildAdjacency {neighbor, angle} object entries', async () => {
  const { buildAdjacency } = await import('../js/exclusion.js');
  const geo = new THREE.BoxGeometry(75, 75, 30).toNonIndexed();
  const { adjacency } = buildAdjacency(geo);
  const { faces } = detectPlanarFaces(geo, { adjacency });
  assert.equal(faces.length, 6);
  assert.ok(faces.every(f => f.triIndices.length === 2));
});
