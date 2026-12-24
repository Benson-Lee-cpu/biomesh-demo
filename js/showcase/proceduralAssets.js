/*
 * Copyright (c) 2026 Bio Mesh × BumpMesh Rebuild Contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Procedural Biomimetic Textures, 3-Stage Bio Mesh Sculptures, Companion Epiphytes,
 * and Physical Scale Reference Props (1 scene unit = 1 physical millimeter).
 */

import * as THREE from 'three';
import { CMF_MATERIALS } from '../data/assetsManifest.js';

const _biomimeticMapCache = new Map();
const _deskMapCache = new Map();

// Deterministic 2D hash & value noise for seamless procedural heightmaps
function hash2(ix, iy, period = 64) {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function seamlessNoise(u, v, freq) {
  const x = u * freq;
  const y = v * freq;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, freq);
  const b = hash2(ix + 1, iy, freq);
  const c = hash2(ix, iy + 1, freq);
  const d = hash2(ix + 1, iy + 1, freq);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function seamlessVoronoi(u, v, cells) {
  const x = u * cells;
  const y = v * cells;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let d1 = 8;
  let d2 = 8;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx + 0.18 + 0.64 * hash2(ix + dx, iy + dy, cells);
      const cy = iy + dy + 0.18 + 0.64 * hash2(iy + dy + 19, ix + dx + 7, cells);
      const dist = Math.hypot(x - cx, y - cy);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }
  return { d1, edge: d2 - d1 };
}

/**
 * Generate cached 384×384 seamless Height Canvas + Sobel Normal Map + Bump Texture
 * for each of the 4 biomimetic surface textures (also rendered inside the Macro Loupe!).
 */
export function getBiomimeticTextureSet(textureId = 'camphor') {
  if (_biomimeticMapCache.has(textureId)) return _biomimeticMapCache.get(textureId);

  const N = 384;
  const heights = new Float32Array(N * N);

  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      let h = 0.5;

      if (textureId === 'frogskin') {
        // Polygonal dome tubercles separated by interconnected capillary channels
        const vor = seamlessVoronoi(u, v, 18);
        const dome = Math.max(0, 1 - Math.pow(vor.d1 * 1.45, 1.8));
        const groove = Math.min(1, vor.edge * 4.2);
        const micro = seamlessNoise(u, v, 48) * 0.12;
        h = dome * groove * 0.85 + micro;
      } else if (textureId === 'camphor') {
        // Deep vertical aged camphor bark ridges & cross fissures
        const warp = seamlessNoise(u, v, 8) * 0.08;
        const ridge1 = Math.abs(seamlessNoise(u + warp, v * 0.25, 22) * 2 - 1);
        const ridge2 = Math.abs(seamlessNoise(u * 1.3 - warp, v * 0.4, 40) * 2 - 1);
        const grain = seamlessNoise(u, v, 64) * 0.18;
        h = Math.pow(1 - ridge1, 1.6) * 0.65 + (1 - ridge2) * 0.22 + grain;
      } else if (textureId === 'cholla') {
        // Elongated vertical diamond vascular macropore relief
        const vor = seamlessVoronoi(u, v * 0.42, 14);
        const rim = Math.smoothstep ? 0 : Math.min(1, Math.max(0, (vor.d1 - 0.24) / 0.36));
        const strut = rim * rim * (3 - 2 * rim);
        const fiber = seamlessNoise(u, v * 0.3, 36) * 0.18;
        h = strut * 0.82 + fiber;
      } else {
        // 'treefern': Dense interwoven vertical aerial-root fiber bundles
        const wave = Math.sin((v * 6 + seamlessNoise(u, v, 10) * 0.7) * Math.PI * 2) * 0.03;
        const strandA = Math.sin((u + wave) * Math.PI * 2 * 28) * 0.5 + 0.5;
        const strandB = seamlessNoise(u + wave, v * 0.22, 32);
        const pore = seamlessNoise(u, v, 56) * 0.2;
        h = Math.pow(strandA * 0.55 + strandB * 0.45, 1.35) * 0.85 + pore;
      }

      heights[y * N + x] = Math.max(0, Math.min(1, h));
    }
  }

  // Heightmap canvas (also used by Macro Loupe & Before/After slider!)
  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = N;
  heightCanvas.height = N;
  const hCtx = heightCanvas.getContext('2d');
  const hImg = hCtx.createImageData(N, N);

  // Normal map canvas (Sobel gradient -> tangent-space RGB)
  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = N;
  normalCanvas.height = N;
  const nCtx = normalCanvas.getContext('2d');
  const nImg = nCtx.createImageData(N, N);

  const sample = (x, y) => heights[((y + N) % N) * N + ((x + N) % N)];
  const strength = 3.2;

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const idx = (y * N + x) * 4;
      const g = Math.round(heights[y * N + x] * 255);
      hImg.data[idx] = g;
      hImg.data[idx + 1] = g;
      hImg.data[idx + 2] = g;
      hImg.data[idx + 3] = 255;

      const tl = sample(x - 1, y - 1), t = sample(x, y - 1), tr = sample(x + 1, y - 1);
      const l  = sample(x - 1, y),                           r  = sample(x + 1, y);
      const bl = sample(x - 1, y + 1), b = sample(x, y + 1), br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);
      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      nImg.data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;
    }
  }
  hCtx.putImageData(hImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);

  const bumpMap = new THREE.CanvasTexture(heightCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 3);
  bumpMap.userData.sharedCached = true;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(3, 3);
  normalMap.userData.sharedCached = true;

  const set = { heightCanvas, normalCanvas, bumpMap, normalMap, heights, size: N };
  _biomimeticMapCache.set(textureId, set);
  return set;
}

/**
 * Generate procedural tabletop surface texture (Oak / Concrete / Walnut / Museum Plinth).
 */
export function getDeskSurfaceTexture(sceneConfig) {
  const key = sceneConfig.id;
  if (_deskMapCache.has(key)) return _deskMapCache.get(key);

  const W = 512;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');

  ctx.fillStyle = sceneConfig.deskColor;
  ctx.fillRect(0, 0, W, H);

  if (key === 'oak' || key === 'walnut') {
    // Architectural timber planks + fine grain lines
    ctx.strokeStyle = sceneConfig.deskGrainColor;
    for (let i = 0; i < 240; i++) {
      const y = (i / 240) * H;
      ctx.globalAlpha = 0.08 + (i % 7) * 0.02;
      ctx.lineWidth = 1 + (i % 3) * 0.6;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 16) {
        const wy = y + Math.sin(x * 0.018 + i * 0.7) * 3.2;
        if (x === 0) ctx.moveTo(x, wy);
        else ctx.lineTo(x, wy);
      }
      ctx.stroke();
    }
    // Subtle plank join seams
    ctx.globalAlpha = 0.18;
    ctx.lineWidth = 1.2;
    [128, 256, 384].forEach((py) => {
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(W, py);
      ctx.stroke();
    });
  } else if (key === 'concrete') {
    // Fair-faced architectural concrete clouding + formwork tie-holes
    for (let i = 0; i < 900; i++) {
      const x = (hash2(i, 3, 997) * W);
      const y = (hash2(7, i, 997) * H);
      const r = 4 + hash2(i, i, 997) * 22;
      ctx.fillStyle = i % 2 === 0 ? '#8C9093' : '#6D7073';
      ctx.globalAlpha = 0.035;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = '#5B5E61';
    ctx.strokeRect(8, 8, W - 16, H - 16);
    [[48, 48], [W - 48, 48], [48, H - 48], [W - 48, H - 48]].forEach(([cx, cy]) => {
      ctx.fillStyle = '#55585B';
      ctx.beginPath();
      ctx.arc(cx, cy, 5, 0, Math.PI * 2);
      ctx.fill();
    });
  } else {
    // Museum matte anodized plinth subtle radial sheen
    const grad = ctx.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, W * 0.65);
    grad.addColorStop(0, '#2B2F2D');
    grad.addColorStop(1, '#181A19');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.sharedCached = true;
  _deskMapCache.set(key, tex);
  return tex;
}

/**
 * Create a perforated Cholla-like tubular lattice geometry between `[y0, y1]`
 * with organic vertical ribs, macropore windows, and wall thickness!
 */
function buildPorousBioShellGeometry({
  y0,
  y1,
  rBottom,
  rTop,
  radialSegs = 56,
  heightSegs = 38,
  poreRows = 3,
  poreCols = 7,
  poreThreshold = 0.42,
  fluteAmp = 2.2,
  wallThickness = 5.5,
}) {
  const positions = [];
  const uvs = [];
  const indices = [];

  const radiusAt = (u, v) => {
    const baseR = rBottom + (rTop - rBottom) * v;
    const angle = u * Math.PI * 2;
    const flute = Math.cos(angle * poreCols + v * Math.PI * poreRows) * fluteAmp;
    const taper = Math.sin(v * Math.PI) * 3.0;
    return baseR + flute + taper;
  };

  // Pore field function: > poreThreshold means solid, <= poreThreshold means open window!
  const isSolidCell = (u, v) => {
    if (v < 0.08 || v > 0.92) return true; // Solid structural rims at joints
    const theta = u * Math.PI * 2;
    const cellVal =
      0.5 +
      0.28 * Math.cos(theta * poreCols + v * Math.PI * poreRows) +
      0.22 * Math.cos(theta * poreCols - v * Math.PI * poreRows);
    return cellVal > poreThreshold;
  };

  // Build watertight closed-ring outer + inner grid vertices (seam wraps ix -> 0 with exact shared indices)
  const stride = radialSegs;
  const innerOffset = (heightSegs + 1) * stride;

  for (let pass = 0; pass < 2; pass++) {
    const dr = pass === 0 ? 0 : -wallThickness;
    for (let iy = 0; iy <= heightSegs; iy++) {
      const v = iy / heightSegs;
      const y = y0 + (y1 - y0) * v;
      for (let ix = 0; ix < radialSegs; ix++) {
        const u = ix / radialSegs;
        const ang = u * Math.PI * 2;
        const r = Math.max(10, radiusAt(u, v) + dr);
        positions.push(Math.cos(ang) * r, y, Math.sin(ang) * r);
        uvs.push(u * 2, v * ((y1 - y0) / 90));
      }
    }
  }

  const solidGrid = Array.from({ length: heightSegs }, (_, iy) =>
    Array.from({ length: radialSegs }, (__, ix) =>
      isSolidCell((ix + 0.5) / radialSegs, (iy + 0.5) / heightSegs)
    )
  );

  const addQuad = (a, b, c, d) => {
    indices.push(a, b, d, b, c, d);
  };

  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      if (!solidGrid[iy][ix]) continue;
      const ixNext = (ix + 1) % radialSegs;
      const o00 = iy * stride + ix;
      const o10 = iy * stride + ixNext;
      const o01 = (iy + 1) * stride + ix;
      const o11 = (iy + 1) * stride + ixNext;

      const i00 = innerOffset + o00;
      const i10 = innerOffset + o10;
      const i01 = innerOffset + o01;
      const i11 = innerOffset + o11;

      // Outer & inner faces (consistent outward half-edge orientation)
      addQuad(o00, o01, o11, o10);
      addQuad(i00, i10, i11, i01);

      // Seal pore & rim side walls with exact opposite half-edges so mesh is 100% 2-manifold watertight!
      const leftSolid = solidGrid[iy][(ix - 1 + radialSegs) % radialSegs];
      const rightSolid = solidGrid[iy][ixNext];
      const downSolid = iy > 0 ? solidGrid[iy - 1][ix] : false;
      const upSolid = iy < heightSegs - 1 ? solidGrid[iy + 1][ix] : false;

      if (!leftSolid) addQuad(o01, o00, i00, i01);
      if (!rightSolid) addQuad(o10, o11, i11, i10);
      if (!downSolid) addQuad(o00, o10, i10, i00);
      if (!upSolid) addQuad(o11, o01, i01, i11);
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
 * Build internal TPMS Gyroid helical lattice + Mineral Drainage Core
 * (Revealed when Cross-Section Cutaway or Exploded View opens the column!)
 */
function buildInternalGyroidAndMineralCore(y0, y1, radius) {
  const group = new THREE.Group();
  group.name = 'Gyroid & Mineral Core';

  // 3 interwoven helical TPMS Gyroid vanes
  for (let vane = 0; vane < 3; vane++) {
    const phase = (vane * Math.PI * 2) / 3;
    const pts = [];
    const steps = 32;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const y = y0 + (y1 - y0) * t;
      const ang = phase + t * Math.PI * 4.2;
      const r = radius * 0.48;
      pts.push(new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tubeGeo = new THREE.TubeGeometry(curve, 52, radius * 0.14, 10, false);
    const tubeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#7A9A5B'),
      roughness: 0.72,
      metalness: 0.08,
    });
    const mesh = new THREE.Mesh(tubeGeo, tubeMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Central porous mineral pumice drainage core
  const coreGeo = new THREE.CylinderGeometry(radius * 0.28, radius * 0.32, (y1 - y0) * 0.9, 20, 12);
  const pos = coreGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const jitter = 1 + 0.11 * Math.sin(vx * 0.35 + vy * 0.18) * Math.cos(vz * 0.35 - vy * 0.15);
    pos.setXYZ(i, vx * jitter, vy, vz * jitter);
  }
  coreGeo.computeVertexNormals();
  const coreMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#C4BCB0'),
    roughness: 0.95,
    metalness: 0.0,
  });
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.position.y = (y0 + y1) * 0.5;
  coreMesh.castShadow = true;
  coreMesh.receiveShadow = true;
  group.add(coreMesh);

  return group;
}

/**
 * Build Procedural Bio Mesh Edition ('multi-material' H330×Ø90mm or 'mono-material' H220×Ø110mm)
 */
export function buildProceduralBioMesh(kind = 'multi-material', textureId = 'camphor') {
  const texSet = getBiomimeticTextureSet(textureId);
  const root = new THREE.Group();
  root.name = kind === 'mono-material' ? 'BioMesh-Mono-H220' : 'BioMesh-Multi-H330';

  const isMono = kind === 'mono-material';
  const totalH = isMono ? 220 : 330;
  const outerR = isMono ? 55 : 45;

  const makeMat = (cmfKey, normalScale = 0.85, useTex = true) => {
    const c = CMF_MATERIALS[cmfKey];
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(c.hex),
      roughness: c.roughness,
      metalness: c.metalness,
      normalMap: useTex ? texSet.normalMap : null,
      normalScale: new THREE.Vector2(normalScale, normalScale),
      bumpMap: useTex ? texSet.bumpMap : null,
      bumpScale: useTex ? 1.4 : 0,
    });
  };

  // 0. Detachable Micro-Perforated Drainage Tray (y = 0..16 mm)
  const trayGroup = new THREE.Group();
  trayGroup.userData = { explodeOrder: 0, explodeTotal: 5, baseY: 0, zoneId: 'tray' };

  const trayDishGeo = new THREE.CylinderGeometry(outerR + 16, outerR + 11, 14, 48);
  const trayMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#272A2C'),
    roughness: 0.65,
    metalness: 0.14,
  });
  const trayDish = new THREE.Mesh(trayDishGeo, trayMat);
  trayDish.position.y = 7;
  trayDish.castShadow = true;
  trayDish.receiveShadow = true;
  trayDish.userData.excludeFromStudioExport = true;
  trayGroup.add(trayDish);

  // Subtle Kintsugi/Phosphorescent accent rim around tray base
  const glowRingGeo = new THREE.TorusGeometry(outerR + 13.5, 1.35, 12, 56);
  glowRingGeo.rotateX(Math.PI / 2);
  const glowMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3A3F3D'),
    emissive: new THREE.Color('#E8A948'),
    emissiveIntensity: 0.0,
    roughness: 0.4,
  });
  const glowRing = new THREE.Mesh(glowRingGeo, glowMat);
  glowRing.position.y = 13.8;
  glowRing.userData.isPhosphorAccent = true;
  glowRing.userData.excludeFromStudioExport = true;
  trayGroup.add(glowRing);
  root.add(trayGroup);

  if (!isMono) {
    // 1. Lower Hydrophilic Buffer Zone (PLA-Wood #8B5A2B, y = 14..115.5 mm)
    const lowerGeo = buildPorousBioShellGeometry({
      y0: 14,
      y1: 115.5,
      rBottom: outerR + 4,
      rTop: outerR - 1,
      radialSegs: 56,
      heightSegs: 26,
      poreRows: 2,
      poreCols: 6,
      poreThreshold: 0.24, // Mostly solid moisture-buffering walls with bottom air intakes!
      fluteAmp: 2.0,
      wallThickness: 6.0,
    });
    const lowerMat = makeMat('plaWood', 0.95);
    lowerMat.userData.isHydrophilicWood = true;
    lowerMat.userData.dryColor = new THREE.Color(CMF_MATERIALS.plaWood.hex);
    lowerMat.userData.wetColor = new THREE.Color('#5E3A19');
    const lowerMesh = new THREE.Mesh(lowerGeo, lowerMat);
    lowerMesh.castShadow = true;
    lowerMesh.receiveShadow = true;
    lowerMesh.userData = { explodeOrder: 1, explodeTotal: 5, baseY: 0, zoneId: 'lower-wood' };
    root.add(lowerMesh);

    // 2. Internal Gyroid + Mineral Drainage Core (y = 22..302 mm)
    const coreGroup = buildInternalGyroidAndMineralCore(22, 302, outerR - 9);
    coreGroup.userData = { explodeOrder: 2, explodeTotal: 5, baseY: 0, zoneId: 'gyroid-core', excludeFromStudioExport: true };
    root.add(coreGroup);

    // 3. Middle 360° Breathable Lattice Zone (PLA-CF Matcha Moss #556B2F, y = 116..237.5 mm)
    const midGeo = buildPorousBioShellGeometry({
      y0: 116,
      y1: 237.5,
      rBottom: outerR - 1,
      rTop: outerR - 2,
      radialSegs: 56,
      heightSegs: 34,
      poreRows: 3.5,
      poreCols: 7,
      poreThreshold: 0.48, // High-porosity Cholla vascular windows!
      fluteAmp: 2.6,
      wallThickness: 5.2,
    });
    const midMesh = new THREE.Mesh(midGeo, makeMat('plaCf', 0.88));
    midMesh.castShadow = true;
    midMesh.receiveShadow = true;
    midMesh.userData = { explodeOrder: 3, explodeTotal: 5, baseY: 0, zoneId: 'mid-lattice' };
    root.add(midMesh);

    // 4. Upper High-Stiffness Root-Anchor Crown (PA6-CF Matte Carbon #2D3033, y = 238..330 mm)
    const topGeo = buildPorousBioShellGeometry({
      y0: 238,
      y1: 330,
      rBottom: outerR - 2,
      rTop: outerR + 3,
      radialSegs: 56,
      heightSegs: 26,
      poreRows: 2.2,
      poreCols: 6,
      poreThreshold: 0.40,
      fluteAmp: 2.4,
      wallThickness: 5.8,
    });
    const topMesh = new THREE.Mesh(topGeo, makeMat('pa6Cf', 1.15));
    topMesh.castShadow = true;
    topMesh.receiveShadow = true;
    topMesh.userData = { explodeOrder: 4, explodeTotal: 5, baseY: 0, zoneId: 'upper-carbon' };

    // Upper phosphorescent groove ring (subtle nightlight preview!)
    const topGlow = new THREE.Mesh(
      new THREE.TorusGeometry(outerR + 0.5, 1.1, 10, 48).rotateX(Math.PI / 2),
      glowMat.clone()
    );
    topGlow.position.y = 238.5;
    topGlow.userData.isPhosphorAccent = true;
    topGlow.userData.excludeFromStudioExport = true;
    topMesh.add(topGlow);

    root.add(topMesh);
  } else {
    // Mono-Material Edition (PLA-CF Matcha Moss, H 220 × Ø 110 mm)
    const coreGroup = buildInternalGyroidAndMineralCore(20, 200, outerR - 11);
    coreGroup.userData = { explodeOrder: 1, explodeTotal: 3, baseY: 0, zoneId: 'gyroid-core', excludeFromStudioExport: true };
    root.add(coreGroup);

    const monoGeo = buildPorousBioShellGeometry({
      y0: 14,
      y1: 220,
      rBottom: outerR + 3,
      rTop: outerR - 2,
      radialSegs: 58,
      heightSegs: 44,
      poreRows: 4,
      poreCols: 8,
      poreThreshold: 0.45,
      fluteAmp: 2.8,
      wallThickness: 5.8,
    });
    const monoMat = makeMat('plaCf', 1.0);
    monoMat.userData.isHydrophilicWood = true;
    monoMat.userData.dryColor = new THREE.Color('#617838');
    monoMat.userData.wetColor = new THREE.Color('#3F5023');
    const monoMesh = new THREE.Mesh(monoGeo, monoMat);
    monoMesh.castShadow = true;
    monoMesh.receiveShadow = true;
    monoMesh.userData = { explodeOrder: 2, explodeTotal: 3, baseY: 0, zoneId: 'mono-shell' };
    root.add(monoMesh);
  }

  // Count triangles for HUD display
  let tris = 0;
  root.traverse((c) => {
    if (c.isMesh && c.geometry) {
      tris += c.geometry.index ? c.geometry.index.count / 3 : c.geometry.attributes.position.count / 3;
    }
  });

  return {
    group: root,
    triangles: Math.round(tris),
    sizeMm: { x: outerR * 2, y: totalH, z: outerR * 2 },
  };
}

/**
 * Build Procedural 3D Companion Epiphytic Plant + Sphagnum Moss Pad
 * Automatically positioned onto the front-upper mounting saddle of the active substrate!
 */
export function buildCompanionPlant(plantId, substrateSizeMm = { x: 90, y: 330, z: 90 }) {
  const group = new THREE.Group();
  group.name = `CompanionPlant-${plantId}`;

  const mountY = substrateSizeMm.y * 0.62;
  const frontZ = Math.min(substrateSizeMm.z * 0.48, 66);
  group.position.set(0, mountY, frontZ);

  // Shared organic Sphagnum Moss Pad (darkens dynamically during watering simulation!)
  const mossGeo = new THREE.SphereGeometry(24, 22, 18);
  mossGeo.scale(1.15, 1.25, 0.58);
  const mPos = mossGeo.attributes.position;
  for (let i = 0; i < mPos.count; i++) {
    const vx = mPos.getX(i), vy = mPos.getY(i), vz = mPos.getZ(i);
    const n = 1 + 0.1 * Math.sin(vx * 0.35 + vy * 0.25) * Math.cos(vz * 0.4 - vy * 0.3);
    mPos.setXYZ(i, vx * n, vy * n, vz * n);
  }
  mossGeo.computeVertexNormals();
  const mossMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#8C7A4B'),
    roughness: 0.94,
    metalness: 0.0,
  });
  mossMat.userData.isSphagnumMoss = true;
  mossMat.userData.dryColor = new THREE.Color('#938052');
  mossMat.userData.wetColor = new THREE.Color('#4B3F22');

  const mossPad = new THREE.Mesh(mossGeo, mossMat);
  mossPad.castShadow = true;
  mossPad.receiveShadow = true;
  if (plantId === 'tillandsia') mossPad.scale.setScalar(0.55);
  group.add(mossPad);

  if (plantId === 'platycerium') {
    // 1. Javan Staghorn Fern (Platycerium willinckii):
    // Layered shield fronds clasping the moss pad
    const shieldColors = ['#6D8F46', '#7C9B52', '#8B7344'];
    for (let s = 0; s < 3; s++) {
      const side = s === 0 ? -1 : s === 1 ? 1 : 0;
      const shGeo = new THREE.SphereGeometry(26 + s * 2, 20, 16, 0, Math.PI * 1.15, 0.2, Math.PI * 0.72);
      shGeo.scale(1.05, 1.32, 0.55);
      const shMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(shieldColors[s]),
        roughness: 0.74,
        side: THREE.DoubleSide,
      });
      const sh = new THREE.Mesh(shGeo, shMat);
      sh.rotation.y = -Math.PI * 0.58 + side * 0.32;
      sh.rotation.z = side * 0.14;
      sh.position.set(side * 4, 4 + s * 3, 2);
      sh.castShadow = true;
      sh.receiveShadow = true;
      group.add(sh);
    }

    // Graceful bifurcated fertile antler fronds cascading downward
    const frondMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#7FA655'),
      roughness: 0.62,
      side: THREE.DoubleSide,
    });

    const addBifurcatedFrond = (angleSpread, droopLen, scaleW) => {
      const frondGroup = new THREE.Group();
      frondGroup.userData.swayable = true;
      frondGroup.userData.swayPhase = angleSpread * 3.1;

      const stemPts = [
        new THREE.Vector3(0, 2, 11),
        new THREE.Vector3(angleSpread * 16, -droopLen * 0.25, 34),
        new THREE.Vector3(angleSpread * 30, -droopLen * 0.65, 44),
      ];
      const mainCurve = new THREE.CatmullRomCurve3(stemPts);
      const mainMesh = new THREE.Mesh(new THREE.TubeGeometry(mainCurve, 18, 2.4 * scaleW, 7, false), frondMat);
      mainMesh.scale.set(1.8, 1, 0.48);
      mainMesh.castShadow = true;
      frondGroup.add(mainMesh);

      // Fork into 2 bifurcated antler tips, each splitting again!
      const tipOrigin = stemPts[2];
      [-1, 1].forEach((forkA) => {
        const midPt = tipOrigin.clone().add(new THREE.Vector3(angleSpread * 10 + forkA * 11, -droopLen * 0.28, 6));
        [-1, 1].forEach((forkB) => {
          const endPt = midPt.clone().add(new THREE.Vector3(forkA * 7 + forkB * 5.5, -droopLen * 0.26, 3));
          const lobeCurve = new THREE.CatmullRomCurve3([tipOrigin, midPt, endPt]);
          const lobe = new THREE.Mesh(new THREE.TubeGeometry(lobeCurve, 12, 1.55 * scaleW, 6, false), frondMat);
          lobe.scale.set(1.6, 1, 0.42);
          lobe.castShadow = true;
          frondGroup.add(lobe);
        });
      });
      group.add(frondGroup);
    };

    addBifurcatedFrond(-0.65, 105, 0.95);
    addBifurcatedFrond(-0.18, 128, 1.08);
    addBifurcatedFrond(0.24, 122, 1.04);
    addBifurcatedFrond(0.68, 96, 0.9);
  } else if (plantId === 'orchid') {
    // 2. Miniature Epiphytic Orchid: Silvery-green velamen aerial roots + glossy leaves + arching blooms
    const rootMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#B5C6AD'), roughness: 0.78 });
    for (let r = 0; r < 7; r++) {
      const side = r % 2 === 0 ? 1 : -1;
      const spread = (r - 3) * 8;
      const rCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 10),
        new THREE.Vector3(spread + side * 12, -18 - r * 5, 2),
        new THREE.Vector3(spread * 1.3 + side * 18, -44 - r * 8, -14),
        new THREE.Vector3(spread * 0.9 + side * 10, -76 - r * 7, -24),
      ]);
      const rMesh = new THREE.Mesh(new THREE.TubeGeometry(rCurve, 20, 1.7, 7, false), rootMat);
      rMesh.castShadow = true;
      group.add(rMesh);
    }

    // Thick elliptic orchid leaves
    const leafMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#4A7035'), roughness: 0.38 });
    [[-18, 8, -0.45], [18, 9, 0.45], [-12, -2, -0.75], [13, -1, 0.75]].forEach(([lx, ly, rotZ]) => {
      const lGeo = new THREE.SphereGeometry(18, 16, 12);
      lGeo.scale(1.35, 0.48, 0.16);
      const leaf = new THREE.Mesh(lGeo, leafMat);
      leaf.position.set(lx, ly, 15);
      leaf.rotation.set(0.32, rotZ * 0.4, rotZ);
      leaf.castShadow = true;
      group.add(leaf);
    });

    // Arching flower spike + 3 miniature Phalaenopsis blossoms
    const spikePts = [
      new THREE.Vector3(0, 6, 14),
      new THREE.Vector3(10, 48, 34),
      new THREE.Vector3(18, 72, 56),
      new THREE.Vector3(22, 62, 78),
    ];
    const spikeCurve = new THREE.CatmullRomCurve3(spikePts);
    const spikeMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#5A7A3C'), roughness: 0.55 });
    const spikeGroup = new THREE.Group();
    spikeGroup.userData.swayable = true;
    spikeGroup.userData.swayPhase = 1.2;
    spikeGroup.add(new THREE.Mesh(new THREE.TubeGeometry(spikeCurve, 24, 1.3, 6, false), spikeMat));

    const petalMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#F7F5EE'), roughness: 0.42 });
    const lipMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#D4AF37'), roughness: 0.48 });

    [0.58, 0.78, 0.96].forEach((t, idx) => {
      const pos = spikeCurve.getPoint(t);
      const flower = new THREE.Group();
      flower.position.copy(pos);
      flower.rotation.set(0.35, idx * 0.35 - 0.3, 0);
      const s = 1 - idx * 0.12;
      for (let p = 0; p < 5; p++) {
        const ang = (p / 5) * Math.PI * 2 + Math.PI / 10;
        const pGeo = new THREE.SphereGeometry(7.2 * s, 12, 10);
        pGeo.scale(0.72, 1.1, 0.18);
        const petal = new THREE.Mesh(pGeo, petalMat);
        petal.position.set(Math.cos(ang) * 6.5 * s, Math.sin(ang) * 6.5 * s, 0);
        petal.rotation.z = ang - Math.PI / 2;
        petal.castShadow = true;
        flower.add(petal);
      }
      const lip = new THREE.Mesh(new THREE.SphereGeometry(3.4 * s, 10, 8), lipMat);
      lip.position.set(0, -1.5 * s, 2.2 * s);
      flower.add(lip);
      spikeGroup.add(flower);
    });
    group.add(spikeGroup);
  } else if (plantId === 'tillandsia') {
    // 3. Silver Air Plant Cluster (Tillandsia xerographica / ionantha)
    const leafMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#9CB09E'),
      roughness: 0.86, // Velvety silver foliar trichomes
      metalness: 0.04,
    });
    const rosette = new THREE.Group();
    rosette.userData.swayable = true;
    rosette.userData.swayPhase = 0.5;
    const count = 34;
    for (let i = 0; i < count; i++) {
      const frac = i / count;
      const goldenAngle = i * 2.39996;
      const tilt = 0.25 + frac * 1.18;
      const len = 26 + frac * 34;
      const curlCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 6),
        new THREE.Vector3(Math.cos(goldenAngle) * len * 0.45 * Math.sin(tilt), Math.sin(goldenAngle) * len * 0.45 * Math.sin(tilt) + 8, 6 + Math.cos(tilt) * len * 0.5),
        new THREE.Vector3(Math.cos(goldenAngle) * len * 0.92 * Math.sin(tilt), Math.sin(goldenAngle) * len * 0.92 * Math.sin(tilt) - frac * 14, 6 + Math.cos(tilt) * len * 0.72 - frac * 12),
      ]);
      const blade = new THREE.Mesh(new THREE.TubeGeometry(curlCurve, 12, (1 - frac * 0.65) * 2.6 + 0.5, 5, false), leafMat);
      blade.castShadow = true;
      rosette.add(blade);
    }
    group.add(rosette);
  } else {
    // 4. Bryophyte Cushion Moss & Trailing String-of-Turtles Micro-Scape
    const cushionColors = ['#5E8C3E', '#73A14E', '#4C7332'];
    for (let c = 0; c < 11; c++) {
      const ang = (c / 11) * Math.PI * 2;
      const rad = 8 + (c % 3) * 8;
      const tuftGeo = new THREE.SphereGeometry(9 + (c % 4) * 2.5, 14, 12);
      tuftGeo.scale(1.1, 0.95, 0.75);
      const tuft = new THREE.Mesh(
        tuftGeo,
        new THREE.MeshStandardMaterial({ color: new THREE.Color(cushionColors[c % 3]), roughness: 0.92 })
      );
      tuft.position.set(Math.cos(ang) * rad, Math.sin(ang) * rad * 1.1, 9 + (c % 2) * 3);
      tuft.castShadow = true;
      group.add(tuft);
    }

    // Trailing micro-leaf vines
    const vineLeafMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#6F9954'), roughness: 0.52 });
    const vineStemMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#6B5842'), roughness: 0.8 });
    for (let v = 0; v < 5; v++) {
      const vx = (v - 2) * 9;
      const vLen = 70 + (v % 3) * 26;
      const vGroup = new THREE.Group();
      vGroup.userData.swayable = true;
      vGroup.userData.swayPhase = v * 0.9;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(vx, -4, 12),
        new THREE.Vector3(vx * 1.25, -vLen * 0.45, 18),
        new THREE.Vector3(vx * 1.1 + Math.sin(v) * 6, -vLen, 15),
      ]);
      vGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.7, 5, false), vineStemMat));
      for (let k = 1; k <= 7; k++) {
        const pt = curve.getPoint(k / 7.5);
        const coin = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 1.3, 12), vineLeafMat);
        coin.position.copy(pt);
        coin.position.x += (k % 2 === 0 ? 3 : -3);
        coin.rotation.set(Math.PI * 0.42, k * 0.6, 0.25);
        coin.castShadow = true;
        vGroup.add(coin);
      }
      group.add(vGroup);
    }
  }

  return group;
}

/**
 * Build Minimalist Physical Scale Reference Prop:
 * Matte Ceramic Coffee Mug (H 95 mm × Ø 82 mm) + Anodized Brass 330 mm Elevation Scale Bar
 */
export function buildScaleReferenceProp() {
  const group = new THREE.Group();
  group.name = 'PhysicalScaleReference';

  // Ceramic mug body (H 95 mm × Ø 82 mm)
  const mugGroup = new THREE.Group();
  mugGroup.position.set(148, 0, 26);

  const mugOuter = new THREE.Mesh(
    new THREE.CylinderGeometry(41, 38, 95, 36, 1, false),
    new THREE.MeshStandardMaterial({ color: new THREE.Color('#EAE5DC'), roughness: 0.36, metalness: 0.04 })
  );
  mugOuter.position.y = 47.5;
  mugOuter.castShadow = true;
  mugOuter.receiveShadow = true;
  mugGroup.add(mugOuter);

  // Dark espresso surface recessed at top
  const coffee = new THREE.Mesh(
    new THREE.CircleGeometry(36.5, 32).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: new THREE.Color('#2A1A12'), roughness: 0.18 })
  );
  coffee.position.y = 95.3;
  mugGroup.add(coffee);

  // Minimalist geometric D-handle
  const handle = new THREE.Mesh(
    new THREE.TorusGeometry(23, 4.2, 12, 28, Math.PI),
    new THREE.MeshStandardMaterial({ color: new THREE.Color('#EAE5DC'), roughness: 0.36 })
  );
  handle.rotation.z = -Math.PI / 2;
  handle.position.set(39, 48, 0);
  handle.castShadow = true;
  mugGroup.add(handle);
  group.add(mugGroup);

  // Anodized Kintsugi Gold 330 mm Architectural Scale Ruler next to substrate
  const rulerGroup = new THREE.Group();
  rulerGroup.position.set(-138, 0, -10);

  const brassMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#D4AF37'),
    roughness: 0.38,
    metalness: 0.72,
  });
  const rod = new THREE.Mesh(new THREE.BoxGeometry(2.4, 330, 2.4), brassMat);
  rod.position.y = 165;
  rod.castShadow = true;
  rulerGroup.add(rod);

  const foot = new THREE.Mesh(new THREE.CylinderGeometry(14, 15, 3, 24), brassMat);
  foot.position.y = 1.5;
  rulerGroup.add(foot);

  // Tick marks & crisp canvas height labels at 95mm (Mug), 171mm (Cholla Scan), 220mm (Mono), 330mm (Multi)
  [
    { y: 95, txt: '95mm Mug' },
    { y: 171, txt: '171mm Scan' },
    { y: 220, txt: '220mm Mono' },
    { y: 330, txt: '330mm Multi' },
  ].forEach(({ y, txt }) => {
    const tick = new THREE.Mesh(new THREE.BoxGeometry(16, 1.6, 1.6), brassMat);
    tick.position.set(8, y, 0);
    rulerGroup.add(tick);

    const c = document.createElement('canvas');
    c.width = 220;
    c.height = 56;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(26, 29, 27, 0.82)';
    if (ctx.roundRect) ctx.roundRect(4, 6, 212, 44, 10);
    else ctx.rect(4, 6, 212, 44);
    ctx.fill();
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.65)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#F4F4F0';
    ctx.font = '600 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, 110, 29);

    const spr = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false })
    );
    spr.scale.set(66, 17, 1);
    spr.position.set(-38, y, 0);
    rulerGroup.add(spr);
  });

  group.add(rulerGroup);
  return group;
}
