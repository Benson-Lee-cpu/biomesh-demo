# 🌅 MORNING_REPORT — Bio Mesh × BumpMesh 雙模式互動設計展網站驗收報告

早安！您交付的 **Bio Mesh × BumpMesh 互動展示與桌上生態空間即時 Demo 網站** 已在獨立開發分支 `feat/biomesh-showcase-demo` 全數自主開發、優化並通過自動化單元測試、Production Bundle 建置與 Chrome WebGL 桌機／手機雙視窗實測。

> **專案工作區位置**：`C:\Users\USER\.gemini\antigravity\scratch\bumpmesh-rebuild`  
> （建議於編輯器將此資料夾設為 **Active Workspace** 即可直接預覽、編輯與推送 GitHub！）

---

## 一、10 秒本機啟動與預覽指令

打開終端機進入專案目錄即可立即體驗：

```powershell
cd "C:\Users\USER\.gemini\antigravity\scratch\bumpmesh-rebuild"

# 1. 啟動開發伺服器（支援熱更新，預設 http://localhost:3000）
npm run dev

# 2. 或啟動正式版 Production 預覽（模擬 GitHub Pages 靜態部署，預設 http://localhost:4173）
npm run build
npm run preview

# 3. 執行全套 56 項單元測試（含既有網格管線 + 新增 Showcase / QR / 3MF 正規化 / zh-TW 語系測試）
npm test
```

> **快速搶先看截圖**：您也可以先直接打開 [`docs/preview-screenshots/`](docs/preview-screenshots/) 查看剛剛實測擷取的 9 張桌機（1440×900）與手機（390×844）高畫質畫面！

---

## 二、全新完成的展覽級互動亮點清單（含額外驚喜巧思）

### 1. 雙模式無縫切換 × Eco-Tech 工業設計展美學
- **頂部浮動毛玻璃導覽列（Glassmorphism）**：一鍵切換 **「Bio Mesh 展場體驗 Showcase」**（預設首頁，60fps 輕量 PBR + 法線／凹凸即時渲染，零 CPU Worker 預載負擔）與 **「BumpMesh 完整編輯器 Studio」**（100% 保留原有 STL / OBJ / 3MF / STEP 匯入、多圖層筆刷遮罩、背景 Web Workers 細分減面與匯出功能）。
- **色彩與雙語排印**：深炭灰 `#1A1D1B` / `#22252A` 展台基底，凸顯 `PLA-Wood #8B5A2B`、`PA6-CF #2D3033`、`PLA-CF #556B2F / #7A9A5B` 與金繼亮金 `#D4AF37`；預設 **繁體中文（`zh-TW`）** 並完整補齊 Studio 全介面繁中翻譯，頂部可即時切換 `繁中 / EN`。
- **一鍵收合控制面板**：右上角可將右側配置欄完全收合，讓大螢幕／展場投影呈現 100% 無遮擋 3D 生態主體。

### 2. 核心亮點 A–E 完整落地
- **亮點 A｜「配對你的植物」3 步互動引導器**：
  - 內建 4 款精緻程式化 3D 伴生附生植物（**爪哇鹿角蕨**二型分叉孢子葉與圓盾營養葉、**迷你著生蘭花**銀綠根被氣生根與弧形花梗、**銀葉空氣鳳梨群生**、**苔蘚微景觀與垂墜小葉**），隨風微幅搖曳並自動掛載於基質與水苔墊上。
  - 點選日常光線（強散光窗邊／室內漫射／植物燈）與澆水習慣（佛系低頻／規律每週／高濕細緻），即時切換 4 種書桌空間材質與背景牆光影（**北歐淺橡木、清水模工作台、深胡桃木書房、深夜暗展台 Spotlight**），並連動更新**生態適配度儀表**（通氣排濕／親水鎖水／根毛抓附／照護間隔，皆誠實標註為「設計概念估算／示意模擬」）。
- **亮點 B｜24H 晝夜孔隙光影劇場 × 微光夜燈概念預覽**：
  - 拖曳 `00:00 – 24:00` 時間滑桿或點擊 `06:30 / 12:30 / 17:30 / 22:30` 預設時刻，即時驅動太陽方位角、仰角、色溫與軟陰影（`PCFSoftShadowMap`），讓仙人掌骨與 Bio Mesh 的維管束孔洞在桌面與牆面投射出修長詩意的動態幾何光影。
  - 內建 **「微光夜燈概念預覽（Phosphorescent Glow Accent）」** 開關（切至深夜或暗展台時自動點亮），於底座與冠部溝槽呈現極低光害、無頻閃且緩慢自然呼吸的暖琥珀微光。
- **亮點 C｜「澆一次水 × 底部煙囪對流」物理動態模擬 + Web Audio 合成音效**：
  - 點擊 **「💧 模擬澆水滲流」**：水滴粒子由頂部開口滲入並沿外層毛細裂紋滑落，**水苔墊與下段 PLA-Wood 親水區顏色隨含水量即時加深並增加濕潤光澤**，底部集水盤同步擴散同心圓水波漣漪。
  - 切換 **「🌬️ 底部煙囪對流」**：以克制柔和的生物青綠（`#48D1CC`）螺旋流線與上升微粒，視覺化冷空氣由底部 360° 開放晶格進入內部 Gyroid 通道排走悶濕的過程。
  - 右上角 **「🔇 / 🔊」音效彩蛋**（預設靜音）：純 Web Audio API 即時合成清透水滴滲流聲、氣流和弦與溫潤木質按鍵觸覺回饋（零外部音檔依賴）。
- **亮點 D｜建築級「剖面切片 & 分區爆炸視圖 & 表面微距放大鏡」**：
  - **即時剖面切片（Cross-Section Cutaway）**：支援 `Y 垂直` 與 `X 縱剖` 雙軸向滑桿切開任何模型（包含本機實測 `.3mf`！），直接看穿內部 TPMS Gyroid 螺旋晶格與礦物排水核心，搭配可開關的 **5 組 3D 空間投影標註（Hotspots）**。
  - **分區爆炸視圖（Exploded View）**：不只支援程式化三段柱展開，**連本機實測 8 段切片模型（`CactusWood 8slices.3mf`）與三段層積柱（`層積柱5re`）也能逐層懸浮展開！**
  - **表面微距放大鏡（Biomimetic Loupe）**：開啟後滑鼠移至基質表面，即時 Raycast 顯示圓形光學放大鏡、法線微地形、黃金剖面起伏波形與「機械互鎖／毛細導水」科學短評。
- **亮點 E｜專屬「桌上生態配方卡」海報產生器 + 離線 QR Code + 45 秒待機模式**：
  - 支援 **直式 IG Story（1080×1920）** 與 **橫式展覽卡（1600×1000）** 兩種高畫質 PNG 即時合成下載。
  - 內建 **零外部套件純 JS ISO/IEC 18004 離線 QR Code 編碼器**（`js/showcase/qrGenerator.js`），將當前植物、光線、空間、模型、紋理與時間完整編碼為 URL Query（如 `?plant=platycerium&model=cholla-scan&tex=camphor&scene=oak&time=17.5`），手機掃碼立即重現同一座桌上微生態！
  - **展場無人待機模式（Attract Mode）**：閒置 45 秒自動啟動超慢速環繞運鏡與晝夜光影循環，一碰觸滑鼠或螢幕立即平順歸還控制權（頂部 `⟳ Auto` 可手動開關）。

### 3. 額外自主發想的評審驚喜巧思（Highlight F+）
1. **☕ 實體比例尺參考物切換（Mug & Brass Scale Ruler）**：一鍵在書桌上擺放一只 **H 95 mm 手沖陶瓷咖啡杯** 與 **330 mm 金繼黃銅高度標尺**（標示 `95mm Mug / 171mm Scan / 220mm Mono / 330mm Multi`），一眼感受真實桌面體積感！
2. **🧩 Bambu Studio 多盤切片 `<assemble>` 立體自動重組與內嵌線材色保留**：實測發現您的 `CactusWood 8slices.3mf` 與 `層積柱5re` 在切片檔內被拆成多盤平放；我特別撰寫了 Bambu `<assemble>` 組裝矩陣與 `project_settings.config` 線材色解析器，載入時自動將分散於不同列印盤的 8 片／3 段零件精準重組回完整的立體雕塑並保留雙噴頭配色！
3. **◈ 真實幾何一鍵水密送入 Studio 工作台**：點擊「帶入 Studio 匯出可列印 3D 檔」時，會即時將當前 Showcase 基質序列化為 **100% 水密閉合流形（Watertight 2-Manifold）STL** 送入 BumpMesh Studio，並自動套用對應生物紋理（如 `Bark` / `Voronoi` / `Pebbled Leather` / `Straw`）、位移深度（mm）與投影模式，讓參觀者無縫接軌匯出列印檔！
4. **↔ 雙半屏 Before / After 微結構即時拖曳對比畫布 + 📸 一鍵高解析 3D 視角截圖**。

---

## 三、本機 `c:\Users\USER\Downloads\3D模型` 掃描與實測整合報告

已深度掃描您本機目錄內所有仙人掌骨、香檳木與層積柱相關 `.3mf` / `.stl` 檔案，依 GitHub Pages 單檔 `< 50 MB` 安全規範與效能分級處理如下：

### ✅ 已複製整合至 `public/models/` 並註冊為線上預設選項（共 4 款，皆含懶載入進度條與 VRAM `dispose`）

| 介面預設名稱 | 原始檔案 | 檔案大小 | 三角面數 | 組裝後尺寸 (mm) | 內嵌材質／色彩與整合狀態 |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **實測仙人掌骨原模** (`cholla-scan`) | `3MF/CactusBoneSlices.3mf` | **1.07 MB** | 72,598 | `67.2 × 123.9 × 170.8` | 單件高速載入，完美呈現天然維管束大孔隙與夕陽投影 |
| **實測仙人掌骨 8 段層積組裝版** (`cactus-8slices`) | `3MF/CactusWood 8slices.3mf` | **6.17 MB** | 413,030 | `115.3 × 122.1 × 342.4` | 自動讀取 Bambu `<assemble>` 將 2 盤 8 切片重組為 34.2cm 立柱，保留 `PLA Wood #995F11` 雙色資訊並**支援 8 層爆炸視圖** |
| **實測仙人掌骨 × BumpMesh 位移版** (`cholla-amp1`) | `3MF/CactusBoneSlices_custom_amp1p00.3mf` | **14.77 MB** | 1,132,820 | `49.5 × 131.8 × 171.6` | 標記 `ASYNC LAZY` 點擊才非同步串流下載，保留 `Bambu PLA Wood #4C241C` 色票 |
| **實測三段免支撐層積柱** (`stacked-column`) | `3MF/層積柱5re_BambuStudio_Supportless.3mf` | **21.40 MB** | 1,569,260 | `197.0 × 204.7 × 320.8` | 標記 `ASYNC LAZY`，自動重組 3 盤三段主體與定位銷，完整保留雙噴頭 `#000000` PETG + `#5C9748` Bambu PLA-CF 苔蘚綠配色 |

### ⚠️ 超過 25–50 MB 之大型本機原檔（未塞入 Git Commit 以保護 GitHub Pages 上限，已支援直接拖放載入）

以下大型實測檔可直接拖放進 Showcase 右側 **「📂 拖放或載入本機 .3mf / .stl / .glb 實測模型」**（或直接拖進 3D 畫面中央）測試；若未來希望放上雲端 GitHub Pages，建議依下列方式輕量化：

| 本機檔案路徑 | 大小 | 三角面數 | 狀態與壓縮建議 |
| :--- | :---: | :---: | :--- |
| `3MF/Cactus+wood+gyroid.3mf` | 20.25 MB | 2,144,086 | 可直接拖放至網頁預覽；若要上線建議於 Blender / MeshLab 減面至 ~400K tris 後匯出 Draco `.glb`（可縮至 `< 4 MB`） |
| `3MF/香檳木_custom_amp1p01.3mf` | 25.53 MB | 1,941,833 | 樹皮位移試片，支援直接拖放進 Showcase 或 Studio |
| `3MF/Cactus+wood+half17cm-lattice.3mf` | 33.06 MB | 3,118,732 | 311 萬面晶格試片，建議減面至 500K tris 內再放上公開網頁 |
| `3MF/cactusWood-spinodal fixed_樹蛙.3mf` | **83.12 MB** | > 6,500,000 | **超過 GitHub 50MB 警告且內部單一 XML 解壓逾 500MB（超過瀏覽器 V8 字串極限）**；程式已加入防呆保護提示，建議在 Bambu Studio 轉存二進位 `.stl` 或以 BumpMesh Studio 減面至 `750K` 面後轉 `.glb` |
| `3MF/大幾何仙人掌.gcode.3mf` | **126.55 MB** | 0（純 G-code） | 此檔為已切片完成的 `plate_1.gcode` 封裝檔（不含原始三角網格），請使用切片前之原始 `.3mf` / `.stl` |
| `STL/cactusWood-spinodal fixed_*.stl`（原始／樹蛙／生物混和／皺褶） | **315–331 MB** | ~6,630,000 | 本機可拖入 Studio 檢視，若要放上網頁展示強烈建議減面至 300K–500K 面並壓縮為 `.glb` |

---

## 四、起床後 10 秒替換真實照片、手繪草圖與模型的 3 步驟指南

所有可替換資源皆已統一收斂至單一設定檔 **[`js/data/assetsManifest.js`](js/data/assetsManifest.js)**：

1. **放入檔案**：將您的手繪草圖（`.jpg` / `.png` / `.webp`）、實品攝影照片放入 `public/images/`，或將新減面好的模型放入 `public/models/`。
2. **填寫路徑**：打開 `js/data/assetsManifest.js`：
   - **替換 6 步設計演進手繪稿**：在 `IDEATION_SLOTS` 對應步驟填入 `imageUrl: 'images/你的草圖檔名.jpg'`（原本留空 `''` 時會自動顯示內建工程藍圖 SVG，一填入路徑就會自動切換為您的真實手稿！）。
   - **替換雙版本實品照與實驗室掃描照**：在 `PHOTO_SLOTS` 的 `multiEditionPhoto`、`monoEditionPhoto`、`scanLabPhoto` 填入 `imageUrl: 'images/你的實拍照.jpg'`。
   - **新增更多 3D 模型預設**：在 `MODELS_MANIFEST` 陣列複製一組物件，填入 `url: 'models/你的模型.3mf'`（或 `.stl` / `.glb`）即可自動出現在右側選單！
3. **存檔預覽**：存檔後 Vite 會瞬間熱更新生效，無須修改任何元件程式碼！

---

## 五、自動化測試、正式建置與雙視窗瀏覽器實測結果

- **`npm test`**：**56 / 56 測試全數通過（0 失敗，耗時 ~725ms）**
  - 既有 52 項網格位移、3MF 串流匯出、T-junction 修補、水密減面、PaintTree 遮罩測試 100% 通過。
  - 新增 [`tests/biomeshShowcase.test.mjs`](tests/biomeshShowcase.test.mjs) 4 大測試（生態推薦誠實標記與 Studio 紋理映射、純 JS 離線 QR Code 矩陣與定位點驗證、模型 Z-up 轉桌面接地與公尺異常單位自動正規化 + 水密二進位 STL 匯出、`zh-TW.js` 繁體中文鍵值 100% 覆蓋率驗證）全數通過。
- **`npm run build`**：**成功建置（2.59s）**，`vite.config.js` 維持 `base: './'` 與 ES Module Workers，完全相容 GitHub Pages 子路徑部署。
- **Chrome WebGL 雙視窗無頭瀏覽器實測（`1440×900` 桌機 + `390×844` 手機）**：
  - **Console Error：`0`｜Page Error：`0`｜404 / HTTP Error：`0`**
  - 實測通過項目：預設三段柱渲染、本機 `cholla-bone-scan.3mf`（72,598 面）與 `cactus-wood-8slices.3mf`（413,030 面 8 分件）載入、17:30 夕陽斜射光影與咖啡杯比例尺、8 層爆炸視圖 + 澆水漣漪 + 青綠煙囪對流 + 3D Hotspots、剖面切片透視內部 Gyroid 與深夜微光夜燈、1080×1920 與 1600×1000 專屬配方卡 QR Code 產生、國科會拉拔實驗架構與 Before/After 拖曳滑桿、一鍵水密送入 BumpMesh Studio、繁中 ↔ English 雙語即時切換，以及手機直式 URL 參數狀態還原與防捲動衝突觸控鎖！
  - 實測畫面已存於 [`docs/preview-screenshots/`](docs/preview-screenshots/)（共 9 張）。

---

## 六、Git 分支狀態與部署至 GitHub Pages 注意事項

- **目前開發分支**：`feat/biomesh-showcase-demo`（原本的 `main` 分支完全未更動、零破壞！）
- **分階段 Commit 紀錄**：
  1. `feat(models,i18n): add curated real Cholla/BioMesh 3MF presets, assetsManifest, and zh-TW locale`
  2. `feat(showcase): implement Bio Mesh 3D micro-ecology showcase, recipe poster, and NSTC scrollytelling`
  3. `fix(showcase): polish 1440px bilingual navbar layout, watertight procedural manifold, and E2E report`
- **推送與觸發 GitHub Pages 自動部署步驟**：
  確認本機預覽滿意後，可將此分支推送並合併至 `main`，[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) 將自動執行 `npm ci` → `npm test` → `npm run build` 並發布至 `https://benson-lee-cpu.github.io/bumpmesh-rebuild/`：
  ```powershell
  git push -u origin feat/biomesh-showcase-demo
  # 確認無誤後合併至 main 觸發 GitHub Pages 部署：
  git checkout main
  git merge feat/biomesh-showcase-demo
  git push origin main
  ```
  - **部署前小提醒**：目前已納入 Git 的 4 個實測 `.3mf` 單檔皆控制在 `1.07 MB ～ 21.40 MB` 之間（遠低於 GitHub 單檔 50 MB 警告與 100 MB 硬上限）；未來若新增更多實測掃描檔至 `public/models/`，請維持單檔 `< 25 MB`（或轉為 Draco `.glb`）以確保展場手機掃描 QR Code 時擁有最佳載入體驗。


---

## Kinfolk / Architectural Digest 室內環境與光影寫實化升級（最新）
1. **色彩管理、程式化 IBL 與雙色溫動機光影**：
   - 全程採用 `ACESFilmicToneMapping` + `SRGBColorSpace` 並依 24 小時時段動態微調 `toneMappingExposure`（`1.05–1.20`）。
   - 透過 `PMREMGenerator` 烘培程式化室內 IBL 環境貼圖（左側冷色窗光 + 暖色桌燈軟箱 + 淺橡木桌面反彈），依空間與時段動態調整 `environmentIntensity`。
   - 傍晚藍調時刻（`18:12–20:36`，含 `19:18`）建立明確的 **冷暖雙色溫對比**：左後方窗戶投入約 7000K 微冷青藍暮光，左側實用桌燈以真實 `decay: 2` 2750K 暖鎢絲雙向 `SpotLight` 在後方萊姆漆牆面洗出柔和上下光暈，並溫柔勾勒仙人掌骨與鹿角蕨左側邊緣。
   - 收緊 `DirectionalLight` Shadow Frustum（`±265 mm`，桌機 `2048×2048` / 手機 `1024×1024`，`bias: -0.00042`、`normalBias: 0.28`）。
2. **程式化 PBR 微表面材質與北歐建築細節（[nordic_room.glb](file:///C:/Users/USER/.gemini/antigravity/scratch/bumpmesh-rebuild/public/models/environments/nordic_room.glb)）**：
   - **萊姆灰泥牆面（Limewash Plaster）**：Albedo + Roughness（`0.82–0.96`）+ 微礦物顆粒 BumpMap，搭配牆角與桌牆交界柔和 AO 暗部。
   - **高解析橡木書桌（1024×1024）**：導角實木桌緣 + 沿木紋方向變化的 RoughnessMap（`0.38–0.68`）與開孔導管 BumpMap，斜角可拉出溫潤木質緞面反光。
   - **內凹窗框與動態天空**：真實牆體厚度內凹窗台、深色金屬細窗框、24 小時動態漸層天空與遠景模糊樹影剪影，以及半透光亞麻百褶紗簾（`MeshPhysicalMaterial`）。
   - **構圖與擺件升級**：桌燈左移至前景左側避免與仙人掌骨頂端重疊，改用編織亞麻漸層透光燈罩 + 胡桃木拉絲黃銅底座；層架換上鐵點粗陶花瓶與乾燥尤加利枝條；右側桌面新增拉絲黃銅植物噴霧瓶、軟木杯墊與精裝設計書建立 H342mm 實體尺度感。
   - **粗陶集水盤與多層接觸陰影（Contact AO）**：底部水盤升級為車削倒角深炭黑粗陶釉面（含微濕盤底），並於水盤、桌燈與桌面小物正下方全面補上雙層接觸 AO 陰影消除飄浮感；植物葉片加入傍晚柔和次表面提亮避免死黑。
   - **預留替換設定檔**：於 [assetsManifest.js](file:///C:/Users/USER/.gemini/antigravity/scratch/bumpmesh-rebuild/js/data/assetsManifest.js) 新增 `ENVIRONMENT_OVERRIDES` 方便日後一鍵替換真實 `.hdr` 或實拍貼圖。
3. **4 時段無頭瀏覽器驗證截圖（零 Console Error / 零 404）**：
   - `19:18` 傍晚藍調雙色溫：[17-kinfolk-1918-bluehour.png](file:///C:/Users/USER/.gemini/antigravity/scratch/bumpmesh-rebuild/docs/preview-screenshots/17-kinfolk-1918-bluehour.png)
   - `12:30` 北歐白晝自然光：[18-kinfolk-1230-daylight.png](file:///C:/Users/USER/.gemini/antigravity/scratch/bumpmesh-rebuild/docs/preview-screenshots/18-kinfolk-1230-daylight.png)
   - `17:30` 黃昏斜射暖光：[19-kinfolk-1730-sunset.png](file:///C:/Users/USER/.gemini/antigravity/scratch/bumpmesh-rebuild/docs/preview-screenshots/19-kinfolk-1730-sunset.png)
   - `22:30` 深夜靜謐閱讀燈：[20-kinfolk-2230-night.png](file:///C:/Users/USER/.gemini/antigravity/scratch/bumpmesh-rebuild/docs/preview-screenshots/20-kinfolk-2230-night.png)
