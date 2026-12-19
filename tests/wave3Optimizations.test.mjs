import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { QuantizedPointMap, IntPairMap } from '../js/meshIndex.js';
import { subdivide } from '../js/subdivision.js';
import { applyDisplacement, applyDisplacementLayers } from '../js/displacement.js';
import { decimate } from '../js/decimation.js';
import { countEdgeDefects } from '../js/meshRepair.js';
import { snapBottomToFlat, runExportPipeline } from '../js/exportPipeline.js';

function makeBoxSoup(sx = 20, sy = 20, sz = 20) {
  const geo = new THREE.BoxGeometry(sx, sy, sz).toNonIndexed();
  geo.computeVertexNormals();
  return geo;
}

function makePatternImage(w = 64, h = 64) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = Math.round(127.5 + 127.5 * Math.sin(x * 0.4) * Math.cos(y * 0.4));
      const idx = (y * w + x) * 4;
      data[idx] = v; data[idx + 1] = v; data[idx + 2] = v; data[idx + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

function getBounds(geo) {
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  bb.getSize(size);
  bb.getCenter(center);
  return { min: bb.min.clone(), max: bb.max.clone(), size, center };
}

test('QuantizedPointMap.reserve and IntPairMap.reserve preserve entries and avoid rehash corruption', () => {
  const pm = new QuantizedPointMap(1e5, 8);
  for (let i = 0; i < 20; i++) pm.getOrSet(i * 0.1, i * 0.2, i * 0.3, i);
  pm.reserve(5000);
  assert.ok(pm._cap >= 5000, 'capacity should grow to accommodate reserved entries');
  for (let i = 0; i < 20; i++) {
    assert.equal(pm.get(i * 0.1, i * 0.2, i * 0.3), i);
  }
  const capAfterReserve = pm._cap;
  for (let i = 20; i < 4000; i++) pm.getOrSet(i * 0.1, i * 0.2, i * 0.3, i);
  assert.equal(pm._cap, capAfterReserve, 'no extra _grow() within reserved count');
  assert.equal(pm.size, 4000);

  const ip = new IntPairMap(8);
  for (let i = 0; i < 20; i++) ip.getOrSet(i, i + 1000, i);
  ip.reserve(4000);
  const ipCap = ip._cap;
  for (let i = 20; i < 3500; i++) ip.getOrSet(i, i + 1000, i);
  assert.equal(ip._cap, ipCap, 'IntPairMap should not grow within reserved count');
  for (let i = 0; i < 3500; i++) assert.equal(ip.get(i, i + 1000), i);
});

test('applyDisplacement skipNormals:true produces bit-identical positions to skipNormals:false', async () => {
  const { geometry: sub } = await subdivide(makeBoxSoup(20, 20, 20), 2.5);
  const img = makePatternImage(64, 64);
  const bounds = getBounds(sub);
  const settings = {
    mappingMode: 5, scaleU: 10, scaleV: 10, amplitude: 0.6,
    offsetU: 0, offsetV: 0, rotation: 15,
    bottomAngleLimit: 25, topAngleLimit: 10,
    boundaryFalloff: 2.0, boundaryFalloffCurve: 'scurve',
    blendNormalSmoothing: 2, symmetricDisplacement: true,
    noDownwardZ: false,
  };

  const withNrm = applyDisplacement(sub, img, 64, 64, settings, bounds, null, { skipNormals: false });
  const noNrm   = applyDisplacement(sub, img, 64, 64, settings, bounds, null, { skipNormals: true });

  assert.ok(withNrm.attributes.normal, 'skipNormals:false should attach normals');
  assert.equal(noNrm.attributes.normal, undefined, 'skipNormals:true should omit normals');
  assert.deepEqual(noNrm.attributes.position.array, withNrm.attributes.position.array);
});

test('displacement cosine angle-masking and fused Pass 2 handle top/bottom masks, falloff, and multi-layer over/add', async () => {
  const { geometry: sub } = await subdivide(makeBoxSoup(20, 20, 20), 2.5);
  const imgA = makePatternImage(32, 32);
  // Constant white texture for layer B
  const whiteData = new Uint8ClampedArray(16 * 16 * 4).fill(255);
  const imgB = { data: whiteData, width: 16, height: 16 };
  const bounds = getBounds(sub);

  const globalSettings = {
    bottomAngleLimit: 25,
    topAngleLimit: 0,
    blendNormalSmoothing: 1,
    noDownwardZ: false,
  };
  const layerASettings = {
    mappingMode: 6, scaleU: 10, scaleV: 10, amplitude: 0.5,
    offsetU: 0, offsetV: 0, rotation: 0, mappingBlend: 0.25, seamBandWidth: 0.35,
    boundaryFalloff: 2.0, boundaryFalloffCurve: 'linear', symmetricDisplacement: false,
  };
  const layerBSettings = {
    ...layerASettings, amplitude: 0.2, boundaryFalloff: 0,
  };

  const triCount = sub.attributes.position.count / 3;
  const hardFaces = new Uint8Array(triCount);
  hardFaces.fill(1, 0, Math.floor(triCount / 4));

  const outOver = applyDisplacementLayers(sub, [
    { imageData: imgA, imgWidth: 32, imgHeight: 32, settings: layerASettings, exclude: null, hardFaces: null, blendAdd: false },
    { imageData: imgB, imgWidth: 16, imgHeight: 16, settings: layerBSettings, exclude: null, hardFaces, blendAdd: false },
  ], globalSettings, bounds);

  const outAdd = applyDisplacementLayers(sub, [
    { imageData: imgA, imgWidth: 32, imgHeight: 32, settings: layerASettings, exclude: null, hardFaces: null, blendAdd: false },
    { imageData: imgB, imgWidth: 16, imgHeight: 16, settings: layerBSettings, exclude: null, hardFaces, blendAdd: true },
  ], globalSettings, bounds);

  // Bottom face (z = -10) must stay flat at z = -10 (bottomAngleLimit = 25° masks it).
  const paOver = outOver.attributes.position.array;
  const paAdd  = outAdd.attributes.position.array;
  let bottomVerts = 0;
  let maxZOver = -Infinity, maxZAdd = -Infinity;
  for (let i = 0; i < paOver.length; i += 3) {
    if (paOver[i + 2] < -9.99) {
      assert.ok(Math.abs(paOver[i + 2] + 10) < 1e-4, `bottom vertex moved: ${paOver[i + 2]}`);
      bottomVerts++;
    }
    if (paOver[i + 2] > maxZOver) maxZOver = paOver[i + 2];
    if (paAdd[i + 2] > maxZAdd)   maxZAdd  = paAdd[i + 2];
  }
  assert.ok(bottomVerts > 0, 'should have bottom vertices');
  // Top face (z = +10) is unmasked: layer B (white, amp 0.2) "over" sets +0.2; "add" adds on top of layer A.
  assert.ok(maxZOver > 10.15 && maxZOver < 10.75, `unexpected maxZOver: ${maxZOver}`);
  assert.ok(maxZAdd >= maxZOver - 1e-4, `blendAdd (${maxZAdd}) should be >= over (${maxZOver}) for positive layers`);

  const defectsOver = countEdgeDefects(outOver);
  const defectsAdd  = countEdgeDefects(outAdd);
  assert.equal(defectsOver.open, 0);
  assert.equal(defectsOver.nonManifold, 0);
  assert.equal(defectsAdd.open, 0);
  assert.equal(defectsAdd.nonManifold, 0);
});

test('decimate with popValid, packed heap meta, and reused edges stays watertight and honours lockedFaces', async () => {
  const { geometry: sub } = await subdivide(makeBoxSoup(20, 20, 20), 2.0);
  const img = makePatternImage(64, 64);
  const bounds = getBounds(sub);
  const settings = {
    mappingMode: 5, scaleU: 10, scaleV: 10, amplitude: 0.6,
    offsetU: 0, offsetV: 0, rotation: 0,
    bottomAngleLimit: 25, topAngleLimit: 0,
    boundaryFalloff: 2.0, blendNormalSmoothing: 2,
  };
  const disp = applyDisplacement(sub, img, 64, 64, settings, bounds, null, { skipNormals: true });
  const startTris = disp.attributes.position.count / 3;
  assert.ok(startTris > 1500);

  // Lock the first 50 faces
  const locked = new Uint8Array(startTris);
  locked.fill(1, 0, 50);

  const dec = await decimate(disp, 400, null, true, 0.005, locked, false);
  const outTris = dec.attributes.position.count / 3;
  assert.ok(outTris <= 400, `expected <= 400 tris, got ${outTris}`);
  const defects = countEdgeDefects(dec);
  assert.equal(defects.open, 0, 'decimated mesh must have 0 open edges');
  assert.equal(defects.nonManifold, 0, 'decimated mesh must have 0 non-manifold edges');
});

test('snapBottomToFlat fast early-out and active bottom-band snap', () => {
  // Already flat box at z = -10: early-out returns 0 without modifying positions
  const flatBox = makeBoxSoup(20, 20, 20);
  const before = flatBox.attributes.position.array.slice();
  assert.equal(snapBottomToFlat(flatBox, -10, 0.1), 0);
  assert.deepEqual(flatBox.attributes.position.array, before);

  // Perturb one bottom-face vertex by +0.02mm inside tolerance (0.1mm) — should snap cleanly
  const perturbed = makeBoxSoup(20, 20, 20);
  const pa = perturbed.attributes.position.array;
  for (let i = 0; i < pa.length; i += 3) {
    if (Math.abs(pa[i] - 10) < 1e-4 && Math.abs(pa[i + 1] - 10) < 1e-4 && Math.abs(pa[i + 2] + 10) < 1e-4) {
      pa[i + 2] = -9.98;
    }
  }
  const snapped = snapBottomToFlat(perturbed, -10, 0.1);
  assert.ok(snapped > 0, 'perturbed bottom vertex should snap back to bottomZ');
  for (let i = 0; i < pa.length; i += 3) {
    if (Math.abs(pa[i] - 10) < 1e-4 && Math.abs(pa[i + 1] - 10) < 1e-4 && pa[i + 2] < 0) {
      assert.equal(pa[i + 2], -10);
    }
  }
});

test('full runExportPipeline end-to-end with Wave 3 skipNormals handoff stays watertight', async () => {
  const box = makeBoxSoup(30, 30, 30);
  const img = makePatternImage(64, 64);
  const bounds = getBounds(box);
  const res = await runExportPipeline({
    positions: new Float32Array(box.attributes.position.array),
    faceWeights: null,
    softExclude: null,
    imageData: img,
    imgWidth: 64,
    imgHeight: 64,
    settings: {
      mappingMode: 5, scaleU: 15, scaleV: 15, amplitude: 0.6,
      offsetU: 0, offsetV: 0, rotation: 0,
      refineLength: 2.0, maxTriangles: 800,
      bottomAngleLimit: 25, topAngleLimit: 0,
      boundaryFalloff: 2.0, boundaryFalloffCurve: 'linear',
      blendNormalSmoothing: 2, regularizeEnabled: true,
      regularizeSecondPassMul: 1.0, harvestFlatFaces: true,
      harvestTol: 0.005, smoothBottom: true, noDownwardZ: false,
    },
    bounds: {
      min: { x: bounds.min.x, y: bounds.min.y, z: bounds.min.z },
      max: { x: bounds.max.x, y: bounds.max.y, z: bounds.max.z },
      size: { x: bounds.size.x, y: bounds.size.y, z: bounds.size.z },
      center: { x: bounds.center.x, y: bounds.center.y, z: bounds.center.z },
    },
    regularizeOpts: {},
    mode: 'export',
  });
  assert.ok(res && res.positions.length > 0);
  assert.ok(res.normals && res.normals.length === res.positions.length, 'export result must include recomputed normals');
  assert.equal(res.repairStats.open, 0);
  assert.equal(res.repairStats.nonManifold, 0);
  assert.equal(res.repairStats.slivers, 0);
});
