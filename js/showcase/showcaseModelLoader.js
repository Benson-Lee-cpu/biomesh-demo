/*
 * Copyright (c) 2026 Bio Mesh × BumpMesh Rebuild Contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Showcase Asynchronous Multi-Material 3D Model Loader & Preprocessor
 * -------------------------------------------------------------------
 * - Supports .3mf (Standard + Bambu Studio multi-plate `<assemble>` + filament colors),
 *   .stl (binary & ASCII), .obj, and .glb / .gltf.
 * - Streams large (>15 MB) models with live byte progress and yields to keep 60fps UI responsive.
 * - Preserves embedded 3MF filament colors and multi-part hierarchy (enabling Exploded View on real slices!).
 * - Auto-centers X/Z, grounds bottom to Y = baseOffsetMm, normalizes anomalous units (m/cm/micron -> mm),
 *   and exports any active THREE.Group to a clean binary STL File for 1-click BumpMesh Studio handoff.
 */

import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { unzipSync, strFromU8 } from 'fflate';

const stlLoader = new STLLoader();
const objLoader = new OBJLoader();
const gltfLoader = new GLTFLoader();

const NS_CORE = 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02';
const NS_PROD = 'http://schemas.microsoft.com/3dmanufacturing/production/2015/06';
const NS_MAT  = 'http://schemas.microsoft.com/3dmanufacturing/material/2015/02';

const UNIT_TO_MM = {
  micron: 0.001,
  millimeter: 1,
  centimeter: 10,
  inch: 25.4,
  foot: 304.8,
  meter: 1000,
};

const yieldFrame = () => new Promise((r) => setTimeout(r, 0));

/**
 * Resolve asset path safely against Vite's `base: './'` or GitHub Pages subpath.
 */
export function resolvePublicUrl(relPath) {
  if (!relPath) return '';
  if (/^(https?:|blob:|data:)/i.test(relPath)) return relPath;
  const base = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL) || './';
  const cleanBase = base.endsWith('/') ? base : `${base}/`;
  const cleanRel = relPath.replace(/^\.?\//, '');
  return `${cleanBase}${cleanRel}`;
}

/**
 * Fetch an ArrayBuffer with live byte-level progress reporting.
 */
async function fetchArrayBufferWithProgress(url, expectedMB = 0, onProgress = null) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} (${url})`);

  const contentLength = Number(res.headers.get('content-length')) || Math.round(expectedMB * 1048576) || 0;
  if (!res.body || !res.body.getReader) {
    const buf = await res.arrayBuffer();
    onProgress?.(0.75, 'download');
    return buf;
  }

  const reader = res.body.getReader();
  const chunks = [];
  let received = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    if (contentLength > 0) {
      onProgress?.(Math.min(0.72, (received / contentLength) * 0.72), 'download', received, contentLength);
    } else {
      onProgress?.(0.4, 'download', received, 0);
    }
  }

  const merged = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged.buffer;
}

function parse3MFMatrix(str) {
  if (!str) return new THREE.Matrix4();
  const v = str.trim().split(/\s+/).map(Number);
  if (v.length === 12 && v.every(Number.isFinite)) {
    return new THREE.Matrix4().set(
      v[0], v[3], v[6], v[9],
      v[1], v[4], v[7], v[10],
      v[2], v[5], v[8], v[11],
      0,    0,    0,    1
    );
  }
  return new THREE.Matrix4();
}

function normalizeHexColor(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const clean = raw.trim().replace(/^#/, '');
  if (clean.length === 8) return `#${clean.slice(0, 6)}`; // #RRGGBBAA -> #RRGGBB
  if (clean.length === 6 && /^[0-9a-fA-F]{6}$/.test(clean)) return `#${clean}`;
  return null;
}

/**
 * Decode Bambu Studio / PrusaSlicer `paint_color` dominant extruder index (1-based).
 * In Prusa/Bambu hex nibble tree encoding:
 *  - '4' (0b0100) -> state 0, extruder 1
 *  - '8' (0b1000) -> state 0, extruder 2
 *  - 'C' (0b1100) -> state 0, extruder 3
 *  - '1C' -> extruder 4
 */
function decodePaintColorExtruder(paintStr) {
  if (!paintStr) return 0;
  const firstVal = parseInt(paintStr.slice(0, 2), 16);
  if (!Number.isFinite(firstVal) || firstVal <= 0) return 0;
  if (paintStr.length === 1) {
    const nib = parseInt(paintStr, 16);
    if ((nib & 0b11) === 0) return nib >> 2;
  }
  if (paintStr === '1C' || paintStr === '1c') return 4;
  const lowNib = parseInt(paintStr[paintStr.length - 1], 16);
  if ((lowNib & 0b11) === 0 && (lowNib >> 2) >= 1) return lowNib >> 2;
  return 0;
}

/**
 * Parse a 3MF archive preserving:
 * 1. Bambu Studio `<assemble>` multi-plate assembly reconstruction
 * 2. Embedded filament colors (`project_settings.config`, `model_settings.config`, `<basematerials>`, `<colorgroup>`, `paint_color`)
 * 3. Multi-object / multi-slice mesh parts (so Exploded View works on real multi-part 3MFs!)
 */
async function parseShowcase3MF(arrayBuffer, onProgress = null) {
  const bytes = new Uint8Array(arrayBuffer);
  onProgress?.(0.76, 'unzip');
  await yieldFrame();

  const zip = unzipSync(bytes, {
    filter: (file) =>
      file.name.endsWith('.model') ||
      file.name === 'Metadata/project_settings.config' ||
      file.name === 'Metadata/model_settings.config',
  });

  // Guard against >512MB single XML entries (browser V8 max string length)
  for (const [entryName, data] of Object.entries(zip)) {
    if (data.byteLength > 480 * 1024 * 1024) {
      throw new Error(
        `3MF 內部 XML (${entryName}) 解壓後達 ${(data.byteLength / 1048576).toFixed(0)} MB，超過瀏覽器字串上限。請先以切片軟體轉存二進位 .stl 或減面後載入。`
      );
    }
  }

  // 1. Read Bambu Studio filament palette if present
  let filamentColors = [];
  let filamentTypes = [];
  if (zip['Metadata/project_settings.config']) {
    try {
      const cfg = JSON.parse(strFromU8(zip['Metadata/project_settings.config']));
      if (Array.isArray(cfg.filament_colour)) {
        filamentColors = cfg.filament_colour.map(normalizeHexColor);
      }
      if (Array.isArray(cfg.filament_type)) {
        filamentTypes = cfg.filament_type;
      }
    } catch { /* ignore malformed metadata */ }
  }

  // 2. Read Bambu Studio object extruder assignments & `<assemble>` matrices
  const objectMeta = new Map();     // rootObjectId -> { extruder, name, partExtruders: Map<partId, number> }
  const assembleMatrices = new Map(); // rootObjectId -> THREE.Matrix4
  if (zip['Metadata/model_settings.config']) {
    try {
      const mcText = strFromU8(zip['Metadata/model_settings.config']);
      const parser = new DOMParser();
      const mcDoc = parser.parseFromString(mcText, 'application/xml');
      for (const objEl of mcDoc.querySelectorAll('config > object')) {
        const oid = objEl.getAttribute('id');
        let extruder = 1;
        let name = `Part_${oid}`;
        for (const md of objEl.querySelectorAll(':scope > metadata')) {
          const k = md.getAttribute('key');
          if (k === 'extruder') extruder = Number(md.getAttribute('value')) || 1;
          if (k === 'name') name = md.getAttribute('value') || name;
        }
        const partExtruders = new Map();
        for (const partEl of objEl.querySelectorAll('part')) {
          const pid = partEl.getAttribute('id');
          for (const md of partEl.querySelectorAll('metadata')) {
            if (md.getAttribute('key') === 'extruder') {
              partExtruders.set(pid, Number(md.getAttribute('value')) || extruder);
            }
          }
        }
        objectMeta.set(oid, { extruder, name, partExtruders });
      }
      for (const asmEl of mcDoc.querySelectorAll('assemble > assemble_item')) {
        const oid = asmEl.getAttribute('object_id');
        const instId = asmEl.getAttribute('instance_id');
        const tr = asmEl.getAttribute('transform');
        if (oid && instId === '0' && tr) {
          assembleMatrices.set(oid, parse3MFMatrix(tr));
        }
      }
    } catch { /* ignore */ }
  }

  // 3. Parse all `.model` XML files using fast regex/DOM hybrid (avoids huge DOM overhead on 2M-tri files!)
  onProgress?.(0.84, 'parse');
  await yieldFrame();

  const modelEntries = Object.keys(zip).filter((k) => k.endsWith('.model'));
  if (modelEntries.length === 0) throw new Error('No .model mesh entry found in 3MF');

  const rootPath =
    modelEntries.find((p) => /^3D\/3dmodel\.model$/i.test(p.replace(/^\//, ''))) || modelEntries[0];

  const xmlStrings = new Map();
  const getXml = (p) => {
    const clean = p.replace(/\\/g, '/').replace(/^\//, '');
    if (!xmlStrings.has(clean) && zip[clean]) {
      xmlStrings.set(clean, strFromU8(zip[clean]));
    }
    return xmlStrings.get(clean) || '';
  };

  const rootXml = getXml(rootPath);
  const unitMatch = rootXml.match(/<model[^>]*\bunit="([^"]+)"/i);
  const rootUnit = (unitMatch ? unitMatch[1] : 'millimeter').toLowerCase();
  const unitScale = UNIT_TO_MM[rootUnit] ?? 1;
  const unitMatrix = new THREE.Matrix4().makeScale(unitScale, unitScale, unitScale);

  // Standard 3MF color resources (<basematerials> and <m:colorgroup>)
  const pidColorTables = new Map(); // pid -> string[] hex colors
  const parser = new DOMParser();
  const rootDoc = parser.parseFromString(rootXml, 'application/xml');
  for (const bm of rootDoc.getElementsByTagNameNS(NS_CORE, 'basematerials')) {
    const pid = bm.getAttribute('id');
    const cols = [];
    for (const base of bm.getElementsByTagNameNS(NS_CORE, 'base')) {
      cols.push(normalizeHexColor(base.getAttribute('displaycolor')) || '#A67446');
    }
    pidColorTables.set(pid, cols);
  }
  for (const cg of rootDoc.getElementsByTagNameNS(NS_MAT, 'colorgroup')) {
    const pid = cg.getAttribute('id');
    const cols = [];
    for (const c of cg.getElementsByTagNameNS(NS_MAT, 'color')) {
      cols.push(normalizeHexColor(c.getAttribute('color')) || '#A67446');
    }
    pidColorTables.set(pid, cols);
  }

  // Fast streaming mesh extractor for `<object id="...">` blocks (handles 1.5M+ triangles smoothly!)
  const parsedMeshCache = new Map(); // `${cleanPath}#${objId}` -> { vertices: Float32Array, triangles: Uint32Array, triExtruders: Uint8Array|null, pid, pindex }
  const componentsCache = new Map(); // `${cleanPath}#${objId}` -> Array<{ path, objectId, matrix }>

  async function ensureFileParsed(filePath) {
    const cleanPath = filePath.replace(/\\/g, '/').replace(/^\//, '');
    if (parsedMeshCache.has(`__FILE_DONE__:${cleanPath}`)) return;
    parsedMeshCache.set(`__FILE_DONE__:${cleanPath}`, true);

    const xml = getXml(cleanPath);
    if (!xml) return;

    const objRe = /<object\b([^>]*)>([\s\S]*?)<\/object>/g;
    let match;
    while ((match = objRe.exec(xml)) !== null) {
      const attrs = match[1];
      const body = match[2];
      const id = attrs.match(/\bid="([^"]+)"/)?.[1];
      if (!id) continue;
      const pid = attrs.match(/\bpid="([^"]+)"/)?.[1] || null;
      const pindex = Number(attrs.match(/\bpindex="([^"]+)"/)?.[1] ?? -1);
      const key = `${cleanPath}#${id}`;

      // Components?
      if (body.includes('<component')) {
        const comps = [];
        for (const cm of body.matchAll(/<component\b([^>]*)\/?>/g)) {
          const ca = cm[1];
          const cObjId = ca.match(/\bobjectid="([^"]+)"/)?.[1];
          const cPath = ca.match(/\bp:path="([^"]+)"/)?.[1] || ca.match(/\bpath="([^"]+)"/)?.[1] || cleanPath;
          const cTr = ca.match(/\btransform="([^"]+)"/)?.[1] || '';
          if (cObjId) comps.push({ path: cPath, objectId: cObjId, matrix: parse3MFMatrix(cTr) });
        }
        if (comps.length) componentsCache.set(key, comps);
      }

      // Mesh?
      if (body.includes('<mesh')) {
        // Count vertices & triangles first to allocate exact TypedArrays
        const vBlockMatch = body.match(/<vertices>([\s\S]*?)<\/vertices>/);
        const tBlockMatch = body.match(/<triangles>([\s\S]*?)<\/triangles>/);
        if (!vBlockMatch || !tBlockMatch) continue;

        const vStr = vBlockMatch[1];
        const tStr = tBlockMatch[1];

        const vertCoords = [];
        const vRe = /x="([^"]+)"\s+y="([^"]+)"\s+z="([^"]+)"/g;
        let vm;
        while ((vm = vRe.exec(vStr)) !== null) {
          vertCoords.push(Number(vm[1]), Number(vm[2]), Number(vm[3]));
        }
        const vertices = new Float32Array(vertCoords);

        const triIndices = [];
        const triExtruders = [];
        let hasAnyColor = false;
        const tRe = /v1="(\d+)"\s+v2="(\d+)"\s+v3="(\d+)"([^>]*)/g;
        let tm;
        while ((tm = tRe.exec(tStr)) !== null) {
          triIndices.push(Number(tm[1]), Number(tm[2]), Number(tm[3]));
          const extra = tm[4];
          let extIdx = 0;
          if (extra) {
            const pm = extra.match(/paint_color="([^"]+)"/);
            if (pm) {
              extIdx = decodePaintColorExtruder(pm[1]);
              if (extIdx > 0) hasAnyColor = true;
            } else {
              const p1m = extra.match(/\bp1="(\d+)"/);
              if (p1m) {
                extIdx = Number(p1m[1]) + 101; // 101+ = pid palette index
                hasAnyColor = true;
              }
            }
          }
          triExtruders.push(extIdx);
        }

        parsedMeshCache.set(key, {
          vertices,
          triangles: new Uint32Array(triIndices),
          triExtruders: hasAnyColor ? new Uint8Array(triExtruders) : null,
          pid,
          pindex,
        });
        await yieldFrame();
      }
    }
  }

  await ensureFileParsed(rootPath);

  // Collect build items; prefer Bambu `<assemble>` matrix when multi-plate items exist!
  const buildItemEls = [...rootDoc.getElementsByTagNameNS(NS_CORE, 'item')];
  const useBambuAssemble = assembleMatrices.size > 0 && buildItemEls.length > 1;

  const partInstances = [];
  async function collectInstances(filePath, objId, matrix, rootObjId, depth = 0) {
    if (depth > 16) return;
    const cleanPath = filePath.replace(/\\/g, '/').replace(/^\//, '');
    await ensureFileParsed(cleanPath);
    const key = `${cleanPath}#${objId}`;

    if (parsedMeshCache.has(key)) {
      partInstances.push({ key, objId, rootObjId, matrix: matrix.clone() });
    }
    const comps = componentsCache.get(key) || [];
    for (const comp of comps) {
      const nextMat = matrix.clone().multiply(comp.matrix);
      await collectInstances(comp.path, comp.objectId, nextMat, rootObjId, depth + 1);
    }
  }

  if (buildItemEls.length > 0) {
    for (const itemEl of buildItemEls) {
      const oid = itemEl.getAttribute('objectid');
      const itemMat = useBambuAssemble && assembleMatrices.has(oid)
        ? assembleMatrices.get(oid)
        : parse3MFMatrix(itemEl.getAttribute('transform'));
      const seed = unitMatrix.clone().multiply(itemMat);
      await collectInstances(rootPath, oid, seed, oid, 0);
    }
  } else {
    for (const k of parsedMeshCache.keys()) {
      if (k.startsWith('__FILE_DONE__:')) continue;
      const [, oid] = k.split('#');
      partInstances.push({ key: k, objId: oid, rootObjId: oid, matrix: unitMatrix.clone() });
    }
  }

  onProgress?.(0.93, 'geometry');
  await yieldFrame();

  // Build THREE.Group with individual part meshes & embedded colors!
  const group = new THREE.Group();
  let totalTriangles = 0;
  const detectedColors = new Set();

  for (let pIdx = 0; pIdx < partInstances.length; pIdx++) {
    const inst = partInstances[pIdx];
    const meshData = parsedMeshCache.get(inst.key);
    if (!meshData || meshData.triangles.length === 0) continue;

    const { vertices, triangles, triExtruders, pid, pindex } = meshData;
    const triCount = triangles.length / 3;
    totalTriangles += triCount;

    // Resolve default color for this part from Bambu `model_settings.config` or 3MF `pid`
    const meta = objectMeta.get(String(inst.rootObjId));
    const partExt = meta?.partExtruders?.get(String(inst.objId)) ?? meta?.extruder ?? 1;
    let partHex = filamentColors[partExt - 1] || null;
    if (!partHex && pid && pidColorTables.has(pid) && pindex >= 0) {
      partHex = pidColorTables.get(pid)[pindex] || null;
    }

    // Build indexed BufferGeometry transformed by `inst.matrix`
    const transformedVerts = new Float32Array(vertices.length);
    const tmpV = new THREE.Vector3();
    for (let i = 0; i < vertices.length; i += 3) {
      tmpV.set(vertices[i], vertices[i + 1], vertices[i + 2]).applyMatrix4(inst.matrix);
      transformedVerts[i] = tmpV.x;
      transformedVerts[i + 1] = tmpV.y;
      transformedVerts[i + 2] = tmpV.z;
    }

    let geo;
    let hasPerTriMultiColor = false;
    if (triExtruders && filamentColors.length > 1) {
      const firstCode = triExtruders[0];
      for (let t = 1; t < triExtruders.length; t++) {
        if (triExtruders[t] !== firstCode && triExtruders[t] > 0) {
          hasPerTriMultiColor = true;
          break;
        }
      }
      if (!hasPerTriMultiColor && firstCode > 0 && firstCode < 100) {
        partHex = filamentColors[firstCode - 1] || partHex;
      }
    }

    if (hasPerTriMultiColor) {
      // Non-indexed with per-vertex color buffer
      const pos = new Float32Array(triCount * 9);
      const col = new Float32Array(triCount * 9);
      const cTmp = new THREE.Color();
      const baseHex = partHex || '#A67446';
      for (let t = 0; t < triCount; t++) {
        const code = triExtruders[t];
        let hex = baseHex;
        if (code >= 101 && pid && pidColorTables.has(pid)) {
          hex = pidColorTables.get(pid)[code - 101] || baseHex;
        } else if (code >= 1 && filamentColors[code - 1]) {
          hex = filamentColors[code - 1];
        }
        detectedColors.add(hex);
        cTmp.set(hex);
        for (let k = 0; k < 3; k++) {
          const vi = triangles[t * 3 + k] * 3;
          const dst = t * 9 + k * 3;
          pos[dst] = transformedVerts[vi];
          pos[dst + 1] = transformedVerts[vi + 1];
          pos[dst + 2] = transformedVerts[vi + 2];
          col[dst] = cTmp.r;
          col[dst + 1] = cTmp.g;
          col[dst + 2] = cTmp.b;
        }
      }
      geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.computeVertexNormals();
    } else {
      geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(transformedVerts, 3));
      geo.setIndex(new THREE.BufferAttribute(triangles, 1));
      geo.computeVertexNormals();
      if (partHex) detectedColors.add(partHex);
    }

    // If matrix had negative determinant (mirrored), flip winding or use DoubleSide
    const det = inst.matrix.determinant();
    const resolvedHex = partHex || '#A67446';
    const mat = new THREE.MeshStandardMaterial({
      color: hasPerTriMultiColor ? 0xffffff : new THREE.Color(resolvedHex),
      vertexColors: hasPerTriMultiColor,
      roughness: 0.82,
      metalness: 0.05,
      side: det < 0 ? THREE.DoubleSide : THREE.FrontSide,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = meta?.name || `Slice_${pIdx + 1}`;
    mesh.userData.embeddedHex = resolvedHex;
    mesh.userData.hasVertexColors = hasPerTriMultiColor;
    mesh.userData.filamentType = filamentTypes[partExt - 1] || 'PLA';
    group.add(mesh);
  }

  if (group.children.length === 0) {
    throw new Error('3MF 模型內未找到有效三角網格');
  }

  return {
    group,
    totalTriangles,
    partCount: group.children.length,
    embeddedColors: [...detectedColors],
    filamentColors: filamentColors.filter(Boolean),
    filamentTypes,
    usedBambuAssemble: useBambuAssemble,
  };
}

/**
 * Normalize orientation (Z-up slicer -> Y-up tabletop), unit scale anomalies (m / cm / micron -> mm),
 * center X/Z at 0, and rest bottom cleanly on `groundY` (default 14 mm above y=0 desk when on tray, or 0).
 */
export function normalizeAndGroundModelGroup(group, {
  upAxis = 'z',
  groundY = 14,
  preserveEmbeddedColors = true,
  fallbackTintHex = '#8B5A2B',
} = {}) {
  // 1. Rotate Z-up slicer coordinates so +Z becomes +Y tabletop height
  if (upAxis === 'z') {
    group.traverse((child) => {
      if (child.isMesh && child.geometry) {
        child.geometry.rotateX(-Math.PI / 2);
      }
    });
  }

  // 2. Measure raw bounding box
  const rawBox = new THREE.Box3().setFromObject(group);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);
  const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z, 1e-6);

  // 3. Detect unit scale anomalies (target: realistic tabletop mm range 40..450 mm)
  let unitMultiplier = 1;
  let detectedUnitNote = 'mm';
  if (maxDim < 3.5) {
    unitMultiplier = 1000; // meters -> mm
    detectedUnitNote = 'm → mm (×1000)';
  } else if (maxDim < 22) {
    unitMultiplier = 10; // cm -> mm
    detectedUnitNote = 'cm → mm (×10)';
  } else if (maxDim > 2500) {
    unitMultiplier = 0.1; // 0.1mm / oversized -> mm
    detectedUnitNote = 'oversize → mm';
  }

  if (unitMultiplier !== 1) {
    group.traverse((child) => {
      if (child.isMesh && child.geometry) {
        child.geometry.scale(unitMultiplier, unitMultiplier, unitMultiplier);
      }
    });
  }

  // 4. Center X and Z to 0, align min Y to `groundY`
  const box = new THREE.Box3().setFromObject(group);
  const center = new THREE.Vector3();
  box.getCenter(center);
  const dx = -center.x;
  const dy = groundY - box.min.y;
  const dz = -center.z;

  const meshes = [];
  group.traverse((child) => {
    if (child.isMesh && child.geometry) {
      child.geometry.translate(dx, dy, dz);
      child.geometry.computeBoundingBox();
      child.geometry.computeBoundingSphere();

      // Store each part's centroid height for smooth multi-part Exploded View!
      const pCenter = new THREE.Vector3();
      child.geometry.boundingBox.getCenter(pCenter);
      child.userData.partCenterY = pCenter.y;
      child.userData.baseY = child.position.y;

      // Apply fallback tint if embedded colors are pure slicer-white (#FEFEFE / #FFFFFF) and preset asks for natural bone/wood tint
      if (!preserveEmbeddedColors && !child.userData.hasVertexColors && child.material) {
        child.material.color.set(fallbackTintHex);
      }
      meshes.push(child);
    }
  });

  // Sort part indices from bottom to top for Exploded View
  meshes.sort((a, b) => a.userData.partCenterY - b.userData.partCenterY);
  meshes.forEach((m, idx) => {
    m.userData.explodeOrder = idx;
    m.userData.explodeTotal = meshes.length;
  });

  const finalBox = new THREE.Box3().setFromObject(group);
  const finalSize = new THREE.Vector3();
  finalBox.getSize(finalSize);

  return {
    sizeMm: {
      x: Number(finalSize.x.toFixed(1)),
      y: Number(finalSize.y.toFixed(1)),
      z: Number(finalSize.z.toFixed(1)),
    },
    box: finalBox,
    detectedUnitNote,
  };
}

/**
 * Load a preset or dropped file into a ready-to-render `THREE.Group` + metadata.
 */
export async function loadShowcaseModel(source, opts = {}) {
  const {
    onProgress = null,
    upAxis = 'z',
    groundY = 14,
    preserveEmbeddedColors = true,
    defaultTintHex = '#A67446',
  } = opts;

  let arrayBuffer;
  let fileName = '';
  let byteLength = 0;

  if (source instanceof File) {
    fileName = source.name;
    byteLength = source.size;
    onProgress?.(0.25, 'reading');
    arrayBuffer = await source.arrayBuffer();
  } else if (typeof source === 'string') {
    fileName = source.split('/').pop() || 'model.3mf';
    const url = resolvePublicUrl(source);
    arrayBuffer = await fetchArrayBufferWithProgress(url, opts.expectedMB || 0, onProgress);
    byteLength = arrayBuffer.byteLength;
  } else {
    throw new Error('Invalid model source');
  }

  const ext = fileName.split('.').pop().toLowerCase();
  let group = new THREE.Group();
  let totalTriangles = 0;
  let embeddedColors = [];
  let filamentTypes = [];
  let effectiveUpAxis = upAxis;

  if (ext === '3mf') {
    const parsed = await parseShowcase3MF(arrayBuffer, onProgress);
    group = parsed.group;
    totalTriangles = parsed.totalTriangles;
    embeddedColors = parsed.embeddedColors;
    filamentTypes = parsed.filamentTypes;
  } else if (ext === 'stl') {
    onProgress?.(0.82, 'parse');
    await yieldFrame();
    const geo = stlLoader.parse(arrayBuffer);
    if (!geo.attributes.normal) geo.computeVertexNormals();
    totalTriangles = geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3;
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(defaultTintHex),
      roughness: 0.82,
      metalness: 0.05,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.embeddedHex = defaultTintHex;
    group.add(mesh);
  } else if (ext === 'obj') {
    onProgress?.(0.82, 'parse');
    await yieldFrame();
    const text = new TextDecoder().decode(new Uint8Array(arrayBuffer));
    const parsedObj = objLoader.parse(text);
    parsedObj.traverse((c) => {
      if (c.isMesh && c.geometry) {
        if (!c.geometry.attributes.normal) c.geometry.computeVertexNormals();
        totalTriangles += c.geometry.index ? c.geometry.index.count / 3 : c.geometry.attributes.position.count / 3;
        c.material = new THREE.MeshStandardMaterial({
          color: new THREE.Color(defaultTintHex),
          roughness: 0.82,
          metalness: 0.05,
        });
        c.castShadow = true;
        c.receiveShadow = true;
        c.userData.embeddedHex = defaultTintHex;
      }
    });
    group = parsedObj;
  } else if (ext === 'glb' || ext === 'gltf') {
    effectiveUpAxis = 'y'; // glTF standard is Y-up
    onProgress?.(0.82, 'parse');
    const gltf = await new Promise((resolve, reject) => {
      gltfLoader.parse(arrayBuffer, '', resolve, reject);
    });
    group = gltf.scene || new THREE.Group();
    group.traverse((c) => {
      if (c.isMesh && c.geometry) {
        totalTriangles += c.geometry.index ? c.geometry.index.count / 3 : c.geometry.attributes.position.count / 3;
        c.castShadow = true;
        c.receiveShadow = true;
        if (c.material?.color) {
          const hex = `#${c.material.color.getHexString()}`;
          embeddedColors.push(hex);
          c.userData.embeddedHex = hex;
        }
      }
    });
  } else {
    throw new Error(`不支援的檔案格式: .${ext}`);
  }

  onProgress?.(0.97, 'normalize');
  const norm = normalizeAndGroundModelGroup(group, {
    upAxis: effectiveUpAxis,
    groundY,
    preserveEmbeddedColors,
    fallbackTintHex: defaultTintHex,
  });

  onProgress?.(1.0, 'done');
  return {
    group,
    fileName,
    format: ext.toUpperCase(),
    fileSizeMB: Number((byteLength / 1048576).toFixed(2)),
    triangles: Math.round(totalTriangles),
    partCount: group.children.length,
    sizeMm: norm.sizeMm,
    box: norm.box,
    embeddedColors,
    filamentTypes,
    detectedUnitNote: norm.detectedUnitNote,
  };
}

/**
 * Thoroughly release GPU geometries, textures, and materials of a model group.
 */
export function disposeObject3D(root) {
  if (!root) return;
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const m of mats) {
      for (const key of ['map', 'normalMap', 'bumpMap', 'roughnessMap', 'emissiveMap']) {
        if (m[key] && !m[key].userData?.sharedCached) m[key].dispose();
      }
      m.dispose();
    }
  });
}

/**
 * Serialize any Showcase substrate `THREE.Group` (procedural or loaded) into a
 * Z-up binary STL `File` object so BumpMesh Studio can immediately texture & export it!
 */
export function exportGroupToBinarySTLFile(group, baseName = 'BioMesh-Substrate') {
  const meshes = [];
  let triCount = 0;
  group.updateMatrixWorld(true);
  group.traverse((c) => {
    if (!c.isMesh || !c.geometry) return;
    let excluded = false;
    for (let p = c; p; p = p.parent) {
      if (p.userData?.excludeFromStudioExport) {
        excluded = true;
        break;
      }
    }
    if (!excluded) {
      const g = c.geometry;
      const count = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
      triCount += count;
      meshes.push({ mesh: c, count });
    }
  });

  const buf = new ArrayBuffer(84 + triCount * 50);
  const view = new DataView(buf);
  view.setUint32(80, triCount, true);

  let offset = 84;
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  // Rotate Y-up tabletop back to Z-up slicer space (+90° around X)
  const toZUp = new THREE.Matrix4().makeRotationX(Math.PI / 2);

  for (const { mesh, count } of meshes) {
    const g = mesh.geometry;
    const pos = g.attributes.position;
    const idx = g.index;
    const mat = toZUp.clone().multiply(mesh.matrixWorld);

    for (let t = 0; t < count; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;

      vA.fromBufferAttribute(pos, i0).applyMatrix4(mat);
      vB.fromBufferAttribute(pos, i1).applyMatrix4(mat);
      vC.fromBufferAttribute(pos, i2).applyMatrix4(mat);

      e1.subVectors(vB, vA);
      e2.subVectors(vC, vA);
      nrm.crossVectors(e1, e2).normalize();

      view.setFloat32(offset, nrm.x, true);
      view.setFloat32(offset + 4, nrm.y, true);
      view.setFloat32(offset + 8, nrm.z, true);

      view.setFloat32(offset + 12, vA.x, true);
      view.setFloat32(offset + 16, vA.y, true);
      view.setFloat32(offset + 20, vA.z, true);

      view.setFloat32(offset + 24, vB.x, true);
      view.setFloat32(offset + 28, vB.y, true);
      view.setFloat32(offset + 32, vB.z, true);

      view.setFloat32(offset + 36, vC.x, true);
      view.setFloat32(offset + 40, vC.y, true);
      view.setFloat32(offset + 44, vC.z, true);

      view.setUint16(offset + 48, 0, true);
      offset += 50;
    }
  }

  return new File([buf], `${baseName}.stl`, { type: 'application/octet-stream' });
}
