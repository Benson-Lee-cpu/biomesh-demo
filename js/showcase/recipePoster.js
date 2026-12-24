/*
 * Copyright (c) 2026 Bio Mesh × BumpMesh Rebuild Contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Take-Home Desktop Ecological Recipe Poster Compositor
 * -----------------------------------------------------
 * Renders exhibition-grade downloadable PNG cards in two aspect ratios:
 *  - 'story'     : 1080 × 1920 (Portrait IG Story / Mobile Wallpaper)
 *  - 'landscape' : 1600 × 1000 (Landscape Industrial Design Exhibition Spec Card)
 * Includes live 3D screenshot, plant species, desk environment, circadian lighting,
 * substrate model + biomimetic texture swatch, CMF filament chips, conceptual care
 * estimation disclaimer, and a live scannable offline ISO QR Code!
 */

import { CMF_MATERIALS } from '../data/assetsManifest.js';
import { getBiomimeticTextureSet } from './proceduralAssets.js';
import { drawQrToCanvas } from './qrGenerator.js';

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.rect(x, y, w, h);
  }
}

function formatClock(hours) {
  const h = Math.floor(((hours % 24) + 24) % 24);
  const m = Math.round((hours - Math.floor(hours)) * 60) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function drawCoverImage(ctx, img, x, y, w, h, radius = 24) {
  ctx.save();
  roundRectPath(ctx, x, y, w, h, radius);
  ctx.clip();
  if (img && img.width && img.height) {
    const scale = Math.max(w / img.width, h / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  } else {
    ctx.fillStyle = '#22252A';
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();
}

/**
 * Render the ecological recipe poster onto a target `<canvas>`.
 */
export async function renderRecipePoster(canvas, {
  orientation = 'story', // 'story' (1080x1920) | 'landscape' (1600x1000)
  lang = 'zh-TW',
  snapshotDataUrl,
  recommendation,
  sceneConfig,
  timeHours,
  shareUrl,
}) {
  const isStory = orientation !== 'landscape';
  const W = isStory ? 1080 : 1600;
  const H = isStory ? 1920 : 1000;
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext('2d');
  const isZh = lang === 'zh-TW' || lang === 'zh';
  const L = (obj) => (typeof obj === 'string' ? obj : obj?.[isZh ? 'zh-TW' : 'en'] || obj?.['zh-TW'] || '');

  // 1. Deep Eco-Tech Charcoal Backdrop + Subtle Radial Ambient Glow
  ctx.fillStyle = '#1A1D1B';
  ctx.fillRect(0, 0, W, H);

  const bgGrad = ctx.createRadialGradient(W * 0.5, isStory ? H * 0.32 : H * 0.45, 60, W * 0.5, H * 0.45, W * 0.85);
  bgGrad.addColorStop(0, 'rgba(122, 154, 91, 0.14)');
  bgGrad.addColorStop(0.55, 'rgba(139, 90, 43, 0.08)');
  bgGrad.addColorStop(1, 'rgba(26, 29, 27, 0)');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Outer architectural Kintsugi Gold hairline frame
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.38)';
  ctx.lineWidth = 2;
  roundRectPath(ctx, 32, 32, W - 64, H - 64, 28);
  ctx.stroke();

  const img = await loadImage(snapshotDataUrl);
  const texSet = getBiomimeticTextureSet(recommendation.texture.id);
  const clockText = formatClock(timeHours);

  if (isStory) {
    // ── PORTRAIT IG STORY (1080 × 1920) ──────────────────────────────────────
    // Header
    ctx.fillStyle = '#D4AF37';
    ctx.font = '600 22px system-ui, -apple-system, "Noto Sans TC", sans-serif';
    ctx.fillText('BIO MESH × BUMPMESH  |  DESKTOP MICRO-ECOLOGY RECIPE', 76, 98);

    ctx.fillStyle = '#F4F4F0';
    ctx.font = '700 50px system-ui, -apple-system, "Noto Sans TC", sans-serif';
    ctx.fillText(isZh ? '我的桌上生態空間專屬配方' : 'My Desktop Micro-Ecology Recipe', 76, 162);

    ctx.fillStyle = '#A0A0A5';
    ctx.font = '400 24px system-ui, -apple-system, "Noto Sans TC", sans-serif';
    ctx.fillText(`${L(sceneConfig.name)}  ·  Circadian ${clockText}`, 76, 204);

    // 3D Viewport Live Capture Frame
    drawCoverImage(ctx, img, 76, 240, 928, 760, 28);
    ctx.strokeStyle = 'rgba(244, 244, 240, 0.16)';
    ctx.lineWidth = 2;
    roundRectPath(ctx, 76, 240, 928, 760, 28);
    ctx.stroke();

    // Plant Badge Overlay on bottom-left of 3D image
    ctx.fillStyle = 'rgba(26, 29, 27, 0.84)';
    roundRectPath(ctx, 106, 892, 540, 82, 18);
    ctx.fill();
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
    ctx.stroke();
    ctx.fillStyle = '#F4F4F0';
    ctx.font = '700 28px system-ui, -apple-system, "Noto Sans TC", sans-serif';
    ctx.fillText(`${recommendation.plant.icon}  ${L(recommendation.plant.name)}`, 132, 932);
    ctx.fillStyle = '#D4AF37';
    ctx.font = 'italic 20px Georgia, serif';
    ctx.fillText(recommendation.plant.latin, 136, 959);

    // Spec Grid (Substrate Edition + Biomimetic Texture Swatch)
    ctx.fillStyle = '#22252A';
    roundRectPath(ctx, 76, 1032, 928, 224, 22);
    ctx.fill();

    ctx.fillStyle = '#D4AF37';
    ctx.font = '600 20px system-ui, sans-serif';
    ctx.fillText(isZh ? '推薦基質構型與表面仿生微結構' : 'SUBSTRATE EDITION & BIOMIMETIC RELIEF', 110, 1076);

    ctx.fillStyle = '#F4F4F0';
    ctx.font = '700 31px system-ui, -apple-system, "Noto Sans TC", sans-serif';
    ctx.fillText(L(recommendation.model.name), 110, 1122);

    ctx.fillStyle = '#A0A0A5';
    ctx.font = '400 22px system-ui, sans-serif';
    ctx.fillText(recommendation.model.specs, 110, 1158);

    ctx.fillStyle = '#7A9A5B';
    ctx.font = '600 25px system-ui, -apple-system, "Noto Sans TC", sans-serif';
    ctx.fillText(`✦ ${L(recommendation.texture.name)}  (amp ${recommendation.texture.studioAmplitude} mm)`, 110, 1208);

    // Draw live heightmap micro-swatch on right of card
    if (texSet?.heightCanvas) {
      ctx.save();
      roundRectPath(ctx, 836, 1066, 136, 136, 16);
      ctx.clip();
      ctx.drawImage(texSet.heightCanvas, 836, 1066, 136, 136);
      ctx.restore();
      ctx.strokeStyle = '#D4AF37';
      ctx.lineWidth = 2;
      roundRectPath(ctx, 836, 1066, 136, 136, 16);
      ctx.stroke();
    }

    // CMF Filament Chips Row
    let chipX = 76;
    const mats = recommendation.model.materials.map((k) => CMF_MATERIALS[k]).filter(Boolean);
    mats.forEach((m) => {
      const chipW = Math.floor((928 - (mats.length - 1) * 16) / mats.length);
      ctx.fillStyle = '#26292E';
      roundRectPath(ctx, chipX, 1280, chipW, 86, 16);
      ctx.fill();
      ctx.fillStyle = m.hex;
      roundRectPath(ctx, chipX + 18, 1303, 40, 40, 10);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.stroke();

      ctx.fillStyle = '#F4F4F0';
      ctx.font = '700 22px system-ui, sans-serif';
      ctx.fillText(m.code, chipX + 74, 1320);
      ctx.fillStyle = '#A0A0A5';
      ctx.font = '400 18px system-ui, sans-serif';
      ctx.fillText(m.finishName, chipX + 74, 1346);
      chipX += chipW + 16;
    });

    // Ecological Compatibility Bars + Honest Concept Estimation Note
    const m = recommendation.metrics;
    const bars = [
      { label: isZh ? '通氣排濕 Aeration' : 'Aeration', val: m.aeration, col: '#48D1CC' },
      { label: isZh ? '親水鎖水 Moisture' : 'Moisture', val: m.moisture, col: '#8B5A2B' },
      { label: isZh ? '根系抓附 Root Grip' : 'Root Grip', val: m.grip, col: '#7A9A5B' },
    ];
    bars.forEach((b, idx) => {
      const by = 1412 + idx * 54;
      ctx.fillStyle = '#F4F4F0';
      ctx.font = '500 22px system-ui, -apple-system, "Noto Sans TC", sans-serif';
      ctx.fillText(b.label, 82, by);
      ctx.fillStyle = '#2B2F33';
      roundRectPath(ctx, 320, by - 18, 360, 18, 9);
      ctx.fill();
      ctx.fillStyle = b.col;
      roundRectPath(ctx, 320, by - 18, (360 * b.val) / 100, 18, 9);
      ctx.fill();
      ctx.fillStyle = '#D4AF37';
      ctx.font = '700 22px system-ui, sans-serif';
      ctx.fillText(`${b.val}%`, 698, by);
    });

    // Care interval box
    ctx.fillStyle = 'rgba(122, 154, 91, 0.14)';
    roundRectPath(ctx, 76, 1584, 680, 120, 18);
    ctx.fill();
    ctx.strokeStyle = 'rgba(122, 154, 91, 0.45)';
    ctx.stroke();

    ctx.fillStyle = '#F4F4F0';
    ctx.font = '700 25px system-ui, -apple-system, "Noto Sans TC", sans-serif';
    ctx.fillText(
      isZh
        ? `概念照護節奏：約每 ${m.estDaysMin}–${m.estDaysMax} 天澆透一次`
        : `Est. Care Rhythm: Water every ~${m.estDaysMin}–${m.estDaysMax} days`,
      104,
      1632
    );
    ctx.fillStyle = '#A0A0A5';
    ctx.font = '400 19px system-ui, -apple-system, "Noto Sans TC", sans-serif';
    ctx.fillText(
      isZh
        ? '※ 設計概念估算／示意模擬（實際頻率依季節溫濕度調整）'
        : '* Design concept estimation / simulation (adjust to local humidity)',
      104,
      1672
    );

    // Offline Scannable QR Code (Bottom-Right)
    drawQrToCanvas(ctx, shareUrl, 792, 1404, 212, {
      darkColor: '#1A1D1B',
      lightColor: '#F4F4F0',
      accentFinderColor: '#8B5A2B',
      quietZone: 3,
    });
    ctx.fillStyle = '#A0A0A5';
    ctx.font = '500 17px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(isZh ? '掃描重現此 3D 配方' : 'Scan to open 3D Recipe', 898, 1646);
    ctx.textAlign = 'left';

    // Footer Signature
    ctx.fillStyle = '#787A7E';
    ctx.font = '400 19px system-ui, sans-serif';
    ctx.fillText('Bio Mesh × BumpMesh Rebuild  ·  NSTC Biomimetic Epiphytic Substrate Research  ·  AGPL-3.0', 76, 1844);
  } else {
    // ── LANDSCAPE EXHIBITION CARD (1600 × 1000) ──────────────────────────────
    drawCoverImage(ctx, img, 64, 68, 760, 864, 26);
    ctx.strokeStyle = 'rgba(244, 244, 240, 0.18)';
    ctx.lineWidth = 2;
    roundRectPath(ctx, 64, 68, 760, 864, 26);
    ctx.stroke();

    const rx = 868;
    ctx.fillStyle = '#D4AF37';
    ctx.font = '600 19px system-ui, sans-serif';
    ctx.fillText('BIO MESH × BUMPMESH  |  EXHIBITION SPECIMEN CARD', rx, 106);

    ctx.fillStyle = '#F4F4F0';
    ctx.font = '700 42px system-ui, -apple-system, "Noto Sans TC", sans-serif';
    ctx.fillText(`${recommendation.plant.icon} ${L(recommendation.plant.name)}`, rx, 164);

    ctx.fillStyle = '#A0A0A5';
    ctx.font = 'italic 22px Georgia, serif';
    ctx.fillText(`${recommendation.plant.latin}  ·  ${L(sceneConfig.name)} (${clockText})`, rx, 202);

    // Model & Texture panel
    ctx.fillStyle = '#22252A';
    roundRectPath(ctx, rx, 236, 668, 198, 20);
    ctx.fill();

    ctx.fillStyle = '#D4AF37';
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillText(isZh ? '基質版本與表面生物微結構' : 'SUBSTRATE & BIOMIMETIC TEXTURE', rx + 26, 274);
    ctx.fillStyle = '#F4F4F0';
    ctx.font = '700 26px system-ui, -apple-system, "Noto Sans TC", sans-serif';
    ctx.fillText(L(recommendation.model.name), rx + 26, 314);
    ctx.fillStyle = '#A0A0A5';
    ctx.font = '400 19px system-ui, sans-serif';
    ctx.fillText(recommendation.model.specs, rx + 26, 348);
    ctx.fillStyle = '#7A9A5B';
    ctx.font = '600 22px system-ui, -apple-system, "Noto Sans TC", sans-serif';
    ctx.fillText(`✦ ${L(recommendation.texture.name)} (amp ${recommendation.texture.studioAmplitude} mm)`, rx + 26, 396);

    if (texSet?.heightCanvas) {
      ctx.save();
      roundRectPath(ctx, rx + 536, 262, 108, 108, 14);
      ctx.clip();
      ctx.drawImage(texSet.heightCanvas, rx + 536, 262, 108, 108);
      ctx.restore();
    }

    // CMF chips
    let cx = rx;
    const mats = recommendation.model.materials.map((k) => CMF_MATERIALS[k]).filter(Boolean);
    mats.forEach((m) => {
      const w = Math.floor((668 - (mats.length - 1) * 14) / mats.length);
      ctx.fillStyle = '#26292E';
      roundRectPath(ctx, cx, 456, w, 74, 14);
      ctx.fill();
      ctx.fillStyle = m.hex;
      roundRectPath(ctx, cx + 14, 475, 36, 36, 8);
      ctx.fill();
      ctx.fillStyle = '#F4F4F0';
      ctx.font = '700 19px system-ui, sans-serif';
      ctx.fillText(m.code, cx + 62, 492);
      ctx.fillStyle = '#A0A0A5';
      ctx.font = '400 16px system-ui, sans-serif';
      ctx.fillText(m.finishName, cx + 62, 514);
      cx += w + 14;
    });

    // Compatibility gauges
    const m = recommendation.metrics;
    const bars = [
      { label: isZh ? '通氣排濕' : 'Aeration', val: m.aeration, col: '#48D1CC' },
      { label: isZh ? '親水鎖水' : 'Moisture', val: m.moisture, col: '#8B5A2B' },
      { label: isZh ? '根系抓附' : 'Root Grip', val: m.grip, col: '#7A9A5B' },
    ];
    bars.forEach((b, idx) => {
      const by = 584 + idx * 48;
      ctx.fillStyle = '#F4F4F0';
      ctx.font = '500 20px system-ui, -apple-system, "Noto Sans TC", sans-serif';
      ctx.fillText(b.label, rx + 4, by);
      ctx.fillStyle = '#2B2F33';
      roundRectPath(ctx, rx + 132, by - 16, 260, 16, 8);
      ctx.fill();
      ctx.fillStyle = b.col;
      roundRectPath(ctx, rx + 132, by - 16, (260 * b.val) / 100, 16, 8);
      ctx.fill();
      ctx.fillStyle = '#D4AF37';
      ctx.font = '700 20px system-ui, sans-serif';
      ctx.fillText(`${b.val}%`, rx + 408, by);
    });

    // QR Code on right
    drawQrToCanvas(ctx, shareUrl, rx + 484, 560, 184, {
      darkColor: '#1A1D1B',
      lightColor: '#F4F4F0',
      accentFinderColor: '#8B5A2B',
      quietZone: 3,
    });

    // Care note box
    ctx.fillStyle = 'rgba(122, 154, 91, 0.14)';
    roundRectPath(ctx, rx, 774, 668, 102, 16);
    ctx.fill();
    ctx.fillStyle = '#F4F4F0';
    ctx.font = '700 22px system-ui, -apple-system, "Noto Sans TC", sans-serif';
    ctx.fillText(
      isZh
        ? `概念估算澆水間隔：約每 ${m.estDaysMin}–${m.estDaysMax} 天一次`
        : `Estimated Watering Rhythm: Every ~${m.estDaysMin}–${m.estDaysMax} days`,
      rx + 22,
      816
    );
    ctx.fillStyle = '#A0A0A5';
    ctx.font = '400 17px system-ui, -apple-system, "Noto Sans TC", sans-serif';
    ctx.fillText(
      isZh
        ? '※ 設計概念估算／示意模擬｜掃描右方 QR Code 可直接開啟此 3D 生態配置'
        : '* Design concept estimation / simulation · Scan QR code to restore live 3D config',
      rx + 22,
      852
    );

    ctx.fillStyle = '#787A7E';
    ctx.font = '400 17px system-ui, sans-serif';
    ctx.fillText('Bio Mesh × BumpMesh Rebuild · NSTC Research Showcase · AGPL-3.0-only', rx, 922);
  }

  return canvas;
}
