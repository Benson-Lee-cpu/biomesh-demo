/*
 * Copyright (c) 2026 Bio Mesh × BumpMesh Rebuild Contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * High-Resolution Photorealistic Botanical 3D Plant Builder (`botanicalPlants.js`)
 * --------------------------------------------------------------------------------
 * Rebuilds all 4 Showcase companion epiphytes from botanical reference anatomy:
 *  1. Platycerium willinckii (爪哇鹿角蕨): Crown-lobed veined shield fronds + flat
 *     velvety silvery-green dichotomously forking cascading antler fronds.
 *  2. Miniature Phalaenopsis Orchid (迷你著生蘭花): Glossy distichous paddle leaves,
 *     silvery velamen aerial roots with bright-green tips (that turn translucent green
 *     when watered!), & anatomically sculpted 5-petal + 3-lobed labellum blossoms.
 *  3. Tillandsia xerographica + T. ionantha Cluster (銀葉空氣鳳梨群生): Golden-angle
 *     rosette of wide V-channeled blades spiraling into sculptural ringlets + blushed pups.
 *  4. Leucobryum Cushion Moss + Peperomia prostrata (苔蘚微景觀／串錢海龜藤): Velvety
 *     instanced-tuft cushion moss mounds + reticulated turtle-shell trailing vines.
 */

import * as THREE from 'three';

const _botanicalTexCache = new Map();

function cachedTex(key, builder) {
  if (_botanicalTexCache.has(key)) return _botanicalTexCache.get(key);
  const res = builder();
  Object.values(res).forEach((v) => {
    if (v && v.isTexture) v.userData.sharedCached = true;
  });
  _botanicalTexCache.set(key, res);
  return res;
}

/**
 * Helper: Build a smooth, cross-sectionally profiled 3D botanical leaf/frond ribbon
 * along a CatmullRomCurve3, with width profile, V-channel cupping, twist, and crisp UVs.
 */
function buildProfiledBladeGeometry(curve, {
  lengthSegs = 22,
  widthSegs = 6,
  widthFn = (t) => 10 * Math.sin(t * Math.PI),
  cupFn = (t) => 1.5,
  twistFn = () => 0,
  thicknessCenter = 0.0,
} = {}) {
  const frames = curve.computeFrenetFrames(lengthSegs, false);
  const positions = [];
  const uvs = [];
  const indices = [];

  const pt = new THREE.Vector3();
  const sideVec = new THREE.Vector3();
  const upVec = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const tan = new THREE.Vector3();

  for (let i = 0; i <= lengthSegs; i++) {
    const t = i / lengthSegs;
    curve.getPoint(t, pt);
    curve.getTangent(t, tan).normalize();

    // Build stable ribbon frame aligned cleanly with worldUp (prevents Frenet flip!)
    sideVec.crossVectors(worldUp, tan);
    if (sideVec.lengthSq() < 1e-4) sideVec.set(1, 0, 0);
    else sideVec.normalize();
    upVec.crossVectors(tan, sideVec).normalize();

    const twist = twistFn(t);
    if (Math.abs(twist) > 1e-4) {
      sideVec.applyAxisAngle(tan, twist);
      upVec.applyAxisAngle(tan, twist);
    }

    const halfW = Math.max(0.25, widthFn(t) * 0.5);
    const cup = cupFn(t);

    for (let j = 0; j <= widthSegs; j++) {
      const u = j / widthSegs; // 0..1 across width
      const s = (u - 0.5) * 2; // -1..+1
      const crossLift = cup * (s * s) - thicknessCenter * (1 - s * s);
      const vx = pt.x + sideVec.x * (s * halfW) + upVec.x * crossLift;
      const vy = pt.y + sideVec.y * (s * halfW) + upVec.y * crossLift;
      const vz = pt.z + sideVec.z * (s * halfW) + upVec.z * crossLift;
      positions.push(vx, vy, vz);
      uvs.push(u, t);
    }
  }

  const stride = widthSegs + 1;
  for (let i = 0; i < lengthSegs; i++) {
    for (let j = 0; j < widthSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper: Convert a grayscale height canvas into a tangent-space normal map CanvasTexture.
 */
function heightCanvasToNormalTex(srcCanvas, strength = 2.6) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const sCtx = srcCanvas.getContext('2d');
  const src = sCtx.getImageData(0, 0, w, h).data;

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const oCtx = out.getContext('2d');
  const dst = oCtx.createImageData(w, h);

  const sample = (x, y) => {
    const cx = Math.max(0, Math.min(w - 1, x));
    const cy = Math.max(0, Math.min(h - 1, y));
    return src[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      let nx = -dx, ny = -dy, nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      const o = (y * w + x) * 4;
      dst.data[o] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      dst.data[o + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      dst.data[o + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      dst.data[o + 3] = 255;
    }
  }
  oCtx.putImageData(dst, 0, 0);
  const tex = new THREE.CanvasTexture(out);
  tex.userData.sharedCached = true;
  return tex;
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. PLATYCERIUM WILLINCKII (爪哇鹿角蕨) — REALISTIC BOTANICAL REBUILD
// ═════════════════════════════════════════════════════════════════════════════

function getPlatyceriumTextures() {
  return cachedTex('platycerium', () => {
    // A. Shield Frond (營養葉) — cinnamon-brown base -> fresh sage-green upper lobes + branching veins
    const sc = document.createElement('canvas');
    sc.width = 512; sc.height = 512;
    const sctx = sc.getContext('2d');
    const sg = sctx.createLinearGradient(0, 512, 0, 0);
    sg.addColorStop(0.0, '#5E3D22');
    sg.addColorStop(0.32, '#7D5832');
    sg.addColorStop(0.62, '#6E8547');
    sg.addColorStop(1.0, '#88AA64');
    sctx.fillStyle = sg;
    sctx.fillRect(0, 0, 512, 512);

    const sh = document.createElement('canvas');
    sh.width = 512; sh.height = 512;
    const shCtx = sh.getContext('2d');
    shCtx.fillStyle = '#707070';
    shCtx.fillRect(0, 0, 512, 512);

    // Radiating dichotomous vascular veins on shield frond
    for (let i = 0; i < 19; i++) {
      const a = ((i / 18) - 0.5) * 2.1;
      const drawVein = (ctx, col, w) => {
        ctx.strokeStyle = col;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(256, 512);
        const mx = 256 + Math.sin(a) * 180;
        const my = 512 - Math.cos(a) * 240;
        ctx.quadraticCurveTo(256 + Math.sin(a) * 70, 380, mx, my);
        ctx.stroke();
        // Secondary fork
        ctx.lineWidth = w * 0.6;
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + Math.sin(a - 0.25) * 165, my - Math.cos(a - 0.25) * 180);
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + Math.sin(a + 0.25) * 165, my - Math.cos(a + 0.25) * 180);
        ctx.stroke();
      };
      drawVein(sctx, 'rgba(182, 206, 148, 0.34)', 3.2);
      drawVein(shCtx, 'rgba(230, 230, 230, 0.65)', 4.0);
    }

    // B. Fertile Antler Frond (孢子葉) — frosted silvery-sage green (stellate trichomes) + subtle veins
    const fc = document.createElement('canvas');
    fc.width = 256; fc.height = 512;
    const fctx = fc.getContext('2d');
    const fg = fctx.createLinearGradient(0, 0, 0, 512);
    fg.addColorStop(0.0, '#6B8B4E');
    fg.addColorStop(0.35, '#8DAA7C'); // Iconic P. willinckii silvery trichome frost!
    fg.addColorStop(0.82, '#A7BEA0');
    fg.addColorStop(1.0, '#99AE8F');
    fctx.fillStyle = fg;
    fctx.fillRect(0, 0, 256, 512);

    const fh = document.createElement('canvas');
    fh.width = 256; fh.height = 512;
    const fhCtx = fh.getContext('2d');
    fhCtx.fillStyle = '#808080';
    fhCtx.fillRect(0, 0, 256, 512);

    // Fine longitudinal ribs & frosted stellate trichome speckling
    for (let x = 16; x < 256; x += 18) {
      fctx.strokeStyle = 'rgba(225, 238, 222, 0.22)';
      fctx.lineWidth = 2;
      fctx.beginPath();
      fctx.moveTo(x, 0);
      fctx.lineTo(x + Math.sin(x) * 4, 512);
      fctx.stroke();

      fhCtx.strokeStyle = 'rgba(210, 210, 210, 0.45)';
      fhCtx.lineWidth = 2.5;
      fhCtx.beginPath();
      fhCtx.moveTo(x, 0);
      fhCtx.lineTo(x, 512);
      fhCtx.stroke();
    }
    // Frost trichome grain
    for (let k = 0; k < 2200; k++) {
      const rx = ((k * 73) % 256);
      const ry = ((k * 137) % 512);
      fctx.fillStyle = k % 3 === 0 ? 'rgba(240,248,238,0.12)' : 'rgba(72,98,52,0.08)';
      fctx.fillRect(rx, ry, 2, 2);
    }

    const shieldMap = new THREE.CanvasTexture(sc);
    shieldMap.colorSpace = THREE.SRGBColorSpace;
    const shieldNormal = heightCanvasToNormalTex(sh, 2.4);

    const frondMap = new THREE.CanvasTexture(fc);
    frondMap.colorSpace = THREE.SRGBColorSpace;
    const frondNormal = heightCanvasToNormalTex(fh, 1.8);

    return { shieldMap, shieldNormal, frondMap, frondNormal };
  });
}

/**
 * Build a crown-lobed, curved Platycerium shield frond shell wrapping around the moss nest.
 */
function buildShieldFrondMesh(mat, { radiusX = 32, radiusY = 44, depthZ = 22, lobeAmp = 5.5, lobes = 5 } = {}) {
  const segU = 28;
  const segV = 22;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV; // 0 = bottom base, 1 = top crown margin
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU; // 0..1 across wrap angle
      const theta = (u - 0.5) * Math.PI * 1.18;
      // Upper margin has P. willinckii's characteristic scalloped crown lobes!
      const crownLobe = Math.pow(v, 2.1) * lobeAmp * (0.5 + 0.5 * Math.cos(theta * lobes * 2));
      const flare = Math.pow(v, 2.4) * 9.5;
      const profileR = Math.sin(Math.pow(v, 0.72) * Math.PI * 0.88) * 0.92 + 0.14;

      const x = Math.sin(theta) * (radiusX * profileR + flare * 0.35);
      const y = (v - 0.42) * radiusY * 1.65 + crownLobe;
      const z = Math.cos(theta) * (depthZ * profileR) + flare * 0.65 - 6;

      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  const stride = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = (iv + 1) * stride + iu;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function buildPlatyceriumWillinckii(group) {
  const tex = getPlatyceriumTextures();

  const agedShieldMat = new THREE.MeshStandardMaterial({
    map: tex.shieldMap,
    normalMap: tex.shieldNormal,
    normalScale: new THREE.Vector2(0.9, 0.9),
    color: new THREE.Color('#B58A63'), // Warm papery aged cinnamon-brown
    roughness: 0.84,
    side: THREE.DoubleSide,
  });

  const freshShieldMat = new THREE.MeshStandardMaterial({
    map: tex.shieldMap,
    normalMap: tex.shieldNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    color: new THREE.Color('#E8F2DC'),
    roughness: 0.72,
    side: THREE.DoubleSide,
  });

  // 5 layered overlapping shield fronds (older brown inner nest + fresh sage crown lobes)
  const shieldConfigs = [
    { mat: agedShieldMat, rx: 33, ry: 42, dz: 20, rotY: -0.22, rotZ: 0.08, x: -3, y: -4, z: -3, lobes: 4 },
    { mat: agedShieldMat, rx: 33, ry: 41, dz: 20, rotY: 0.24, rotZ: -0.09, x: 3, y: -5, z: -2, lobes: 4 },
    { mat: freshShieldMat, rx: 31, ry: 46, dz: 22, rotY: -0.14, rotZ: 0.05, x: -2, y: 2, z: 1, lobes: 5 },
    { mat: freshShieldMat, rx: 30, ry: 45, dz: 22, rotY: 0.16, rotZ: -0.06, x: 2, y: 3, z: 2, lobes: 5 },
    { mat: freshShieldMat, rx: 24, ry: 34, dz: 19, rotY: 0.02, rotZ: 0.0, x: 0, y: 1, z: 5, lobes: 5 },
  ];
  shieldConfigs.forEach((sc) => {
    const sh = buildShieldFrondMesh(sc.mat, {
      radiusX: sc.rx,
      radiusY: sc.ry,
      depthZ: sc.dz,
      lobes: sc.lobes,
    });
    sh.position.set(sc.x, sc.y, sc.z);
    sh.rotation.set(0.06, sc.rotY, sc.rotZ);
    group.add(sh);
  });

  // Central fuzzy silvery meristem growth bud
  const bud = new THREE.Mesh(
    new THREE.SphereGeometry(7.5, 16, 12),
    new THREE.MeshStandardMaterial({ color: new THREE.Color('#C5D4B8'), roughness: 0.95 })
  );
  bud.position.set(0, -1, 17);
  group.add(bud);

  // Velvety frosted silvery-green fertile antler frond material
  const antlerMat = new THREE.MeshStandardMaterial({
    map: tex.frondMap,
    normalMap: tex.frondNormal,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 0.78, // Matte stellate-trichome felt surface
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  // Build 8 lush dichotomously forking cascading flat antler fronds!
  const fronds = [
    { spread: -0.78, len: 112, outZ: 46, twist: -0.35, w: 14.5, yOff: 2 },
    { spread: -0.44, len: 138, outZ: 56, twist: -0.18, w: 16.5, yOff: 4 },
    { spread: -0.15, len: 152, outZ: 64, twist: -0.06, w: 17.5, yOff: 1 },
    { spread: 0.16, len: 148, outZ: 62, twist: 0.08, w: 17.0, yOff: 3 },
    { spread: 0.46, len: 132, outZ: 54, twist: 0.22, w: 16.0, yOff: 2 },
    { spread: 0.80, len: 108, outZ: 44, twist: 0.36, w: 14.0, yOff: 0 },
    { spread: -0.28, len: 120, outZ: 74, twist: -0.12, w: 15.0, yOff: -3 },
    { spread: 0.30, len: 118, outZ: 72, twist: 0.14, w: 15.0, yOff: -2 },
  ];

  fronds.forEach((f, idx) => {
    const fg = new THREE.Group();
    fg.userData.swayable = true;
    fg.userData.swayPhase = idx * 0.85;

    const p0 = new THREE.Vector3(f.spread * 5, f.yOff, 17);
    const p1 = new THREE.Vector3(f.spread * 24, f.yOff + 10, 17 + f.outZ * 0.55);
    const p2 = new THREE.Vector3(f.spread * 42, f.yOff - f.len * 0.36, 17 + f.outZ * 0.96);

    // Main strap blade (slender tapered petiole emerging naturally from growth bud, widening toward fork)
    const mainCurve = new THREE.CatmullRomCurve3([p0, p1, p2]);
    const mainGeo = buildProfiledBladeGeometry(mainCurve, {
      lengthSegs: 20,
      widthSegs: 6,
      widthFn: (t) => f.w * (0.14 + 0.86 * Math.pow(t, 0.88)),
      cupFn: (t) => 1.8 * Math.sin(t * Math.PI * 0.8 + 0.1),
      twistFn: (t) => f.twist * t,
    });
    const mainMesh = new THREE.Mesh(mainGeo, antlerMat);
    mainMesh.castShadow = true;
    mainMesh.receiveShadow = true;
    fg.add(mainMesh);

    // Primary dichotomous Y-fork (2 strap lobes) -> Secondary fork (4 cascading tapered fingers!)
    [-1, 1].forEach((fork1) => {
      const mid1 = p2.clone().add(new THREE.Vector3(
        f.spread * 12 + fork1 * 12.5,
        -f.len * 0.28,
        4 + fork1 * 3.5
      ));
      const f1Curve = new THREE.CatmullRomCurve3([
        p2.clone().lerp(p1, 0.08),
        p2.clone().lerp(mid1, 0.5).add(new THREE.Vector3(fork1 * 3, 2, 2)),
        mid1,
      ]);
      const f1Mesh = new THREE.Mesh(
        buildProfiledBladeGeometry(f1Curve, {
          lengthSegs: 12,
          widthSegs: 5,
          widthFn: (t) => f.w * (0.64 + 0.12 * Math.sin(t * Math.PI)),
          cupFn: () => 1.1,
          twistFn: (t) => f.twist + fork1 * 0.18 * t,
        }),
        antlerMat
      );
      f1Mesh.castShadow = true;
      fg.add(f1Mesh);

      // Secondary terminal antler fingers (tapered flat ribbon tips!)
      [-1, 1].forEach((fork2) => {
        const tipLen = f.len * (0.32 + (fork2 > 0 ? 0.06 : 0));
        const tipEnd = mid1.clone().add(new THREE.Vector3(
          fork1 * 8.5 + fork2 * 7.8,
          -tipLen,
          -2 + fork2 * 4.5
        ));
        const tipCtrl = mid1.clone().lerp(tipEnd, 0.52).add(new THREE.Vector3(fork2 * 3.2, 0, 5.5));
        const tipCurve = new THREE.CatmullRomCurve3([mid1, tipCtrl, tipEnd]);
        const tipMesh = new THREE.Mesh(
          buildProfiledBladeGeometry(tipCurve, {
            lengthSegs: 14,
            widthSegs: 5,
            widthFn: (t) => f.w * 0.48 * Math.sin((1 - t * 0.92) * Math.PI * 0.5 + 0.08) * (1 - Math.pow(t, 3) * 0.85),
            cupFn: () => 0.7,
            twistFn: (t) => f.twist + fork1 * 0.2 + fork2 * 0.22 * t,
          }),
          antlerMat
        );
        tipMesh.castShadow = true;
        fg.add(tipMesh);
      });
    });

    group.add(fg);
  });
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. MINIATURE PHALAENOPSIS ORCHID (迷你著生蘭花) — ANATOMICAL REBUILD
// ═════════════════════════════════════════════════════════════════════════════

function getOrchidTextures() {
  return cachedTex('orchid', () => {
    // A. Glossy waxy deep-emerald paddle leaf texture
    const lc = document.createElement('canvas');
    lc.width = 256; lc.height = 512;
    const lctx = lc.getContext('2d');
    const lg = lctx.createLinearGradient(0, 0, 0, 512);
    lg.addColorStop(0.0, '#274E1E');
    lg.addColorStop(0.5, '#376A2B');
    lg.addColorStop(1.0, '#447B34');
    lctx.fillStyle = lg;
    lctx.fillRect(0, 0, 256, 512);

    const lh = document.createElement('canvas');
    lh.width = 256; lh.height = 512;
    const lhCtx = lh.getContext('2d');
    lhCtx.fillStyle = '#888888';
    lhCtx.fillRect(0, 0, 256, 512);
    // Recessed central midrib crease
    lhCtx.fillStyle = '#383838';
    lhCtx.fillRect(122, 0, 12, 512);
    lctx.fillStyle = 'rgba(20, 44, 16, 0.32)';
    lctx.fillRect(124, 0, 8, 512);

    // Subtle parallel venation
    for (let x = 14; x < 256; x += 14) {
      lctx.strokeStyle = 'rgba(120, 175, 92, 0.14)';
      lctx.lineWidth = 1.5;
      lctx.beginPath();
      lctx.moveTo(x, 0);
      lctx.lineTo(x, 512);
      lctx.stroke();
    }

    // B. Phalaenopsis luminous white-ivory petal with delicate rose-gold throat blush
    const pc = document.createElement('canvas');
    pc.width = 256; pc.height = 256;
    const pctx = pc.getContext('2d');
    pctx.fillStyle = '#FAF8F2';
    pctx.fillRect(0, 0, 256, 256);
    const pg = pctx.createRadialGradient(128, 240, 8, 128, 220, 150);
    pg.addColorStop(0, 'rgba(225, 168, 185, 0.42)');
    pg.addColorStop(0.55, 'rgba(248, 236, 220, 0.16)');
    pg.addColorStop(1, 'rgba(255, 255, 255, 0)');
    pctx.fillStyle = pg;
    pctx.fillRect(0, 0, 256, 256);
    // Fine translucent petal veins
    for (let i = -5; i <= 5; i++) {
      pctx.strokeStyle = 'rgba(218, 178, 190, 0.25)';
      pctx.lineWidth = 1.4;
      pctx.beginPath();
      pctx.moveTo(128, 256);
      pctx.quadraticCurveTo(128 + i * 24, 140, 128 + i * 20, 12);
      pctx.stroke();
    }

    // C. Golden-amber & magenta-speckled Labellum (Lip)
    const lipC = document.createElement('canvas');
    lipC.width = 256; lipC.height = 256;
    const lipCtx = lipC.getContext('2d');
    const lipG = lipCtx.createLinearGradient(0, 256, 0, 0);
    lipG.addColorStop(0, '#E8A828');
    lipG.addColorStop(0.5, '#F2C94C');
    lipG.addColorStop(0.85, '#C94B72');
    lipG.addColorStop(1, '#9E2A52');
    lipCtx.fillStyle = lipG;
    lipCtx.fillRect(0, 0, 256, 256);
    // Crimson tiger-stripes & nectar guide speckles
    lipCtx.fillStyle = '#8A1C42';
    for (let s = 0; s < 38; s++) {
      const sx = 52 + ((s * 43) % 152);
      const sy = 50 + ((s * 67) % 160);
      lipCtx.beginPath();
      lipCtx.ellipse(sx, sy, 4.5, 2.5, 0.3, 0, Math.PI * 2);
      lipCtx.fill();
    }

    const leafMap = new THREE.CanvasTexture(lc);
    leafMap.colorSpace = THREE.SRGBColorSpace;
    const leafNormal = heightCanvasToNormalTex(lh, 2.2);
    const petalMap = new THREE.CanvasTexture(pc);
    petalMap.colorSpace = THREE.SRGBColorSpace;
    const lipMap = new THREE.CanvasTexture(lipC);
    lipMap.colorSpace = THREE.SRGBColorSpace;

    return { leafMap, leafNormal, petalMap, lipMap };
  });
}

function buildPhalaenopsisBlossom(petalMat, lipMat, scale = 1.0) {
  const flower = new THREE.Group();

  const makeCurvedPetal = (len, maxW, cup, arch) => {
    const c = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, len * 0.55, arch),
      new THREE.Vector3(0, len, arch * 0.45),
    ]);
    return buildProfiledBladeGeometry(c, {
      lengthSegs: 12,
      widthSegs: 6,
      widthFn: (t) => maxW * Math.sin(Math.pow(t, 0.72) * Math.PI),
      cupFn: (t) => cup * Math.sin(t * Math.PI),
    });
  };

  // Back Layer: 1 Dorsal Sepal + 2 Lateral Sepals
  const sepalGeo = makeCurvedPetal(18.5 * scale, 11.5 * scale, -1.2 * scale, -2.5 * scale);
  [0, (Math.PI * 2) / 3 + 0.14, -(Math.PI * 2) / 3 - 0.14].forEach((ang) => {
    const s = new THREE.Mesh(sepalGeo, petalMat);
    s.rotation.z = ang;
    s.position.z = -0.8 * scale;
    s.castShadow = true;
    flower.add(s);
  });

  // Front Layer: 2 Broad Butterfly-Wing Lateral Petals
  const wingGeo = makeCurvedPetal(20.5 * scale, 18.5 * scale, 1.4 * scale, 1.8 * scale);
  [-1, 1].forEach((side) => {
    const w = new THREE.Mesh(wingGeo, petalMat);
    w.rotation.z = side * (Math.PI * 0.46);
    w.rotation.y = side * -0.16;
    w.position.z = 0.6 * scale;
    w.castShadow = true;
    flower.add(w);
  });

  // 3-Lobed Sculpted Labellum (Lip) + Central Column
  const lipMidGeo = makeCurvedPetal(12.5 * scale, 8.2 * scale, 2.2 * scale, 4.5 * scale);
  const lipMid = new THREE.Mesh(lipMidGeo, lipMat);
  lipMid.rotation.z = Math.PI;
  lipMid.rotation.x = 0.42;
  lipMid.position.set(0, -1 * scale, 2.2 * scale);
  flower.add(lipMid);

  [-1, 1].forEach((side) => {
    const cheek = new THREE.Mesh(
      makeCurvedPetal(7.5 * scale, 5.2 * scale, 1.5 * scale, 2.5 * scale),
      lipMat
    );
    cheek.rotation.z = side * 1.1;
    cheek.rotation.x = 0.65;
    cheek.position.set(side * 1.5 * scale, -1.5 * scale, 2.5 * scale);
    flower.add(cheek);
  });

  // White waxy central column
  const col = new THREE.Mesh(
    new THREE.CapsuleGeometry(1.8 * scale, 3.5 * scale, 6, 10),
    petalMat
  );
  col.rotation.x = Math.PI * 0.42;
  col.position.set(0, 1.0 * scale, 3.2 * scale);
  flower.add(col);

  return flower;
}

function buildMiniatureOrchid(group) {
  const tex = getOrchidTextures();

  // 1. Sinuous Silvery-White Velamen Aerial Roots with Vibrant Chlorophyll-Green Growing Tips!
  //    Bonus realism: tagged `isVelamenRoot` so watering simulation turns dry silvery velamen -> translucent wet green!
  const velamenMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#CDD5CA'),
    roughness: 0.84,
    metalness: 0.02,
  });
  velamenMat.userData.isVelamenRoot = true;
  velamenMat.userData.dryColor = new THREE.Color('#CFD7CC');
  velamenMat.userData.wetColor = new THREE.Color('#5A8D42');

  const rootTipMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#74B84A'),
    roughness: 0.36,
  });

  const rootSpecs = [
    { side: -1, y0: -4, len: 82, wrap: -38, zBack: -28 },
    { side: -1, y0: -10, len: 68, wrap: -28, zBack: -18 },
    { side: -1, y0: 2, len: 56, wrap: -44, zBack: -32 },
    { side: -0.4, y0: -12, len: 92, wrap: -14, zBack: -8 },
    { side: 0.3, y0: -14, len: 88, wrap: 12, zBack: -6 },
    { side: 1, y0: -6, len: 78, wrap: 36, zBack: -26 },
    { side: 1, y0: 4, len: 62, wrap: 42, zBack: -30 },
    { side: 1, y0: -12, len: 72, wrap: 24, zBack: -15 },
    { side: -0.7, y0: -8, len: 52, wrap: -22, zBack: 10 }, // Free aerial root reaching into air
    { side: 0.8, y0: -9, len: 48, wrap: 26, zBack: 12 },
  ];

  rootSpecs.forEach((r, idx) => {
    const pts = [
      new THREE.Vector3(r.side * 4, r.y0, 8),
      new THREE.Vector3(r.wrap * 0.55, r.y0 - r.len * 0.28, 6 + r.zBack * 0.35),
      new THREE.Vector3(r.wrap * 0.92, r.y0 - r.len * 0.65, r.zBack * 0.82),
      new THREE.Vector3(r.wrap * 0.78 + Math.sin(idx) * 6, r.y0 - r.len, r.zBack),
    ];
    const rCurve = new THREE.CatmullRomCurve3(pts);
    const rGeo = new THREE.TubeGeometry(rCurve, 22, 1.85, 8, false);
    const rMesh = new THREE.Mesh(rGeo, velamenMat);
    rMesh.castShadow = true;
    group.add(rMesh);

    // Distinct bright-green active growing root cap!
    const tipPos = rCurve.getPoint(1);
    const tipTan = rCurve.getTangent(1);
    const cap = new THREE.Mesh(new THREE.CapsuleGeometry(1.75, 4.2, 6, 8), rootTipMat);
    cap.position.copy(tipPos);
    cap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tipTan);
    group.add(cap);
  });

  // 2. 5 Fleshy Glossy Distichous Paddle Leaves (with recessed V-midrib!)
  const leafMat = new THREE.MeshStandardMaterial({
    map: tex.leafMap,
    normalMap: tex.leafNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.28, // Waxy glossy orchid cuticle
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  const leaves = [
    { side: -1, len: 76, maxW: 30, lift: 18, outZ: 34, droop: -10, roll: -0.22 },
    { side: 1, len: 78, maxW: 31, lift: 22, outZ: 32, droop: -8, roll: 0.22 },
    { side: -1, len: 64, maxW: 26, lift: 6, outZ: 42, droop: -18, roll: -0.14 },
    { side: 1, len: 62, maxW: 25, lift: 8, outZ: 40, droop: -16, roll: 0.14 },
    { side: 0.15, len: 52, maxW: 22, lift: 26, outZ: 28, droop: 4, roll: 0.05 },
  ];

  leaves.forEach((lf) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 2, 12),
      new THREE.Vector3(lf.side * lf.len * 0.45, lf.lift, 12 + lf.outZ * 0.65),
      new THREE.Vector3(lf.side * lf.len * 0.92, lf.lift + lf.droop, 12 + lf.outZ),
    ]);
    const geo = buildProfiledBladeGeometry(curve, {
      lengthSegs: 18,
      widthSegs: 8,
      widthFn: (t) => lf.maxW * Math.pow(Math.sin(t * Math.PI * 0.94 + 0.06), 0.72),
      cupFn: (t) => 3.8 * Math.sin(t * Math.PI),
      twistFn: (t) => lf.roll * t,
    });
    const m = new THREE.Mesh(geo, leafMat);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  });

  // 3. Graceful Arching Inflorescence Spike + 5 Anatomically Sculpted Blossoms + 2 Buds
  const spikeGroup = new THREE.Group();
  spikeGroup.userData.swayable = true;
  spikeGroup.userData.swayPhase = 1.1;

  const spikeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(2, 6, 14),
    new THREE.Vector3(18, 42, 34),
    new THREE.Vector3(44, 58, 58),
    new THREE.Vector3(68, 48, 78),
    new THREE.Vector3(82, 26, 94),
  ]);
  const stemMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#3F622E'), roughness: 0.48 });
  const stemMesh = new THREE.Mesh(new THREE.TubeGeometry(spikeCurve, 32, 1.45, 8, false), stemMat);
  stemMesh.castShadow = true;
  spikeGroup.add(stemMesh);

  const petalMat = new THREE.MeshStandardMaterial({
    map: tex.petalMap,
    roughness: 0.44,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const lipMat = new THREE.MeshStandardMaterial({
    map: tex.lipMap,
    roughness: 0.38,
    side: THREE.DoubleSide,
  });

  // 5 alternating moth-orchid blossoms along upper half of arching raceme
  [
    { t: 0.46, side: -1, sc: 1.05 },
    { t: 0.59, side: 1, sc: 1.02 },
    { t: 0.72, side: -1, sc: 0.96 },
    { t: 0.84, side: 1, sc: 0.88 },
    { t: 0.93, side: -1, sc: 0.78 },
  ].forEach((b) => {
    const pt = spikeCurve.getPoint(b.t);
    // Short pedicel stalk from main stem to blossom
    const pedEnd = pt.clone().add(new THREE.Vector3(b.side * 9, -2, 8));
    const ped = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.LineCurve3(pt, pedEnd), 4, 0.75, 5, false),
      stemMat
    );
    spikeGroup.add(ped);

    const fl = buildPhalaenopsisBlossom(petalMat, lipMat, b.sc);
    fl.position.copy(pedEnd);
    fl.rotation.set(0.24, b.side * 0.42, b.side * -0.12);
    spikeGroup.add(fl);
  });

  // 2 unopened pearlescent buds at spike tip
  [0.98, 1.0].forEach((t, idx) => {
    const bud = new THREE.Mesh(
      new THREE.SphereGeometry(4.2 - idx * 0.9, 12, 10),
      new THREE.MeshStandardMaterial({ color: new THREE.Color('#DDE6CF'), roughness: 0.42 })
    );
    bud.scale.set(0.85, 1.25, 0.85);
    bud.position.copy(spikeCurve.getPoint(t)).add(new THREE.Vector3(idx * 4, -3 - idx * 3, 4));
    spikeGroup.add(bud);
  });

  group.add(spikeGroup);
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. TILLANDSIA XEROGRAPHICA + IONANTHA CLUSTER (銀葉空氣鳳梨群生)
// ═════════════════════════════════════════════════════════════════════════════

function getTillandsiaTextures() {
  return cachedTex('tillandsia', () => {
    const buildLeafMap = (blushTip = false) => {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 512;
      const ctx = c.getContext('2d');
      const g = ctx.createLinearGradient(0, 0, 0, 512);
      g.addColorStop(0.0, '#E0E5DC'); // Pale silvery-cream bulbous base
      g.addColorStop(0.28, '#BDCBBE'); // Iconic velvety trichome silver-sage
      g.addColorStop(0.76, blushTip ? '#C9A8AA' : '#A9BCA8');
      g.addColorStop(1.0, blushTip ? '#D68C94' : '#9EB39E');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 512);

      // Fine longitudinal velvety trichome striae
      for (let x = 4; x < 128; x += 6) {
        ctx.strokeStyle = x % 12 === 0 ? 'rgba(245, 250, 244, 0.25)' : 'rgba(92, 114, 96, 0.14)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, 512);
        ctx.stroke();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };

    const h = document.createElement('canvas');
    h.width = 128; h.height = 256;
    const hCtx = h.getContext('2d');
    hCtx.fillStyle = '#808080';
    hCtx.fillRect(0, 0, 128, 256);
    for (let x = 6; x < 128; x += 8) {
      hCtx.fillStyle = '#A8A8A8';
      hCtx.fillRect(x, 0, 2, 256);
    }

    return {
      silverMap: buildLeafMap(false),
      blushMap: buildLeafMap(true),
      leafNormal: heightCanvasToNormalTex(h, 1.5),
    };
  });
}

function buildXerographicaRosette(mat, { bladeCount = 44, scale = 1.0, curlStrength = 1.0 } = {}) {
  const rosette = new THREE.Group();
  const goldenAngle = 2.3999632;

  for (let i = 0; i < bladeCount; i++) {
    const frac = i / (bladeCount - 1); // 0 = inner upright funnel, 1 = outer curling sculptural skirt
    const phi = i * goldenAngle;

    const len = (32 + frac * 62) * scale;
    const baseW = (7.5 + frac * 9.5) * scale;
    const elevStart = 1.38 - frac * 0.92; // Inner leaves upright, outer leaves fountain outward
    const curlArc = (0.35 + frac * 2.15) * curlStrength; // Outer blades spiral dramatically downward & inward!

    const pts = [];
    const steps = 10;
    const dirX = Math.cos(phi);
    const dirY = Math.sin(phi);

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const pitch = elevStart - t * t * curlArc * 1.45;
      const rStep = len * t;
      // Compute spiraling radial-forward projection in rosette local frame (+Z is outward from mount!)
      const radialOut = Math.cos(pitch) * rStep * 0.72 + Math.sin(t * Math.PI) * 6 * frac * scale;
      const forwardZ = Math.sin(pitch) * rStep * 0.65 + (1 - frac) * 10 * scale;
      // Add subtle side ribbon wave at curling tip
      const sideWave = Math.sin(t * Math.PI * 1.5 + i) * 5.5 * frac * t * scale;
      const px = dirX * radialOut - dirY * sideWave;
      const py = dirY * radialOut + dirX * sideWave - Math.pow(t, 2.2) * 16 * frac * scale;
      const pz = forwardZ + 4 * scale;
      pts.push(new THREE.Vector3(px, py, pz));
    }

    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = buildProfiledBladeGeometry(curve, {
      lengthSegs: 16,
      widthSegs: 5,
      widthFn: (t) => baseW * Math.pow(1 - t * 0.92, 1.15),
      cupFn: (t) => 2.8 * scale * (1 - t * 0.75), // Characteristic V-channel water funnel!
      twistFn: (t) => (i % 2 === 0 ? 1 : -1) * 0.45 * frac * t * t,
    });
    const blade = new THREE.Mesh(geo, mat);
    blade.castShadow = true;
    blade.receiveShadow = true;
    rosette.add(blade);
  }

  return rosette;
}

function buildTillandsiaCluster(group) {
  const tex = getTillandsiaTextures();
  const silverMat = new THREE.MeshStandardMaterial({
    map: tex.silverMap,
    normalMap: tex.leafNormal,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughness: 0.88, // Frosted velvety trichome matte
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const blushMat = new THREE.MeshStandardMaterial({
    map: tex.blushMap,
    normalMap: tex.leafNormal,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughness: 0.84,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  // Main sculptural Tillandsia xerographica ("Queen of Air Plants")
  const mainRosette = buildXerographicaRosette(silverMat, {
    bladeCount: 44,
    scale: 1.0,
    curlStrength: 1.08,
  });
  mainRosette.position.set(0, 6, 8);
  mainRosette.rotation.x = 0.28;
  mainRosette.userData.swayable = true;
  mainRosette.userData.swayPhase = 0.4;
  group.add(mainRosette);

  // 2 Blushed Tillandsia ionantha Pups flanking the base for natural cluster depth!
  const pupLeft = buildXerographicaRosette(blushMat, {
    bladeCount: 24,
    scale: 0.48,
    curlStrength: 0.42,
  });
  pupLeft.position.set(-28, -14, 4);
  pupLeft.rotation.set(0.35, -0.55, 0.25);
  group.add(pupLeft);

  const pupRight = buildXerographicaRosette(blushMat, {
    bladeCount: 22,
    scale: 0.44,
    curlStrength: 0.38,
  });
  pupRight.position.set(27, -10, 5);
  pupRight.rotation.set(0.28, 0.58, -0.22);
  group.add(pupRight);
}

// ═════════════════════════════════════════════════════════════════════════════
// 4. LEUCOBRYUM CUSHION MOSS + PEPEROMIA PROSTRATA (苔蘚微景觀／海龜藤)
// ═════════════════════════════════════════════════════════════════════════════

function getMossAndTurtleTextures() {
  return cachedTex('mossTurtle', () => {
    // A. Lush velvety Leucobryum cushion moss texture + stippled micro-bump
    const mc = document.createElement('canvas');
    mc.width = 256; mc.height = 256;
    const mctx = mc.getContext('2d');
    mctx.fillStyle = '#4B7832';
    mctx.fillRect(0, 0, 256, 256);

    const mh = document.createElement('canvas');
    mh.width = 256; mh.height = 256;
    const mhCtx = mh.getContext('2d');
    mhCtx.fillStyle = '#606060';
    mhCtx.fillRect(0, 0, 256, 256);

    const palette = ['#355922', '#4D7C32', '#649840', '#7EB252', '#95C16A'];
    for (let i = 0; i < 4200; i++) {
      const x = ((i * 73 + (i >> 3) * 19) % 256);
      const y = ((i * 139 + (i >> 2) * 31) % 256);
      const r = 1.4 + (i % 3) * 0.9;
      mctx.fillStyle = palette[i % palette.length];
      mctx.beginPath();
      mctx.arc(x, y, r, 0, Math.PI * 2);
      mctx.fill();

      const gVal = 95 + (i % 5) * 34;
      mhCtx.fillStyle = `rgb(${gVal},${gVal},${gVal})`;
      mhCtx.fillRect(x, y, r * 1.4, r * 1.4);
    }

    // B. Authentic Peperomia prostrata ("String of Turtles") reticulated turtle-shell leaf texture!
    const tc = document.createElement('canvas');
    tc.width = 256; tc.height = 256;
    const tctx = tc.getContext('2d');
    // Silvery-pale jade mosaic base
    const tg = tctx.createRadialGradient(128, 128, 14, 128, 128, 126);
    tg.addColorStop(0.0, '#A6C296');
    tg.addColorStop(0.72, '#8EB07E');
    tg.addColorStop(1.0, '#4E6B3E');
    tctx.fillStyle = tg;
    tctx.fillRect(0, 0, 256, 256);

    // Dark emerald-burgundy camptodromous curved turtle-shell mosaic veining!
    tctx.strokeStyle = '#334C27';
    tctx.lineWidth = 10;
    // Outer ring border
    tctx.beginPath();
    tctx.arc(128, 128, 114, 0, Math.PI * 2);
    tctx.stroke();

    // Central spine + 3 curved cross-ribs creating the iconic hexagonal turtle scutes
    tctx.lineWidth = 8.5;
    tctx.beginPath();
    tctx.moveTo(128, 18);
    tctx.lineTo(128, 238);
    tctx.stroke();

    [-52, 0, 52].forEach((dy) => {
      tctx.beginPath();
      tctx.moveTo(22, 128 + dy);
      tctx.quadraticCurveTo(128, 110 + dy, 234, 128 + dy);
      tctx.stroke();
    });
    // Diagonal scute polygons
    tctx.lineWidth = 6.5;
    tctx.strokeStyle = '#3E5931';
    tctx.beginPath();
    tctx.moveTo(64, 46); tctx.lineTo(94, 128); tctx.lineTo(64, 210);
    tctx.moveTo(192, 46); tctx.lineTo(162, 128); tctx.lineTo(192, 210);
    tctx.stroke();

    const mossMap = new THREE.CanvasTexture(mc);
    mossMap.colorSpace = THREE.SRGBColorSpace;
    mossMap.wrapS = mossMap.wrapT = THREE.RepeatWrapping;
    const mossNormal = heightCanvasToNormalTex(mh, 2.8);
    mossNormal.wrapS = mossNormal.wrapT = THREE.RepeatWrapping;

    const turtleMap = new THREE.CanvasTexture(tc);
    turtleMap.colorSpace = THREE.SRGBColorSpace;

    return { mossMap, mossNormal, turtleMap };
  });
}

function buildMossMicroScape(group) {
  const tex = getMossAndTurtleTextures();

  // 1. Multi-layered Leucobryum Cushion Moss Mounds (reacts to watering wetness!)
  const mossMat = new THREE.MeshStandardMaterial({
    map: tex.mossMap,
    normalMap: tex.mossNormal,
    normalScale: new THREE.Vector2(1.15, 1.15),
    color: new THREE.Color('#D4E6C2'),
    roughness: 0.94,
  });
  mossMat.userData.isSphagnumMoss = true;
  mossMat.userData.dryColor = new THREE.Color('#D4E6C2');
  mossMat.userData.wetColor = new THREE.Color('#6F944C');

  const moundSpecs = [
    { x: 0, y: 4, z: 8, rx: 24, ry: 22, rz: 15 },
    { x: -18, y: 14, z: 4, rx: 16, ry: 14, rz: 12 },
    { x: 18, y: 12, z: 5, rx: 17, ry: 15, rz: 12 },
    { x: -20, y: -10, z: 6, rx: 18, ry: 16, rz: 13 },
    { x: 19, y: -12, z: 6, rx: 16, ry: 15, rz: 12 },
    { x: 0, y: 24, z: 2, rx: 15, ry: 12, rz: 11 },
    { x: 0, y: -20, z: 7, rx: 18, ry: 13, rz: 12 },
  ];

  moundSpecs.forEach((m, idx) => {
    const g = new THREE.SphereGeometry(1, 20, 16);
    g.scale(m.rx, m.ry, m.rz);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
      const lump = 1 + 0.08 * Math.sin(vx * 0.4 + idx) * Math.cos(vy * 0.4 - vz * 0.3);
      pos.setXYZ(i, vx * lump, vy * lump, vz * lump);
    }
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, mossMat);
    mesh.position.set(m.x, m.y, m.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  });

  // 2. 220 Instanced Micro-Moss Gametophyte Tufts across the cushions for velvety botanical fuzz!
  const tuftGeo = new THREE.ConeGeometry(1.1, 4.6, 5);
  tuftGeo.translate(0, 2.3, 0);
  const tuftMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#7EB252'), roughness: 0.92 });
  const tuftInst = new THREE.InstancedMesh(tuftGeo, tuftMat, 220);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 220; i++) {
    const m = moundSpecs[i % moundSpecs.length];
    const theta = ((i * 2.39996) % (Math.PI * 2));
    const phi = Math.acos(1 - ((i * 0.61803) % 0.72));
    const sx = Math.sin(phi) * Math.cos(theta);
    const sy = Math.sin(phi) * Math.sin(theta);
    const sz = Math.cos(phi);
    dummy.position.set(m.x + sx * m.rx * 0.92, m.y + sy * m.ry * 0.92, m.z + sz * m.rz * 0.92);
    dummy.lookAt(m.x + sx * 80, m.y + sy * 80, m.z + sz * 80);
    dummy.rotateX(Math.PI / 2);
    const sc = 0.75 + (i % 5) * 0.14;
    dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix();
    tuftInst.setMatrixAt(i, dummy.matrix);
  }
  tuftInst.instanceMatrix.needsUpdate = true;
  group.add(tuftInst);

  // 3. 9 Cascading Peperomia prostrata ("String of Turtles") Vines with Textured Turtle-Shell Leaves!
  const stemMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#7C4C42'), roughness: 0.75 });
  const turtleLeafMat = new THREE.MeshStandardMaterial({
    map: tex.turtleMap,
    roughness: 0.42, // Plump semi-succulent sheen
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  // Slightly domed semi-succulent coin leaf geometry
  const coinGeo = new THREE.SphereGeometry(5.2, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6);
  coinGeo.scale(1.0, 0.34, 1.08);

  for (let v = 0; v < 9; v++) {
    const vx = (v - 4) * 7.2;
    const vy0 = 12 - Math.abs(v - 4) * 3.5;
    const len = 76 + ((v * 23) % 52);
    const vGroup = new THREE.Group();
    vGroup.userData.swayable = true;
    vGroup.userData.swayPhase = v * 0.72;

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(vx * 0.7, vy0, 14),
      new THREE.Vector3(vx * 1.05, vy0 - len * 0.35, 22 + (v % 3) * 3),
      new THREE.Vector3(vx * 1.15 + Math.sin(v * 1.3) * 6, vy0 - len * 0.72, 20),
      new THREE.Vector3(vx * 1.02 + Math.cos(v) * 7, vy0 - len, 17),
    ]);
    const stem = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.62, 5, false), stemMat);
    stem.castShadow = true;
    vGroup.add(stem);

    const leafCount = 9 + (v % 4);
    for (let k = 1; k <= leafCount; k++) {
      const t = k / (leafCount + 0.5);
      const pt = curve.getPoint(t);
      const side = k % 2 === 0 ? 1 : -1;
      const leaf = new THREE.Mesh(coinGeo, turtleLeafMat);
      leaf.position.copy(pt).add(new THREE.Vector3(side * 3.6, 0, 1.8));
      leaf.rotation.set(Math.PI * 0.44 + (k % 3) * 0.06, side * 0.35, side * -0.2);
      const s = (0.72 + (1 - t * 0.32) * 0.42);
      leaf.scale.setScalar(s);
      leaf.castShadow = true;
      vGroup.add(leaf);
    }
    group.add(vGroup);
  }

  // 4. 4 Dainty Miniature Fern Fronds crowning the moss landscape
  const miniFernMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#5E963C'),
    roughness: 0.62,
    side: THREE.DoubleSide,
  });
  [-0.7, -0.22, 0.28, 0.75].forEach((ang, idx) => {
    const fCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(ang * 8, 18, 10),
      new THREE.Vector3(ang * 26, 44 + (idx % 2) * 8, 22),
      new THREE.Vector3(ang * 44, 52 + (idx % 2) * 6, 36),
    ]);
    const blade = new THREE.Mesh(
      buildProfiledBladeGeometry(fCurve, {
        lengthSegs: 16,
        widthSegs: 4,
        widthFn: (t) => 15 * Math.sin(t * Math.PI) * (0.65 + 0.35 * Math.abs(Math.sin(t * Math.PI * 9))),
        cupFn: () => 1.0,
      }),
      miniFernMat
    );
    blade.castShadow = true;
    group.add(blade);
  });
}

// ═════════════════════════════════════════════════════════════════════════════
// PUBLIC ENTRY POINT
// ═════════════════════════════════════════════════════════════════════════════

export function buildPhotorealisticPlant(plantId, substrateSizeMm = { x: 90, y: 330, z: 90 }) {
  const group = new THREE.Group();
  group.name = `PhotorealisticPlant-${plantId}`;

  const mountY = substrateSizeMm.y * 0.61;
  const frontZ = Math.min(substrateSizeMm.z * 0.46, 62);
  group.position.set(0, mountY, frontZ);

  // Subtle organic sphagnum moss mounting core tucked behind the plant base
  const mossTex = getMossAndTurtleTextures();
  const baseMossMat = new THREE.MeshStandardMaterial({
    map: mossTex.mossMap,
    normalMap: mossTex.mossNormal,
    normalScale: new THREE.Vector2(1.0, 1.0),
    color: new THREE.Color('#B7A36E'),
    roughness: 0.95,
  });
  baseMossMat.userData.isSphagnumMoss = true;
  baseMossMat.userData.dryColor = new THREE.Color('#B7A36E');
  baseMossMat.userData.wetColor = new THREE.Color('#5A4C2A');

  if (plantId !== 'moss') {
    const padGeo = new THREE.SphereGeometry(21, 20, 16);
    padGeo.scale(1.15, 1.22, 0.56);
    const pad = new THREE.Mesh(padGeo, baseMossMat);
    if (plantId === 'tillandsia') pad.scale.setScalar(0.5);
    pad.castShadow = true;
    pad.receiveShadow = true;
    group.add(pad);
  }

  if (plantId === 'platycerium') {
    buildPlatyceriumWillinckii(group);
  } else if (plantId === 'orchid') {
    buildMiniatureOrchid(group);
  } else if (plantId === 'tillandsia') {
    buildTillandsiaCluster(group);
  } else {
    buildMossMicroScape(group);
  }

  return group;
}
