/*
 * Copyright (c) 2026 Bio Mesh × BumpMesh Rebuild Contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Procedural Biomimetic Textures, 3-Stage Bio Mesh Sculptures, Companion Epiphytes,
 * and Physical Scale Reference Props (1 scene unit = 1 physical millimeter).
 */

import * as THREE from 'three';
import { CMF_MATERIALS } from '../data/assetsManifest.js';
import { buildPhotorealisticPlant } from './botanicalPlants.js';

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
 * Build Photorealistic Botanical 3D Companion Epiphytic Plant + Sphagnum Moss Pad
 * Automatically positioned onto the front-upper mounting saddle of the active substrate!
 */
export function buildCompanionPlant(plantId, substrateSizeMm = { x: 90, y: 330, z: 90 }) {
  return buildPhotorealisticPlant(plantId, substrateSizeMm);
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
