/*
 * Copyright (c) 2026 Bio Mesh × BumpMesh Rebuild Contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Bio Mesh × BumpMesh Dual-Mode Exhibition Orchestrator (`showcaseApp.js`)
 * -----------------------------------------------------------------------
 * Connects:
 *  - Floating Glassmorphism Dual-Mode Navigation (`Showcase` ↔ `BumpMesh Studio`)
 *  - URL Query State Restoration & Shareable Deep Links (`?plant=...&model=...&tex=...&scene=...&time=...`)
 *  - Highlight A: 3-Step Plant-to-Substrate Configurator + Ecological Compatibility Gauges
 *  - Highlight B: 24h Circadian Shadow Play + Phosphorescent Nightlight Concept Preview
 *  - Highlight C: Watering Percolation + Bottom Chimney Ventilation + Web Audio Synthesizer
 *  - Highlight D: Cross-Section Cutaway + 3D Hotspots + Exploded View + Surface Macro Loupe
 *  - Highlight E: 1080×1920 / 1600×1000 Recipe Poster Modal + Offline QR + 1-Click Studio Handoff + 45s Attract Mode
 *  - Highlight F: Physical Coffee Mug Scale Prop + High-Res Viewport Capture + Local .3mf/.stl Drag & Drop
 *  - Section 五: 5 Scrollytelling Scientific & Ideation Chapters + Bilingual (`zh-TW` / `en`) Live Switching
 */

import {
  CMF_MATERIALS,
  MODELS_MANIFEST,
  BIOMIMETIC_TEXTURES,
  PLANTS_MANIFEST,
  LIGHT_OPTIONS,
  WATER_HABIT_OPTIONS,
  SCENES_MANIFEST,
  IDEATION_SLOTS,
  PHOTO_SLOTS,
  computeEcologicalRecommendation,
} from '../data/assetsManifest.js';
import { getLang, setLang, onLangChange } from '../i18n.js';
import { forceViewerResize } from '../viewer.js';
import { soundEngine } from './soundEngine.js';
import { getBiomimeticTextureSet } from './proceduralAssets.js';
import { ShowcaseStage } from './showcaseStage.js';
import { renderRecipePoster } from './recipePoster.js';
import {
  renderIdeationVisual,
  renderPhotoSlot,
  renderPullOffTestRigSvg,
  initBeforeAfterComparison,
} from './scrollyIllustrations.js';

const UI_COPY = {
  'zh-TW': {
    navShowcase: 'Bio Mesh 展場體驗 Showcase',
    navStudio: 'BumpMesh 完整編輯器 Studio',
    jumpDemo: '生態劇場',
    jumpOrigin: '靈感起源',
    jumpIdeation: '6 步演進',
    jumpResearch: '國科會研究',
    jumpTool: '工具誕生',
    jumpEditions: '雙版規格',
    attractBadge: '展場待機環繞中（點擊任意處接手互動）',
    heroKicker: 'NSTC BIOMIMETIC EPIPHYTIC SUBSTRATE · 桌上附生微生態設計展',
    heroTitle: '現場打造屬於你植物的桌上生態空間',
    heroSubtitle: '結合仙人掌骨維管束孔隙、樹皮微結構逆向工程與多材料 3D 列印呼吸晶格',
    step1Title: 'STEP 1 · 選擇你的附生植物主角',
    step2Title: 'STEP 2 · 日常光線與澆水習慣',
    step3Title: 'STEP 3 · 桌上空間與光影情境',
    modelSelectTitle: '基質模型切換（含本機實測仙人掌骨 .3mf）',
    texSelectTitle: '表面仿生微結構（可帶入 Studio 位移匯出）',
    dropLocalBtn: '📂 拖放或載入本機 .3mf / .stl / .glb 實測模型',
    preserveColorLbl: '保留 3MF 內嵌多材質原色',
    gaugeTitle: '生態適配度儀表',
    gaugeDisclaimer: '設計概念估算／示意模擬',
    gaugeAeration: '通氣排濕性',
    gaugeMoisture: '親水鎖水性',
    gaugeGrip: '根毛機械抓附',
    careRhythmLabel: '概念估算照護節奏',
    careDaysTpl: '約每 {min}–{max} 天澆透一次',
    circadianTitle: '24H 晝夜孔隙光影劇場',
    phosphorLabel: '微光夜燈概念預覽（無頻閃低光害延伸）',
    waterBtn: '💧 模擬澆水滲流',
    ventBtn: '🌬️ 底部煙囪對流',
    cutawayLabel: '建築剖面切片',
    explodeLabel: '分區爆炸視圖',
    hotspotsBtn: '📍 內部結構標註',
    loupeBtn: '🔍 微距放大鏡',
    scalePropBtn: '☕ 實體比例尺參考物',
    snapshotBtn: '📸 高解析截圖',
    posterBtn: '✦ 生成專屬桌上生態配方卡',
    handoffBtn: '◈ 帶入 Studio 匯出可列印 3D 檔',
    collapsePanelBtn: '收合控制面板',
    expandPanelBtn: '展開生態配置面板',
    touchGuardLocked: '👆 點擊啟用 3D 旋轉（目前為順暢捲動瀏覽模式）',
    touchGuardActive: '🔒 3D 觸控互動中（點擊鎖定以捲動頁面）',
  },
  en: {
    navShowcase: 'Bio Mesh Exhibition Showcase',
    navStudio: 'BumpMesh Full Studio Editor',
    jumpDemo: 'Live Demo',
    jumpOrigin: 'Origins',
    jumpIdeation: '6-Step Ideation',
    jumpResearch: 'NSTC Science',
    jumpTool: 'Why BumpMesh',
    jumpEditions: 'Editions',
    attractBadge: 'Attract Mode Orbiting — Touch anywhere to interact',
    heroKicker: 'NSTC BIOMIMETIC EPIPHYTIC SUBSTRATE · INDUSTRIAL DESIGN SHOWCASE',
    heroTitle: 'Craft Your Plant’s Living Desktop Micro-Ecology',
    heroSubtitle: 'Cholla skeleton macropores, reverse-engineered bark micro-relief & multi-material TPMS breathing lattices',
    step1Title: 'STEP 1 · Choose Your Epiphytic Companion',
    step2Title: 'STEP 2 · Daily Light & Watering Rhythm',
    step3Title: 'STEP 3 · Desktop Spatial Environment',
    modelSelectTitle: 'Substrate Edition & Real Cholla Scan (.3mf)',
    texSelectTitle: 'Biomimetic Micro-Relief (Studio-Ready)',
    dropLocalBtn: '📂 Drop or Browse Local .3mf / .stl / .glb Specimen',
    preserveColorLbl: 'Preserve Embedded 3MF Filament Colors',
    gaugeTitle: 'Ecological Compatibility',
    gaugeDisclaimer: 'Design Concept Estimation / Simulation',
    gaugeAeration: '360° Aeration',
    gaugeMoisture: 'Hydrophilic Buffer',
    gaugeGrip: 'Root Interlock',
    careRhythmLabel: 'Est. Watering Rhythm',
    careDaysTpl: 'Soak every ~{min}–{max} days',
    circadianTitle: '24H Circadian Pore Shadow Theater',
    phosphorLabel: 'Phosphorescent Glow Accent (Low-LUX Concept)',
    waterBtn: '💧 Simulate Watering',
    ventBtn: '🌬️ Chimney Convection',
    cutawayLabel: 'Cross-Section Cut',
    explodeLabel: 'Exploded View',
    hotspotsBtn: '📍 3D Hotspots',
    loupeBtn: '🔍 Biomimetic Loupe',
    scalePropBtn: '☕ Mug & Scale Prop',
    snapshotBtn: '📸 HD Capture',
    posterBtn: '✦ Generate My Ecological Recipe Card',
    handoffBtn: '◈ Open in Studio & Export Printable 3D',
    collapsePanelBtn: 'Hide Panel',
    expandPanelBtn: 'Open Configurator',
    touchGuardLocked: '👆 Tap to Unlock 3D Orbit (Page Scroll Active)',
    touchGuardActive: '🔒 3D Orbit Active (Tap to Resume Page Scroll)',
  },
};

const HOTSPOT_DEFS = {
  pa6: {
    'zh-TW': ['01 · PA6-CF 抗懸垂高抓附冠部', '高剛性抵抗鹿角蕨懸垂力矩，粗糙微裂紋供初期氣生根機械互鎖'],
    en: ['01 · PA6-CF High-Stiffness Anchor Crown', 'Resists overhanging frond torque; high roughness for root interlocking'],
  },
  gyroid: {
    'zh-TW': ['02 · TPMS Gyroid 三週期極小曲面', '三維連續免支撐氣水通道，引導底部冷空氣上升排走悶濕'],
    en: ['02 · TPMS Gyroid Minimal Surface', 'Self-supporting 3D continuous chimney channels preventing root rot'],
  },
  mineral: {
    'zh-TW': ['03 · 礦物排水核心 Mineral Core', '中央可填裝輕石／赤玉土顆粒，穩定重心並加速垂直排流'],
    en: ['03 · Mineral Drainage Core', 'Central pumice/mineral core lowers center of gravity & speeds percolation'],
  },
  plawood: {
    'zh-TW': ['04 · PLA-Wood 親水微孔緩衝區', '木質纖維降低水接觸角（Kariž 2018），延長根區微濕緩衝'],
    en: ['04 · PLA-Wood Hydrophilic Buffer', 'Wood fibers lower water contact angle (Kariž 2018) for gentle humidity'],
  },
  drainage: {
    'zh-TW': ['05 · 微孔濾水出水 × 可拆集水盤', '多餘水分滴入底部集水盤，保持室內書桌潔淨零外溢'],
    en: ['05 · Micro-Perforated Outlet & Catch Tray', 'Excess water collects cleanly inside the detachable desktop tray'],
  },
};

function formatTimeClock(hours) {
  const h = Math.floor(((hours % 24) + 24) % 24);
  const m = Math.round((hours - Math.floor(hours)) * 60) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function initShowcaseApp(studioBridge) {
  const showcaseRoot = document.getElementById('showcase-app');
  const canvas = document.getElementById('showcase-canvas');
  if (!showcaseRoot || !canvas) return null;

  // App state (restorable from URL query parameters!)
  const params = new URLSearchParams(window.location.search);
  const initialMode =
    params.get('mode') === 'studio' || params.has('url') ? 'studio' : 'showcase';

  const appState = {
    mode: initialMode,
    plantId: params.get('plant') || 'platycerium',
    lightId: params.get('light') || 'bright',
    waterId: params.get('water') || 'weekly',
    sceneId: params.get('scene') || 'oak',
    modelId: params.get('model') || 'multi-ed',
    textureId: params.get('tex') || 'camphor',
    timeHours: params.has('time') ? Math.max(0, Math.min(24, Number(params.get('time')) || 16.5)) : 16.5,
    userOverrodeModel: params.has('model'),
    userOverrodeTex: params.has('tex'),
    loupeEnabled: false,
    panelCollapsed: false,
    posterOrientation: 'story',
    mountingStep: 1,
    mobileOrbitUnlocked: window.innerWidth >= 768,
  };

  // Validate IDs against manifest
  if (!PLANTS_MANIFEST.some((p) => p.id === appState.plantId)) appState.plantId = 'platycerium';
  if (!LIGHT_OPTIONS.some((l) => l.id === appState.lightId)) appState.lightId = 'bright';
  if (!WATER_HABIT_OPTIONS.some((w) => w.id === appState.waterId)) appState.waterId = 'weekly';
  if (!SCENES_MANIFEST.some((s) => s.id === appState.sceneId)) appState.sceneId = 'oak';
  if (!MODELS_MANIFEST.some((m) => m.id === appState.modelId)) appState.modelId = 'multi-ed';
  if (!BIOMIMETIC_TEXTURES.some((t) => t.id === appState.textureId)) appState.textureId = 'camphor';

  const curLangKey = () => (getLang() === 'en' ? 'en' : 'zh-TW');
  const L = (obj) => (typeof obj === 'string' ? obj : obj?.[curLangKey()] || obj?.['zh-TW'] || '');
  const C = (key) => UI_COPY[curLangKey()][key] || UI_COPY['zh-TW'][key] || key;

  // Build Share URL encoding full live configuration
  function buildShareUrl() {
    const u = new URL(window.location.href.split('?')[0]);
    u.searchParams.set('plant', appState.plantId);
    u.searchParams.set('light', appState.lightId);
    u.searchParams.set('water', appState.waterId);
    u.searchParams.set('scene', appState.sceneId);
    u.searchParams.set('model', appState.modelId === 'custom-drop' ? 'cholla-scan' : appState.modelId);
    u.searchParams.set('tex', appState.textureId);
    u.searchParams.set('time', appState.timeHours.toFixed(1));
    return u.toString();
  }

  function syncUrlSilently() {
    if (appState.mode !== 'showcase') return;
    try {
      const u = new URL(window.location.href);
      u.searchParams.delete('mode');
      u.searchParams.set('plant', appState.plantId);
      u.searchParams.set('light', appState.lightId);
      u.searchParams.set('water', appState.waterId);
      u.searchParams.set('model', appState.modelId === 'custom-drop' ? 'cholla-scan' : appState.modelId);
      u.searchParams.set('tex', appState.textureId);
      u.searchParams.set('scene', appState.sceneId);
      u.searchParams.set('time', appState.timeHours.toFixed(1));
      window.history.replaceState(null, '', `${u.pathname}?${u.searchParams.toString()}${u.hash}`);
    } catch { /* file:// fallback safe */ }
  }

  // Instantiate Three.js Stage with URL-resolved initialState (prevents double initial model load!)
  let latestModelStats = null;
  const stage = new ShowcaseStage(canvas, {
    onModelStats: (stats) => {
      latestModelStats = stats;
      renderHudStats(stats);
    },
    onLoadProgress: ({ active, pct, label, error }) => {
      const overlay = document.getElementById('bm-load-overlay');
      const bar = document.getElementById('bm-load-bar');
      const txt = document.getElementById('bm-load-label');
      if (!overlay) return;
      if (error) {
        overlay.classList.remove('hidden');
        if (txt) txt.textContent = `⚠ ${error}`;
        setTimeout(() => overlay.classList.add('hidden'), 3800);
        return;
      }
      overlay.classList.toggle('hidden', !active);
      if (bar) bar.style.width = `${pct || 0}%`;
      if (txt) txt.textContent = `${label || 'Loading'} · ${pct || 0}%`;
    },
    onHotspotsUpdate: (pts) => {
      const layer = document.getElementById('bm-hotspots-layer');
      if (!layer) return;
      pts.forEach((pt) => {
        const el = layer.querySelector(`[data-hotspot-id="${pt.id}"]`);
        if (!el) return;
        el.style.display = pt.visible ? 'block' : 'none';
        el.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px, 0)`;
      });
    },
    onAttractChange: (active) => {
      const pill = document.getElementById('bm-attract-pill');
      if (pill) pill.classList.toggle('hidden', !active);
      const timeSlider = document.getElementById('bm-time-slider');
      const timeVal = document.getElementById('bm-time-display');
      if (active && stage) {
        appState.timeHours = stage.state.timeHours;
        if (timeSlider) timeSlider.value = String(appState.timeHours);
        if (timeVal) timeVal.textContent = formatTimeClock(appState.timeHours);
      }
    },
    onWebGLError: (err) => {
      const fb = document.getElementById('bm-webgl-fallback');
      if (fb) fb.classList.toggle('hidden', !err);
    },
  }, {
    modelId: appState.modelId,
    plantId: appState.plantId,
    textureId: appState.textureId,
    sceneId: appState.sceneId,
    timeHours: appState.timeHours,
  });

  // Floating Picture-in-Picture (PiP) 3D Stage Dock when user scrolls past Hero into Scrollytelling Chapters!
  let heroInViewport = true;
  let pipDismissed = false;
  const heroSection = document.getElementById('bm-hero-stage');
  const stageViewportEl = document.getElementById('bm-stage-viewport');
  const pipRestorePill = document.getElementById('bm-pip-restore-pill');

  function syncPipState() {
    if (!stageViewportEl) return;
    const wantPip = appState.mode === 'showcase' && !heroInViewport;
    stageViewportEl.classList.toggle('is-pip', wantPip);
    stageViewportEl.classList.toggle('pip-dismissed', wantPip && pipDismissed);
    if (pipRestorePill) {
      pipRestorePill.classList.toggle('hidden', !(wantPip && pipDismissed));
    }
    // Keep 3D live in PiP unless user explicitly dismissed it or switched to Studio!
    stage.setPaused(appState.mode !== 'showcase' || (wantPip && pipDismissed));
    requestAnimationFrame(() => stage.resize());
  }

  document.getElementById('bm-pip-return')?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  document.getElementById('bm-pip-hide')?.addEventListener('click', () => {
    pipDismissed = true;
    syncPipState();
  });
  pipRestorePill?.addEventListener('click', () => {
    pipDismissed = false;
    syncPipState();
  });

  if (heroSection && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        heroInViewport = entries[0]?.isIntersecting ?? true;
        if (heroInViewport) pipDismissed = false;
        syncPipState();
      },
      { threshold: 0.08 }
    );
    io.observe(heroSection);
  }

  // ── Mode Switching (Showcase ↔ Studio) ───────────────────────────────────
  function setAppMode(mode) {
    appState.mode = mode === 'studio' ? 'studio' : 'showcase';
    document.body.dataset.appMode = appState.mode;

    document.getElementById('nav-mode-showcase')?.classList.toggle('active', appState.mode === 'showcase');
    document.getElementById('nav-mode-studio')?.classList.toggle('active', appState.mode === 'studio');
    document.getElementById('bm-nav-jumps')?.classList.toggle('hidden', appState.mode !== 'showcase');

    if (appState.mode === 'studio') {
      syncPipState();
      requestAnimationFrame(() => {
        forceViewerResize();
        window.dispatchEvent(new Event('resize'));
      });
    } else {
      syncPipState();
      requestAnimationFrame(() => stage.resize());
    }
    soundEngine.playUiTick(appState.mode === 'studio' ? 480 : 390);
  }

  // ── Render Dynamic Configurator & Ecological Gauges ──────────────────────
  function updateConfiguratorRecommendation(applySuggestedModelAndTex = false) {
    const rec = computeEcologicalRecommendation({
      plantId: appState.plantId,
      lightId: appState.lightId,
      waterId: appState.waterId,
      modelId: applySuggestedModelAndTex && !appState.userOverrodeModel ? null : appState.modelId,
      textureId: applySuggestedModelAndTex && !appState.userOverrodeTex ? null : appState.textureId,
    });

    if (applySuggestedModelAndTex) {
      if (!appState.userOverrodeModel && rec.model.id !== appState.modelId) {
        appState.modelId = rec.model.id;
        stage.setModel(appState.modelId);
      }
      if (!appState.userOverrodeTex && rec.texture.id !== appState.textureId) {
        appState.textureId = rec.texture.id;
        stage.setBiomimeticTexture(appState.textureId);
      }
    }

    // Highlight active pills
    document.querySelectorAll('[data-plant-id]').forEach((el) =>
      el.classList.toggle('active', el.dataset.plantId === appState.plantId)
    );
    document.querySelectorAll('[data-light-id]').forEach((el) =>
      el.classList.toggle('active', el.dataset.lightId === appState.lightId)
    );
    document.querySelectorAll('[data-water-id]').forEach((el) =>
      el.classList.toggle('active', el.dataset.waterId === appState.waterId)
    );
    document.querySelectorAll('[data-scene-id]').forEach((el) =>
      el.classList.toggle('active', el.dataset.sceneId === appState.sceneId)
    );
    document.querySelectorAll('[data-model-id]').forEach((el) =>
      el.classList.toggle('active', el.dataset.modelId === appState.modelId)
    );
    document.querySelectorAll('[data-tex-id]').forEach((el) =>
      el.classList.toggle('active', el.dataset.texId === appState.textureId)
    );

    // Update Gauges
    const setBar = (id, val) => {
      const fill = document.getElementById(`bm-bar-${id}`);
      const num = document.getElementById(`bm-val-${id}`);
      if (fill) fill.style.width = `${val}%`;
      if (num) num.textContent = `${val}%`;
    };
    setBar('aeration', rec.metrics.aeration);
    setBar('moisture', rec.metrics.moisture);
    setBar('grip', rec.metrics.grip);

    const careEl = document.getElementById('bm-care-rhythm-val');
    if (careEl) {
      careEl.textContent = C('careDaysTpl')
        .replace('{min}', rec.metrics.estDaysMin)
        .replace('{max}', rec.metrics.estDaysMax);
    }

    const cmfRow = document.getElementById('bm-active-cmf-chips');
    if (cmfRow) {
      cmfRow.innerHTML = rec.model.materials
        .map((k) => CMF_MATERIALS[k])
        .filter(Boolean)
        .map(
          (m) => `
          <span class="bm-cmf-chip" title="${L(m.role)}">
            <i style="background:${m.hex}"></i>
            <strong>${m.code}</strong>
            <small>${m.finishName}</small>
          </span>`
        )
        .join('');
    }

    const plantDescEl = document.getElementById('bm-plant-live-note');
    if (plantDescEl) {
      plantDescEl.innerHTML = `<strong>${L(rec.plant.name)}</strong> <em>(${rec.plant.latin})</em> — ${L(rec.plant.summary)}`;
    }

    syncUrlSilently();
    return rec;
  }

  function renderHudStats(stats) {
    if (!stats) return;
    const el = document.getElementById('bm-model-hud');
    if (!el) return;
    const triStr = stats.triangles.toLocaleString();
    const sizeStr = `${stats.sizeMm.x} × ${stats.sizeMm.z} × H ${stats.sizeMm.y} mm`;
    const mbStr = stats.fileSizeMB > 0 ? ` · ${stats.fileSizeMB} MB` : '';
    const partStr = stats.partCount > 1 ? ` · ${stats.partCount} parts` : '';
    const swatchHtml = (stats.embeddedColors || [])
      .slice(0, 4)
      .map((hex) => `<span class="bm-hud-dot" style="background:${hex}" title="${hex}"></span>`)
      .join('');
    el.innerHTML = `
      <span class="bm-hud-tag">${stats.isRealScan ? 'REAL 3MF/STL' : 'PROCEDURAL 60FPS'}</span>
      <span><strong>${stats.name}</strong></span>
      <span>${sizeStr}</span>
      <span>${triStr} tris${mbStr}${partStr}</span>
      <span class="bm-hud-swatches">${swatchHtml}</span>
    `;
  }

  // ── Populate Configurator Options & Scrollytelling Chapters ──────────────
  let beforeAfterCtrl = null;

  function renderAllStaticAndDynamicMarkup() {
    // Nav & Static Labels
    document.querySelectorAll('[data-bm-copy]').forEach((el) => {
      const k = el.dataset.bmCopy;
      if (k) el.textContent = C(k);
    });

    // Language toggle state
    const isEn = curLangKey() === 'en';
    document.getElementById('bm-lang-zh')?.classList.toggle('active', !isEn);
    document.getElementById('bm-lang-en')?.classList.toggle('active', isEn);

    // Step 1: Plants
    const plantsGrid = document.getElementById('bm-plants-grid');
    if (plantsGrid) {
      plantsGrid.innerHTML = PLANTS_MANIFEST.map(
        (p) => `
        <button type="button" class="bm-choice-card" data-plant-id="${p.id}">
          <span class="bm-choice-icon">${p.icon}</span>
          <span class="bm-choice-body">
            <strong>${L(p.name)}</strong>
            <small>${L(p.tag)}</small>
          </span>
        </button>`
      ).join('');
    }

    // Step 2: Light & Water
    const lightRow = document.getElementById('bm-light-row');
    if (lightRow) {
      lightRow.innerHTML = LIGHT_OPTIONS.map(
        (l) => `<button type="button" class="bm-pill-btn" data-light-id="${l.id}">${L(l.name)}</button>`
      ).join('');
    }
    const waterRow = document.getElementById('bm-water-row');
    if (waterRow) {
      waterRow.innerHTML = WATER_HABIT_OPTIONS.map(
        (w) => `<button type="button" class="bm-pill-btn" data-water-id="${w.id}">${L(w.name)}</button>`
      ).join('');
    }

    // Step 3: Tabletop Scenes
    const scenesGrid = document.getElementById('bm-scenes-grid');
    if (scenesGrid) {
      scenesGrid.innerHTML = SCENES_MANIFEST.map(
        (s) => `
        <button type="button" class="bm-scene-btn" data-scene-id="${s.id}">
          <span class="bm-scene-swatch" style="background:${s.deskColor};border-color:${s.wallColor}"></span>
          <span>
            <strong>${L(s.name)}</strong>
            <small>${L(s.sub)}</small>
          </span>
        </button>`
      ).join('');
    }

    // Models list (including Real Scan .3mf files!)
    const modelsList = document.getElementById('bm-models-list');
    if (modelsList) {
      modelsList.innerHTML = MODELS_MANIFEST.map(
        (m) => `
        <button type="button" class="bm-model-btn" data-model-id="${m.id}">
          <div class="bm-model-top">
            <span class="bm-model-badge ${m.type === 'file' ? 'real' : ''}">${L(m.badge)}</span>
            ${m.lazyHeavy ? '<span class="bm-lazy-chip">ASYNC LAZY</span>' : ''}
          </div>
          <strong>${L(m.name)}</strong>
          <small>${curLangKey() === 'en' ? (m.specsEn || m.specs) : m.specs}</small>
        </button>`
      ).join('');
    }

    // Biomimetic Textures
    const texGrid = document.getElementById('bm-textures-grid');
    if (texGrid) {
      texGrid.innerHTML = BIOMIMETIC_TEXTURES.map(
        (t) => `
        <button type="button" class="bm-tex-btn" data-tex-id="${t.id}">
          <strong>${L(t.name)}</strong>
          <small>${L(t.subtitle)}</small>
        </button>`
      ).join('');
    }

    // 3D Hotspots DOM nodes
    const hotspotsLayer = document.getElementById('bm-hotspots-layer');
    if (hotspotsLayer) {
      hotspotsLayer.innerHTML = Object.entries(HOTSPOT_DEFS)
        .map(([id, copy]) => {
          const [title, desc] = copy[curLangKey()] || copy['zh-TW'];
          return `
            <div class="bm-hotspot" data-hotspot-id="${id}">
              <span class="bm-hotspot-dot"></span>
              <div class="bm-hotspot-card">
                <strong>${title}</strong>
                <p>${desc}</p>
              </div>
            </div>`;
        })
        .join('');
    }

    // Scrollytelling Dynamic Sections (Ideation 6-step, NSTC Pull-Off Rig, Photo Slots, Bilingual Narrative)
    renderScrollytellingChapters();
    updateConfiguratorRecommendation(false);
    if (latestModelStats) renderHudStats(latestModelStats);
  }

  function renderScrollytellingChapters() {
    const isEn = curLangKey() === 'en';
    const container = document.getElementById('bm-scrolly-chapters');
    if (!container) return;

    const ideationCards = IDEATION_SLOTS.map(
      (slot) => `
      <article class="bm-ideation-card">
        <div class="bm-ideation-step">STEP ${slot.step}</div>
        ${renderIdeationVisual(slot, curLangKey())}
        <h3>${L(slot.title)}</h3>
        <p>${L(slot.desc)}</p>
      </article>`
    ).join('');

    container.innerHTML = `
      <!-- Chapter 01: Why Not Flat Boards? -->
      <section id="bm-sec-origin" class="bm-chapter">
        <div class="bm-chapter-head">
          <span class="bm-kicker">01 // BIOMIMETIC ORIGINS</span>
          <h2>${isEn ? 'Why Not Flat Wooden Boards?' : '靈感起源：為何告別傳統扁平上板木片？'}</h2>
          <p>${
            isEn
              ? 'Conventional flat pine or harvested tree-fern slabs trap stagnant moisture, decay rapidly indoors, and offer poor 2D surface grip. Bio Mesh learns from three evolutionary masterpieces in nature.'
              : '傳統鹿角蕨與著生蘭常綁附於扁平松木板或野生蛇木板：室內澆水易滴漏發霉、中心悶濕爛根，且平滑表面缺乏根毛抓附力；野生蛇木更面臨保育採伐壓力。Bio Mesh 從自然界三大演化原型尋找解答。'
          }</p>
        </div>
        <div class="bm-triad-grid">
          <article class="bm-triad-card">
            <span class="bm-triad-num">PROTOTYPE I</span>
            <h3>${isEn ? 'Cholla Cactus Skeleton' : '仙人掌木質化多孔骨架'}</h3>
            <p>${
              isEn
                ? 'Cylindropuntia vascular skeletons form hollow tubular lattices that deliver exceptional bending stiffness-to-weight ratios while enabling 360° convective root respiration.'
                : '仙人掌骨（Cylindropuntia）由中空網狀維管束構成圓筒晶格，兼具極輕量抗彎剛性與 360° 全向透氣孔洞，徹底解決附生根系悶濕腐爛痛點。'
            }</p>
          </article>
          <article class="bm-triad-card">
            <span class="bm-triad-num">PROTOTYPE II</span>
            <h3>${isEn ? 'Amphibian Capillary Epidermis' : '兩棲類蛙皮毛細微溝槽'}</h3>
            <p>${
              isEn
                ? 'Polygonal micro-tubercles separated by interconnected capillary channels spread moisture laterally across the surface by passive surface tension.'
                : '樹蛙表皮的微米至毫米級多邊形節點陣列被連通毛細溝槽包圍，能藉由表面張力被動將水分均勻導流擴散，在透氣同時維持穩定微濕薄膜。'
            }</p>
          </article>
          <article class="bm-triad-card">
            <span class="bm-triad-num">PROTOTYPE III · BURNS 2021 / 2025</span>
            <h3>${isEn ? 'Epiphytic Colony Nest Architecture' : '鹿角蕨群聚堆疊演化（Burns 2021/2025）'}</h3>
            <p>${
              isEn
                ? 'Staghorn ferns evolve cooperative sponge-nest fronds that intercept canopy rainfall at the crown while anchoring tightly onto vertical fissured bark.'
                : '參考演化生態學家 KC Burns (2021, 2025) 對鹿角蕨群聚結構之研究：上冠截留水分與落葉養分、下段緊密抓附粗糙樹皮裂隙，啟發我們「上抓附、中呼吸、下調濕」的三段立體生態柱。'
            }</p>
          </article>
        </div>
      </section>

      <!-- Chapter 02: 6-Step Ideation Timeline -->
      <section id="bm-sec-ideation" class="bm-chapter">
        <div class="bm-chapter-head">
          <span class="bm-kicker">02 // IDEATION PROCESS</span>
          <h2>${isEn ? '6-Step Biomimetic Design Evolution' : '6 步設計演進時間軸：從自然骨架到桌上微生態'}</h2>
          <p>${
            isEn
              ? 'From biological skeleton analysis to TPMS Gyroid integration and dual-edition DFAM (Design for Additive Manufacturing).'
              : '由仙人掌骨結構解析出發，結合無支撐積層製造（Supportless DFAM）與多材料機能分區，逐步收斂為可於書桌潔淨運作的微生態系統。'
          }</p>
        </div>
        <div class="bm-ideation-grid">${ideationCards}</div>
      </section>

      <!-- Chapter 03: NSTC Scientific Research & Biomechanical Validation -->
      <section id="bm-sec-research" class="bm-chapter">
        <div class="bm-chapter-head">
          <span class="bm-kicker">03 // NSTC RESEARCH FOUNDATION</span>
          <h2>${isEn ? 'Scientific Framework & Biomechanical Pull-Off Protocol' : '國科會科學研究脈絡與生物力學驗證框架'}</h2>
          <div class="bm-honesty-banner">
            <span class="bm-gold-dot"></span>
            <div>
              <strong>${
                isEn
                  ? 'Academic Integrity Notice: Validation Protocol Currently in Execution'
                  : '學術誠信標示：研究驗證設計進行中，實測拉拔數據將於實驗完成後補入'
              }</strong>
              <p>${
                isEn
                  ? 'No fabricated pull-off force numbers are shown. Below are our reverse-engineering workflow, peer-reviewed material mechanisms, and experimental test apparatus.'
                  : '本展示嚴守學術倫理，絕不編造尚未完成之拉拔力數值。以下完整呈現本研究之逆向工程流程、材料文獻依據與標準化拉拔測試方法設計。'
              }</p>
            </div>
          </div>
        </div>

        <div class="bm-research-cols">
          <div class="bm-research-stack">
            <div class="bm-science-card">
              <h3>${isEn ? '3D Bark Reverse-Engineering Pipeline' : '高解析 3D 樹皮逆向工程管線'}</h3>
              <div class="bm-pipeline-steps">
                <span>1. ${isEn ? '3D Optical Scan (Camphor / Champagne Wood / Tree-Fern / Cholla)' : '高解析 3D 掃描採集（老樟樹／香檳木／蛇木／仙人掌骨）'}</span>
                <span>→</span>
                <span>2. ${isEn ? 'Point-Cloud Manifold Repair' : '點雲破面修復與去噪'}</span>
                <span>→</span>
                <span>3. ${isEn ? 'Digital Bark Relief Library' : '建立數位生物樹皮資料庫'}</span>
                <span>→</span>
                <span>4. ${isEn ? '16-bit Displacement Heightmaps' : '正規化灰階置換高度圖'}</span>
              </div>
            </div>

            <div class="bm-literature-grid">
              <div class="bm-lit-item">
                <span class="bm-lit-cite">Kariž et al., 2018</span>
                <h4>${isEn ? 'Wood-Filled PLA Hydrophilicity' : '木質填充 PLA 提升表面親水性'}</h4>
                <p>${
                  isEn
                    ? 'Incorporating wood particles into PLA significantly lowers surface water contact angle and increases moisture sorption buffering compared to neat hydrophobic polymers.'
                    : '證實添加木質纖維之 Wood-PLA 可顯著降低水接觸角、提升表面親水性與吸放濕緩衝能力，解決純塑膠表面過於疏水導致水珠直接滑落之問題。'
                }</p>
              </div>
              <div class="bm-lit-item">
                <span class="bm-lit-cite">Tay et al., 2021</span>
                <h4>${isEn ? 'Mechanical Interlocking & Bio-Glue' : '氣生根機械互鎖與生物膠附著'}</h4>
                <p>${
                  isEn
                    ? 'Botanical attachment relies on root hairs conforming into micro-undercuts before secreting lignified/polysaccharide bio-adhesives.'
                    : '解析著生植物附著機制：氣生根與根毛先順應基材毫米／微米級溝槽形成物理「機械互鎖」，再分泌多醣生物膠完成穩固固著。'
                }</p>
              </div>
              <div class="bm-lit-item">
                <span class="bm-lit-cite">Barthlott et al., 2017</span>
                <h4>${isEn ? 'Hierarchical Biological Surfaces' : '自然界多尺度層級表面效應'}</h4>
                <p>${
                  isEn
                    ? 'Multi-scale surface roughness governs wetting, capillary transport, and biological colonization.'
                    : '闡明生物表面宏觀孔隙與微觀粗糙度疊加之層級結構（Hierarchical Structure）如何同時調控毛細輸水與生物附著表現。'
                }</p>
              </div>
            </div>
          </div>

          <div class="bm-rig-box">
            ${renderPullOffTestRigSvg(curLangKey())}
            ${renderPhotoSlot(PHOTO_SLOTS.scanLabPhoto, 'lab', curLangKey())}
          </div>
        </div>
      </section>

      <!-- Chapter 04: Why BumpMesh Rebuild? (Interactive Before/After + Web Workers) -->
      <section id="bm-sec-tool" class="bm-chapter">
        <div class="bm-chapter-head">
          <span class="bm-kicker">04 // WHY BUMPMESH REBUILD?</span>
          <h2>${isEn ? 'Turning Digital Bark Scans into Printable 3D Micro-Topography' : '專屬工具誕生：讓每個人都能在瀏覽器直接生成仿生微結構網格'}</h2>
          <p>${
            isEn
              ? 'Traditional CAD software chokes when displacing millions of organic bark triangles onto porous 3D lattices. BumpMesh Rebuild runs an adaptive Web Worker subdivision & watertight decimation pipeline 100% locally in your browser.'
              : '傳統 CAD 軟體難以在不規則多孔曲面上套用百萬面級別的自然樹皮位移；切片軟體內建的 Fuzzy Skin 則僅有隨機雜訊。因此我們重構升級 BumpMesh 瀏覽器工作台，透過多執行緒 Web Workers 在本機高速完成自適應細分、真實生物高度圖位移與水密減面匯出。'
          }</p>
        </div>

        <div class="bm-tool-showcase">
          <div class="bm-ba-panel">
            <div class="bm-ba-toolbar">
              <span>${isEn ? 'Drag slider to compare micro-relief:' : '拖曳滑桿對比「平滑素模 vs 位移微結構」：'}</span>
              <div class="bm-ba-tex-pills">
                ${BIOMIMETIC_TEXTURES.map(
                  (t, i) => `<button type="button" class="bm-mini-pill ${i === 1 ? 'active' : ''}" data-ba-tex="${t.id}">${L(t.name)}</button>`
                ).join('')}
              </div>
            </div>
            <div class="bm-ba-canvas-wrap">
              <canvas id="bm-ba-canvas" aria-label="Before and after mesh displacement comparison"></canvas>
            </div>
            <input type="range" id="bm-ba-slider" min="4" max="96" value="50" class="bm-gold-slider" aria-label="Before After split position" />
          </div>

          <div class="bm-worker-cards">
            <div class="bm-worker-item">
              <strong>100% Local Web Workers</strong>
              <p>${
                isEn
                  ? 'previewWorker, exportWorker, outlineWrapWorker & stepWorker run off the main UI thread — zero cloud upload, instant privacy.'
                  : '獨立 previewWorker / exportWorker / outlineWrapWorker / stepWorker 多執行緒運算，零雲端上傳、不卡死畫面。'
              }</p>
            </div>
            <div class="bm-worker-item">
              <strong>STL · OBJ · 3MF · STEP</strong>
              <p>${
                isEn
                  ? 'Direct CAD B-Rep STEP tessellation, multi-layer surface paint masking, overhang protection (-Z lock), and watertight decimation.'
                  : '支援 STEP 工程檔直接剖分、局部筆刷遮罩、FDM 免支撐懸垂保護（防止 -Z 下垂）與水密流形減面輸出。'
              }</p>
            </div>
            <button type="button" id="bm-chapter-open-studio" class="bm-cta-gold">
              ${C('handoffBtn')}
            </button>
          </div>
        </div>
      </section>

      <!-- Chapter 05: Physical Dual Editions & 3-Step Mounting Guide -->
      <section id="bm-sec-editions" class="bm-chapter">
        <div class="bm-chapter-head">
          <span class="bm-kicker">05 // PHYSICAL EDITIONS &amp; MOUNTING GUIDE</span>
          <h2>${isEn ? 'Two Physical Editions & 3-Step Epiphyte Mounting' : '實體雙版本規格與 3 步驟水苔上板指南'}</h2>
        </div>

        <div class="bm-editions-grid">
          <article class="bm-edition-card">
            ${renderPhotoSlot(PHOTO_SLOTS.multiEditionPhoto, 'multi', curLangKey())}
            <div class="bm-edition-body">
              <span class="bm-edition-tag">FLAGSHIP MULTI-MATERIAL</span>
              <h3>Multi-Material Edition</h3>
              <p class="bm-edition-spec">PA6-CF / PLA-CF / PLA-Wood  ·  H 330 mm × Ø 90 mm  ·  ~350 g <em>(${isEn ? 'est.' : '概念估算'})</em></p>
              <p>${
                isEn
                  ? 'Engineered for mature Platycerium and epiphytic orchids requiring maximum structural overhang resistance and tri-zone moisture buffering.'
                  : '專為鹿角蕨與氣生根蘭花打造的三段多材料旗艦版，整合碳纖高剛性冠部、苔蘚綠呼吸晶格與溫潤木質親水底座。'
              }</p>
              <button type="button" class="bm-outline-btn" data-preview-edition="multi-ed">
                ${isEn ? '↑ Preview Multi-Material in 3D Stage' : '↑ 在上方 3D 展台預覽此版本'}
              </button>
            </div>
          </article>

          <article class="bm-edition-card">
            ${renderPhotoSlot(PHOTO_SLOTS.monoEditionPhoto, 'mono', curLangKey())}
            <div class="bm-edition-body">
              <span class="bm-edition-tag moss">COMPACT MONO-MATERIAL</span>
              <h3>Mono-Material Edition</h3>
              <p class="bm-edition-spec">PLA-CF Matcha Moss  ·  H 220 mm × Ø 110 mm  ·  ~260 g <em>(${isEn ? 'est.' : '概念估算'})</em></p>
              <p>${
                isEn
                  ? 'Single-extruder supportless print with wide Ø110 mm stability — zero purge waste, accessible on any desktop FDM 3D printer.'
                  : '單噴頭免換料零廢料設計，寬口徑低重心比例極度穩固，任何單色桌面級 FDM 3D 列印機皆可直接無支撐印製。'
              }</p>
              <button type="button" class="bm-outline-btn" data-preview-edition="mono-ed">
                ${isEn ? '↑ Preview Mono-Material in 3D Stage' : '↑ 在上方 3D 展台預覽此版本'}
              </button>
            </div>
          </article>
        </div>

        <div class="bm-mounting-guide">
          <h3>${isEn ? '3-Step Clean Desktop Mounting Guide' : '3 步驟潔淨上板與照護流程'}</h3>
          <div class="bm-mount-steps">
            <div class="bm-mount-card">
              <span class="bm-mount-num">01</span>
              <h4>${isEn ? 'Core Mineral & Sphagnum Bedding' : '核心輕石與微濕水苔鋪墊'}</h4>
              <p>${
                isEn
                  ? 'Place coarse pumice in the lower drainage core for ballast, then press pre-soaked New Zealand sphagnum moss onto the upper front saddle.'
                  : '於底部核心置入少量輕石增加配重與排水，再將微濕水苔鋪設於中上段前側凹槽，切勿塞滿中央 Gyroid 呼吸煙囪。'
              }</p>
            </div>
            <div class="bm-mount-card">
              <span class="bm-mount-num">02</span>
              <h4>${isEn ? 'Anchor-Pore Tie-Down (Zero Nails)' : '穿過預留錨定孔無釘綁附'}</h4>
              <p>${
                isEn
                  ? 'Thread clear nylon line through the macro anchor apertures around the shield-frond base — no rusty screws or wooden staples required.'
                  : '利用柱體兩側預留的大尺度錨定孔直接穿過透明魚線或植物綁帶固定根球，完全免釘槍、免鐵絲生鏽困擾。'
              }</p>
            </div>
            <div class="bm-mount-card">
              <span class="bm-mount-num">03</span>
              <h4>${isEn ? 'Top Percolation & Chimney Breathing' : '頂部澆透 × 集水盤潔淨歸位'}</h4>
              <p>${
                isEn
                  ? 'Pour water gently into the top crown opening; excess drains into the detachable tray while bottom 360° intakes circulate fresh air.'
                  : '日常可直接由頂部開口緩緩注水潤透水苔，多餘水分自動匯入底部集水盤，搭配底部 360° 進氣晶格維持根區清爽呼吸。'
              }</p>
            </div>
          </div>
        </div>
      </section>
    `;

    // Wire Before/After interactive canvas
    beforeAfterCtrl = initBeforeAfterComparison(
      document.getElementById('bm-ba-canvas'),
      document.getElementById('bm-ba-slider'),
      container.querySelectorAll('[data-ba-tex]'),
      curLangKey
    );

    // Wire chapter CTA buttons
    document.getElementById('bm-chapter-open-studio')?.addEventListener('click', () => triggerStudioHandoff());
    container.querySelectorAll('[data-preview-edition]').forEach((btn) => {
      btn.addEventListener('click', () => {
        appState.modelId = btn.dataset.previewEdition;
        appState.userOverrodeModel = true;
        stage.setModel(appState.modelId);
        updateConfiguratorRecommendation(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
  }

  // ── Biomimetic Macro Loupe Overlay Renderer ──────────────────────────────
  const loupeEl = document.getElementById('bm-macro-loupe');
  const loupeCanvas = document.getElementById('bm-loupe-canvas');

  function renderMacroLoupeAt(clientX, clientY) {
    if (!appState.loupeEnabled || !loupeEl || !loupeCanvas) return;
    const hit = stage.raycastForLoupe(clientX, clientY);
    if (!hit) {
      loupeEl.classList.add('hidden');
      return;
    }

    loupeEl.classList.remove('hidden');
    const padX = Math.min(hit.localX + 22, (canvas.clientWidth || 800) - 290);
    const padY = Math.max(16, hit.localY - 130);
    loupeEl.style.transform = `translate3d(${Math.max(12, padX)}px, ${padY}px, 0)`;

    const texMeta = BIOMIMETIC_TEXTURES.find((t) => t.id === appState.textureId) || BIOMIMETIC_TEXTURES[0];
    const texSet = getBiomimeticTextureSet(texMeta.id);

    // Draw zoomed micro-relief + cross-section elevation curve inside loupe canvas!
    const ctx = loupeCanvas.getContext('2d');
    const S = 128;
    loupeCanvas.width = S;
    loupeCanvas.height = S;
    const srcX = Math.floor((((hit.uv.x % 1) + 1) % 1) * (texSet.size - 64));
    const srcY = Math.floor((((hit.uv.y % 1) + 1) % 1) * (texSet.size - 64));

    ctx.save();
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(texSet.normalCanvas, srcX, srcY, 64, 64, 0, 0, S, S);

    // Overlay real height profile waveform across center of optical reticle
    ctx.strokeStyle = '#D4AF37';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 48; i++) {
      const hx = (srcX + i) % texSet.size;
      const hy = (srcY + 32) % texSet.size;
      const hv = texSet.heights[hy * texSet.size + hx];
      const px = (i / 47) * S;
      const py = S * 0.78 - hv * 28;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();

    const titleEl = document.getElementById('bm-loupe-title');
    const descEl = document.getElementById('bm-loupe-desc');
    if (titleEl) titleEl.textContent = L(texMeta.loupeTitle);
    if (descEl) descEl.textContent = L(texMeta.loupeNote);
  }

  // ── Seamless Studio Handoff (`帶入 Studio 匯出可列印 3D 檔`) ────────────
  async function triggerStudioHandoff() {
    soundEngine.playUiTick(560);
    const rec = computeEcologicalRecommendation({
      plantId: appState.plantId,
      lightId: appState.lightId,
      waterId: appState.waterId,
      modelId: appState.modelId,
      textureId: appState.textureId,
    });

    // Export current Showcase substrate into a real binary STL File so Studio opens WITH the model ready!
    let stlFile = null;
    try {
      stlFile = stage.exportSubstrateAsSTLFile();
    } catch (e) {
      console.warn('Could not serialize procedural substrate for Studio handoff:', e);
    }

    setAppMode('studio');
    if (studioBridge?.handoff) {
      await studioBridge.handoff({
        file: stlFile,
        presetName: rec.texture.studioPresetName,
        fallbackPresetName: rec.texture.fallbackPresetName,
        amplitude: rec.texture.studioAmplitude,
        scaleMm: rec.texture.studioScaleMm,
        mappingMode: rec.texture.studioMappingMode,
      });
    }
  }

  // ── Recipe Poster Modal Controller ───────────────────────────────────────
  async function openRecipePosterModal() {
    soundEngine.playShutter();
    const modal = document.getElementById('bm-poster-modal');
    const posterCanvas = document.getElementById('bm-poster-canvas');
    if (!modal || !posterCanvas) return;

    modal.classList.remove('hidden');
    const snapshotDataUrl = stage.captureSnapshotDataURL();
    const rec = updateConfiguratorRecommendation(false);
    const sceneCfg = SCENES_MANIFEST.find((s) => s.id === appState.sceneId) || SCENES_MANIFEST[0];
    const shareUrl = buildShareUrl();

    const urlInput = document.getElementById('bm-share-url-input');
    if (urlInput) urlInput.value = shareUrl;

    await renderRecipePoster(posterCanvas, {
      orientation: appState.posterOrientation,
      lang: curLangKey(),
      snapshotDataUrl,
      recommendation: rec,
      sceneConfig: sceneCfg,
      timeHours: appState.timeHours,
      shareUrl,
    });
  }

  // ── Event Delegation & Interactive Controls Wiring ───────────────────────
  function wireEvents() {
    // Global activity resets 45s Attract Mode idle timer
    ['pointerdown', 'wheel', 'keydown', 'touchstart'].forEach((evt) => {
      window.addEventListener(evt, () => stage.noteUserInteraction(), { passive: true });
    });

    // Top Floating Navbar Mode Switcher
    document.getElementById('nav-mode-showcase')?.addEventListener('click', () => setAppMode('showcase'));
    document.getElementById('nav-mode-studio')?.addEventListener('click', () => setAppMode('studio'));

    // Top Navbar Quick Bilingual Switch (`繁中` / `EN`)
    document.getElementById('bm-lang-zh')?.addEventListener('click', () => setLang('zh-TW'));
    document.getElementById('bm-lang-en')?.addEventListener('click', () => setLang('en'));

    // Web Audio Sound Toggle
    const soundBtn = document.getElementById('bm-sound-toggle');
    soundBtn?.addEventListener('click', () => {
      const on = soundEngine.toggle();
      soundBtn.classList.toggle('active', on);
      soundBtn.setAttribute('aria-pressed', String(on));
      soundBtn.textContent = on ? '🔊' : '🔇';
    });

    // Attract Mode Toggle
    const attractToggleBtn = document.getElementById('bm-attract-toggle');
    attractToggleBtn?.addEventListener('click', () => {
      const next = !stage.state.attractEnabled;
      stage.setAttractEnabled(next);
      attractToggleBtn.classList.toggle('active', next);
      attractToggleBtn.setAttribute('aria-pressed', String(next));
    });

    // Delegated clicks inside Showcase Configurator
    showcaseRoot.addEventListener('click', (e) => {
      const plantBtn = e.target.closest('[data-plant-id]');
      if (plantBtn) {
        soundEngine.playUiTick(380);
        appState.plantId = plantBtn.dataset.plantId;
        stage.setPlant(appState.plantId);
        updateConfiguratorRecommendation(true);
        return;
      }

      const lightBtn = e.target.closest('[data-light-id]');
      if (lightBtn) {
        soundEngine.playUiTick(420);
        appState.lightId = lightBtn.dataset.lightId;
        updateConfiguratorRecommendation(true);
        return;
      }

      const waterBtn = e.target.closest('[data-water-id]');
      if (waterBtn) {
        soundEngine.playUiTick(420);
        appState.waterId = waterBtn.dataset.waterId;
        updateConfiguratorRecommendation(true);
        return;
      }

      const sceneBtn = e.target.closest('[data-scene-id]');
      if (sceneBtn) {
        soundEngine.playUiTick(350);
        appState.sceneId = sceneBtn.dataset.sceneId;
        stage.setSceneEnvironment(appState.sceneId, true);
        appState.timeHours = stage.state.timeHours;
        const ts = document.getElementById('bm-time-slider');
        const td = document.getElementById('bm-time-display');
        if (ts) ts.value = String(appState.timeHours);
        if (td) td.textContent = formatTimeClock(appState.timeHours);
        // Auto-enable Phosphorescent Glow Accent when switching into Midnight Museum Spotlight!
        if (appState.sceneId === 'museum') {
          const pChk = document.getElementById('bm-phosphor-chk');
          if (pChk && !pChk.checked) {
            pChk.checked = true;
            stage.setPhosphorGlow(true);
          }
        }
        updateConfiguratorRecommendation(false);
        return;
      }

      const modelBtn = e.target.closest('[data-model-id]');
      if (modelBtn) {
        soundEngine.playUiTick(310);
        appState.modelId = modelBtn.dataset.modelId;
        appState.userOverrodeModel = true;
        stage.setModel(appState.modelId);
        updateConfiguratorRecommendation(false);
        return;
      }

      const texBtn = e.target.closest('[data-tex-id]');
      if (texBtn) {
        soundEngine.playUiTick(460);
        appState.textureId = texBtn.dataset.texId;
        appState.userOverrodeTex = true;
        stage.setBiomimeticTexture(appState.textureId);
        beforeAfterCtrl?.setTexture(appState.textureId);
        updateConfiguratorRecommendation(false);
        return;
      }

      const timePreset = e.target.closest('[data-time-preset]');
      if (timePreset) {
        soundEngine.playUiTick(490);
        const h = Number(timePreset.dataset.timePreset);
        appState.timeHours = h;
        stage.setTimeOfDay(h);
        const ts = document.getElementById('bm-time-slider');
        const td = document.getElementById('bm-time-display');
        if (ts) ts.value = String(h);
        if (td) td.textContent = formatTimeClock(h);
        if (h >= 21 || h <= 5) {
          const pChk = document.getElementById('bm-phosphor-chk');
          if (pChk && !pChk.checked) {
            pChk.checked = true;
            stage.setPhosphorGlow(true);
          }
        }
        syncUrlSilently();
      }
    });

    // Preserve 3MF Embedded Colors checkbox
    document.getElementById('bm-preserve-color-chk')?.addEventListener('change', (e) => {
      stage.setPreserve3mfColors(e.target.checked);
    });

    // Circadian Time Slider
    const timeSlider = document.getElementById('bm-time-slider');
    const timeDisplay = document.getElementById('bm-time-display');
    timeSlider?.addEventListener('input', () => {
      appState.timeHours = Number(timeSlider.value);
      stage.setTimeOfDay(appState.timeHours);
      if (timeDisplay) timeDisplay.textContent = formatTimeClock(appState.timeHours);
      syncUrlSilently();
    });

    // Phosphorescent Nightlight Toggle
    document.getElementById('bm-phosphor-chk')?.addEventListener('change', (e) => {
      soundEngine.playUiTick(540);
      stage.setPhosphorGlow(e.target.checked);
    });

    // Watering Simulation & Bottom Chimney Ventilation
    document.getElementById('bm-water-sim-btn')?.addEventListener('click', () => {
      stage.triggerWatering();
      soundEngine.playWaterSequence();
    });

    const ventBtn = document.getElementById('bm-vent-sim-btn');
    ventBtn?.addEventListener('click', () => {
      const next = !stage.state.ventilation;
      stage.setVentilation(next);
      ventBtn.classList.toggle('active', next);
      ventBtn.setAttribute('aria-pressed', String(next));
      soundEngine.playAirflowChime(next);
    });

    // Architectural Cutaway Slider + Axis Switcher
    const cutSlider = document.getElementById('bm-cutaway-slider');
    const cutAxisBtn = document.getElementById('bm-cutaway-axis');
    cutSlider?.addEventListener('input', () => {
      const amt = Number(cutSlider.value) / 100;
      stage.setCutaway(amt, stage.state.cutAxis);
    });
    cutAxisBtn?.addEventListener('click', () => {
      const nextAxis = stage.state.cutAxis === 'y' ? 'x' : 'y';
      cutAxisBtn.textContent = curLangKey() === 'en'
        ? (nextAxis === 'y' ? 'Y Vert' : 'X Slice')
        : (nextAxis === 'y' ? 'Y 垂直' : 'X 縱剖');
      if (Number(cutSlider?.value || 0) === 0 && cutSlider) cutSlider.value = '48';
      stage.setCutaway(Number(cutSlider?.value || 48) / 100, nextAxis);
      soundEngine.playUiTick(410);
    });

    // Exploded View Slider
    const expSlider = document.getElementById('bm-explode-slider');
    expSlider?.addEventListener('input', () => {
      stage.setExplode(Number(expSlider.value) / 100);
    });

    // 3D Hotspots Toggle
    const hotspotsBtn = document.getElementById('bm-hotspots-btn');
    hotspotsBtn?.addEventListener('click', () => {
      const next = !stage.state.showHotspots;
      stage.setHotspotsVisible(next);
      hotspotsBtn.classList.toggle('active', next);
      document.getElementById('bm-hotspots-layer')?.classList.toggle('hidden', !next);
      soundEngine.playUiTick(440);
    });

    // Biomimetic Macro Loupe Toggle & Pointer Tracking
    const loupeBtn = document.getElementById('bm-loupe-btn');
    loupeBtn?.addEventListener('click', () => {
      appState.loupeEnabled = !appState.loupeEnabled;
      loupeBtn.classList.toggle('active', appState.loupeEnabled);
      if (!appState.loupeEnabled) loupeEl?.classList.add('hidden');
      soundEngine.playUiTick(510);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (appState.loupeEnabled) renderMacroLoupeAt(e.clientX, e.clientY);
    });
    canvas.addEventListener('pointerleave', () => loupeEl?.classList.add('hidden'));

    // Physical Scale Prop (Mug + 330mm Brass Ruler)
    const scaleBtn = document.getElementById('bm-scale-prop-btn');
    scaleBtn?.addEventListener('click', () => {
      const next = !stage.state.showScaleProp;
      stage.setScalePropVisible(next);
      scaleBtn.classList.toggle('active', next);
      soundEngine.playUiTick(370);
    });

    // 1-Click HD Viewport Screenshot Download
    document.getElementById('bm-snapshot-btn')?.addEventListener('click', () => {
      soundEngine.playShutter();
      const url = stage.captureSnapshotDataURL();
      if (!url) return;
      const a = document.createElement('a');
      a.href = url;
      a.download = `BioMesh-3D-${appState.plantId}-${appState.sceneId}.png`;
      a.click();
    });

    // Panel Collapse Toggle (so visitors can enjoy 100% unobstructed full-bleed 3D stage!)
    const collapseBtn = document.getElementById('bm-panel-collapse');
    const stageShell = document.getElementById('bm-hero-stage');
    collapseBtn?.addEventListener('click', () => {
      appState.panelCollapsed = !appState.panelCollapsed;
      stageShell?.classList.toggle('panel-collapsed', appState.panelCollapsed);
      collapseBtn.textContent = appState.panelCollapsed ? C('expandPanelBtn') : C('collapsePanelBtn');
      setTimeout(() => stage.resize(), 260);
    });

    // Mobile Touch Scroll Guard (prevents OrbitControls from hijacking vertical page scroll on smartphones!)
    const touchGuardBtn = document.getElementById('bm-mobile-touch-guard');
    const syncMobileTouchGuard = () => {
      if (window.innerWidth >= 768) {
        stage.controls.enabled = true;
        touchGuardBtn?.classList.add('hidden');
        canvas.style.touchAction = 'none';
        return;
      }
      touchGuardBtn?.classList.remove('hidden');
      stage.controls.enabled = appState.mobileOrbitUnlocked;
      canvas.style.touchAction = appState.mobileOrbitUnlocked ? 'none' : 'pan-y';
      canvas.style.pointerEvents = appState.mobileOrbitUnlocked ? 'auto' : 'none';
      if (touchGuardBtn) {
        touchGuardBtn.textContent = appState.mobileOrbitUnlocked ? C('touchGuardActive') : C('touchGuardLocked');
        touchGuardBtn.classList.toggle('active', appState.mobileOrbitUnlocked);
      }
    };
    touchGuardBtn?.addEventListener('click', () => {
      appState.mobileOrbitUnlocked = !appState.mobileOrbitUnlocked;
      syncMobileTouchGuard();
    });
    window.addEventListener('resize', syncMobileTouchGuard);
    syncMobileTouchGuard();

    // Drag & Drop or File Input for Local .3mf / .stl / .obj / .glb right onto Showcase Stage!
    const localInput = document.getElementById('bm-local-model-input');
    localInput?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (f) {
        appState.userOverrodeModel = true;
        stage.setModel(f);
      }
      localInput.value = '';
    });

    const stageViewport = document.getElementById('bm-stage-viewport');
    stageViewport?.addEventListener('dragover', (e) => {
      e.preventDefault();
      stageViewport.classList.add('drag-over');
    });
    stageViewport?.addEventListener('dragleave', () => stageViewport.classList.remove('drag-over'));
    stageViewport?.addEventListener('drop', (e) => {
      e.preventDefault();
      stageViewport.classList.remove('drag-over');
      const f = e.dataTransfer?.files?.[0];
      if (f && /\.(3mf|stl|obj|glb|gltf)$/i.test(f.name)) {
        appState.userOverrodeModel = true;
        stage.setModel(f);
      }
    });

    // Recipe Poster Modal & Studio Handoff Buttons
    document.getElementById('bm-open-poster-btn')?.addEventListener('click', openRecipePosterModal);
    document.getElementById('bm-handoff-studio-btn')?.addEventListener('click', triggerStudioHandoff);

    document.getElementById('bm-poster-close')?.addEventListener('click', () => {
      document.getElementById('bm-poster-modal')?.classList.add('hidden');
    });
    document.getElementById('bm-poster-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'bm-poster-modal') e.currentTarget.classList.add('hidden');
    });

    document.querySelectorAll('[data-poster-orient]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-poster-orient]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        appState.posterOrientation = btn.dataset.posterOrient;
        openRecipePosterModal();
      });
    });

    document.getElementById('bm-poster-download')?.addEventListener('click', () => {
      const c = document.getElementById('bm-poster-canvas');
      if (!c) return;
      const a = document.createElement('a');
      a.href = c.toDataURL('image/png');
      a.download = `BioMesh-Recipe-${appState.plantId}-${appState.posterOrientation}.png`;
      a.click();
    });

    document.getElementById('bm-copy-share-url')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const url = buildShareUrl();
      try {
        await navigator.clipboard.writeText(url);
        const orig = btn.textContent;
        btn.textContent = curLangKey() === 'en' ? '✔ Link Copied!' : '✔ 已複製配方連結！';
        setTimeout(() => { btn.textContent = orig; }, 1800);
      } catch {
        document.getElementById('bm-share-url-input')?.select();
      }
    });

    // React to language changes from either Showcase top pill OR Studio `<select>` dropdown!
    onLangChange(() => {
      renderAllStaticAndDynamicMarkup();
      syncMobileTouchGuard();
      const collapseBtnEl = document.getElementById('bm-panel-collapse');
      if (collapseBtnEl) {
        collapseBtnEl.textContent = appState.panelCollapsed ? C('expandPanelBtn') : C('collapsePanelBtn');
      }
    });
  }

  renderAllStaticAndDynamicMarkup();
  wireEvents();
  setAppMode(appState.mode);

  const timeDisp = document.getElementById('bm-time-display');
  const timeSlid = document.getElementById('bm-time-slider');
  if (timeSlid) timeSlid.value = String(appState.timeHours);
  if (timeDisp) timeDisp.textContent = formatTimeClock(appState.timeHours);

  return { stage, setAppMode };
}
