import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { subdivide } from '../js/subdivision.js';
import { regularizeMesh } from '../js/regularize.js';
import { applyDisplacement } from '../js/displacement.js';
import { computeUV, getCubicBlendWeights, getCubicBlendWeightsInto } from '../js/mapping.js';
import { countEdgeDefects } from '../js/meshRepair.js';
import { runExportPipeline } from '../js/exportPipeline.js';

function makeProceduralTexture(w, h) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = Math.round(
        127.5 + 80 * Math.sin((x / w) * Math.PI * 6 + 0.3) * Math.cos((y / h) * Math.PI * 4 - 0.5)
        + 40 * Math.sin(((x + y * 1.7) / w) * Math.PI * 10)
      );
      const clamped = Math.max(0, Math.min(255, v));
      const idx = (y * w + x) * 4;
      data[idx] = data[idx + 1] = data[idx + 2] = clamped;
      data[idx + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

function refBilinear(data, w, h, u, v) {
  u = u - Math.floor(u); if (u >= 1) u = 0;
  v = v - Math.floor(v); if (v >= 1) v = 0;
  v = 1 - v;
  const fx = u * w - 0.5, fy = v * h - 0.5;
  let x0 = Math.floor(fx), y0 = Math.floor(fy);
  const tx = fx - x0, ty = fy - y0;
  if (x0 < 0) x0 += w; else if (x0 >= w) x0 -= w;
  if (y0 < 0) y0 += h; else if (y0 >= h) y0 -= h;
  const x1 = x0 + 1 < w ? x0 + 1 : 0;
  const y1 = y0 + 1 < h ? y0 + 1 : 0;
  const v00 = data[(y0 * w + x0) * 4];
  const v10 = data[(y0 * w + x1) * 4];
  const v01 = data[(y1 * w + x0) * 4];
  const v11 = data[(y1 * w + x1) * 4];
  return ((v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty) / 255;
}

function computeBounds(geo) {
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  bb.getSize(size);
  bb.getCenter(center);
  return { min: bb.min.clone(), max: bb.max.clone(), size, center };
}

test('getCubicBlendWeightsInto matches getCubicBlendWeights across normal orientations', () => {
  const dirs = [
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(0.7071, 0.7071, 0).normalize(),
    new THREE.Vector3(0.58, 0.57, 0.58).normalize(),
    new THREE.Vector3(-0.3, 0.85, 0.43).normalize(),
    new THREE.Vector3(0.45, -0.45, 0.77).normalize(),
  ];
  const out = { x: 0, y: 0, z: 0 };
  for (const blend of [0, 0.25, 0.5, 1.0]) {
    for (const band of [0.1, 0.35, 0.6]) {
      for (const n of dirs) {
        const ref = getCubicBlendWeights(n, blend, band);
        getCubicBlendWeightsInto(n, blend, band, out);
        assert.ok(Math.abs(out.x - ref.x) < 1e-12);
        assert.ok(Math.abs(out.y - ref.y) < 1e-12);
        assert.ok(Math.abs(out.z - ref.z) < 1e-12);
      }
    }
  }
});

test('regularizeMesh fast early-out preserves clean mesh, normals, and excludeWeight', async () => {
  const box = new THREE.BoxGeometry(20, 20, 20).toNonIndexed();
  const { geometry: sub, faceParentId } = await subdivide(box, 5, null, null, { fast: false });
  const triCount = sub.attributes.position.count / 3;
  const excl = new Float32Array(triCount * 3);
  for (let i = 0; i < 6; i++) excl[i] = 1.0;
  sub.setAttribute('excludeWeight', new THREE.BufferAttribute(excl, 1));

  const reg = regularizeMesh(sub, faceParentId, 5);
  assert.equal(reg.collapseCount, 0);
  assert.equal(reg.geometry.attributes.position.count, sub.attributes.position.count);
  assert.ok(reg.geometry.attributes.normal, 'early-out must include normals');
  assert.ok(reg.geometry.attributes.excludeWeight, 'early-out must preserve excludeWeight');
  assert.equal(reg.geometry.attributes.excludeWeight.array[0], 1.0);
  assert.equal(reg.faceParentId.length, faceParentId.length);

  const defects = countEdgeDefects(reg.geometry);
  assert.equal(defects.open, 0);
  assert.equal(defects.nonManifold, 0);
});

test('regularizeMesh active sliver-collapse path produces watertight mesh with valid unit normals', () => {
  // Build a closed box with a top face triangulated into a grid containing
  // interior narrow sliver strips (aspect > 20) that can safely collapse.
  const tris = [];
  const pushTri = (a, b, c) => tris.push(...a, ...b, ...c);
  // Bottom, sides of a 10x10x10 box (z in [0, 10])
  const p000 = [0, 0, 0], p100 = [10, 0, 0], p110 = [10, 10, 0], p010 = [0, 10, 0];
  const p001 = [0, 0, 10], p101 = [10, 0, 10], p111 = [10, 10, 10], p011 = [0, 10, 10];
  // Bottom (-Z)
  pushTri(p000, p010, p110); pushTri(p000, p110, p100);
  // Front (-Y)
  pushTri(p000, p100, p101); pushTri(p000, p101, p001);
  // Back (+Y)
  pushTri(p110, p010, p011); pushTri(p110, p011, p111);
  // Left (-X)
  pushTri(p010, p000, p001); pushTri(p010, p001, p011);
  // Right (+X)
  pushTri(p100, p110, p111); pushTri(p100, p111, p101);

  // Top (+Z): subdivide interior with an ultra-thin strip at y = 5.00 .. 5.05
  // sharing only the 4 outer corners on the boundary so the box stays watertight.
  const a = [2, 5.0, 10], b = [8, 5.0, 10], c = [8, 5.04, 10], d = [2, 5.04, 10];
  const m1 = [5, 5.0, 10], m2 = [5, 5.04, 10];
  // Sliver quad strip inside top face: (a,m1,m2,d) and (m1,b,c,m2) — aspect ~75
  pushTri(a, m1, m2); pushTri(a, m2, d);
  pushTri(m1, b, c);  pushTri(m1, c, m2);
  // Connect strip to outer top boundary CCW (+Z)
  pushTri(p001, p101, b);  pushTri(p001, b, m1); pushTri(p001, m1, a);
  pushTri(p101, p111, c);  pushTri(p101, c, b);
  pushTri(p111, p011, d);  pushTri(p111, d, m2); pushTri(p111, m2, c);
  pushTri(p011, p001, a);  pushTri(p011, a, d);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris), 3));
  const beforeDefects = countEdgeDefects(geo);
  assert.equal(beforeDefects.open, 0);
  assert.equal(beforeDefects.nonManifold, 0);

  const parents = new Int32Array(tris.length / 9);
  for (let i = 0; i < parents.length; i++) parents[i] = i;

  const reg = regularizeMesh(geo, parents, 4.0);
  assert.ok(reg.collapseCount > 0, `expected sliver collapses > 0, got ${reg.collapseCount}`);

  const afterDefects = countEdgeDefects(reg.geometry);
  assert.equal(afterDefects.open, 0);
  assert.equal(afterDefects.nonManifold, 0);

  // Verify compacted normals are unit-length and match geometric face normals
  const pos = reg.geometry.attributes.position.array;
  const nrm = reg.geometry.attributes.normal.array;
  for (let o = 0; o < pos.length; o += 9) {
    const ux = pos[o+3]-pos[o], uy = pos[o+4]-pos[o+1], uz = pos[o+5]-pos[o+2];
    const vx = pos[o+6]-pos[o], vy = pos[o+7]-pos[o+1], vz = pos[o+8]-pos[o+2];
    const gx = uy*vz - uz*vy, gy = uz*vx - ux*vz, gz = ux*vy - uy*vx;
    const gl = Math.hypot(gx, gy, gz);
    assert.ok(gl > 1e-10, 'no degenerate faces after collapse');
    const nl = Math.hypot(nrm[o], nrm[o+1], nrm[o+2]);
    assert.ok(Math.abs(nl - 1) < 1e-5, `normal should be unit length, got ${nl}`);
    const dot = (gx / gl) * nrm[o] + (gy / gl) * nrm[o+1] + (gz / gl) * nrm[o+2];
    assert.ok(dot > 0.9999, `normal should match face normal, dot=${dot}`);
  }
});

test('subdivision toIndexed preserves sharp cube edges and smooth sphere normals', async () => {
  const box = new THREE.BoxGeometry(20, 20, 20).toNonIndexed();
  const { geometry: subBox } = await subdivide(box, 8, null, null, { fast: false });
  const boxDefects = countEdgeDefects(subBox);
  assert.equal(boxDefects.open, 0);
  assert.equal(boxDefects.nonManifold, 0);
  // Every vertex normal on a cube face must remain axis-aligned (|nx|+|ny|+|nz| === 1)
  const bn = subBox.attributes.normal.array;
  for (let i = 0; i < bn.length; i += 3) {
    const l1 = Math.abs(bn[i]) + Math.abs(bn[i+1]) + Math.abs(bn[i+2]);
    assert.ok(Math.abs(l1 - 1) < 1e-4, `cube vertex normal should stay sharp, got L1=${l1}`);
  }

  const sphere = new THREE.SphereGeometry(12, 16, 12).toNonIndexed();
  const { geometry: subSph } = await subdivide(sphere, 4, null, null, { fast: false });
  const sphDefects = countEdgeDefects(subSph);
  assert.equal(sphDefects.open, 0);
  assert.equal(sphDefects.nonManifold, 0);
});

test('displacement zero-allocation Triplanar (Mode 5) and Cubic (Mode 6) match computeUV reference', () => {
  // Use a smooth icosahedron (no sharp creases, all vertices smooth-normal displaced)
  const geo = new THREE.IcosahedronGeometry(15, 2).toNonIndexed();
  geo.computeVertexNormals();
  const bounds = computeBounds(geo);
  const tex = makeProceduralTexture(64, 32); // non-square to also exercise aspect correction

  const variants = [
    { mappingMode: 5, rotation: 0, rotateAroundZ: false, mappingBlend: 0, offsetU: 0, offsetV: 0 },
    { mappingMode: 5, rotation: 37, rotateAroundZ: false, mappingBlend: 0, offsetU: 0.13, offsetV: -0.27 },
    { mappingMode: 5, rotation: 37, rotateAroundZ: true, mappingBlend: 0, offsetU: 0.13, offsetV: -0.27 },
    { mappingMode: 6, rotation: 0, rotateAroundZ: false, mappingBlend: 0, offsetU: 0, offsetV: 0 },
    { mappingMode: 6, rotation: 37, rotateAroundZ: false, mappingBlend: 0.5, offsetU: 0.13, offsetV: -0.27 },
    { mappingMode: 6, rotation: 37, rotateAroundZ: true, mappingBlend: 0.5, offsetU: 0.13, offsetV: -0.27 },
  ];

  // Compute area-weighted smooth normals per unique vertex (same as Pass 1)
  const posArr = geo.attributes.position.array;
  const nrmArr = geo.attributes.normal.array;
  const count = posArr.length / 3;
  const smoothByKey = new Map();
  for (let t = 0; t < count; t += 3) {
    const o = t * 3;
    const ux = posArr[o+3]-posArr[o], uy = posArr[o+4]-posArr[o+1], uz = posArr[o+5]-posArr[o+2];
    const vx = posArr[o+6]-posArr[o], vy = posArr[o+7]-posArr[o+1], vz = posArr[o+8]-posArr[o+2];
    const area = Math.hypot(uy*vz - uz*vy, uz*vx - ux*vz, ux*vy - uy*vx);
    for (let k = 0; k < 3; k++) {
      const vi = t + k;
      const key = `${Math.round(posArr[vi*3]*1e5)}_${Math.round(posArr[vi*3+1]*1e5)}_${Math.round(posArr[vi*3+2]*1e5)}`;
      let acc = smoothByKey.get(key);
      if (!acc) { acc = [0, 0, 0]; smoothByKey.set(key, acc); }
      acc[0] += nrmArr[vi*3] * area;
      acc[1] += nrmArr[vi*3+1] * area;
      acc[2] += nrmArr[vi*3+2] * area;
    }
  }
  for (const acc of smoothByKey.values()) {
    const l = Math.hypot(acc[0], acc[1], acc[2]) || 1;
    acc[0] /= l; acc[1] /= l; acc[2] /= l;
  }

  for (const v of variants) {
    const settings = {
      ...v,
      scaleU: 12,
      scaleV: 9,
      amplitude: 1.5,
      symmetricDisplacement: true,
      seamBandWidth: 0.35,
      bottomAngleLimit: 0,
      topAngleLimit: 0,
      noDownwardZ: false,
      blendNormalSmoothing: 0,
      boundaryFalloff: 0,
    };
    const out = applyDisplacement(geo, tex, tex.width, tex.height, settings, bounds);
    const outPos = out.attributes.position.array;

    const tmax = Math.max(tex.width, tex.height, 1);
    const refSettings = {
      ...settings,
      textureAspectU: tmax / tex.width,
      textureAspectV: tmax / tex.height,
    };

    let maxErr = 0;
    for (let i = 0; i < count; i++) {
      const px = posArr[i*3], py = posArr[i*3+1], pz = posArr[i*3+2];
      const key = `${Math.round(px*1e5)}_${Math.round(py*1e5)}_${Math.round(pz*1e5)}`;
      const sn = smoothByKey.get(key);
      const uv = computeUV(
        { x: px, y: py, z: pz },
        { x: sn[0], y: sn[1], z: sn[2] },
        settings.mappingMode,
        refSettings,
        bounds
      );
      let refGrey = 0;
      if (uv.triplanar) {
        for (const s of uv.samples) refGrey += refBilinear(tex.data, tex.width, tex.height, s.u, s.v) * s.w;
      } else {
        refGrey = refBilinear(tex.data, tex.width, tex.height, uv.u, uv.v);
      }
      const refDisp = (refGrey - 0.5) * settings.amplitude;
      const gotDisp = (outPos[i*3] - px) * sn[0] + (outPos[i*3+1] - py) * sn[1] + (outPos[i*3+2] - pz) * sn[2];
      const err = Math.abs(gotDisp - refDisp);
      if (err > maxErr) maxErr = err;
    }
    assert.ok(maxErr < 1e-4, `variant ${JSON.stringify(v)} max displacement error ${maxErr} >= 1e-4`);
  }
});

test('runExportPipeline produces watertight exports in both Mode 5 (Triplanar) and Mode 6 (Cubic)', async () => {
  const box = new THREE.BoxGeometry(30, 30, 30).toNonIndexed();
  const bounds = computeBounds(box);
  const tex = makeProceduralTexture(64, 64);

  for (const mappingMode of [5, 6]) {
    const res = await runExportPipeline({
      positions: new Float32Array(box.attributes.position.array),
      faceWeights: null,
      softExclude: null,
      imageData: tex,
      imgWidth: tex.width,
      imgHeight: tex.height,
      settings: {
        mappingMode,
        scaleU: 15,
        scaleV: 15,
        offsetU: 0,
        offsetV: 0,
        rotation: 22,
        rotateAroundZ: true,
        amplitude: 0.8,
        symmetricDisplacement: false,
        mappingBlend: 0.25,
        seamBandWidth: 0.35,
        bottomAngleLimit: 25,
        topAngleLimit: 0,
        noDownwardZ: false,
        blendNormalSmoothing: 2,
        boundaryFalloff: 2.0,
        boundaryFalloffCurve: 'scurve',
        refineLength: 1.5,
        regularizeEnabled: true,
        regularizeSecondPassMul: 1.1,
        maxTriangles: 3000,
        harvestFlatFaces: true,
        harvestTol: 0.005,
        smoothBottom: true,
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

    assert.ok(res && res.repairStats, `mode ${mappingMode} should return repairStats`);
    assert.equal(res.repairStats.open, 0, `mode ${mappingMode} open edges must be 0`);
    assert.equal(res.repairStats.nonManifold, 0, `mode ${mappingMode} non-manifold edges must be 0`);
    assert.equal(res.repairStats.slivers, 0, `mode ${mappingMode} slivers must be 0`);
  }
});
