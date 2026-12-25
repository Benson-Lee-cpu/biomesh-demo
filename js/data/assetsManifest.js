/*
 * Copyright (c) 2026 Bio Mesh × BumpMesh Rebuild Contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Central Asset & Exhibition Configuration Manifest
 * -------------------------------------------------
 * Replace any placeholder illustration, physical edition photo, or 3D model preset
 * in 10 seconds by editing the `imageUrl` or `url` paths below (relative to `public/`).
 * Leave `imageUrl: ''` to automatically render the built-in procedural SVG/Canvas artwork.
 */

// Optional local scan directory note (browser runs from `public/models/` or Drag & Drop)
export const LOCAL_MODEL_DIR = 'c:\\Users\\USER\\Downloads\\3D模型';

/**
 * Optional 3D Environment Photorealism Overrides (leave '' to use built-in procedural PBR + IBL)
 * Drop a custom .hdr / .exr HDRI or real wood/plaster textures into `public/textures/env/`
 * and paste their relative paths here to swap in 10 seconds.
 */
export const ENVIRONMENT_OVERRIDES = {
  hdriUrl: '',         // e.g. 'textures/env/nordic_living_1k.hdr'
  oakAlbedoUrl: '',    // e.g. 'textures/env/oak_albedo.jpg'
  limewashUrl: '',     // e.g. 'textures/env/limewash_plaster.jpg'
  skyBackdropUrl: '',  // e.g. 'textures/env/twilight_trees.jpg'
};

/**
 * CMF Filament Material Palette (Eco-Tech Exhibition Visual Language)
 */
export const CMF_MATERIALS = {
  plaWood: {
    id: 'plaWood',
    code: 'PLA-Wood',
    finishName: 'Terracotta Bark',
    hex: '#8B5A2B',
    accentHex: '#A66E38',
    roughness: 0.86,
    metalness: 0.03,
    name: {
      'zh-TW': 'PLA-Wood｜溫潤木褐 Terracotta Bark',
      en: 'PLA-Wood | Terracotta Bark',
    },
    role: {
      'zh-TW': '下段微孔調濕緩衝區・降低水接觸角提升親水性・居家書桌自然融合',
      en: 'Lower micro-porous moisture buffer · lowers water contact angle · warm domestic integration',
    },
  },
  pa6Cf: {
    id: 'pa6Cf',
    code: 'PA6-CF',
    finishName: 'Matte Carbon',
    hex: '#2D3033',
    accentHex: '#3E4247',
    roughness: 0.78,
    metalness: 0.12,
    name: {
      'zh-TW': 'PA6-CF｜霧黑碳纖 Matte Carbon',
      en: 'PA6-CF | Matte Carbon',
    },
    role: {
      'zh-TW': '上段高剛性抗懸垂結構・高粗糙度表面提供氣生根初期機械互鎖抓附',
      en: 'Upper high-stiffness overhang structure · micro-roughness for root mechanical interlocking',
    },
  },
  plaCf: {
    id: 'plaCf',
    code: 'PLA-CF',
    finishName: 'Matcha Moss',
    hex: '#556B2F',
    accentHex: '#7A9A5B',
    roughness: 0.82,
    metalness: 0.06,
    name: {
      'zh-TW': 'PLA-CF｜苔蘚霧綠 Matcha Moss',
      en: 'PLA-CF | Matcha Moss',
    },
    role: {
      'zh-TW': '中段 360° 開放晶格與內部 Gyroid 氣水通道・霧面抗潮不反光',
      en: 'Middle 360° open lattice & internal Gyroid air-water network · matte moisture-resistant finish',
    },
  },
};

/**
 * 3D Substrate Models Registry
 * Includes both instant 60fps procedural exhibition editions and real scanned/printed .3mf models
 * discovered from `LOCAL_MODEL_DIR` and copied into `public/models/`.
 */
export const MODELS_MANIFEST = [
  {
    id: 'multi-ed',
    type: 'procedural',
    proceduralKind: 'multi-material',
    badge: { 'zh-TW': '三段多材料旗艦版', en: 'Multi-Material Flagship' },
    name: {
      'zh-TW': 'Bio Mesh Multi-Material 三段生態柱',
      en: 'Bio Mesh Multi-Material Column',
    },
    specs: 'H 330 × Ø 90 mm · ~350 g (概念估算)',
    specsEn: 'H 330 × Ø 90 mm · ~350 g (est.)',
    materials: ['pa6Cf', 'plaCf', 'plaWood'],
    heightMm: 330,
    diameterMm: 90,
    estWeightG: 350,
    studioPreset: 'Bark',
    description: {
      'zh-TW': '上段 PA6-CF 抗懸垂抓附、中段 PLA-CF + Gyroid 呼吸核心、下段 PLA-Wood 親水調濕與集水盤。',
      en: 'Upper PA6-CF anchor zone, middle PLA-CF + Gyroid breathing core, lower PLA-Wood buffer & tray.',
    },
  },
  {
    id: 'cholla-scan',
    type: 'file',
    format: '3mf',
    url: 'models/cholla-bone-scan.3mf',
    fileSizeMB: 1.07,
    expectedTris: 72598,
    upAxis: 'z',
    preserveEmbeddedColors: false,
    defaultTintHex: '#A67446',
    badge: { 'zh-TW': '本機實測掃描 3MF', en: 'Real Scan 3MF (1.1 MB)' },
    name: {
      'zh-TW': '實測仙人掌骨原模 (Cholla Bone Scan)',
      en: 'Real Cholla Skeleton Scan (CactusBoneSlices)',
    },
    specs: 'H 171 × W 124 × D 67 mm · 72.6K tris · 1.07 MB',
    materials: ['plaWood'],
    heightMm: 171,
    diameterMm: 124,
    estWeightG: 145,
    studioPreset: 'Voronoi',
    description: {
      'zh-TW': '本機實測仙人掌木質化骨架 3D 模型（CactusBoneSlices.3mf），展現天然縱向維管束大孔隙幾何。',
      en: 'Real scanned Cholla cactus skeleton (.3mf) showcasing natural vascular macropore geometry.',
    },
  },
  {
    id: 'mono-ed',
    type: 'procedural',
    proceduralKind: 'mono-material',
    badge: { 'zh-TW': '單材料輕量桌面版', en: 'Mono-Material Compact' },
    name: {
      'zh-TW': 'Bio Mesh Mono-Material 單材輕巧版',
      en: 'Bio Mesh Mono-Material Edition',
    },
    specs: 'H 220 × Ø 110 mm · ~260 g (概念估算)',
    specsEn: 'H 220 × Ø 110 mm · ~260 g (est.)',
    materials: ['plaCf'],
    heightMm: 220,
    diameterMm: 110,
    estWeightG: 260,
    studioPreset: 'Pebbled Leather',
    description: {
      'zh-TW': '全件採用 PLA-CF 苔蘚霧綠免換料一體列印，低重心寬口徑適合書桌近距離觀賞。',
      en: 'Single-filament PLA-CF Matcha Moss print with wide low-center-of-gravity desktop footprint.',
    },
  },
  {
    id: 'cactus-8slices',
    type: 'file',
    format: '3mf',
    url: 'models/cactus-wood-8slices.3mf',
    fileSizeMB: 6.17,
    expectedTris: 413030,
    upAxis: 'z',
    preserveEmbeddedColors: true,
    defaultTintHex: '#995F11',
    badge: { 'zh-TW': '實測 8 層切片組裝 3MF', en: '8-Slice Assembly 3MF (6.2 MB)' },
    name: {
      'zh-TW': '實測仙人掌骨 8 段層積組裝版',
      en: '8-Slice Cholla Wood Stack (CactusWood 8slices)',
    },
    specs: 'H 342 × Ø 122 mm · 413K tris · 8 獨立分件（支援爆炸圖）',
    specsEn: 'H 342 × Ø 122 mm · 413K tris · 8 parts (Exploded View)',
    materials: ['plaWood', 'plaCf'],
    heightMm: 342,
    diameterMm: 122,
    estWeightG: 340,
    studioPreset: 'Bark',
    description: {
      'zh-TW': '由 Bambu Studio `<assemble>` 自動重組之 8 段實測仙人掌骨切片模型，拉動「分區爆炸圖」可逐層展開！',
      en: '8-slice real Cholla column reconstructed from Bambu Studio assembly metadata; supports live 8-slice Exploded View.',
    },
  },
  {
    id: 'cholla-amp1',
    type: 'file',
    format: '3mf',
    url: 'models/cholla-displaced-amp1.3mf',
    fileSizeMB: 14.77,
    expectedTris: 1132820,
    upAxis: 'z',
    preserveEmbeddedColors: true,
    defaultTintHex: '#6E3B2B',
    lazyHeavy: true,
    badge: { 'zh-TW': '實測位移成品 3MF', en: 'BumpMesh Displaced (14.8 MB)' },
    name: {
      'zh-TW': '實測仙人掌骨 × BumpMesh 微結構位移版 (amp 1.0mm)',
      en: 'Displaced Cholla Specimen (amp 1.00 mm · 1.13M tris)',
    },
    specs: 'H 172 × W 132 × D 50 mm · 1.13M tris · Bambu PLA Wood',
    materials: ['plaWood'],
    heightMm: 172,
    diameterMm: 132,
    estWeightG: 158,
    studioPreset: 'Pine Bark',
    description: {
      'zh-TW': '經 BumpMesh 實際套用 1.00 mm 生物紋理位移後匯出之 113 萬面高精度實測檔（非同步懶載入）。',
      en: '1.13M-triangle Cholla scan displaced at 1.00 mm amplitude in BumpMesh with Bambu PLA Wood filament profile.',
    },
  },
  {
    id: 'stacked-column',
    type: 'file',
    format: '3mf',
    url: 'models/biomesh-stacked-column.3mf',
    fileSizeMB: 21.4,
    expectedTris: 1569260,
    upAxis: 'z',
    preserveEmbeddedColors: true,
    defaultTintHex: '#5C9748',
    lazyHeavy: true,
    badge: { 'zh-TW': '實測免支撐雙材柱 3MF', en: 'Supportless 3-Stage 3MF (21.4 MB)' },
    name: {
      'zh-TW': '實測三段免支撐層積柱 (層積柱5re · PETG + PLA-CF)',
      en: 'Supportless 3-Stage Stacked Column (1.57M tris)',
    },
    specs: 'H 321 × W 205 × D 197 mm · 1.57M tris · 雙線材內嵌色',
    specsEn: 'H 321 × W 205 × D 197 mm · 1.57M tris · Dual-filament',
    materials: ['pa6Cf', 'plaCf'],
    heightMm: 321,
    diameterMm: 200,
    estWeightG: 385,
    studioPreset: 'Labyrinth',
    description: {
      'zh-TW': '本機實測三段式免支撐層積柱與定位銷結構（保留 Bambu 雙噴頭黑／PLA-CF 苔蘚綠設定與三段爆炸展開）。',
      en: '3-stage supportless stacked column with internal alignment pins and embedded dual-extruder PETG/PLA-CF colors.',
    },
  },
];

/**
 * Biomimetic Surface Micro-Textures
 * Each links cleanly to a real BumpMesh Studio preset name + displacement parameters!
 */
export const BIOMIMETIC_TEXTURES = [
  {
    id: 'frogskin',
    studioPresetName: 'Pebbled Leather',
    fallbackPresetName: 'Bubble',
    studioAmplitude: 0.65,
    studioScaleMm: 18,
    studioMappingMode: 5, // Triplanar
    name: {
      'zh-TW': '蛙皮微節點保水紋',
      en: 'Frog-Skin Capillary Micro-Nodes',
    },
    subtitle: {
      'zh-TW': '微凸多邊形陣列 × 網狀毛細溝槽均勻導水',
      en: 'Polygonal micro-tubercles & capillary channels for even hydration',
    },
    loupeTitle: {
      'zh-TW': '仿兩棲類表皮毛細導水網（Capillary Micro-Channels）',
      en: 'Amphibian Epidermal Capillary Network',
    },
    loupeNote: {
      'zh-TW': '0.5–0.8 mm 半球微節點之間形成連通毛細溝槽，澆水時藉由表面張力將水膜橫向均勻擴散，避免局部積水並延長微濕緩衝時間。',
      en: '0.5–0.8 mm micro-nodes form interconnected capillary channels that spread water laterally by surface tension, extending humid micro-climate retention.',
    },
    bonuses: { aeration: 4, moisture: 16, grip: 10 },
  },
  {
    id: 'camphor',
    studioPresetName: 'Bark',
    fallbackPresetName: 'Pine Bark',
    studioAmplitude: 1.1,
    studioScaleMm: 28,
    studioMappingMode: 3, // Cylindrical
    name: {
      'zh-TW': '老樟樹深裂紋互鎖紋',
      en: 'Aged Camphor Deep Fissures',
    },
    subtitle: {
      'zh-TW': '高起伏縱向裂谷 × 根毛機械互鎖錨定',
      en: 'High-relief vertical ridges for root-hair mechanical interlocking',
    },
    loupeTitle: {
      'zh-TW': '老樟樹皮縱裂微地形（Mechanical Interlocking）',
      en: 'Aged Camphor Bark Fissure Topography',
    },
    loupeNote: {
      'zh-TW': '逆向工程採集自天然老樟樹皮深裂紋（振幅 ~1.1 mm），提供著生根系與根毛嵌入的物理倒扣空間（Tay et al., 2021）。',
      en: 'Reverse-engineered deep vertical bark fissures (~1.1 mm relief) create undercut pockets for epiphytic root-hair mechanical interlocking.',
    },
    bonuses: { aeration: 8, moisture: 8, grip: 18 },
  },
  {
    id: 'cholla',
    studioPresetName: 'Voronoi',
    fallbackPresetName: 'Coral Stone',
    studioAmplitude: 0.9,
    studioScaleMm: 24,
    studioMappingMode: 3, // Cylindrical
    name: {
      'zh-TW': '仙人掌骨高通風孔隙紋',
      en: 'Cholla Skeleton Macropore Relief',
    },
    subtitle: {
      'zh-TW': '仿木質化維管束菱形開口 × 極速排濕抗爛根',
      en: 'Vascular diamond apertures maximizing 360° airflow & root respiration',
    },
    loupeTitle: {
      'zh-TW': '仙人掌骨維管束孔洞邊緣（360° Aeration Rim）',
      en: 'Cholla Vascular Aperture Micro-Rim',
    },
    loupeNote: {
      'zh-TW': '模擬仙人掌木質骨架的梭形孔隙梯度，搭配底部煙囪效應加速濕熱空氣對流，特別適合怕悶濕爛根的銀葉空鳳與佛系澆水環境。',
      en: 'Biomimetic spindle-shaped cellular apertures accelerate convective drying through the internal Gyroid core, preventing root rot.',
    },
    bonuses: { aeration: 18, moisture: 2, grip: 11 },
  },
  {
    id: 'treefern',
    studioPresetName: 'Straw',
    fallbackPresetName: 'Wavy Reeds',
    studioAmplitude: 0.85,
    studioScaleMm: 20,
    studioMappingMode: 3, // Cylindrical
    name: {
      'zh-TW': '蛇木纖維導水溝槽紋',
      en: 'Tree-Fern Fibrous Channels',
    },
    subtitle: {
      'zh-TW': '永續替代保育類天然蛇木 × 順向排流與纏繞兼具',
      en: 'Sustainable alternative to harvested tree-fern · vertical drainage & root clasping',
    },
    loupeTitle: {
      'zh-TW': '仿蛇木氣生根束纖維（Sustainable Tree-Fern Mimic）',
      en: 'Biomimetic Tree-Fern Fibrous Bundles',
    },
    loupeNote: {
      'zh-TW': '以數位纖維溝槽重現傳統蛇木板的透氣排流與粗糙攀附感，無須砍伐野生桫欏（CITES 保育脈絡）即可供蘭花氣生根自然攀附。',
      en: 'Replicates the vertical fibrous drainage and root-clasping roughness of traditional tree-fern slabs without harvesting wild Cyathea ferns.',
    },
    bonuses: { aeration: 13, moisture: 10, grip: 15 },
  },
];

/**
 * Companion Epiphytic Plants (Highlight A - Step 1)
 */
export const PLANTS_MANIFEST = [
  {
    id: 'platycerium',
    icon: '🌿',
    name: {
      'zh-TW': '爪哇鹿角蕨',
      en: 'Javan Staghorn Fern',
    },
    latin: 'Platycerium willinckii',
    tag: { 'zh-TW': '國科會拉拔實驗目標物種', en: 'NSTC Pull-Off Validation Species' },
    recommendedModel: 'multi-ed',
    recommendedTexture: 'camphor',
    baseMetrics: { aeration: 84, moisture: 82, grip: 92, baseIntervalDays: 5 },
    summary: {
      'zh-TW': '圓潤層疊營養葉包覆水苔墊，分叉孢子葉優雅微垂；需高結構剛性抵抗懸垂力矩與乾濕循環呼吸通道。',
      en: 'Layered shield fronds clasp the moss pad while bifurcated fertile fronds cascade; thrives with high structural stiffness and wet-dry breathing cycles.',
    },
  },
  {
    id: 'orchid',
    icon: '🌸',
    name: {
      'zh-TW': '迷你著生蘭花',
      en: 'Miniature Epiphytic Orchid',
    },
    latin: 'Phalaenopsis / Aerangis micro-epiphyte',
    tag: { 'zh-TW': '氣生根裸根纏繞首選', en: 'Velamen Aerial-Root Clasping' },
    recommendedModel: 'cactus-8slices',
    recommendedTexture: 'treefern',
    baseMetrics: { aeration: 91, moisture: 76, grip: 90, baseIntervalDays: 4 },
    summary: {
      'zh-TW': '厚實海綿質根被（Velamen）氣生根喜愛直接裸露攀附粗糙纖維溝槽，最忌中心積水悶根。',
      en: 'Thick velamen aerial roots actively clasp fibrous grooves while requiring rapid internal chimney airflow after watering.',
    },
  },
  {
    id: 'tillandsia',
    icon: '✨',
    name: {
      'zh-TW': '銀葉空氣鳳梨（群生）',
      en: 'Silver Air Plant Cluster',
    },
    latin: 'Tillandsia xerographica × ionantha',
    tag: { 'zh-TW': '極高通風・佛系照護', en: 'Max Aeration · Low-Maintenance' },
    recommendedModel: 'cholla-scan',
    recommendedTexture: 'cholla',
    baseMetrics: { aeration: 96, moisture: 68, grip: 85, baseIntervalDays: 7 },
    summary: {
      'zh-TW': '靠葉面盾狀鱗片（Trichomes）吸收空氣水氣，澆水後須於 4 小時內風乾葉心，最適合仙人掌骨大孔隙結構。',
      en: 'Absorbs mist via foliar trichomes and requires complete drying within hours of soaking — ideal for Cholla macropores.',
    },
  },
  {
    id: 'moss',
    icon: '🌱',
    name: {
      'zh-TW': '苔蘚微景觀／蔓性附生',
      en: 'Moss & Trailing Epiphyte',
    },
    latin: 'Leucobryum × Peperomia prostrata',
    tag: { 'zh-TW': '親水微濕・療癒書桌近賞', en: 'Hydrophilic Micro-Climate' },
    recommendedModel: 'mono-ed',
    recommendedTexture: 'frogskin',
    baseMetrics: { aeration: 78, moisture: 93, grip: 88, baseIntervalDays: 3 },
    summary: {
      'zh-TW': '點綴絨毛白髮苔與垂墜小龜背蔓性葉，搭配蛙皮微節點與 PLA-Wood 親水區維持穩定微濕度。',
      en: 'Cushion moss tufts and trailing micro-vines paired with frog-skin capillary nodes for steady tabletop humidity.',
    },
  },
];

/**
 * Daily Light & Watering Habit Options (Highlight A - Step 2)
 */
export const LIGHT_OPTIONS = [
  {
    id: 'bright',
    name: { 'zh-TW': '強散光窗邊', en: 'Bright Filtered Window' },
    evapFactor: 0.82,
    aerationBonus: 4,
    moistureBonus: -3,
  },
  {
    id: 'ambient',
    name: { 'zh-TW': '一般室內漫射', en: 'Indoor Ambient Daylight' },
    evapFactor: 1.0,
    aerationBonus: 2,
    moistureBonus: 3,
  },
  {
    id: 'growlight',
    name: { 'zh-TW': '補光植物燈下', en: 'Dedicated Grow Light' },
    evapFactor: 0.88,
    aerationBonus: 5,
    moistureBonus: 2,
  },
];

export const WATER_HABIT_OPTIONS = [
  {
    id: 'low',
    name: { 'zh-TW': '佛系低頻（偏乾通風優先）', en: 'Low-Frequency (Dry & Airy)' },
    intervalOffset: 2,
    preferTexture: 'cholla',
  },
  {
    id: 'weekly',
    name: { 'zh-TW': '規律每週照護', en: 'Regular Weekly Routine' },
    intervalOffset: 0,
    preferTexture: null,
  },
  {
    id: 'humid',
    name: { 'zh-TW': '高濕細緻噴霧照護', en: 'Frequent Mist & High Humidity' },
    intervalOffset: -1,
    preferTexture: 'frogskin',
  },
];

/**
 * Tabletop Spatial Environments (Highlight A - Step 3)
 */
export const SCENES_MANIFEST = [
  {
    id: 'oak',
    name: { 'zh-TW': '北歐淺橡木書桌', en: 'Nordic Pale Oak Desk' },
    sub: { 'zh-TW': '暖白牆面 × 溫潤晨間木紋', en: 'Warm plaster wall & natural oak grain' },
    deskColor: '#C9AD88',
    deskGrainColor: '#B3936B',
    deskRoughness: 0.62,
    wallColor: '#EAE6DF',
    bgHex: '#232522',
    ambientTint: '#FFF8EE',
    defaultTime: 9.5,
  },
  {
    id: 'concrete',
    name: { 'zh-TW': '清水模極簡工作台', en: 'Architectural Concrete Bench' },
    sub: { 'zh-TW': '冷灰建築光影 × 工業設計展台', en: 'Fair-faced concrete & crisp gallery light' },
    deskColor: '#7D8082',
    deskGrainColor: '#686B6E',
    deskRoughness: 0.84,
    wallColor: '#9DA1A4',
    bgHex: '#1D2022',
    ambientTint: '#EBF2F7',
    defaultTime: 13.0,
  },
  {
    id: 'walnut',
    name: { 'zh-TW': '深胡桃木靜謐書房', en: 'Dark Walnut Study' },
    sub: { 'zh-TW': '沉穩胡桃木 × 黃昏低角度斜射暖光', en: 'Rich walnut timber & golden-hour slant' },
    deskColor: '#4A3425',
    deskGrainColor: '#352317',
    deskRoughness: 0.52,
    wallColor: '#322E2B',
    bgHex: '#191716',
    ambientTint: '#FFE8CC',
    defaultTime: 17.5,
  },
  {
    id: 'museum',
    name: { 'zh-TW': '深夜暗展台 Spotlight', en: 'Museum Spotlight Plinth' },
    sub: { 'zh-TW': '戲劇性聚光 × 孔隙光影與微光夜燈', en: 'Dramatic gallery spotlight & pore shadows' },
    deskColor: '#202322',
    deskGrainColor: '#171918',
    deskRoughness: 0.44,
    wallColor: '#181B1A',
    bgHex: '#121413',
    ambientTint: '#D2E2EE',
    defaultTime: 22.5,
  },
];

/**
 * 6-Step Ideation Process Timeline Slots (Section 五.2)
 * Drop hand-drawn sketch image paths (e.g. 'images/ideation-01.jpg') into `imageUrl`
 * to immediately replace the procedural vector architectural blueprint!
 */
export const IDEATION_SLOTS = [
  {
    step: '01',
    id: 'cholla-analysis',
    imageUrl: '', // Replace with e.g. 'images/sketch-01-cholla.jpg'
    title: { 'zh-TW': 'Cholla Cactus Skeleton 孔隙結構解析', en: 'Cholla Cactus Skeleton Analysis' },
    desc: {
      'zh-TW': '剖析仙人掌木質化維管束骨架（Cylindropuntia）如何在沙漠極端溫差下兼具輕量化高抗彎剛性與 360° 縱向大孔隙通風。',
      en: 'Analyzing how lignified Cylindropuntia vascular skeletons achieve lightweight bending stiffness alongside 360° macropore ventilation.',
    },
  },
  {
    step: '02',
    id: 'biomimetic-forms',
    imageUrl: '', // Replace with e.g. 'images/sketch-02-forms.jpg'
    title: { 'zh-TW': 'Exploring Biomimetic Forms 桌上量體探索', en: 'Exploring Biomimetic Forms' },
    desc: {
      'zh-TW': '由傳統「壁掛扁平木板」轉向「立體自站立桌上生態柱」，探索 H220–H330mm 黃金視覺比例、抗傾倒低重心底座與鹿角蕨懸垂空間。',
      en: 'Transitioning from flat wall-hung boards to self-standing desktop columns (H220–330 mm) with anti-tip center of gravity and frond clearance.',
    },
  },
  {
    step: '03',
    id: 'cmf-zoning',
    imageUrl: '', // Replace with e.g. 'images/sketch-03-cmf.jpg'
    title: { 'zh-TW': 'Material & Functioning 三段式 CMF 機能分區', en: 'Material & Functioning (CMF Zoning)' },
    desc: {
      'zh-TW': '依據植物根區微氣候需求分配線材：上段 PA6-CF 抗懸垂高粗糙抓附、中段 PLA-CF 霧面抗潮透氣、下段 PLA-Wood 親水調濕。',
      en: 'Mapping filament physics to root micro-zones: PA6-CF structural anchor top, PLA-CF breathable core, PLA-Wood hydrophilic buffer base.',
    },
  },
  {
    step: '04',
    id: 'gyroid-network',
    imageUrl: '', // Replace with e.g. 'images/sketch-04-gyroid.jpg'
    title: { 'zh-TW': 'Gyroid Network Integration 晶格氣水通道', en: 'Gyroid Network Integration' },
    desc: {
      'zh-TW': '導入三週期極小曲面（TPMS Gyroid）作為免支撐內部骨架，創造互不閉塞的三維連續煙囪對流與毛細導水路徑。',
      en: 'Integrating self-supporting TPMS Gyroid minimal surfaces to form continuous 3D convective air chimneys and capillary percolation paths.',
    },
  },
  {
    step: '05',
    id: 'drainage-refinement',
    imageUrl: '', // Replace with e.g. 'images/sketch-05-drainage.jpg'
    title: { 'zh-TW': 'Drainage & Pore Refinement 錨定孔與微排水細化', en: 'Drainage & Pore Refinement' },
    desc: {
      'zh-TW': '區分外層「大尺度氣生根錨定／上板穿線孔」與底部「微孔濾水出水結構 + 可拆洗集水盤」，讓書桌澆水零外溢髒污。',
      en: 'Differentiating macro root-anchoring/tie-down apertures from micro-perforated bottom drainage outlets and a detachable catch tray.',
    },
  },
  {
    step: '06',
    id: 'final-design',
    imageUrl: '', // Replace with e.g. 'images/sketch-06-final.jpg'
    title: { 'zh-TW': 'Finalizing the Design 雙版本定型與數位製程', en: 'Finalizing the Design' },
    desc: {
      'zh-TW': '完成 Multi-Material 旗艦版與 Mono-Material 輕量版定型，並建構 BumpMesh 瀏覽器端微結構位移管線以直接輸出可列印網格。',
      en: 'Finalizing Multi-Material & Mono-Material physical editions alongside the local BumpMesh browser displacement pipeline for direct 3D printing.',
    },
  },
];

/**
 * Replaceable Photography Slots for Physical Editions & Research Lab (Section 五.3 & 五.5)
 */
export const PHOTO_SLOTS = {
  multiEditionPhoto: {
    imageUrl: '', // e.g. 'images/photo-multi-edition.jpg'
    caption: {
      'zh-TW': 'Multi-Material Edition 實品攝影插槽（可於 assetsManifest.js 一行替換實拍圖）',
      en: 'Multi-Material Edition Photography Slot (replaceable in assetsManifest.js)',
    },
  },
  monoEditionPhoto: {
    imageUrl: '', // e.g. 'images/photo-mono-edition.jpg'
    caption: {
      'zh-TW': 'Mono-Material Edition 實品攝影插槽（可於 assetsManifest.js 一行替換實拍圖）',
      en: 'Mono-Material Edition Photography Slot (replaceable in assetsManifest.js)',
    },
  },
  scanLabPhoto: {
    imageUrl: '', // e.g. 'images/photo-3d-scan-bark.jpg'
    caption: {
      'zh-TW': '樹皮／仙人掌骨 3D 光學掃描與拉拔治具記錄插槽（研究驗證進行中）',
      en: 'Optical 3D Bark Scanning & Pull-Off Rig Documentation Slot (Validation in progress)',
    },
  },
};

/**
 * Pure helper: Compute recommended ecological metrics & edition pairing
 * Always honestly marked as Design Concept Estimation / Simulation (`設計概念估算／示意模擬`).
 */
export function computeEcologicalRecommendation({
  plantId = 'platycerium',
  lightId = 'bright',
  waterId = 'weekly',
  modelId = null,
  textureId = null,
} = {}) {
  const plant = PLANTS_MANIFEST.find((p) => p.id === plantId) || PLANTS_MANIFEST[0];
  const light = LIGHT_OPTIONS.find((l) => l.id === lightId) || LIGHT_OPTIONS[0];
  const water = WATER_HABIT_OPTIONS.find((w) => w.id === waterId) || WATER_HABIT_OPTIONS[1];

  const resolvedModelId = modelId || plant.recommendedModel;
  const resolvedTexId = textureId || water.preferTexture || plant.recommendedTexture;

  const model = MODELS_MANIFEST.find((m) => m.id === resolvedModelId) || MODELS_MANIFEST[0];
  const texture = BIOMIMETIC_TEXTURES.find((t) => t.id === resolvedTexId) || BIOMIMETIC_TEXTURES[0];

  const clampScore = (v) => Math.max(62, Math.min(99, Math.round(v)));
  const aeration = clampScore(plant.baseMetrics.aeration + texture.bonuses.aeration * 0.55 + light.aerationBonus);
  const moisture = clampScore(plant.baseMetrics.moisture + texture.bonuses.moisture * 0.55 + light.moistureBonus + (model.materials.includes('plaWood') ? 4 : 0));
  const grip = clampScore(plant.baseMetrics.grip + texture.bonuses.grip * 0.45 + (model.materials.includes('pa6Cf') ? 3 : 0));

  const estDaysMin = Math.max(2, Math.round((plant.baseMetrics.baseIntervalDays + water.intervalOffset) * light.evapFactor));
  const estDaysMax = estDaysMin + 2;

  return {
    plant,
    light,
    water,
    model,
    texture,
    metrics: {
      aeration,
      moisture,
      grip,
      estDaysMin,
      estDaysMax,
      isConceptEstimate: true,
    },
  };
}
