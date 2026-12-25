/*
 * Copyright (c) 2026 Bio Mesh × BumpMesh Rebuild Contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Showcase 3D Tabletop Micro-Ecology Interactive Stage
 * ----------------------------------------------------
 * Lightweight 60fps PBR + Normal/Bump Shader stage featuring:
 *  - Plant-to-Substrate live pairing (4 procedural 3D companion epiphytes)
 *  - 4 architectural tabletop spatial scenes (Oak / Concrete / Walnut / Museum)
 *  - 24h Circadian Shadow Play + Phosphorescent Nightlight Concept Preview
 *  - Watering percolation droplets, sphagnum moss wetting, & tray ripples
 *  - Bottom Lattice Chimney Convection (#48D1CC) airflow streamlines
 *  - Cross-Section Cutaway (Clipping Plane) + 3D Floating Hotspots + Exploded View
 *  - Surface Macro Loupe raycasting + Physical Scale Reference Prop + 45s Attract Mode
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  MODELS_MANIFEST,
  SCENES_MANIFEST,
} from '../data/assetsManifest.js';
import {
  getBiomimeticTextureSet,
  getDeskSurfaceTexture,
  buildProceduralBioMesh,
  buildCompanionPlant,
  buildScaleReferenceProp,
} from './proceduralAssets.js';
import {
  loadShowcaseModel,
  disposeObject3D,
  exportGroupToBinarySTLFile,
  resolvePublicUrl,
} from './showcaseModelLoader.js';

const _plantGltfLoader = new GLTFLoader();
const _plantGlbCache = new Map();
const PLANT_GLB_MAP = {
  platycerium: 'models/plants/platycerium.glb',
  orchid: 'models/plants/orchid.glb',
  tillandsia: 'models/plants/tillandsia.glb',
  moss: 'models/plants/moss_turtles.glb',
};

export class ShowcaseStage {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.cb = callbacks; // { onModelStats, onLoadProgress, onHotspotsUpdate, onAttractChange, onWebGLError }

    this.prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
    this.isMobile = window.innerWidth < 768;

    this.paused = false;
    this.disposed = false;
    this._rafId = null;
    this._clock = new THREE.Clock();

    // Active state
    this.state = {
      modelId: 'multi-ed',
      plantId: 'platycerium',
      textureId: 'camphor',
      sceneId: 'oak',
      timeHours: 16.5,
      phosphorGlow: false,
      ventilation: false,
      cutaway: 0,       // 0 = uncut, 0.01..0.95 = active cut
      cutAxis: 'y',     // 'y' (top-down) or 'x' (left-right)
      explode: 0,       // 0..1
      showHotspots: false,
      showScaleProp: false,
      preserve3mfColors: true,
      attractEnabled: true,
      attractActive: false,
    };

    // Dynamic simulation variables
    this._wetness = 0;
    this._wateringTimer = 0;
    this._targetExplode = 0;
    this._currentExplode = 0;
    this._lastInteractionTime = performance.now();
    this._loadToken = 0;
    this._plantToken = 0;
    this._customDroppedFile = null;

    // Clipping plane for Architectural Cutaway
    this.clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 500);
    this._activeClipPlanes = [];

    this.substrateGroup = null;
    this.substrateSizeMm = { x: 90, y: 330, z: 90 };
    this.plantGroup = null;
    this.scalePropGroup = null;
    this. standaloneTrayGroup = null;

    this._raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();

    this._initWebGL();
  }

  _initWebGL() {
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: !this.isMobile,
        alpha: false,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      console.error('[ShowcaseStage] WebGL init failed:', err);
      this.cb.onWebGLError?.(err);
      return;
    }

    const maxDpr = this.isMobile ? 1.5 : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.localClippingEnabled = true;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // WebGL context lost / restored graceful recovery
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.paused = true;
      this.cb.onWebGLError?.(new Error('WebGL context lost'));
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.paused = false;
      this.cb.onWebGLError?.(null);
    });

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#232522');
    this.scene.fog = new THREE.FogExp2('#232522', 0.00055);

    this.camera = new THREE.PerspectiveCamera(38, 16 / 10, 4, 4200);
    this.camera.position.set(215, 248, 565);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.target.set(0, 155, -20);
    this.controls.minDistance = 150;
    this.controls.maxDistance = 960;
    this.controls.maxPolarAngle = Math.PI * 0.492; // Prevent camera clipping below tabletop!
    this.controls.minPolarAngle = 0.14;

    // Any user camera control immediately exits Attract Mode
    this.controls.addEventListener('start', () => this.noteUserInteraction());

    this._buildEnvironment();
    this._buildLighting();
    this._buildWaterSimulation();
    this._buildConvectionSimulation();

    // ResizeObserver keeps viewport razor-sharp at any desktop/mobile split
    this._resizeObserver = new ResizeObserver(() => this.resize());
    if (this.canvas.parentElement) {
      this._resizeObserver.observe(this.canvas.parentElement);
    }
    window.addEventListener('resize', () => this.resize());
    this.resize();

    // Initial scene setup
    this.setSceneEnvironment(this.state.sceneId, false);
    this.setTimeOfDay(this.state.timeHours);
    this.setModel(this.state.modelId);

    this._startLoop();
  }

  _buildEnvironment() {
    this.envGroup = new THREE.Group();
    this.nordicRoomGroup = null;
    this.nordicMats = {};

    // Fallback tabletop surface (hidden automatically once nordic_room.glb loads!)
    const deskGeo = new THREE.CylinderGeometry(580, 580, 22, 64);
    this.deskMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#C9AD88'),
      roughness: 0.62,
      metalness: 0.02,
    });
    this.deskMesh = new THREE.Mesh(deskGeo, this.deskMat);
    this.deskMesh.position.y = -11;
    this.deskMesh.receiveShadow = true;
    this.envGroup.add(this.deskMesh);

    // Fallback wall (hidden once nordic_room.glb loads)
    const wallGeo = new THREE.CylinderGeometry(560, 560, 740, 48, 1, true, Math.PI * 0.62, Math.PI * 0.76);
    this.wallMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#EAE6DF'),
      roughness: 0.92,
      metalness: 0.0,
      side: THREE.BackSide,
    });
    this.wallMesh = new THREE.Mesh(wallGeo, this.wallMat);
    this.wallMesh.position.set(0, 340, 30);
    this.wallMesh.receiveShadow = true;
    this.envGroup.add(this.wallMesh);

    // Load Blender 4.4 Scandinavian Residential Interior (`nordic_room.glb`, 163 KB)
    _plantGltfLoader.load(
      resolvePublicUrl('models/environments/nordic_room.glb'),
      (gltf) => {
        if (this.disposed) return;
        this.nordicRoomGroup = gltf.scene;
        this.nordicRoomGroup.traverse((c) => {
          if (!c.isMesh) return;
          c.castShadow = !/NordicBackWall|NordicLeftWall|NordicFloor|WindowSkyPane/i.test(c.name);
          c.receiveShadow = true;
          if (c.material && c.material.name) {
            this.nordicMats[c.material.name] = c.material;
          }
        });
        this.deskMesh.visible = false;
        this.wallMesh.visible = false;
        this.envGroup.add(this.nordicRoomGroup);
        this.setSceneEnvironment(this.state.sceneId, false);
        this.setTimeOfDay(this.state.timeHours);
      },
      undefined,
      (err) => console.warn('[ShowcaseStage] Nordic room GLB fallback active:', err)
    );

    // Standalone drainage tray used when real scanned .3mf models (which don't include a tray) are active
    this.standaloneTrayGroup = new THREE.Group();
    const dish = new THREE.Mesh(
      new THREE.CylinderGeometry(74, 68, 14, 48),
      new THREE.MeshStandardMaterial({ color: new THREE.Color('#272A2C'), roughness: 0.66, metalness: 0.14 })
    );
    dish.position.y = 7;
    dish.castShadow = true;
    dish.receiveShadow = true;
    this.standaloneTrayGroup.add(dish);

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(71, 1.35, 10, 48).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#3A3F3D'),
        emissive: new THREE.Color('#E8A948'),
        emissiveIntensity: 0,
        roughness: 0.4,
      })
    );
    rim.position.y = 13.8;
    rim.userData.isPhosphorAccent = true;
    this.standaloneTrayGroup.add(rim);
    this.standaloneTrayGroup.visible = false;
    this.envGroup.add(this.standaloneTrayGroup);

    this.scene.add(this.envGroup);
  }

  _buildLighting() {
    this.hemiLight = new THREE.HemisphereLight(0xfff8ee, 0x2a2d2b, 0.58);
    this.scene.add(this.hemiLight);

    // Main Circadian Directional Sun / Gallery Spotlight
    this.sunLight = new THREE.DirectionalLight(0xfff4e0, 2.2);
    this.sunLight.position.set(240, 380, 180);
    this.sunLight.castShadow = true;
    const shadowRes = this.isMobile ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.camera.near = 40;
    this.sunLight.shadow.camera.far = 1250;
    const d = 340;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.45;
    this.scene.add(this.sunLight);

    // Soft rim counter-light to sculpt dark PA6-CF & bark contours
    this.rimLight = new THREE.DirectionalLight(0x9ec5e8, 0.42);
    this.rimLight.position.set(-220, 210, -160);
    this.scene.add(this.rimLight);

    // Low-LUX Phosphorescent Nightlight Point Light (active when phosphorGlow is enabled)
    this.phosphorLight = new THREE.PointLight(0xe8a948, 0, 280, 1.6);
    this.phosphorLight.position.set(0, 38, 16);
    this.scene.add(this.phosphorLight);

    // Cozy 2700K Scandinavian Linen Table Lamp Point Light (activates softly during sunset & night!)
    this.nordicLampLight = new THREE.PointLight(0xffcb88, 0.55, 1650, 1.15);
    this.nordicLampLight.position.set(-415, 238, -145);
    this.scene.add(this.nordicLampLight);
  }

  _buildWaterSimulation() {
    this.waterGroup = new THREE.Group();
    this.waterGroup.visible = false;

    const count = this.isMobile ? 54 : 92;
    this._waterDrops = [];
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 6 + Math.random() * 44;
      this._waterDrops.push({
        ang,
        rad,
        y: 260 + Math.random() * 140,
        speed: 115 + Math.random() * 95,
        trickle: i % 3 !== 0,
      });
    }
    const dropGeo = new THREE.BufferGeometry();
    dropGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const dropMat = new THREE.PointsMaterial({
      color: new THREE.Color('#9FE8F5'),
      size: 5.5,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    this._waterPoints = new THREE.Points(dropGeo, dropMat);
    this.waterGroup.add(this._waterPoints);

    // Concentric ripples inside the bottom Drainage Tray!
    this._ripples = [];
    for (let r = 0; r < 4; r++) {
      const ringGeo = new THREE.RingGeometry(8, 10.2, 36).rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color('#6FE3DF'),
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 14.6;
      this._ripples.push({ mesh: ring, phase: r * 0.25 });
      this.waterGroup.add(ring);
    }

    this.scene.add(this.waterGroup);
  }

  _buildConvectionSimulation() {
    this.airflowGroup = new THREE.Group();
    this.airflowGroup.visible = false;

    // 6 low-density helical streamlines rising from bottom open lattice through Gyroid chimney
    this._airStreamMeshes = [];
    for (let s = 0; s < 6; s++) {
      const baseAng = (s / 6) * Math.PI * 2;
      const pts = [];
      for (let k = 0; k <= 24; k++) {
        const t = k / 24;
        const y = 8 + t * 345;
        // Converge from wide bottom intake into internal Gyroid core, then flare gently out top
        const rProfile = t < 0.2 ? 68 * (1 - t * 2.2) : 26 + Math.sin(t * Math.PI * 2) * 9 + (t > 0.8 ? (t - 0.8) * 95 : 0);
        const ang = baseAng + t * Math.PI * 2.4;
        pts.push(new THREE.Vector3(Math.cos(ang) * rProfile, y, Math.sin(ang) * rProfile));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const lineGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(50));
      const lineMat = new THREE.LineBasicMaterial({
        color: new THREE.Color('#48D1CC'),
        transparent: true,
        opacity: 0.34,
      });
      const line = new THREE.Line(lineGeo, lineMat);
      this._airStreamMeshes.push(line);
      this.airflowGroup.add(line);
    }

    // Rising bioluminescent-cyan micro-particles (#48D1CC)
    const pCount = this.isMobile ? 42 : 76;
    this._airParticles = [];
    const pPos = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      this._airParticles.push({
        t: Math.random(),
        speed: 0.16 + Math.random() * 0.14,
        baseAng: Math.random() * Math.PI * 2,
        radialJitter: 0.7 + Math.random() * 0.55,
      });
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    const pMat = new THREE.PointsMaterial({
      color: new THREE.Color('#48D1CC'),
      size: 4.4,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this._airPoints = new THREE.Points(pGeo, pMat);
    this.airflowGroup.add(this._airPoints);

    this.scene.add(this.airflowGroup);
  }

  noteUserInteraction() {
    this._lastInteractionTime = performance.now();
    if (this.state.attractActive) {
      this.state.attractActive = false;
      this.cb.onAttractChange?.(false);
    }
  }

  resize() {
    if (!this.renderer || !this.canvas.parentElement) return;
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    if (w <= 2 || h <= 2) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setPaused(paused) {
    this.paused = !!paused;
    if (!this.paused) {
      this.resize();
      this._clock.getDelta();
    }
  }

  /**
   * Load either a procedural Bio Mesh edition or a real scanned/printed `.3mf` / `.stl` model,
   * or a user-dropped local `File`!
   */
  async setModel(modelIdOrFile) {
    const token = ++this._loadToken;

    if (modelIdOrFile instanceof File) {
      this._customDroppedFile = modelIdOrFile;
      this.state.modelId = 'custom-drop';
    } else {
      this._customDroppedFile = null;
      this.state.modelId = modelIdOrFile;
    }

    const manifestEntry = MODELS_MANIFEST.find((m) => m.id === this.state.modelId) || MODELS_MANIFEST[0];

    try {
      let newGroup;
      let stats;

      if (this._customDroppedFile) {
        this.cb.onLoadProgress?.({ active: true, pct: 10, label: `讀取本機模型 ${this._customDroppedFile.name}…` });
        const loaded = await loadShowcaseModel(this._customDroppedFile, {
          groundY: 14,
          preserveEmbeddedColors: this.state.preserve3mfColors,
          defaultTintHex: '#8B5A2B',
          onProgress: (p, stage) => {
            if (token !== this._loadToken) return;
            this.cb.onLoadProgress?.({ active: true, pct: Math.round(p * 100), label: stage });
          },
        });
        if (token !== this._loadToken) {
          disposeObject3D(loaded.group);
          return;
        }
        newGroup = loaded.group;
        this.standaloneTrayGroup.visible = true;
        stats = {
          name: loaded.fileName,
          format: loaded.format,
          fileSizeMB: loaded.fileSizeMB,
          triangles: loaded.triangles,
          partCount: loaded.partCount,
          sizeMm: loaded.sizeMm,
          embeddedColors: loaded.embeddedColors,
          unitNote: loaded.detectedUnitNote,
          isRealScan: true,
        };
      } else if (manifestEntry.type === 'file') {
        this.cb.onLoadProgress?.({ active: true, pct: 5, label: manifestEntry.url });
        const loaded = await loadShowcaseModel(manifestEntry.url, {
          expectedMB: manifestEntry.fileSizeMB,
          upAxis: manifestEntry.upAxis || 'z',
          groundY: 14,
          preserveEmbeddedColors: this.state.preserve3mfColors ? manifestEntry.preserveEmbeddedColors : false,
          defaultTintHex: manifestEntry.defaultTintHex || '#8B5A2B',
          onProgress: (p, stage) => {
            if (token !== this._loadToken) return;
            this.cb.onLoadProgress?.({ active: true, pct: Math.round(p * 100), label: stage });
          },
        });
        if (token !== this._loadToken) {
          disposeObject3D(loaded.group);
          return;
        }
        newGroup = loaded.group;
        this.standaloneTrayGroup.visible = true;
        stats = {
          id: manifestEntry.id,
          name: manifestEntry.url.split('/').pop(),
          format: loaded.format,
          fileSizeMB: loaded.fileSizeMB,
          triangles: loaded.triangles,
          partCount: loaded.partCount,
          sizeMm: loaded.sizeMm,
          embeddedColors: loaded.embeddedColors,
          unitNote: loaded.detectedUnitNote,
          isRealScan: true,
        };
      } else {
        // Instant 60fps Procedural Bio Mesh Edition
        const built = buildProceduralBioMesh(manifestEntry.proceduralKind, this.state.textureId);
        newGroup = built.group;
        this.standaloneTrayGroup.visible = false;
        stats = {
          id: manifestEntry.id,
          name: manifestEntry.proceduralKind === 'mono-material' ? 'BioMesh-Mono.proc' : 'BioMesh-Multi.proc',
          format: 'PROCEDURAL PBR',
          fileSizeMB: 0,
          triangles: built.triangles,
          partCount: newGroup.children.length,
          sizeMm: built.sizeMm,
          embeddedColors: ['#2D3033', '#556B2F', '#8B5A2B'],
          unitNote: 'mm (1:1)',
          isRealScan: false,
        };
      }

      // Dispose previous heavy substrate group cleanly (0 VRAM leak!)
      if (this.substrateGroup) {
        this.scene.remove(this.substrateGroup);
        disposeObject3D(this.substrateGroup);
      }

      this.substrateGroup = newGroup;
      this.substrateSizeMm = stats.sizeMm;
      this.scene.add(this.substrateGroup);

      // Apply current biomimetic normal map, clipping plane, wetness & camera framing
      this._applyBiomimeticSurfaceMaps();
      this._syncClippingPlanes();
      this.setPlant(this.state.plantId);
      this._reframeCameraSmooth(stats.sizeMm);

      this.cb.onLoadProgress?.({ active: false, pct: 100 });
      this.cb.onModelStats?.(stats);
    } catch (err) {
      console.error('[ShowcaseStage] Model load error:', err);
      this.cb.onLoadProgress?.({ active: false, pct: 0, error: err.message });
    }
  }

  _reframeCameraSmooth(sizeMm) {
    const targetY = Math.max(85, Math.min(200, sizeMm.y * 0.48));
    this.controls.target.set(0, targetY, 0);
  }

  setBiomimeticTexture(textureId) {
    this.state.textureId = textureId;
    this._applyBiomimeticSurfaceMaps();
  }

  setPreserve3mfColors(preserve) {
    this.state.preserve3mfColors = !!preserve;
    if (this._customDroppedFile) {
      this.setModel(this._customDroppedFile);
    } else if (this.state.modelId) {
      const m = MODELS_MANIFEST.find((x) => x.id === this.state.modelId);
      if (m?.type === 'file') this.setModel(this.state.modelId);
    }
  }

  _applyBiomimeticSurfaceMaps() {
    if (!this.substrateGroup) return;
    const texSet = getBiomimeticTextureSet(this.state.textureId);

    this.substrateGroup.traverse((child) => {
      if (!child.isMesh || !child.material || child.userData?.isPhosphorAccent || child.userData?.excludeFromStudioExport) {
        return;
      }
      // Compute planar/cylindrical box UVs if a loaded STL/3MF lacks UVs so normal maps render crisply!
      if (child.geometry && !child.geometry.attributes.uv) {
        const pos = child.geometry.attributes.position;
        const uvs = new Float32Array(pos.count * 2);
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
          const u = Math.atan2(z, x) / (Math.PI * 2) + 0.5;
          const v = y / 95;
          uvs[i * 2] = u * 2.5;
          uvs[i * 2 + 1] = v;
        }
        child.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      }
      child.material.normalMap = texSet.normalMap;
      child.material.normalScale = new THREE.Vector2(0.85, 0.85);
      child.material.bumpMap = texSet.bumpMap;
      child.material.bumpScale = 1.25;
      child.material.needsUpdate = true;
    });
  }

  async setPlant(plantId) {
    this.state.plantId = plantId;
    const token = ++this._plantToken;

    if (this.plantGroup) {
      this.scene.remove(this.plantGroup);
      disposeObject3D(this.plantGroup);
      this.plantGroup = null;
    }
    if (!plantId || plantId === 'none') return;

    const mountY = this.substrateSizeMm.y * 0.61;
    const frontZ = Math.min(this.substrateSizeMm.z * 0.46, 62);

    const glbRel = PLANT_GLB_MAP[plantId];
    if (glbRel) {
      try {
        let templateScene = _plantGlbCache.get(plantId);
        if (!templateScene) {
          const url = resolvePublicUrl(glbRel);
          const gltf = await _plantGltfLoader.loadAsync(url);
          templateScene = gltf.scene;
          _plantGlbCache.set(plantId, templateScene);
        }
        if (token !== this._plantToken || this.disposed) return;

        const inst = templateScene.clone(true);
        inst.position.set(0, mountY, frontZ);

        // Configure shadows, alpha-cutout precision, wind sway, and live watering color-shift!
        let swayIdx = 0;
        inst.traverse((c) => {
          if (!c.isMesh) return;
          c.castShadow = true;
          c.receiveShadow = true;
          if (c.material) {
            c.material = c.material.clone();
            const mName = c.material.name || '';
            // Ensure alpha-cutout leaves/petals cast razor-sharp botanical shadows with zero depth-sorting artifacts!
            if (c.material.alphaMap || c.material.transparent || /Frond|Shield|Blossom|TurtleLeaf/i.test(mName)) {
              c.material.alphaTest = 0.42;
              c.material.transparent = false;
              c.material.side = THREE.DoubleSide;
              c.material.depthWrite = true;
            }
            if (/SphagnumMoss/i.test(mName)) {
              c.material.userData.isSphagnumMoss = true;
              c.material.userData.dryColor = c.material.color.clone();
              c.material.userData.wetColor = c.material.color.clone().multiplyScalar(0.52);
            } else if (/VelamenRoot/i.test(mName)) {
              c.material.userData.isVelamenRoot = true;
              c.material.userData.dryColor = c.material.color.clone();
              c.material.userData.wetColor = new THREE.Color('#4F8538');
            }
            c.material.needsUpdate = true;
          }
          if (/Frond_|PhalBlossom_|OrchidSpike|VineStem_|TurtleLeaf_|XeroMain/i.test(c.name)) {
            c.userData.swayable = true;
            c.userData.swayPhase = (swayIdx++) * 0.45;
            c.userData.baseRotZ = c.rotation.z;
            c.userData.baseRotX = c.rotation.x;
          }
        });

        this.plantGroup = inst;
        this._syncClippingPlanes();
        this.scene.add(this.plantGroup);
        return;
      } catch (err) {
        console.warn(`[ShowcaseStage] GLB plant load failed for ${plantId}, falling back to procedural:`, err);
      }
    }

    if (token !== this._plantToken || this.disposed) return;
    this.plantGroup = buildCompanionPlant(plantId, this.substrateSizeMm);
    this._syncClippingPlanes();
    this.scene.add(this.plantGroup);
  }

  setSceneEnvironment(sceneId, syncDefaultTime = false) {
    const cfg = SCENES_MANIFEST.find((s) => s.id === sceneId) || SCENES_MANIFEST[0];
    this.state.sceneId = cfg.id;

    const deskTex = getDeskSurfaceTexture(cfg);
    this.deskMat.color.set('#FFFFFF');
    this.deskMat.map = deskTex;
    this.deskMat.roughness = cfg.deskRoughness;
    this.deskMat.needsUpdate = true;

    this.wallMat.color.set(cfg.wallColor);
    this.scene.background.set(cfg.bgHex);
    if (this.scene.fog) this.scene.fog.color.set(cfg.bgHex);
    this.hemiLight.color.set(cfg.ambientTint);

    // Sync Blender Scandinavian Interior Room materials dynamically per scene preset!
    if (this.nordicMats && Object.keys(this.nordicMats).length > 0) {
      const mDesk = this.nordicMats.NordicDeskTop;
      if (mDesk) {
        mDesk.color.set('#FFFFFF');
        mDesk.map = deskTex;
        mDesk.roughness = cfg.deskRoughness;
        mDesk.needsUpdate = true;
      }
      const mWall = this.nordicMats.NordicPlasterWall;
      if (mWall) {
        mWall.color.set(cfg.wallColor);
        mWall.roughness = cfg.id === 'concrete' ? 0.86 : 0.93;
      }
      const mOak = this.nordicMats.NordicOakWood;
      if (mOak) {
        const oakPalette = { oak: '#B8946B', concrete: '#8E8880', walnut: '#543A28', museum: '#252827' };
        mOak.color.set(oakPalette[cfg.id] || '#B8946B');
      }
      const mCurtain = this.nordicMats.NordicLinenCurtain;
      if (mCurtain) {
        mCurtain.color.set(cfg.id === 'museum' ? '#2B2E2D' : cfg.id === 'walnut' ? '#D6CFC4' : '#F0ECE4');
      }
    }

    if (syncDefaultTime) {
      this.setTimeOfDay(cfg.defaultTime);
    } else {
      this.setTimeOfDay(this.state.timeHours);
    }
  }

  /**
   * 24-Hour Circadian Shadow Play (06:00 Dawn -> 12:30 Zenith -> 17:30 Sunset -> 22:30 Deep Night)
   */
  setTimeOfDay(hours) {
    const h = ((Number(hours) % 24) + 24) % 24;
    this.state.timeHours = h;

    // Solar arc: sunrise 05:30, noon 12:30, sunset 18:30
    const isDay = h >= 5.2 && h <= 19.3;
    const dayFrac = Math.max(0, Math.min(1, (h - 5.2) / (19.3 - 5.2)));
    const azimuth = (dayFrac - 0.5) * Math.PI * 1.15; // Sweeps East -> South -> West, projecting shadows across wall & desk!
    const elevation = isDay
      ? 0.16 + Math.sin(dayFrac * Math.PI) * 1.02
      : 0.52;

    const dist = 480;
    const sx = Math.sin(azimuth) * Math.cos(elevation) * dist;
    const sy = Math.max(55, Math.sin(elevation) * dist);
    const sz = Math.cos(azimuth) * Math.cos(elevation) * dist * 0.85 + 90;
    this.sunLight.position.set(sx, sy, sz);

    const sunColor = new THREE.Color();
    let sunIntensity = 2.2;
    let hemiIntensity = 0.58;

    if (h >= 5.2 && h < 8.5) {
      // Morning golden-rose light
      const t = (h - 5.2) / 3.3;
      sunColor.lerpColors(new THREE.Color('#FF9E5E'), new THREE.Color('#FFF3DC'), t);
      sunIntensity = 1.35 + t * 0.95;
      hemiIntensity = 0.4 + t * 0.22;
    } else if (h >= 8.5 && h <= 15.5) {
      // Crisp architectural zenith light
      sunColor.set('#FFFBF2');
      sunIntensity = 2.35;
      hemiIntensity = 0.64;
    } else if (h > 15.5 && h <= 19.3) {
      // Dramatic low-angle sunset shadow theater!
      const t = (h - 15.5) / 3.8;
      sunColor.lerpColors(new THREE.Color('#FFE4B8'), new THREE.Color('#FF8A48'), t);
      sunIntensity = 2.35 * (1 - t * 0.38);
      hemiIntensity = 0.62 * (1 - t * 0.32);
    } else {
      // Deep quiet night / museum moonlight
      sunColor.set(this.state.sceneId === 'museum' ? '#D6E4F0' : '#6A88B8');
      sunIntensity = this.state.sceneId === 'museum' ? 1.45 : 0.68;
      hemiIntensity = 0.34;
    }

    this.sunLight.color.copy(sunColor);
    this.sunLight.intensity = sunIntensity;
    this.hemiLight.intensity = hemiIntensity;

    // Drive Scandinavian Window Daylight Glow & Cozy Evening Table Lamp (2700K)!
    const isEveningOrNight = h >= 17.0 || h <= 6.2 || this.state.sceneId === 'museum';
    if (this.nordicLampLight) {
      this.nordicLampLight.intensity = isEveningOrNight ? (this.state.sceneId === 'museum' ? 1.35 : 3.2) : 0.55;
    }
    if (this.nordicMats?.NordicLampShade) {
      this.nordicMats.NordicLampShade.emissive.set('#FFBE6B');
      this.nordicMats.NordicLampShade.emissiveIntensity = isEveningOrNight ? 1.35 : 0.12;
    }
    if (this.nordicMats?.NordicWindowSky) {
      const skyCol = new THREE.Color('#FFFBF2');
      let skyStr = 1.25;
      if (this.state.sceneId === 'museum') {
        skyCol.set('#1E2634');
        skyStr = 0.22;
      } else if (h >= 5.2 && h < 8.5) {
        skyCol.set('#FFD7A8');
        skyStr = 1.05;
      } else if (h > 15.8 && h <= 19.3) {
        skyCol.set('#FFB06E');
        skyStr = 0.95;
      } else if (h > 19.3 || h < 5.2) {
        skyCol.set('#22304D');
        skyStr = 0.35;
      }
      this.nordicMats.NordicWindowSky.emissive.copy(skyCol);
      this.nordicMats.NordicWindowSky.emissiveIntensity = skyStr;
    }
  }

  setPhosphorGlow(enabled) {
    this.state.phosphorGlow = !!enabled;
  }

  triggerWatering() {
    this._wateringTimer = 4.2; // 4.2 seconds of active droplet cascade & ripple expansion
    this.waterGroup.visible = true;
  }

  setVentilation(enabled) {
    this.state.ventilation = !!enabled;
    this.airflowGroup.visible = this.state.ventilation;
  }

  /**
   * Cross-Section Cutaway (0 = off, 0.01..0.95 = active cut depth)
   */
  setCutaway(amount, axis = this.state.cutAxis) {
    this.state.cutaway = Math.max(0, Math.min(0.95, Number(amount) || 0));
    this.state.cutAxis = axis === 'x' ? 'x' : 'y';
    this._syncClippingPlanes();
  }

  _syncClippingPlanes() {
    const active = this.state.cutaway > 0.005;
    this._activeClipPlanes = active ? [this.clipPlane] : [];

    if (active) {
      const h = this.substrateSizeMm.y + 30;
      const w = Math.max(this.substrateSizeMm.x, this.substrateSizeMm.z) * 0.7;
      if (this.state.cutAxis === 'y') {
        this.clipPlane.normal.set(0, -1, 0);
        this.clipPlane.constant = h * (1 - this.state.cutaway * 0.88);
      } else {
        this.clipPlane.normal.set(-1, 0, 0);
        this.clipPlane.constant = w * (1 - this.state.cutaway * 1.85);
      }
    }

    const applyPlanes = (root) => {
      if (!root) return;
      root.traverse((c) => {
        if (c.isMesh && c.material) {
          const mats = Array.isArray(c.material) ? c.material : [c.material];
          mats.forEach((m) => {
            // Leave internal Gyroid core unclipped on X cutaway up to 50% so visitors see the exposed core inside!
            if (active && this.state.cutAxis === 'x' && c.parent?.userData?.zoneId === 'gyroid-core' && this.state.cutaway < 0.55) {
              m.clippingPlanes = [];
            } else {
              m.clippingPlanes = this._activeClipPlanes;
            }
            m.clipShadows = true;
            m.side = active ? THREE.DoubleSide : (m.userData?.origSide ?? THREE.FrontSide);
            m.needsUpdate = true;
          });
        }
      });
    };

    applyPlanes(this.substrateGroup);
  }

  setExplode(amount) {
    this.state.explode = Math.max(0, Math.min(1, Number(amount) || 0));
    this._targetExplode = this.state.explode;
  }

  setHotspotsVisible(visible) {
    this.state.showHotspots = !!visible;
  }

  setScalePropVisible(visible) {
    this.state.showScaleProp = !!visible;
    if (this.state.showScaleProp && !this.scalePropGroup) {
      this.scalePropGroup = buildScaleReferenceProp();
      this.scene.add(this.scalePropGroup);
    }
    if (this.scalePropGroup) {
      this.scalePropGroup.visible = this.state.showScaleProp;
    }
  }

  setAttractEnabled(enabled) {
    this.state.attractEnabled = !!enabled;
    if (!this.state.attractEnabled && this.state.attractActive) {
      this.state.attractActive = false;
      this.cb.onAttractChange?.(false);
    }
    this._lastInteractionTime = performance.now();
  }

  /**
   * Raycast the 3D substrate surface for the Biomimetic Macro Loupe!
   */
  raycastForLoupe(clientX, clientY) {
    if (!this.substrateGroup || !this.renderer) return null;
    const rect = this.canvas.getBoundingClientRect();
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }

    this._ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this._raycaster.setFromCamera(this._ndc, this.camera);
    const hits = this._raycaster.intersectObject(this.substrateGroup, true);
    if (!hits.length) return null;

    const hit = hits.find((h) => {
      if (this._activeClipPlanes.length === 0) return true;
      return this.clipPlane.distanceToPoint(h.point) >= 0;
    });
    if (!hit) return null;

    const relY = Math.max(0, Math.min(1, hit.point.y / Math.max(100, this.substrateSizeMm.y)));
    let zoneKey = 'mid';
    if (relY > 0.7) zoneKey = 'upper';
    else if (relY < 0.34) zoneKey = 'lower';

    return {
      point: hit.point,
      uv: hit.uv || { x: (Math.atan2(hit.point.z, hit.point.x) / (Math.PI * 2) + 0.5), y: relY },
      zoneKey,
      relY,
      localX: clientX - rect.left,
      localY: clientY - rect.top,
    };
  }

  /**
   * Project 3D Architectural Hotspot anchors into 2D viewport coordinates.
   */
  _emitHotspots() {
    if (!this.state.showHotspots || !this.cb.onHotspotsUpdate || !this.canvas.parentElement) return;
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const H = this.substrateSizeMm.y;
    const R = Math.max(this.substrateSizeMm.x, this.substrateSizeMm.z) * 0.5;
    const exp = this._currentExplode * 55;

    const anchors = [
      { id: 'pa6', pos: new THREE.Vector3(R * 0.85, H * 0.86 + exp * 1.6, R * 0.25) },
      { id: 'gyroid', pos: new THREE.Vector3(-R * 0.25, H * 0.56 + exp * 0.6, 0) },
      { id: 'mineral', pos: new THREE.Vector3(0, H * 0.42 + exp * 0.3, -R * 0.2) },
      { id: 'plawood', pos: new THREE.Vector3(R * 0.88, H * 0.22 - exp * 0.2, R * 0.2) },
      { id: 'drainage', pos: new THREE.Vector3(-R * 0.9, 14 - exp * 0.6, R * 0.3) },
    ];

    const projected = anchors.map((a) => {
      const v = a.pos.clone().project(this.camera);
      return {
        id: a.id,
        x: (v.x * 0.5 + 0.5) * rect.width,
        y: (-v.y * 0.5 + 0.5) * rect.height,
        visible: v.z < 1 && v.z > -1,
      };
    });
    this.cb.onHotspotsUpdate(projected);
  }

  /**
   * Export the active 3D substrate as a binary STL `File` for seamless BumpMesh Studio handoff!
   */
  exportSubstrateAsSTLFile() {
    if (!this.substrateGroup) return null;
    const baseName = this._customDroppedFile
      ? this._customDroppedFile.name.replace(/\.[^.]+$/, '')
      : `BioMesh-${this.state.modelId}`;
    return exportGroupToBinarySTLFile(this.substrateGroup, baseName);
  }

  /**
   * Capture a crisp PNG DataURL of the current 3D ecosystem view.
   */
  captureSnapshotDataURL() {
    if (!this.renderer) return '';
    this.renderer.render(this.scene, this.camera);
    return this.canvas.toDataURL('image/png');
  }

  _startLoop() {
    const tick = () => {
      if (this.disposed) return;
      this._rafId = requestAnimationFrame(tick);
      if (this.paused || !this.renderer) return;

      const dt = Math.min(0.05, this._clock.getDelta());
      const elapsed = this._clock.elapsedTime;

      // 1. 45s Idle Attract Mode check
      const idleSec = (performance.now() - this._lastInteractionTime) / 1000;
      if (this.state.attractEnabled && !this.prefersReducedMotion && idleSec > 45) {
        if (!this.state.attractActive) {
          this.state.attractActive = true;
          this.cb.onAttractChange?.(true);
        }
        // Slow graceful camera orbit + circadian time drift
        const offset = this.camera.position.clone().sub(this.controls.target);
        offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.14);
        this.camera.position.copy(this.controls.target).add(offset);
        this.setTimeOfDay((this.state.timeHours + dt * 0.35) % 24);
      }

      // 2. Smooth Exploded View interpolation (works on procedural AND multi-slice real .3mf!)
      this._currentExplode += (this._targetExplode - this._currentExplode) * Math.min(1, dt * 8);
      if (this.substrateGroup) {
        this.substrateGroup.children.forEach((part) => {
          const order = part.userData?.explodeOrder;
          const total = part.userData?.explodeTotal || 1;
          if (order != null && total > 1) {
            const norm = order - (total - 1) * 0.35;
            const spreadMm = total >= 6 ? 26 : 52;
            part.position.y = (part.userData.baseY || 0) + norm * spreadMm * this._currentExplode;
          }
        });
      }
      if (this.plantGroup) {
        const mountY = this.substrateSizeMm.y * 0.62;
        const frontZ = Math.min(this.substrateSizeMm.z * 0.48, 66);
        this.plantGroup.position.y = mountY + this._currentExplode * 34;
        this.plantGroup.position.z = frontZ + this._currentExplode * 46;

        // Gentle organic frond sway (preserving GLB part base rotations!)
        if (!this.prefersReducedMotion) {
          this.plantGroup.traverse((ch) => {
            if (ch.userData?.swayable) {
              const wind = this.state.ventilation ? 0.024 : 0.009;
              const baseZ = ch.userData.baseRotZ || 0;
              const baseX = ch.userData.baseRotX || 0;
              ch.rotation.z = baseZ + Math.sin(elapsed * 1.4 + (ch.userData.swayPhase || 0)) * wind;
              ch.rotation.x = baseX + Math.cos(elapsed * 1.1 + (ch.userData.swayPhase || 0)) * wind * 0.6;
            }
          });
        }
      }

      // 3. Phosphorescent Nightlight Glow Accent (gentle natural breathing / low-LUX warm amber-aqua)
      const wantGlow = this.state.phosphorGlow;
      const pulse = 0.75 + 0.25 * Math.sin(elapsed * 1.25);
      const glowTarget = wantGlow ? 1.15 * pulse : 0;
      this.phosphorLight.intensity += ( (wantGlow ? 2.4 * pulse : 0) - this.phosphorLight.intensity ) * Math.min(1, dt * 5);

      const updateGlowRings = (grp) => {
        if (!grp) return;
        grp.traverse((c) => {
          if (c.userData?.isPhosphorAccent && c.material) {
            c.material.emissiveIntensity += (glowTarget - c.material.emissiveIntensity) * Math.min(1, dt * 6);
          }
        });
      };
      updateGlowRings(this.substrateGroup);
      updateGlowRings(this.standaloneTrayGroup);

      // 4. Watering Droplet Percolation & Sphagnum Moss / PLA-Wood Wetting
      if (this._wateringTimer > 0) {
        this._wateringTimer -= dt;
        this._wetness = Math.min(1, this._wetness + dt * 0.55);

        const topY = this.substrateSizeMm.y + 70;
        const posAttr = this._waterPoints.geometry.attributes.position;
        const maxR = Math.max(28, Math.min(60, this.substrateSizeMm.x * 0.48));

        for (let i = 0; i < this._waterDrops.length; i++) {
          const d = this._waterDrops[i];
          d.y -= d.speed * dt;
          if (d.y < 15) {
            if (this._wateringTimer > 0.6) {
              d.y = topY + Math.random() * 45;
            } else {
              d.y = -500; // Hide finished drops cleanly
            }
          }
          // Capillary cling along outer bark below substrate top
          const rNow = d.y < this.substrateSizeMm.y && d.trickle
            ? maxR * (0.92 + 0.08 * Math.sin(d.y * 0.15))
            : Math.min(d.rad, maxR * 0.78);
          posAttr.setXYZ(i, Math.cos(d.ang) * rNow, d.y, Math.sin(d.ang) * rNow);
        }
        posAttr.needsUpdate = true;

        // Animate concentric ripples in bottom Drainage Tray
        this._ripples.forEach((rip) => {
          rip.phase = (rip.phase + dt * 0.75) % 1;
          const s = 0.35 + rip.phase * 5.2;
          rip.mesh.scale.set(s, 1, s);
          rip.mesh.material.opacity = (1 - rip.phase) * 0.65 * Math.min(1, this._wateringTimer);
        });

        if (this._wateringTimer <= 0) {
          this.waterGroup.visible = false;
        }
      } else if (this._wetness > 0) {
        // Gradual convective drying (faster when Bottom Lattice Ventilation is on!)
        const dryRate = this.state.ventilation ? 0.09 : 0.025;
        this._wetness = Math.max(0, this._wetness - dt * dryRate);
      }

      // Apply moisture darkening to Sphagnum Moss Pad, Hydrophilic PLA-Wood, & Orchid Velamen Roots!
      const applyWetness = (grp) => {
        if (!grp) return;
        grp.traverse((c) => {
          const ud = c.material?.userData;
          if (ud && (ud.isSphagnumMoss || ud.isHydrophilicWood || ud.isVelamenRoot)) {
            c.material.color.lerpColors(ud.dryColor, ud.wetColor, this._wetness);
            const baseR = ud.isSphagnumMoss ? 0.94 : ud.isVelamenRoot ? 0.84 : 0.86;
            c.material.roughness = baseR - this._wetness * 0.34;
          }
        });
      };
      applyWetness(this.plantGroup);
      applyWetness(this.substrateGroup);

      // 5. Bottom Chimney Convection (#48D1CC) Rising Particles
      if (this.state.ventilation && this.airflowGroup.visible) {
        const pAttr = this._airPoints.geometry.attributes.position;
        const topH = this.substrateSizeMm.y + 40;
        for (let i = 0; i < this._airParticles.length; i++) {
          const p = this._airParticles[i];
          p.t = (p.t + p.speed * dt) % 1;
          const y = 10 + p.t * topH;
          const r = p.t < 0.22
            ? (65 * (1 - p.t * 2.1)) * p.radialJitter
            : (24 + (p.t > 0.78 ? (p.t - 0.78) * 110 : 0)) * p.radialJitter;
          const ang = p.baseAng + p.t * Math.PI * 2.6 + elapsed * 0.4;
          pAttr.setXYZ(i, Math.cos(ang) * r, y, Math.sin(ang) * r);
        }
        pAttr.needsUpdate = true;
        this._airStreamMeshes.forEach((ln, idx) => {
          ln.rotation.y = Math.sin(elapsed * 0.5 + idx) * 0.12;
        });
      }

      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this._emitHotspots();
    };

    this._rafId = requestAnimationFrame(tick);
  }

  dispose() {
    this.disposed = true;
    if (this._rafId) cancelAnimationFrame(this._rafId);
    this._resizeObserver?.disconnect();
    disposeObject3D(this.substrateGroup);
    disposeObject3D(this.plantGroup);
    disposeObject3D(this.scalePropGroup);
    this.renderer?.dispose();
  }
}
