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
const _wallMapCache = new Map();
const _envMiscCache = new Map();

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
 * Generate high-craft 1024×1024 PBR tabletop maps (Albedo + directional Roughness + Bump)
 * for Oak / Concrete / Walnut / Museum Plinth so grazing window & lamp light pulls satin reflection.
 */
export function getDeskPBRMaps(sceneConfig) {
  const key = sceneConfig.id;
  if (_deskMapCache.has(key)) return _deskMapCache.get(key);

  const W = 1024;
  const H = 1024;
  const colCanvas = document.createElement('canvas');
  colCanvas.width = W;
  colCanvas.height = H;
  const ctx = colCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = W;
  roughCanvas.height = H;
  const rCtx = roughCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = W;
  bumpCanvas.height = H;
  const bCtx = bumpCanvas.getContext('2d');

  ctx.fillStyle = sceneConfig.deskColor;
  ctx.fillRect(0, 0, W, H);

  if (key === 'oak' || key === 'walnut') {
    // Base satin-matte wood roughness (~0.52) and neutral bump
    rCtx.fillStyle = 'rgb(138,138,138)';
    rCtx.fillRect(0, 0, W, H);
    bCtx.fillStyle = 'rgb(132,132,132)';
    bCtx.fillRect(0, 0, W, H);

    // 4 subtle plank tonal bands
    const plankH = H / 4;
    const plankTints = key === 'oak'
      ? ['rgba(255,244,225,0.06)', 'rgba(130,96,60,0.05)', 'rgba(255,248,236,0.04)', 'rgba(120,86,52,0.06)']
      : ['rgba(90,62,40,0.08)', 'rgba(30,18,10,0.08)', 'rgba(110,78,50,0.06)', 'rgba(26,15,9,0.09)'];
    for (let p = 0; p < 4; p++) {
      ctx.fillStyle = plankTints[p];
      ctx.fillRect(0, p * plankH, W, plankH);
      const rTone = 122 + (p % 3) * 14;
      rCtx.fillStyle = `rgb(${rTone},${rTone},${rTone})`;
      rCtx.fillRect(0, p * plankH, W, plankH);
    }

    // Fine cathedral wood grain + open pore striations (roughness 0.38..0.68)
    for (let i = 0; i < 420; i++) {
      const y = (i / 420) * H;
      const plankIdx = Math.floor(y / plankH);
      const seed = plankIdx * 17.3 + i * 0.61;
      const isDeepPore = i % 9 === 0;
      ctx.strokeStyle = sceneConfig.deskGrainColor;
      ctx.globalAlpha = isDeepPore ? 0.22 : (0.06 + (i % 7) * 0.018);
      ctx.lineWidth = isDeepPore ? 1.8 : (0.8 + (i % 3) * 0.55);

      const roughVal = isDeepPore ? 174 : (98 + (i % 5) * 13); // 0.38 .. 0.68
      rCtx.strokeStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
      rCtx.globalAlpha = 0.55;
      rCtx.lineWidth = ctx.lineWidth * 1.4;

      const bumpVal = isDeepPore ? 88 : (120 + (i % 4) * 10);
      bCtx.strokeStyle = `rgb(${bumpVal},${bumpVal},${bumpVal})`;
      bCtx.globalAlpha = 0.45;
      bCtx.lineWidth = ctx.lineWidth;

      ctx.beginPath();
      rCtx.beginPath();
      bCtx.beginPath();
      for (let x = 0; x <= W; x += 24) {
        const wave = Math.sin(x * 0.0085 + seed) * 7.5 + Math.sin(x * 0.024 + seed * 1.7) * 2.2;
        const wy = y + wave;
        if (x === 0) {
          ctx.moveTo(x, wy);
          rCtx.moveTo(x, wy);
          bCtx.moveTo(x, wy);
        } else {
          ctx.lineTo(x, wy);
          rCtx.lineTo(x, wy);
          bCtx.lineTo(x, wy);
        }
      }
      ctx.stroke();
      rCtx.stroke();
      bCtx.stroke();
    }

    // Subtle oak medullary rays / fine micro-pores
    ctx.globalAlpha = 0.09;
    bCtx.globalAlpha = 0.32;
    for (let k = 0; k < 520; k++) {
      const px = hash2(k, 11, 1021) * W;
      const py = hash2(19, k, 1021) * H;
      const len = 10 + hash2(k, k, 509) * 26;
      ctx.fillStyle = sceneConfig.deskGrainColor;
      ctx.fillRect(px, py, len, 1.1);
      bCtx.fillStyle = 'rgb(76,76,76)';
      bCtx.fillRect(px, py, len, 1.3);
    }

    // Crisp beveled plank join seams
    ctx.globalAlpha = 0.24;
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = sceneConfig.deskGrainColor;
    bCtx.globalAlpha = 0.65;
    bCtx.strokeStyle = 'rgb(52,52,52)';
    bCtx.lineWidth = 2.0;
    [256, 512, 768].forEach((py) => {
      ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(W, py); ctx.stroke();
      bCtx.beginPath(); bCtx.moveTo(0, py); bCtx.lineTo(W, py); bCtx.stroke();
    });
  } else if (key === 'concrete') {
    rCtx.fillStyle = 'rgb(198,198,198)';
    rCtx.fillRect(0, 0, W, H);
    bCtx.fillStyle = 'rgb(130,130,130)';
    bCtx.fillRect(0, 0, W, H);

    for (let i = 0; i < 1200; i++) {
      const x = hash2(i, 3, 997) * W;
      const y = hash2(7, i, 997) * H;
      const r = 8 + hash2(i, i, 997) * 44;
      ctx.fillStyle = i % 2 === 0 ? '#94989B' : '#6D7073';
      ctx.globalAlpha = 0.038;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();

      const rv = i % 2 === 0 ? 176 : 228;
      rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.16)`;
      rCtx.beginPath(); rCtx.arc(x, y, r * 0.9, 0, Math.PI * 2); rCtx.fill();

      const bv = i % 3 === 0 ? 104 : 148;
      bCtx.fillStyle = `rgba(${bv},${bv},${bv},0.14)`;
      bCtx.beginPath(); bCtx.arc(x, y, r * 0.5, 0, Math.PI * 2); bCtx.fill();
    }
    ctx.globalAlpha = 0.2;
    ctx.strokeStyle = '#5B5E61';
    ctx.lineWidth = 2;
    ctx.strokeRect(12, 12, W - 24, H - 24);
  } else {
    // Museum matte anodized architectural stone plinth
    rCtx.fillStyle = 'rgb(156,156,156)';
    rCtx.fillRect(0, 0, W, H);
    bCtx.fillStyle = 'rgb(128,128,128)';
    bCtx.fillRect(0, 0, W, H);

    const grad = ctx.createRadialGradient(W / 2, H / 2, 30, W / 2, H / 2, W * 0.65);
    grad.addColorStop(0, '#2C302E');
    grad.addColorStop(1, '#171918');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 650; i++) {
      const x = hash2(i, 5, 997) * W;
      const y = hash2(13, i, 997) * H;
      const r = 4 + hash2(i, i, 997) * 18;
      const rv = i % 2 === 0 ? 136 : 186;
      rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.18)`;
      rCtx.beginPath(); rCtx.arc(x, y, r, 0, Math.PI * 2); rCtx.fill();
    }
  }

  const setup = (canvas, isColor) => {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 1.5);
    t.anisotropy = 8;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    t.userData.sharedCached = true;
    return t;
  };

  const maps = {
    map: setup(colCanvas, true),
    roughnessMap: setup(roughCanvas, false),
    bumpMap: setup(bumpCanvas, false),
  };
  _deskMapCache.set(key, maps);
  return maps;
}

export function getDeskSurfaceTexture(sceneConfig) {
  return getDeskPBRMaps(sceneConfig).map;
}

/**
 * Generate organic Limewash Mineral Plaster PBR maps (Albedo + Roughness 0.82–0.96 + micro-bump)
 * so architectural walls feel tactile and softly mottled under grazing light.
 */
export function getLimewashWallPBRMaps(sceneConfig) {
  const key = sceneConfig.id;
  if (_wallMapCache.has(key)) return _wallMapCache.get(key);

  const N = 512;
  const colC = document.createElement('canvas'); colC.width = colC.height = N;
  const ctx = colC.getContext('2d');
  const rghC = document.createElement('canvas'); rghC.width = rghC.height = N;
  const rCtx = rghC.getContext('2d');
  const bmpC = document.createElement('canvas'); bmpC.width = bmpC.height = N;
  const bCtx = bmpC.getContext('2d');

  ctx.fillStyle = sceneConfig.wallColor || '#E8E3DB';
  ctx.fillRect(0, 0, N, N);
  rCtx.fillStyle = 'rgb(228,228,228)'; // ~0.89 base roughness
  rCtx.fillRect(0, 0, N, N);
  bCtx.fillStyle = 'rgb(128,128,128)';
  bCtx.fillRect(0, 0, N, N);

  const baseCol = new THREE.Color(sceneConfig.wallColor || '#E8E3DB');
  const lightCol = baseCol.clone().offsetHSL(0, -0.02, 0.055);
  const darkCol = baseCol.clone().offsetHSL(0, 0.01, -0.065);
  const lightHex = `#${lightCol.getHexString()}`;
  const darkHex = `#${darkCol.getHexString()}`;

  // Cross-brushed limewash mineral clouds
  for (let i = 0; i < 360; i++) {
    const x = hash2(i, 7, 509) * N;
    const y = hash2(13, i, 509) * N;
    const rx = 28 + hash2(i, 29, 509) * 86;
    const ry = 10 + hash2(31, i, 509) * 28;
    const ang = (hash2(i, i, 509) - 0.5) * 1.4;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = i % 2 === 0 ? lightHex : darkHex;
    ctx.globalAlpha = 0.055;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const rv = i % 2 === 0 ? 210 : 244; // 0.82 .. 0.96
    rCtx.save();
    rCtx.translate(x, y);
    rCtx.rotate(ang);
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.22)`;
    rCtx.beginPath();
    rCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    rCtx.fill();
    rCtx.restore();

    const bv = i % 2 === 0 ? 142 : 114;
    bCtx.save();
    bCtx.translate(x, y);
    bCtx.rotate(ang);
    bCtx.fillStyle = `rgba(${bv},${bv},${bv},0.18)`;
    bCtx.beginPath();
    bCtx.ellipse(0, 0, rx * 0.7, ry * 0.65, 0, 0, Math.PI * 2);
    bCtx.fill();
    bCtx.restore();
  }

  // Fine mineral sand speckles
  for (let i = 0; i < 1400; i++) {
    const x = hash2(i, 41, 997) * N;
    const y = hash2(47, i, 997) * N;
    bCtx.fillStyle = i % 2 === 0 ? 'rgba(160,160,160,0.22)' : 'rgba(95,95,95,0.22)';
    bCtx.fillRect(x, y, 2, 2);
  }

  const wrapTex = (canvas, isColor) => {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2.5, 2.5);
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    t.userData.sharedCached = true;
    return t;
  };

  const set = {
    map: wrapTex(colC, true),
    roughnessMap: wrapTex(rghC, false),
    bumpMap: wrapTex(bmpC, false),
  };
  _wallMapCache.set(key, set);
  return set;
}

/**
 * Woven Oatmeal Linen Lamp Shade textures (Albedo + Warm Vertical Glow Gradient Emissive + Textile Bump)
 */
export function getLinenShadeMaps() {
  if (_envMiscCache.has('linenShade')) return _envMiscCache.get('linenShade');
  const W = 512;
  const H = 256;
  const colC = document.createElement('canvas'); colC.width = W; colC.height = H;
  const ctx = colC.getContext('2d');
  const emC = document.createElement('canvas'); emC.width = W; emC.height = H;
  const eCtx = emC.getContext('2d');
  const bmpC = document.createElement('canvas'); bmpC.width = W; bmpC.height = H;
  const bCtx = bmpC.getContext('2d');

  ctx.fillStyle = '#EAE2D3';
  ctx.fillRect(0, 0, W, H);
  bCtx.fillStyle = 'rgb(128,128,128)';
  bCtx.fillRect(0, 0, W, H);

  // Fine horizontal & vertical linen weave threads
  for (let y = 0; y < H; y += 3) {
    const tone = 224 + (y % 9) * 2;
    ctx.fillStyle = `rgba(${tone},${tone - 8},${tone - 22},0.35)`;
    ctx.fillRect(0, y, W, 1.4);
    bCtx.fillStyle = y % 6 === 0 ? 'rgba(155,155,155,0.45)' : 'rgba(102,102,102,0.4)';
    bCtx.fillRect(0, y, W, 1.5);
  }
  for (let x = 0; x < W; x += 4) {
    ctx.fillStyle = x % 8 === 0 ? 'rgba(190,178,158,0.22)' : 'rgba(248,242,232,0.18)';
    ctx.fillRect(x, 0, 1.5, H);
    bCtx.fillStyle = x % 8 === 0 ? 'rgba(148,148,148,0.35)' : 'rgba(110,110,110,0.3)';
    bCtx.fillRect(x, 0, 1.5, H);
  }

  // Vertical warm bulb translucency gradient (hottest near inner bulb band, soft tapered top/bottom rims)
  const grad = eCtx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0.0, '#6B3412');
  grad.addColorStop(0.24, '#E89548');
  grad.addColorStop(0.55, '#FFD396');
  grad.addColorStop(0.84, '#E28A3C');
  grad.addColorStop(1.0, '#723814');
  eCtx.fillStyle = grad;
  eCtx.fillRect(0, 0, W, H);
  // Subtle woven modulation over emission
  eCtx.fillStyle = 'rgba(80,35,10,0.08)';
  for (let y = 0; y < H; y += 3) eCtx.fillRect(0, y, W, 1);

  const mk = (c, isColor) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    t.userData.sharedCached = true;
    return t;
  };

  const set = { map: mk(colC, true), emissiveMap: mk(emC, true), bumpMap: mk(bmpC, false) };
  _envMiscCache.set('linenShade', set);
  return set;
}

/**
 * Artisanal Speckled Matte Stoneware Ceramic maps (for shelf vase)
 */
export function getSpeckledCeramicMaps() {
  if (_envMiscCache.has('speckledCeramic')) return _envMiscCache.get('speckledCeramic');
  const N = 256;
  const colC = document.createElement('canvas'); colC.width = colC.height = N;
  const ctx = colC.getContext('2d');
  const rghC = document.createElement('canvas'); rghC.width = rghC.height = N;
  const rCtx = rghC.getContext('2d');

  ctx.fillStyle = '#DED6C8';
  ctx.fillRect(0, 0, N, N);
  rCtx.fillStyle = 'rgb(172,172,172)';
  rCtx.fillRect(0, 0, N, N);

  // Subtle wheel-throwing horizontal rings
  for (let y = 0; y < N; y += 5) {
    ctx.fillStyle = y % 10 === 0 ? 'rgba(255,250,242,0.16)' : 'rgba(130,118,104,0.12)';
    ctx.fillRect(0, y, N, 2);
  }
  // Iron-oxide artisanal stoneware speckles
  for (let i = 0; i < 420; i++) {
    const x = hash2(i, 9, 251) * N;
    const y = hash2(17, i, 251) * N;
    const r = 0.6 + hash2(i, i, 251) * 1.4;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(72,56,44,0.58)' : 'rgba(116,96,78,0.42)';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    rCtx.fillStyle = 'rgb(218,218,218)';
    rCtx.beginPath(); rCtx.arc(x, y, r, 0, Math.PI * 2); rCtx.fill();
  }

  const map = new THREE.CanvasTexture(colC);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.userData.sharedCached = true;
  const roughnessMap = new THREE.CanvasTexture(rghC);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.userData.sharedCached = true;

  const set = { map, roughnessMap };
  _envMiscCache.set('speckledCeramic', set);
  return set;
}

/**
 * Deep Charcoal Glazed Stoneware Drainage Tray PBR maps (roughness 0.48–0.72 + damp inner basin)
 */
export function getStonewareTrayMaps() {
  if (_envMiscCache.has('stonewareTray')) return _envMiscCache.get('stonewareTray');
  const N = 512;
  const colC = document.createElement('canvas'); colC.width = colC.height = N;
  const ctx = colC.getContext('2d');
  const rghC = document.createElement('canvas'); rghC.width = rghC.height = N;
  const rCtx = rghC.getContext('2d');

  // Deep slate-charcoal stoneware glaze with subtle warm mineral undertone
  ctx.fillStyle = '#2B2D2E';
  ctx.fillRect(0, 0, N, N);
  rCtx.fillStyle = 'rgb(164,164,164)'; // ~0.64 matte stoneware
  rCtx.fillRect(0, 0, N, N);

  // Subtle horizontal wheel-thrown glaze bands (V=0 bottom -> V=1 inner basin)
  for (let y = 0; y < N; y += 4) {
    const v = y / N;
    const isInnerWet = v > 0.62;
    ctx.fillStyle = isInnerWet ? 'rgba(20,24,25,0.28)' : (y % 8 === 0 ? 'rgba(78,82,84,0.16)' : 'rgba(26,28,29,0.14)');
    ctx.fillRect(0, y, N, 2.5);
    const rv = isInnerWet ? 122 : (148 + (y % 5) * 9); // 0.48 damp inner basin .. 0.72 outer matte glaze
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(0, y, N, 3);
  }
  // Fine mineral flecks
  for (let i = 0; i < 600; i++) {
    const x = hash2(i, 3, 509) * N;
    const y = hash2(11, i, 509) * N;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(110,104,96,0.18)' : 'rgba(18,20,21,0.24)';
    ctx.fillRect(x, y, 2, 2);
  }

  const map = new THREE.CanvasTexture(colC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.userData.sharedCached = true;
  const roughnessMap = new THREE.CanvasTexture(rghC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  roughnessMap.userData.sharedCached = true;

  const set = { map, roughnessMap };
  _envMiscCache.set('stonewareTray', set);
  return set;
}

/**
 * Dual-falloff Contact AO Shadow texture (tight dark rim contact + soft wide bounce occlusion)
 */
export function getContactShadowTexture() {
  if (_envMiscCache.has('contactAO')) return _envMiscCache.get('contactAO');
  const N = 256;
  const c = document.createElement('canvas'); c.width = c.height = N;
  const ctx = c.getContext('2d');
  const cx = N / 2;

  const g = ctx.createRadialGradient(cx, cx, N * 0.14, cx, cx, N * 0.5);
  g.addColorStop(0.0, 'rgba(8, 7, 6, 0.92)');
  g.addColorStop(0.46, 'rgba(10, 9, 8, 0.72)');
  g.addColorStop(0.68, 'rgba(14, 12, 10, 0.30)');
  g.addColorStop(0.86, 'rgba(16, 14, 12, 0.08)');
  g.addColorStop(1.0, 'rgba(16, 14, 12, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, N, N);

  const tex = new THREE.CanvasTexture(c);
  tex.userData.sharedCached = true;
  _envMiscCache.set('contactAO', tex);
  return tex;
}

/**
 * Soft architectural Corner / Seam AO strip gradient (dark at one edge -> transparent)
 */
export function getCornerAOTexture() {
  if (_envMiscCache.has('cornerAO')) return _envMiscCache.get('cornerAO');
  const c = document.createElement('canvas'); c.width = 64; c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 256, 0, 0);
  g.addColorStop(0.0, 'rgba(12, 11, 10, 0.42)');
  g.addColorStop(0.25, 'rgba(12, 11, 10, 0.18)');
  g.addColorStop(0.65, 'rgba(12, 11, 10, 0.04)');
  g.addColorStop(1.0, 'rgba(12, 11, 10, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.userData.sharedCached = true;
  _envMiscCache.set('cornerAO', tex);
  return tex;
}

/**
 * Ultra-soft warm optical bloom halo sprite for the lit linen lamp shade
 */
export function getLampHaloTexture() {
  if (_envMiscCache.has('lampHalo')) return _envMiscCache.get('lampHalo');
  const N = 256;
  const c = document.createElement('canvas'); c.width = c.height = N;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(N / 2, N / 2, 8, N / 2, N / 2, N / 2);
  g.addColorStop(0.0, 'rgba(255, 206, 134, 0.52)');
  g.addColorStop(0.32, 'rgba(255, 174, 92, 0.22)');
  g.addColorStop(0.68, 'rgba(240, 140, 62, 0.05)');
  g.addColorStop(1.0, 'rgba(240, 140, 62, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, N, N);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.sharedCached = true;
  _envMiscCache.set('lampHalo', tex);
  return tex;
}

/**
 * Dynamic 24-Hour Exterior Window Sky + Softly Blurred Distant Nordic Tree Silhouette Canvas
 */
export function createDynamicSkyCanvas() {
  const W = 256;
  const H = 384;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  let lastBucket = '';

  const update = (hours, sceneId) => {
    const h = ((Number(hours) % 24) + 24) % 24;
    const bucket = `${sceneId}:${Math.round(h * 4)}`;
    if (bucket === lastBucket) return;
    lastBucket = bucket;

    let topCol = '#84B4DC';
    let midCol = '#DCEAF5';
    let botCol = '#F6F1E6';
    let treeCol = 'rgba(42, 54, 46, 0.34)';

    if (sceneId === 'museum') {
      topCol = '#0D121D'; midCol = '#172030'; botCol = '#232E40';
      treeCol = 'rgba(8, 12, 18, 0.62)';
    } else if (h >= 5.0 && h < 8.2) {
      // Soft rose-gold Nordic morning
      topCol = '#7A9EC4'; midCol = '#E5BFA8'; botCol = '#FCE2BD';
      treeCol = 'rgba(54, 48, 46, 0.42)';
    } else if (h >= 8.2 && h < 15.8) {
      // Crisp bright Scandinavian daylight sky
      topCol = '#7FB0DA'; midCol = '#CBE0F2'; botCol = '#F4F1E8';
      treeCol = 'rgba(58, 72, 58, 0.30)';
    } else if (h >= 15.8 && h < 18.4) {
      // Warm amber-peach golden hour
      topCol = '#4F6C99'; midCol = '#D48A6A'; botCol = '#F5B87A';
      treeCol = 'rgba(34, 28, 32, 0.52)';
    } else if (h >= 18.4 && h <= 20.6) {
      // Deep atmospheric Blue Hour (19:18 hero twilight!)
      topCol = '#162447'; midCol = '#2A406C'; botCol = '#5C5B7C';
      treeCol = 'rgba(12, 18, 32, 0.68)';
    } else {
      // Quiet Scandinavian midnight indigo
      topCol = '#0B1324'; midCol = '#16223B'; botCol = '#24324D';
      treeCol = 'rgba(7, 11, 20, 0.78)';
    }

    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0.0, topCol);
    g.addColorStop(0.58, midCol);
    g.addColorStop(1.0, botCol);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Softly blurred distant Nordic birch / pine canopy silhouettes along lower window pane
    ctx.save();
    ctx.filter = 'blur(4px)';
    ctx.fillStyle = treeCol;
    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(0, H * 0.72);
    for (let x = 0; x <= W; x += 14) {
      const canopy = H * 0.66
        - Math.sin(x * 0.045) * 26
        - Math.cos(x * 0.11 + 1.2) * 14
        - Math.sin(x * 0.02 + 2.4) * 18;
      ctx.lineTo(x, canopy);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    texture.needsUpdate = true;
  };

  update(16.5, 'oak');
  return { texture, update };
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
