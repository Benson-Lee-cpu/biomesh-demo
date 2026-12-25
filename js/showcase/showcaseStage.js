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
  getDeskPBRMaps,
  getLimewashWallPBRMaps,
  getLinenShadeMaps,
  getSpeckledCeramicMaps,
  getStonewareTrayMaps,
  getContactShadowTexture,
  getCornerAOTexture,
  getLampHaloTexture,
  createDynamicSkyCanvas,
  buildProceduralBioMesh,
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
  constructor(canvas, callbacks = {}, initialState = {}) {
    this.canvas = canvas;
    this.cb = callbacks; // { onModelStats, onLoadProgress, onHotspotsUpdate, onAttractChange, onWebGLError }

    this.prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
    this.isMobile = window.innerWidth < 768;

    this.paused = false;
    this.disposed = false;
    this._rafId = null;
    this._clock = new THREE.Clock();
    this._lastAttractTimeSync = 0;

    // Active state (initialized directly from URL query to avoid double initial model load)
    this.state = {
      modelId: initialState.modelId || 'multi-ed',
      plantId: initialState.plantId || 'platycerium',
      textureId: initialState.textureId || 'camphor',
      sceneId: initialState.sceneId || 'oak',
      timeHours: Number.isFinite(initialState.timeHours) ? initialState.timeHours : 16.5,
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

    // WebGL context lost / restored graceful recovery (stored refs for clean dispose!)
    this._onContextLost = (e) => {
      e.preventDefault();
      this.setPaused(true);
      this.cb.onWebGLError?.(new Error('WebGL context lost'));
    };
    this._onContextRestored = () => {
      this.setPaused(false);
      this.cb.onWebGLError?.(null);
    };
    this.canvas.addEventListener('webglcontextlost', this._onContextLost);
    this.canvas.addEventListener('webglcontextrestored', this._onContextRestored);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#232522');
    this.scene.fog = new THREE.FogExp2('#232522', 0.00038);

    // 36° FOV (~50mm interior photography lens), pulled back slightly so crown, tray & lamp breathe cleanly
    this.camera = new THREE.PerspectiveCamera(36, 16 / 10, 4, 4200);
    this.camera.position.set(215, 258, 695);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.target.set(-18, 158, -10);
    this.controls.minDistance = 160;
    this.controls.maxDistance = 740; // Clamped inside Nordic room walls so camera never clips outside!
    this.controls.maxPolarAngle = Math.PI * 0.492; // Prevent camera clipping below tabletop!
    this.controls.minPolarAngle = 0.14;

    // Any user camera control immediately exits Attract Mode
    this.controls.addEventListener('start', () => this.noteUserInteraction());

    this._buildProceduralIBL();
    this._buildEnvironment();
    this._buildLighting();
    this._buildWaterSimulation();
    this._buildConvectionSimulation();

    // ResizeObserver keeps viewport razor-sharp at any desktop/mobile split
    this._onWindowResize = () => this.resize();
    this._resizeObserver = new ResizeObserver(this._onWindowResize);
    if (this.canvas.parentElement) {
      this._resizeObserver.observe(this.canvas.parentElement);
    }
    window.addEventListener('resize', this._onWindowResize);
    this.resize();

    // Initial scene setup
    this.setSceneEnvironment(this.state.sceneId, false);
    this.setTimeOfDay(this.state.timeHours);
    this.setModel(this.state.modelId);

    this._startLoop();
  }

  /**
   * Procedural Interior IBL via PMREMGenerator (warm lamp side + cool sky window + oak floor bounce)
   * Gives wood, glazed stoneware, brushed brass, and PA6-CF carbon crisp architectural reflections.
   */
  _buildProceduralIBL() {
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      pmrem.compileEquirectangularShader();
      const envScene = new THREE.Scene();
      envScene.background = new THREE.Color('#1B1E22');

      const addPanel = (w, h, color, pos, lookAt = [0, 0, 0]) => {
        const m = new THREE.Mesh(
          new THREE.PlaneGeometry(w, h),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(color), side: THREE.DoubleSide })
        );
        m.position.set(...pos);
        m.lookAt(...lookAt);
        envScene.add(m);
      };

      // Cool Nordic daylight window panel (left-rear)
      addPanel(14, 16, '#A8C8EE', [-12, 5, -10]);
      // Warm tungsten practical table lamp glow (left-front)
      addPanel(9, 10, '#FFBA70', [-11, 3, 5]);
      // Soft off-white limewash ceiling bounce
      addPanel(24, 24, '#EAE5DC', [0, 14, 0]);
      // Warm oak tabletop bounce underneath
      addPanel(24, 24, '#6E553C', [0, -10, 0]);
      // Subtle warm-neutral right wall fill
      addPanel(16, 14, '#565048', [14, 4, 2]);

      const rt = pmrem.fromScene(envScene, 0.04);
      this.scene.environment = rt.texture;
      this.scene.environmentIntensity = 0.65;
      this._iblRenderTarget = rt;
      pmrem.dispose();
    } catch (err) {
      console.warn('[ShowcaseStage] Procedural IBL skipped:', err);
    }
  }

  _buildEnvironment() {
    this.envGroup = new THREE.Group();
    this.nordicRoomGroup = null;
    this.nordicMats = {};
    this._skyCanvas = createDynamicSkyCanvas();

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

    // Load Blender 4.4 Kinfolk Scandinavian Residential Interior (`nordic_room.glb`)
    _plantGltfLoader.load(
      resolvePublicUrl('models/environments/nordic_room.glb'),
      (gltf) => {
        if (this.disposed) return;
        this.nordicRoomGroup = gltf.scene;
        const linenMaps = getLinenShadeMaps();
        const ceramicMaps = getSpeckledCeramicMaps();

        this.nordicRoomGroup.traverse((c) => {
          if (!c.isMesh) return;
          c.castShadow = !/NordicBackWall|NordicLeftWall|NordicFloor|WindowSkyPane|WinReveal/i.test(c.name);
          c.receiveShadow = !/WindowSkyPane/i.test(c.name);
          if (c.material && c.material.name) {
            const mName = c.material.name;
            // Sheer backlit linen curtain (fast single-pass transparency — avoids extra full-scene transmission render!)
            if (mName === 'NordicLinenCurtain') {
              c.material = new THREE.MeshStandardMaterial({
                name: mName,
                color: new THREE.Color('#F0ECE4'),
                roughness: 0.90,
                metalness: 0.0,
                emissive: new THREE.Color('#F4EDE0'),
                emissiveIntensity: 0.12,
                transparent: true,
                opacity: 0.86,
                side: THREE.DoubleSide,
              });
            } else if (mName === 'NordicLampShade') {
              c.material.map = linenMaps.map;
              c.material.emissiveMap = linenMaps.emissiveMap;
              c.material.bumpMap = linenMaps.bumpMap;
              c.material.bumpScale = 0.8;
              c.material.roughness = 0.84;
              c.material.side = THREE.DoubleSide;
              c.material.needsUpdate = true;
            } else if (mName === 'CeramicSpeckledVase') {
              c.material.map = ceramicMaps.map;
              c.material.roughnessMap = ceramicMaps.roughnessMap;
              c.material.roughness = 0.72;
              c.material.needsUpdate = true;
            } else if (mName === 'NordicWindowSky') {
              c.material.map = this._skyCanvas.texture;
              c.material.emissiveMap = this._skyCanvas.texture;
              c.material.emissive.set('#FFFFFF');
              c.material.emissiveIntensity = 1.0;
              c.material.roughness = 1.0;
              c.material.needsUpdate = true;
            }
            this.nordicMats[mName] = c.material;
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

    // Artisanal Glazed Charcoal Stoneware Drainage Tray (beveled lip + damp inner basin, zero flat black plastic!)
    this.standaloneTrayGroup = new THREE.Group();
    const trayMaps = getStonewareTrayMaps();
    const trayPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(66, 0),
      new THREE.Vector2(72, 2.2),
      new THREE.Vector2(75.5, 11.5),
      new THREE.Vector2(74.8, 14.5),
      new THREE.Vector2(71.5, 15.2),
      new THREE.Vector2(69.0, 13.8),
      new THREE.Vector2(66.5, 5.2),
      new THREE.Vector2(0, 4.5),
    ];
    const dish = new THREE.Mesh(
      new THREE.LatheGeometry(trayPts, 56),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#FFFFFF'),
        map: trayMaps.map,
        roughnessMap: trayMaps.roughnessMap,
        roughness: 0.62,
        metalness: 0.08,
      })
    );
    dish.castShadow = true;
    dish.receiveShadow = true;
    this.standaloneTrayGroup.add(dish);

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(73.2, 1.15, 12, 56).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color('#3B3E3D'),
        emissive: new THREE.Color('#E8A948'),
        emissiveIntensity: 0,
        roughness: 0.44,
        metalness: 0.12,
      })
    );
    rim.position.y = 14.8;
    rim.userData.isPhosphorAccent = true;
    this.standaloneTrayGroup.add(rim);
    this.standaloneTrayGroup.visible = false;
    this.envGroup.add(this.standaloneTrayGroup);

    // Multi-Layer Grounding Contact AO Decals (eliminates all "floating" look on tray, lamp & desktop props!)
    this._buildContactAOAndSeams();

    this.scene.add(this.envGroup);
  }

  _buildContactAOAndSeams() {
    const contactTex = getContactShadowTexture();
    const cornerTex = getCornerAOTexture();

    const addContactDisc = (x, z, radius, opacity = 0.72, y = 0.45) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(radius * 2, radius * 2).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({
          map: contactTex,
          transparent: true,
          opacity,
          depthWrite: false,
        })
      );
      m.position.set(x, y, z);
      m.renderOrder = 2;
      this.envGroup.add(m);
      return m;
    };

    // Dual-layer contact shadow directly under Bio Mesh / Stoneware Tray (tight dark rim + wide soft bounce)
    this._heroContactInner = addContactDisc(0, 0, 86, 0.82, 0.65);
    this._heroContactOuter = addContactDisc(0, 0, 142, 0.34, 0.50);

    // Contact AO under repositioned Table Lamp (-440, -55)
    addContactDisc(-440, -55, 68, 0.76, 0.58);
    addContactDisc(-440, -55, 112, 0.28, 0.45);

    // Contact AO under Brushed Brass Plant Mister (+268, -92)
    addContactDisc(268, -92, 48, 0.68, 0.56);
    // Contact AO under Cork Coaster (+215, +118) & Design Book (+340, +105)
    addContactDisc(215, 118, 56, 0.50, 0.52);
    const bookAO = addContactDisc(340, 105, 102, 0.42, 0.48);
    bookAO.scale.set(0.95, 1.24, 1);
    bookAO.rotation.y = 0.14;

    // Subtle architectural Corner AO strips (back wall–desk seam & left–back wall vertical corner)
    const wallSeam = new THREE.Mesh(
      new THREE.PlaneGeometry(1800, 96),
      new THREE.MeshBasicMaterial({ map: cornerTex, transparent: true, opacity: 0.48, depthWrite: false })
    );
    wallSeam.position.set(0, 48, -356);
    this.envGroup.add(wallSeam);

    const deskBackSeam = new THREE.Mesh(
      new THREE.PlaneGeometry(1560, 88).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: cornerTex, transparent: true, opacity: 0.42, depthWrite: false })
    );
    deskBackSeam.position.set(0, 0.72, -316);
    this.envGroup.add(deskBackSeam);

    // Upright vertical corner AO strip running down the left wall / back wall intersection
    const leftCorner = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 1500),
      new THREE.MeshBasicMaterial({ map: cornerTex, transparent: true, opacity: 0.42, depthWrite: false })
    );
    leftCorner.position.set(-860, 220, -355);
    this.envGroup.add(leftCorner);
  }

  _buildLighting() {
    this.hemiLight = new THREE.HemisphereLight(0xfff8ee, 0x2c2824, 0.56);
    this.scene.add(this.hemiLight);

    // Main Circadian Directional Key / Window Sky Light (tight shadow frustum for razor-sharp soft pore shadows)
    this.sunLight = new THREE.DirectionalLight(0xfff4e0, 2.2);
    this.sunLight.position.set(240, 380, 180);
    this.sunLight.castShadow = true;
    const shadowRes = this.isMobile ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.camera.near = 60;
    this.sunLight.shadow.camera.far = 1180;
    const d = 265;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00042;
    this.sunLight.shadow.normalBias = 0.28;
    this.sunLight.shadow.radius = 2.6;
    this.scene.add(this.sunLight);

    // Cool/Neutral architectural rim counter-light to sculpt dark PA6-CF & bark contours
    this.rimLight = new THREE.DirectionalLight(0x9ec5e8, 0.38);
    this.rimLight.position.set(240, 220, -240);
    this.scene.add(this.rimLight);

    // Low-LUX Phosphorescent Nightlight Point Light (calibrated with scene mm decay=1)
    this.phosphorLight = new THREE.PointLight(0xe8a948, 0, 260, 1);
    this.phosphorLight.position.set(0, 44, 24);
    this.scene.add(this.phosphorLight);

    // Motivated Practical Table Lamp Rig at (-440, Z=-55) — 2750K Warm Tungsten (linear mm falloff, decay=1)
    // 1. Upward SpotLight casting a scalloped warm cone onto the limewash wall behind the lamp
    this.lampUpSpot = new THREE.SpotLight(0xffa952, 0, 1300, Math.PI * 0.44, 0.90, 1);
    this.lampUpSpot.position.set(-440, 255, -55);
    this.lampUpSpot.target.position.set(-420, 560, -340);
    this.scene.add(this.lampUpSpot);
    this.scene.add(this.lampUpSpot.target);

    // 2. Downward SpotLight washing warm tungsten pool across the oak desk & lamp walnut base
    this.lampDownSpot = new THREE.SpotLight(0xffb464, 0, 1100, Math.PI * 0.48, 0.86, 1);
    this.lampDownSpot.position.set(-440, 225, -55);
    this.lampDownSpot.target.position.set(-280, 0, -25);
    this.scene.add(this.lampDownSpot);
    this.scene.add(this.lampDownSpot.target);

    // 3. Soft lateral practical fill grazing the left edge of the Bio Mesh, staghorn fern & stoneware tray
    this.nordicLampLight = new THREE.PointLight(0xffad5a, 0, 1400, 1);
    this.nordicLampLight.position.set(-345, 225, -25);
    this.scene.add(this.nordicLampLight);

    // 4. Subtle additive radial glow sprite centered inside the linen shade
    const haloMat = new THREE.SpriteMaterial({
      map: getLampHaloTexture(),
      color: new THREE.Color('#FFBA6E'),
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.lampHaloSprite = new THREE.Sprite(haloMat);
    this.lampHaloSprite.position.set(-440, 236, -55);
    this.lampHaloSprite.scale.set(270, 210, 1);
    this.scene.add(this.lampHaloSprite);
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
    const next = !!paused;
    if (this.paused === next) return;
    this.paused = next;
    if (this.paused) {
      if (this._rafId) {
        cancelAnimationFrame(this._rafId);
        this._rafId = null;
      }
    } else if (!this.disposed) {
      this.resize();
      this._clock.getDelta();
      this._startLoop();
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
      if (token !== this._loadToken) return;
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

    if (!plantId || plantId === 'none') {
      if (this.plantGroup) {
        this.scene.remove(this.plantGroup);
        disposeObject3D(this.plantGroup);
        this.plantGroup = null;
      }
      return;
    }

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
              c.material.roughness = 0.94;
              c.material.bumpScale = 2.4;
            } else if (/VelamenRoot/i.test(mName)) {
              c.material.userData.isVelamenRoot = true;
              c.material.userData.dryColor = c.material.color.clone();
              c.material.userData.wetColor = new THREE.Color('#4F8538');
            } else if (/Frond|Shield|TurtleLeaf|Tillandsia|Leaf/i.test(mName)) {
              // Subtle dark-green emissive lift so foliage remains readable in evening/night scenes
              c.material.userData.isBotanicalFoliage = true;
              c.material.emissive = new THREE.Color('#1D3216');
              c.material.emissiveIntensity = 0.06;
              c.material.roughness = Math.min(0.76, c.material.roughness ?? 0.68);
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

        // Swap cleanly only after new GLB is ready (prevents flicker!)
        if (this.plantGroup) {
          this.scene.remove(this.plantGroup);
          disposeObject3D(this.plantGroup);
        }
        this.plantGroup = inst;
        this._syncClippingPlanes();
        this.scene.add(this.plantGroup);
        this._syncPlantEveningSheen(this.state.timeHours);
        return;
      } catch (err) {
        console.warn(`[ShowcaseStage] GLB plant load failed for ${plantId}, falling back to procedural:`, err);
      }
    }

    if (token !== this._plantToken || this.disposed) return;
    if (this.plantGroup) {
      this.scene.remove(this.plantGroup);
      disposeObject3D(this.plantGroup);
    }
    const { buildPhotorealisticPlant } = await import('./botanicalPlants.js');
    if (token !== this._plantToken || this.disposed) return;
    this.plantGroup = buildPhotorealisticPlant(plantId, this.substrateSizeMm);
    this._syncClippingPlanes();
    this.scene.add(this.plantGroup);
  }

  setSceneEnvironment(sceneId, syncDefaultTime = false) {
    const cfg = SCENES_MANIFEST.find((s) => s.id === sceneId) || SCENES_MANIFEST[0];
    this.state.sceneId = cfg.id;

    const deskMaps = getDeskPBRMaps(cfg, this.isMobile);
    const wallMaps = getLimewashWallPBRMaps(cfg);

    this.deskMat.color.set('#FFFFFF');
    this.deskMat.map = deskMaps.map;
    this.deskMat.roughnessMap = deskMaps.roughnessMap;
    this.deskMat.bumpMap = deskMaps.bumpMap;
    this.deskMat.bumpScale = 0.85;
    this.deskMat.roughness = 1.0; // Driven by roughnessMap (0.38–0.68 for oak/walnut)
    this.deskMat.needsUpdate = true;

    this.wallMat.color.set('#FFFFFF');
    this.wallMat.map = wallMaps.map;
    this.wallMat.roughnessMap = wallMaps.roughnessMap;
    this.wallMat.bumpMap = wallMaps.bumpMap;
    this.wallMat.bumpScale = 0.65;
    this.wallMat.roughness = 1.0;
    this.wallMat.needsUpdate = true;

    this.scene.background.set(cfg.bgHex);
    if (this.scene.fog) this.scene.fog.color.set(cfg.bgHex);
    this.hemiLight.color.set(cfg.ambientTint);

    // Sync Blender Kinfolk Scandinavian Interior Room PBR materials dynamically per scene preset!
    if (this.nordicMats && Object.keys(this.nordicMats).length > 0) {
      const mDesk = this.nordicMats.NordicDeskTop;
      if (mDesk) {
        mDesk.color.set('#FFFFFF');
        mDesk.map = deskMaps.map;
        mDesk.roughnessMap = deskMaps.roughnessMap;
        mDesk.bumpMap = deskMaps.bumpMap;
        mDesk.bumpScale = 0.9;
        mDesk.roughness = 1.0;
        mDesk.needsUpdate = true;
      }
      const mWall = this.nordicMats.NordicPlasterWall;
      if (mWall) {
        mWall.color.set('#FFFFFF');
        mWall.map = wallMaps.map;
        mWall.roughnessMap = wallMaps.roughnessMap;
        mWall.bumpMap = wallMaps.bumpMap;
        mWall.bumpScale = cfg.id === 'concrete' ? 1.15 : 0.72;
        mWall.roughness = 1.0;
        mWall.needsUpdate = true;
      }
      const mOak = this.nordicMats.NordicOakWood;
      if (mOak) {
        const oakPalette = { oak: '#BA966E', concrete: '#8E8880', walnut: '#543A28', museum: '#282B2A' };
        mOak.color.set(oakPalette[cfg.id] || '#BA966E');
        mOak.roughness = cfg.id === 'walnut' ? 0.50 : 0.58;
      }
      const mCurtain = this.nordicMats.NordicLinenCurtain;
      if (mCurtain) {
        mCurtain.color.set(cfg.id === 'museum' ? '#2B2E2D' : cfg.id === 'walnut' ? '#D6CFC4' : '#F2EEE6');
      }
    }

    if (syncDefaultTime) {
      this.setTimeOfDay(cfg.defaultTime);
    } else {
      this.setTimeOfDay(this.state.timeHours);
    }
  }

  _syncPlantEveningSheen(hours) {
    if (!this.plantGroup) return;
    const isDim = hours >= 17.5 || hours <= 6.2 || this.state.sceneId === 'museum';
    this.plantGroup.traverse((c) => {
      if (!c.isMesh || !c.material?.userData?.isBotanicalFoliage) return;
      c.material.emissiveIntensity = isDim ? 0.14 : 0.04;
    });
  }

  /**
   * 24-Hour Circadian Dual-Color-Temperature Shadow Play
   * (06:30 Dawn -> 12:30 Crisp Daylight -> 17:30 Golden Sunset -> 19:18 Blue Hour -> 22:30 Quiet Night)
   */
  setTimeOfDay(hours) {
    const h = ((Number(hours) % 24) + 24) % 24;
    this.state.timeHours = h;

    // Update dynamic exterior window sky + blurred tree silhouette backdrop
    this._skyCanvas?.update(h, this.state.sceneId);

    const isMuseum = this.state.sceneId === 'museum';
    const isBlueHour = !isMuseum && h >= 18.2 && h <= 20.6;
    const isDay = h >= 5.2 && h <= 18.4;

    // Solar / Window Key vector: streams naturally from the left-rear Nordic window during twilight/morning
    if (isBlueHour) {
      // Cool 7000K twilight sky light streaming diagonally from left-rear window onto cactus & desk!
      this.sunLight.position.set(-340, 250, -180);
    } else {
      const dayFrac = Math.max(0, Math.min(1, (h - 5.2) / (19.3 - 5.2)));
      const azimuth = (dayFrac - 0.5) * Math.PI * 1.15;
      const elevation = isDay ? 0.20 + Math.sin(dayFrac * Math.PI) * 0.98 : 0.54;
      const dist = 480;
      const sx = Math.sin(azimuth) * Math.cos(elevation) * dist;
      const sy = Math.max(70, Math.sin(elevation) * dist);
      const sz = Math.cos(azimuth) * Math.cos(elevation) * dist * 0.85 + 90;
      this.sunLight.position.set(sx, sy, sz);
    }

    const sunColor = new THREE.Color();
    let sunIntensity = 2.25;
    let hemiIntensity = 0.56;
    let envIntensity = 0.68;
    let exposure = 1.08;
    let lampFactor = 0.0; // 0 = off (daylight), 1 = full warm 2750K practical glow

    if (isMuseum) {
      // Crisp gallery spotlight with lifted ambient bounce so dark plinth never crushes to pure black
      sunColor.set('#E6EEF8');
      sunIntensity = 2.15;
      hemiIntensity = 0.48;
      envIntensity = 0.62;
      exposure = 1.24;
      lampFactor = 0.72;
    } else if (h >= 5.2 && h < 8.4) {
      // Soft rose-gold morning light
      const t = (h - 5.2) / 3.2;
      sunColor.lerpColors(new THREE.Color('#FFAD72'), new THREE.Color('#FFF4DF'), t);
      sunIntensity = 1.45 + t * 0.9;
      hemiIntensity = 0.44 + t * 0.18;
      envIntensity = 0.56 + t * 0.18;
      exposure = 1.06;
      lampFactor = Math.max(0, 1 - t * 1.4);
    } else if (h >= 8.4 && h <= 15.6) {
      // Crisp bright Scandinavian daylight
      sunColor.set('#FFFBF4');
      sunIntensity = 2.45;
      hemiIntensity = 0.66;
      envIntensity = 0.78;
      exposure = 1.05;
      lampFactor = 0.05;
    } else if (h > 15.6 && h < 18.2) {
      // Golden hour sunset grazing light + lamp gently warming up
      const t = (h - 15.6) / 2.6;
      sunColor.lerpColors(new THREE.Color('#FFE8C4'), new THREE.Color('#FF944D'), t);
      sunIntensity = 2.35 * (1 - t * 0.28);
      hemiIntensity = 0.58 * (1 - t * 0.25);
      envIntensity = 0.68 - t * 0.16;
      exposure = 1.12;
      lampFactor = 0.18 + t * 0.62;
    } else if (isBlueHour) {
      // Hero Dual-Color-Temperature Blue Hour (18:12–20:36, incl. 19:18!):
      // Cool 7000K twilight window key vs. 2750K warm tungsten practical table lamp!
      sunColor.set('#7AA8E8');
      sunIntensity = 1.25;
      hemiIntensity = 0.34;
      envIntensity = 0.46;
      exposure = 1.18;
      lampFactor = 1.0;
    } else {
      // Deep quiet Nordic night (20:36–05:12): cool moonlight + cozy glowing table lamp
      sunColor.set('#5C7BB0');
      sunIntensity = 0.65;
      hemiIntensity = 0.24;
      envIntensity = 0.32;
      exposure = 1.20;
      lampFactor = 1.05;
    }

    this.sunLight.color.copy(sunColor);
    this.sunLight.intensity = sunIntensity;
    this.hemiLight.intensity = hemiIntensity;
    if (isBlueHour || (!isDay && !isMuseum)) {
      this.hemiLight.color.set('#89AEDB');
      this.hemiLight.groundColor.set('#3A291C');
    } else {
      const cfg = SCENES_MANIFEST.find((s) => s.id === this.state.sceneId) || SCENES_MANIFEST[0];
      this.hemiLight.color.set(cfg.ambientTint);
      this.hemiLight.groundColor.set('#302A24');
    }
    this.scene.environmentIntensity = envIntensity;
    if (this.renderer) this.renderer.toneMappingExposure = exposure;

    // Drive Practical 2750K Lamp Rig (calibrated for linear decay=1 in millimeter units)
    if (this.lampUpSpot) this.lampUpSpot.intensity = lampFactor * 520;
    if (this.lampDownSpot) this.lampDownSpot.intensity = lampFactor * 420;
    if (this.nordicLampLight) this.nordicLampLight.intensity = lampFactor * 260;
    if (this.lampHaloSprite) {
      this.lampHaloSprite.material.opacity = this.prefersReducedMotion ? lampFactor * 0.22 : lampFactor * 0.42;
    }

    if (this.nordicMats?.NordicLampShade) {
      this.nordicMats.NordicLampShade.emissive.set('#FFC680');
      this.nordicMats.NordicLampShade.emissiveIntensity = 0.08 + lampFactor * 1.65;
    }
    if (this.nordicMats?.NordicWindowSky) {
      this.nordicMats.NordicWindowSky.emissiveIntensity = isMuseum ? 0.35 : (isDay ? 1.15 : isBlueHour ? 0.88 : 0.45);
    }

    this._syncPlantEveningSheen(h);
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
            if (m.userData && m.userData.origSide === undefined) {
              m.userData.origSide = m.side;
            }
            const wantPlanes =
              active && this.state.cutAxis === 'x' && c.parent?.userData?.zoneId === 'gyroid-core' && this.state.cutaway < 0.55
                ? []
                : this._activeClipPlanes;
            const prevActive = Boolean(m.clippingPlanes && m.clippingPlanes.length > 0);
            const nextActive = wantPlanes.length > 0;
            const nextSide = active ? THREE.DoubleSide : (m.userData?.origSide ?? THREE.FrontSide);
            m.clippingPlanes = wantPlanes;
            m.clipShadows = true;
            m.side = nextSide;
            if (prevActive !== nextActive) m.needsUpdate = true;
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
    if (this._rafId || this.paused || this.disposed) return;
    const tick = () => {
      this._rafId = null;
      if (this.disposed || this.paused || !this.renderer) return;
      this._rafId = requestAnimationFrame(tick);

      const dt = Math.min(0.05, this._clock.getDelta());
      const elapsed = this._clock.elapsedTime;

      // 1. 45s Idle Attract Mode check (time-of-day throttled to ~6Hz to avoid canvas rebuild churn!)
      const idleSec = (performance.now() - this._lastInteractionTime) / 1000;
      if (this.state.attractEnabled && !this.prefersReducedMotion && idleSec > 45) {
        if (!this.state.attractActive) {
          this.state.attractActive = true;
          this.cb.onAttractChange?.(true);
        }
        // Slow graceful camera orbit + throttled circadian time drift
        const offset = this.camera.position.clone().sub(this.controls.target);
        offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.14);
        this.camera.position.copy(this.controls.target).add(offset);
        this.state.timeHours = (this.state.timeHours + dt * 0.35) % 24;
        if (elapsed - this._lastAttractTimeSync > 0.16) {
          this._lastAttractTimeSync = elapsed;
          this.setTimeOfDay(this.state.timeHours);
        }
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

      // Tie hero contact AO opacity smoothly to tray elevation during Exploded View
      if (this._heroContactInner && this._heroContactOuter) {
        const aoFade = Math.max(0.18, 1 - this._currentExplode * 0.78);
        this._heroContactInner.material.opacity = 0.82 * aoFade;
        this._heroContactOuter.material.opacity = 0.34 * aoFade;
      }

      // 3. Phosphorescent Nightlight Glow Accent (gentle natural breathing / low-LUX warm amber-aqua)
      const wantGlow = this.state.phosphorGlow;
      const pulse = 0.75 + 0.25 * Math.sin(elapsed * 1.25);
      const glowTarget = wantGlow ? 1.25 * pulse : 0;
      this.phosphorLight.intensity += ( (wantGlow ? 95 * pulse : 0) - this.phosphorLight.intensity ) * Math.min(1, dt * 5);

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
    if (this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    this._resizeObserver?.disconnect();
    if (this._onWindowResize) window.removeEventListener('resize', this._onWindowResize);
    if (this._onContextLost) this.canvas?.removeEventListener('webglcontextlost', this._onContextLost);
    if (this._onContextRestored) this.canvas?.removeEventListener('webglcontextrestored', this._onContextRestored);
    this.controls?.dispose();
    this._iblRenderTarget?.dispose();
    this._skyCanvas?.texture?.dispose();
    disposeObject3D(this.substrateGroup);
    disposeObject3D(this.plantGroup);
    disposeObject3D(this.scalePropGroup);
    disposeObject3D(this.envGroup);
    disposeObject3D(this.waterGroup);
    disposeObject3D(this.airflowGroup);
    this.renderer?.dispose();
  }
}
