/*
 * Copyright (c) 2026 Bio Mesh × BumpMesh Rebuild Contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Procedural Architectural SVG Diagrams & Before/After Micro-Displacement Canvas
 * Used for Scrollytelling chapters whenever custom sketch/photo URLs in
 * `js/data/assetsManifest.js` are left empty ('').
 */

import { resolvePublicUrl } from './showcaseModelLoader.js';
import { getBiomimeticTextureSet } from './proceduralAssets.js';

/**
 * Return an `<img>` if `slot.imageUrl` is provided, otherwise a refined architectural SVG blueprint.
 */
export function renderIdeationVisual(slot, lang = 'zh-TW') {
  if (slot.imageUrl) {
    const src = resolvePublicUrl(slot.imageUrl);
    return `<img class="bm-ideation-img" src="${src}" alt="${slot.title[lang] || slot.title['zh-TW']}" loading="lazy" />`;
  }

  const step = slot.step;
  const blueprints = {
    '01': `
      <svg viewBox="0 0 360 220" class="bm-blueprint-svg" aria-hidden="true">
        <rect x="8" y="8" width="344" height="204" rx="12" fill="#171A18" stroke="#2F3430"/>
        <g stroke="rgba(212,175,55,0.16)" stroke-width="1">
          <line x1="180" y1="20" x2="180" y2="200" stroke-dasharray="4 4"/>
          <line x1="40" y1="110" x2="320" y2="110" stroke-dasharray="4 4"/>
        </g>
        <!-- Cholla Vascular Diamond Cylinder -->
        <rect x="132" y="28" width="96" height="164" rx="18" fill="rgba(139,90,43,0.14)" stroke="#A67446" stroke-width="1.8"/>
        <g fill="#141615" stroke="#D4AF37" stroke-width="1.3">
          <polygon points="156,48 166,64 156,80 146,64"/>
          <polygon points="204,48 214,64 204,80 194,64"/>
          <polygon points="180,76 192,96 180,116 168,96"/>
          <polygon points="154,108 165,126 154,144 143,126"/>
          <polygon points="206,108 217,126 206,144 195,126"/>
          <polygon points="180,138 191,156 180,174 169,156"/>
        </g>
        <text x="24" y="36" fill="#D4AF37" font-size="10" font-family="monospace">FIG.01 // CYLINDROPUNTIA</text>
        <text x="24" y="196" fill="#A0A0A5" font-size="10" font-family="monospace">360° VASCULAR MACROPORE</text>
      </svg>`,
    '02': `
      <svg viewBox="0 0 360 220" class="bm-blueprint-svg" aria-hidden="true">
        <rect x="8" y="8" width="344" height="204" rx="12" fill="#171A18" stroke="#2F3430"/>
        <!-- Flat board crossed out on left -->
        <rect x="46" y="64" width="64" height="106" rx="4" fill="rgba(160,160,165,0.08)" stroke="#686A6E" stroke-dasharray="4 3"/>
        <line x1="40" y1="58" x2="116" y2="176" stroke="#C75D4A" stroke-width="1.8"/>
        <text x="46" y="190" fill="#8E9094" font-size="10" font-family="monospace">2D FLAT SLAB</text>
        <!-- Arrow -->
        <path d="M136 114 H174 M167 107 L175 114 L167 121" stroke="#D4AF37" stroke-width="1.8" fill="none"/>
        <!-- Self-standing Bio Mesh Column -->
        <ellipse cx="248" cy="176" rx="48" ry="10" fill="rgba(45,48,51,0.7)" stroke="#7A9A5B" stroke-width="1.5"/>
        <path d="M214 172 L220 42 Q248 34 276 42 L282 172 Z" fill="rgba(122,154,91,0.16)" stroke="#7A9A5B" stroke-width="1.8"/>
        <!-- Cascading frond clearance arc -->
        <path d="M276 86 Q316 96 312 152" stroke="#D4AF37" stroke-width="1.5" stroke-dasharray="3 3" fill="none"/>
        <text x="196" y="30" fill="#D4AF37" font-size="10" font-family="monospace">H220–330mm STANDING</text>
      </svg>`,
    '03': `
      <svg viewBox="0 0 360 220" class="bm-blueprint-svg" aria-hidden="true">
        <rect x="8" y="8" width="344" height="204" rx="12" fill="#171A18" stroke="#2F3430"/>
        <!-- 3 CMF Zones -->
        <rect x="92" y="32" width="96" height="46" rx="8" fill="#2D3033" stroke="#D4AF37" stroke-width="1.4"/>
        <rect x="92" y="82" width="96" height="56" rx="6" fill="#556B2F" stroke="#7A9A5B" stroke-width="1.4"/>
        <rect x="92" y="142" width="96" height="46" rx="8" fill="#8B5A2B" stroke="#C4884D" stroke-width="1.4"/>
        <g fill="#F4F4F0" font-size="10.5" font-family="monospace">
          <text x="204" y="52">PA6-CF // ANCHOR</text>
          <text x="204" y="108">PLA-CF // BREATHE</text>
          <text x="204" y="164">PLA-WOOD // BUFFER</text>
        </g>
        <g fill="#A0A0A5" font-size="9.5" font-family="monospace">
          <text x="204" y="66">High Stiffness &amp; Grip</text>
          <text x="204" y="122">360° Open Lattice</text>
          <text x="204" y="178">Low Contact Angle</text>
        </g>
      </svg>`,
    '04': `
      <svg viewBox="0 0 360 220" class="bm-blueprint-svg" aria-hidden="true">
        <rect x="8" y="8" width="344" height="204" rx="12" fill="#171A18" stroke="#2F3430"/>
        <rect x="116" y="28" width="128" height="164" rx="14" fill="rgba(85,107,47,0.1)" stroke="#556B2F" stroke-width="1.5"/>
        <!-- TPMS Gyroid Sinusoidal Waves -->
        <path d="M132 180 C132 140, 228 140, 228 105 C228 70, 132 70, 132 36" stroke="#7A9A5B" stroke-width="3" fill="none"/>
        <path d="M228 180 C228 140, 132 140, 132 105 C132 70, 228 70, 228 36" stroke="#D4AF37" stroke-width="2.2" fill="none" opacity="0.85"/>
        <!-- Rising Cyan Convection Streamlines -->
        <path d="M180 192 V34 M173 43 L180 33 L187 43" stroke="#48D1CC" stroke-width="1.8" stroke-dasharray="4 3" fill="none"/>
        <text x="22" y="36" fill="#48D1CC" font-size="10" font-family="monospace">TPMS GYROID CHIMNEY</text>
        <text x="22" y="196" fill="#A0A0A5" font-size="10" font-family="monospace">sin(x)cos(y)+sin(y)cos(z)+sin(z)cos(x)=0</text>
      </svg>`,
    '05': `
      <svg viewBox="0 0 360 220" class="bm-blueprint-svg" aria-hidden="true">
        <rect x="8" y="8" width="344" height="204" rx="12" fill="#171A18" stroke="#2F3430"/>
        <!-- Macro Anchor Pore vs Micro Drainage Tray -->
        <circle cx="110" cy="88" r="28" fill="rgba(122,154,91,0.14)" stroke="#D4AF37" stroke-width="2"/>
        <circle cx="110" cy="88" r="14" fill="#121413" stroke="#7A9A5B" stroke-width="1.4"/>
        <text x="64" y="136" fill="#F4F4F0" font-size="10" font-family="monospace">Ø16mm ANCHOR PORE</text>
        <!-- Bottom Micro-perforated Drainage -->
        <rect x="198" y="66" width="114" height="58" rx="8" fill="rgba(139,90,43,0.22)" stroke="#8B5A2B" stroke-width="1.6"/>
        <g fill="#48D1CC">
          <circle cx="222" cy="136" r="2.4"/><circle cx="244" cy="142" r="2.4"/>
          <circle cx="266" cy="136" r="2.4"/><circle cx="288" cy="142" r="2.4"/>
        </g>
        <path d="M188 154 L196 172 H314 L322 154" fill="rgba(45,48,51,0.8)" stroke="#D4AF37" stroke-width="1.5"/>
        <text x="196" y="190" fill="#48D1CC" font-size="10" font-family="monospace">MICRO-OUTLET + TRAY</text>
      </svg>`,
    '06': `
      <svg viewBox="0 0 360 220" class="bm-blueprint-svg" aria-hidden="true">
        <rect x="8" y="8" width="344" height="204" rx="12" fill="#171A18" stroke="#2F3430"/>
        <!-- Dual Edition Final Elevation -->
        <rect x="86" y="34" width="60" height="148" rx="10" fill="rgba(139,90,43,0.18)" stroke="#D4AF37" stroke-width="1.8"/>
        <text x="78" y="198" fill="#D4AF37" font-size="10" font-family="monospace">MULTI H330</text>
        <rect x="196" y="76" width="76" height="106" rx="10" fill="rgba(122,154,91,0.2)" stroke="#7A9A5B" stroke-width="1.8"/>
        <text x="200" y="198" fill="#7A9A5B" font-size="10" font-family="monospace">MONO H220</text>
        <line x1="66" y1="34" x2="66" y2="182" stroke="#A0A0A5" stroke-width="1"/>
        <text x="22" y="112" fill="#A0A0A5" font-size="10" font-family="monospace">330mm</text>
      </svg>`,
  };

  return `
    <div class="bm-ideation-svg-wrap">
      ${blueprints[step] || blueprints['01']}
      <span class="bm-slot-hint">${lang === 'en' ? 'Procedural Blueprint · Replaceable in assetsManifest.js' : '程式化工程圖解（可於 assetsManifest.js 替換手繪原稿）'}</span>
    </div>
  `;
}

/**
 * Render Replaceable Physical Edition / Lab Photo Slot (renders procedural studio graphic if `imageUrl` is empty)
 */
export function renderPhotoSlot(slotObj, variant = 'multi', lang = 'zh-TW') {
  const caption = slotObj?.caption?.[lang] || slotObj?.caption?.['zh-TW'] || '';
  if (slotObj?.imageUrl) {
    const src = resolvePublicUrl(slotObj.imageUrl);
    return `
      <figure class="bm-photo-slot">
        <img src="${src}" alt="${caption}" loading="lazy" />
        <figcaption>${caption}</figcaption>
      </figure>`;
  }

  const isMulti = variant === 'multi';
  const isLab = variant === 'lab';

  const svg = isLab
    ? `<svg viewBox="0 0 480 260" class="bm-photo-svg" aria-hidden="true">
        <rect width="480" height="260" rx="16" fill="#161918"/>
        <!-- 3D Optical Scanner Laser Grid over Bark Specimen -->
        <path d="M70 190 Q160 120 260 175 T420 155" stroke="#8B5A2B" stroke-width="26" fill="none" stroke-linecap="round"/>
        <g stroke="#48D1CC" stroke-width="1.2" opacity="0.78">
          <line x1="120" y1="36" x2="90" y2="195"/><line x1="120" y1="36" x2="155" y2="165"/>
          <line x1="120" y1="36" x2="225" y2="175"/><line x1="120" y1="36" x2="295" y2="170"/>
        </g>
        <rect x="92" y="20" width="56" height="22" rx="5" fill="#2D3033" stroke="#D4AF37"/>
        <text x="28" y="236" fill="#D4AF37" font-size="12" font-family="monospace">OPTICAL 3D BARK SCAN → POINT CLOUD → HEIGHTMAP</text>
      </svg>`
    : `<svg viewBox="0 0 440 260" class="bm-photo-svg" aria-hidden="true">
        <defs>
          <radialGradient id="spot-${variant}" cx="50%" cy="42%" r="58%">
            <stop offset="0%" stop-color="${isMulti ? 'rgba(139,90,43,0.32)' : 'rgba(122,154,91,0.32)'}"/>
            <stop offset="100%" stop-color="rgba(22,25,24,0)"/>
          </radialGradient>
        </defs>
        <rect width="440" height="260" rx="16" fill="#161918"/>
        <rect width="440" height="260" rx="16" fill="url(#spot-${variant})"/>
        <ellipse cx="220" cy="222" rx="92" ry="14" fill="#101211"/>
        ${
          isMulti
            ? `<rect x="182" y="42" width="76" height="52" rx="8" fill="#2D3033" stroke="#D4AF37" stroke-width="1.4"/>
               <rect x="182" y="96" width="76" height="64" rx="6" fill="#556B2F" stroke="#7A9A5B" stroke-width="1.4"/>
               <rect x="182" y="162" width="76" height="56" rx="8" fill="#8B5A2B" stroke="#B87A3D" stroke-width="1.4"/>`
            : `<rect x="168" y="76" width="104" height="142" rx="12" fill="#556B2F" stroke="#7A9A5B" stroke-width="1.8"/>`
        }
        <text x="24" y="34" fill="#D4AF37" font-size="11" font-family="monospace">${isMulti ? 'MULTI-MATERIAL // H330 × Ø90mm' : 'MONO-MATERIAL // H220 × Ø110mm'}</text>
      </svg>`;

  return `
    <figure class="bm-photo-slot">
      ${svg}
      <figcaption>${caption}</figcaption>
    </figure>`;
}

/**
 * Biomechanical Pull-Off Validation Rig SVG (Ref. Björn Melzer 2011)
 */
export function renderPullOffTestRigSvg(lang = 'zh-TW') {
  const isEn = lang === 'en';
  return `
    <svg viewBox="0 0 672 300" class="bm-pulloff-svg" role="img" aria-label="Biomechanical Pull-Off Test Schematic">
      <rect x="4" y="4" width="664" height="292" rx="16" fill="#171A18" stroke="rgba(212,175,55,0.32)"/>
      <!-- Gantry Frame -->
      <rect x="76" y="34" width="220" height="14" rx="4" fill="#2D3033" stroke="#585D63"/>
      <rect x="88" y="48" width="12" height="212" fill="#25282B"/>
      <rect x="272" y="48" width="12" height="212" fill="#25282B"/>
      <rect x="68" y="256" width="236" height="14" rx="4" fill="#2D3033"/>

      <!-- Load Cell (0.01 N) & Upward Displacement Arrow (10 mm/min) -->
      <rect x="156" y="54" width="60" height="36" rx="6" fill="#22252A" stroke="#D4AF37" stroke-width="1.8"/>
      <text x="186" y="76" text-anchor="middle" fill="#D4AF37" font-size="11" font-family="monospace">0.01 N</text>
      <path d="M186 128 V94 M180 102 L186 92 L192 102" stroke="#48D1CC" stroke-width="2.2" fill="none"/>
      <text x="202" y="114" fill="#48D1CC" font-size="11" font-family="monospace">v = 10 mm/min</text>

      <!-- Platycerium Plantlet + Root Interface + Bio Mesh Coupon -->
      <path d="M186 128 V158" stroke="#F4F4F0" stroke-width="1.8" stroke-dasharray="3 2"/>
      <path d="M158 176 Q186 144 214 176 Z" fill="#6D8F46" stroke="#8FB362" stroke-width="1.5"/>
      <!-- Interlocking Roots -->
      <path d="M168 176 L164 196 M178 176 L180 198 M194 176 L192 198 M204 176 L208 195" stroke="#D4AF37" stroke-width="1.8"/>
      <!-- Displaced Bio Mesh Test Coupon -->
      <path d="M132 224 V196 L142 190 L152 198 L164 189 L176 199 L188 188 L200 198 L212 189 L226 198 L240 192 V224 Z" fill="#8B5A2B" stroke="#C78C52" stroke-width="1.6"/>
      <rect x="122" y="224" width="128" height="14" rx="3" fill="#3A3E42"/>
      <text x="186" y="250" text-anchor="middle" fill="#A0A0A5" font-size="10.5" font-family="monospace">${isEn ? 'Displaced Bio Mesh Coupon' : '仿生微結構位移試片'}</text>

      <!-- Right Side: Metrics & 3 Failure Modes (Mode A / B / C) -->
      <text x="336" y="54" fill="#D4AF37" font-size="13" font-weight="700" font-family="monospace">${isEn ? 'EVALUATION METRICS (MELZER 2011)' : '生物力學評估指標（參考 Björn Melzer 2011）'}</text>
      <text x="336" y="82" fill="#F4F4F0" font-size="13" font-family="monospace">• Peak Force: F_max (N)  |  τ = F_max / A</text>
      <text x="336" y="104" fill="#A0A0A5" font-size="11.5" font-family="sans-serif">${isEn ? 'Target Specimen: Platycerium willinckii tissue-culture plantlets' : '驗證目標物種：爪哇鹿角蕨（Platycerium willinckii）組培苗'}</text>

      <!-- Mode A, B, C Cards -->
      <g transform="translate(336, 124)">
        <rect width="276" height="42" rx="8" fill="#22252A" stroke="#363B3F"/>
        <circle cx="22" cy="21" r="11" fill="rgba(122,154,91,0.22)" stroke="#7A9A5B"/>
        <text x="22" y="25" text-anchor="middle" fill="#7A9A5B" font-size="11" font-weight="700">A</text>
        <text x="44" y="18" fill="#F4F4F0" font-size="12" font-weight="600">${isEn ? 'Mode A — Root Cohesive Fracture' : '破壞模式 A — 根系本體斷裂'}</text>
        <text x="44" y="34" fill="#A0A0A5" font-size="10.5">${isEn ? 'Interlock strength exceeds single root tensile limit' : '代表介面抓附力大於根系自身抗拉極限（理想高互鎖）'}</text>
      </g>
      <g transform="translate(336, 174)">
        <rect width="276" height="42" rx="8" fill="#22252A" stroke="#363B3F"/>
        <circle cx="22" cy="21" r="11" fill="rgba(212,175,55,0.2)" stroke="#D4AF37"/>
        <text x="22" y="25" text-anchor="middle" fill="#D4AF37" font-size="11" font-weight="700">B</text>
        <text x="44" y="18" fill="#F4F4F0" font-size="12" font-weight="600">${isEn ? 'Mode B — Interface Delamination' : '破壞模式 B — 根系／基材介面剝離'}</text>
        <text x="44" y="34" fill="#A0A0A5" font-size="10.5">${isEn ? 'Clean detachment along smooth or shallow relief' : '常見於傳統平滑表面，缺乏倒扣與生物膠錨定點'}</text>
      </g>
      <g transform="translate(336, 224)">
        <rect width="276" height="42" rx="8" fill="#22252A" stroke="#363B3F"/>
        <circle cx="22" cy="21" r="11" fill="rgba(139,90,43,0.25)" stroke="#C78C52"/>
        <text x="22" y="25" text-anchor="middle" fill="#C78C52" font-size="11" font-weight="700">C</text>
        <text x="44" y="18" fill="#F4F4F0" font-size="12" font-weight="600">${isEn ? 'Mode C — Substrate Surface Failure' : '破壞模式 C — 基材表層微結構破壞'}</text>
        <text x="44" y="34" fill="#A0A0A5" font-size="10.5">${isEn ? 'Evaluates FDM interlayer adhesion under wet cycles' : '檢驗 FDM 層間結合力於長期乾濕循環後之耐久性'}</text>
      </g>
    </svg>
  `;
}

/**
 * Interactive Before / After Split-Screen Displacement Comparison Canvas
 * Compares Smooth Base CAD Mesh (Left) vs. Grayscale Heightmap Displaced Micro-Topography (Right)
 */
export function initBeforeAfterComparison(canvas, sliderInput, texButtons, getLangFn) {
  if (!canvas || !sliderInput) return null;
  const ctx = canvas.getContext('2d');
  let activeTexId = 'camphor';
  let splitPct = 0.5;

  function draw() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const W = Math.max(320, Math.floor((rect.width || 640) * dpr));
    const H = Math.max(200, Math.floor((rect.height || 340) * dpr));
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }

    const texSet = getBiomimeticTextureSet(activeTexId);
    const heights = texSet.heights;
    const N = texSet.size;
    const splitX = Math.floor(W * splitPct);
    const isEn = getLangFn?.() === 'en';

    // Background gallery dark gradient
    ctx.fillStyle = '#161918';
    ctx.fillRect(0, 0, W, H);

    const cylCenterY = H * 0.52;
    const cylRadiusX = W * 0.31;
    const cylHalfH = H * 0.36;

    // Render fine high-density shaded cylinder cross-profile:
    // Left of splitX = Smooth CAD Cylinder; Right of splitX = Displaced Micro-Structure!
    const rows = 156;
    const cols = 220;

    for (let side = 0; side < 2; side++) {
      ctx.save();
      ctx.beginPath();
      if (side === 0) ctx.rect(0, 0, splitX, H);
      else ctx.rect(splitX, 0, W - splitX, H);
      ctx.clip();

      for (let r = 0; r < rows; r++) {
        const vr = r / rows;
        const vrNext = (r + 1) / rows;
        const y0 = cylCenterY - cylHalfH + vr * cylHalfH * 2;
        const y1 = cylCenterY - cylHalfH + vrNext * cylHalfH * 2;

        for (let c = 0; c < cols; c++) {
          const uc = c / cols;
          const ucNext = (c + 1) / cols;
          const theta0 = (uc - 0.5) * Math.PI * 0.96;
          const theta1 = (ucNext - 0.5) * Math.PI * 0.96;

          const sampleH = (u, v) => {
            if (side === 0) return 0;
            const ix = Math.floor(((u * 2) % 1 + 1) % 1 * (N - 1));
            const iy = Math.floor(((v * 1.6) % 1 + 1) % 1 * (N - 1));
            return heights[iy * N + ix];
          };

          const h00 = sampleH(uc, vr);
          const h10 = sampleH(ucNext, vr);
          const dispAmp = W * 0.022;

          const r0 = cylRadiusX + h00 * dispAmp;
          const r1 = cylRadiusX + h10 * dispAmp;

          const x0 = W * 0.5 + Math.sin(theta0) * r0;
          const x1 = W * 0.5 + Math.sin(theta1) * r1;

          // Directional lighting + micro-slope shading
          const nx = Math.sin((theta0 + theta1) * 0.5) - (side === 1 ? (h10 - h00) * 3.8 : 0);
          const nz = Math.cos((theta0 + theta1) * 0.5);
          const lightDot = Math.max(0.14, Math.min(1, nx * 0.48 + nz * 0.82 + 0.12));

          // Base Terracotta Wood / Moss tone
          const baseR = side === 0 ? 118 : 148;
          const baseG = side === 0 ? 122 : 102;
          const baseB = side === 0 ? 126 : 64;
          const lit = lightDot * (side === 1 ? 0.78 + h00 * 0.36 : 0.95);

          ctx.fillStyle = `rgb(${Math.round(baseR * lit)}, ${Math.round(baseG * lit)}, ${Math.round(baseB * lit)})`;
          ctx.fillRect(Math.min(x0, x1) - 0.6, y0 - 0.6, Math.abs(x1 - x0) + 1.4, (y1 - y0) + 1.4);
        }
      }

      // Corner labels
      ctx.font = `600 ${Math.round(12 * dpr)}px system-ui, sans-serif`;
      if (side === 0) {
        ctx.fillStyle = 'rgba(26, 29, 27, 0.82)';
        ctx.fillRect(16 * dpr, 16 * dpr, 206 * dpr, 32 * dpr);
        ctx.fillStyle = '#A0A0A5';
        ctx.fillText(isEn ? 'BEFORE · Smooth CAD Mesh' : '位移前 · 平滑 CAD 素模（易滑脫）', 26 * dpr, 36 * dpr);
      } else {
        ctx.fillStyle = 'rgba(26, 29, 27, 0.86)';
        ctx.fillRect(W - 248 * dpr, 16 * dpr, 232 * dpr, 32 * dpr);
        ctx.fillStyle = '#D4AF37';
        ctx.fillText(isEn ? 'AFTER · BumpMesh Displaced' : '位移後 · 仿生微結構機械互鎖', W - 236 * dpr, 36 * dpr);
      }
      ctx.restore();
    }

    // Gold vertical split handle
    ctx.strokeStyle = '#D4AF37';
    ctx.lineWidth = 2.5 * dpr;
    ctx.beginPath();
    ctx.moveTo(splitX, 0);
    ctx.lineTo(splitX, H);
    ctx.stroke();

    ctx.fillStyle = '#1A1D1B';
    ctx.beginPath();
    ctx.arc(splitX, H * 0.5, 18 * dpr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#D4AF37';
    ctx.font = `700 ${Math.round(13 * dpr)}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('↔', splitX, H * 0.5);
    ctx.textAlign = 'left';
  }

  sliderInput.addEventListener('input', () => {
    splitPct = Number(sliderInput.value) / 100;
    draw();
  });

  // Direct pointer drag right on the canvas!
  let dragging = false;
  const updateFromPointer = (clientX) => {
    const r = canvas.getBoundingClientRect();
    if (r.width <= 0) return;
    splitPct = Math.max(0.04, Math.min(0.96, (clientX - r.left) / r.width));
    sliderInput.value = String(Math.round(splitPct * 100));
    draw();
  };
  canvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    canvas.setPointerCapture?.(e.pointerId);
    updateFromPointer(e.clientX);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (dragging) updateFromPointer(e.clientX);
  });
  window.addEventListener('pointerup', () => { dragging = false; });

  texButtons?.forEach((btn) => {
    btn.addEventListener('click', () => {
      texButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeTexId = btn.dataset.baTex || 'camphor';
      draw();
    });
  });

  window.addEventListener('resize', draw);
  setTimeout(draw, 30);

  return {
    redraw: draw,
    setTexture: (id) => {
      activeTexId = id;
      draw();
    },
  };
}
