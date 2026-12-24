/*
 * Copyright (c) 2026 Bio Mesh × BumpMesh Rebuild Contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  MODELS_MANIFEST,
  BIOMIMETIC_TEXTURES,
  PLANTS_MANIFEST,
  SCENES_MANIFEST,
  computeEcologicalRecommendation,
} from '../js/data/assetsManifest.js';
import { IMAGE_PRESETS } from '../js/presetTextures.js';
import { generateQrMatrix } from '../js/showcase/qrGenerator.js';
import {
  normalizeAndGroundModelGroup,
  exportGroupToBinarySTLFile,
} from '../js/showcase/showcaseModelLoader.js';
import enStrings from '../js/i18n/en.js';
import zhTwStrings from '../js/i18n/zh-TW.js';

test('assetsManifest presets link to real BumpMesh Studio textures and mark estimates honestly', () => {
  const studioNames = new Set(IMAGE_PRESETS.map((p) => p.name));
  for (const tex of BIOMIMETIC_TEXTURES) {
    assert.ok(
      studioNames.has(tex.studioPresetName) || studioNames.has(tex.fallbackPresetName),
      `Biomimetic texture "${tex.id}" must map to an existing Studio preset`
    );
  }

  for (const plant of PLANTS_MANIFEST) {
    const rec = computeEcologicalRecommendation({
      plantId: plant.id,
      lightId: 'bright',
      waterId: 'weekly',
    });
    assert.equal(rec.metrics.isConceptEstimate, true);
    assert.ok(rec.metrics.aeration >= 60 && rec.metrics.aeration <= 100);
    assert.ok(rec.metrics.moisture >= 60 && rec.metrics.moisture <= 100);
    assert.ok(rec.metrics.grip >= 60 && rec.metrics.grip <= 100);
    assert.ok(rec.metrics.estDaysMax > rec.metrics.estDaysMin);
  }

  assert.ok(MODELS_MANIFEST.some((m) => m.id === 'cholla-scan' && m.format === '3mf'));
  assert.equal(SCENES_MANIFEST.length, 4);
});

test('offline ISO QR generator builds valid finder patterns and handles full deep-link URLs', () => {
  const shareUrl =
    'https://benson-lee-cpu.github.io/bumpmesh-rebuild/?plant=platycerium&light=bright&water=weekly&scene=oak&model=cholla-scan&tex=camphor&time=17.5';
  const qr = generateQrMatrix(shareUrl);
  assert.equal(qr.size, qr.version * 4 + 17);
  assert.equal(qr.modules.length, qr.size);
  assert.equal(qr.modules[0].length, qr.size);

  // Top-left, top-right, bottom-left 7x7 finder corners & centers must be dark (true)
  assert.equal(qr.modules[0][0], true);
  assert.equal(qr.modules[3][3], true);
  assert.equal(qr.modules[0][qr.size - 1], true);
  assert.equal(qr.modules[3][qr.size - 4], true);
  assert.equal(qr.modules[qr.size - 1][0], true);
  assert.equal(qr.modules[qr.size - 4][3], true);
  // Dark module at (size - 8, 8)
  assert.equal(qr.modules[qr.size - 8][8], true);
});

test('normalizeAndGroundModelGroup converts Z-up and meter anomalies to grounded mm and exports binary STL', async () => {
  // Build a 2-part Z-up model specified in meters (0.10 m x 0.10 m x 0.30 m -> should auto-scale x1000 to 100x300x100 mm!)
  const group = new THREE.Group();
  const bottomGeo = new THREE.BoxGeometry(0.1, 0.1, 0.15);
  bottomGeo.translate(0.4, -0.2, 0.075);
  const topGeo = new THREE.BoxGeometry(0.08, 0.08, 0.15);
  topGeo.translate(0.4, -0.2, 0.225);

  const m1 = new THREE.Mesh(bottomGeo, new THREE.MeshStandardMaterial());
  const m2 = new THREE.Mesh(topGeo, new THREE.MeshStandardMaterial());
  group.add(m2, m1);

  const norm = normalizeAndGroundModelGroup(group, { upAxis: 'z', groundY: 14 });
  assert.equal(norm.detectedUnitNote, 'm → mm (×1000)');
  assert.ok(Math.abs(norm.sizeMm.y - 300) < 0.5);
  assert.ok(Math.abs(norm.box.min.y - 14) < 0.05);

  // Explode order should sort bottom part (0) before top part (1)
  assert.equal(m1.userData.explodeOrder, 0);
  assert.equal(m2.userData.explodeOrder, 1);

  // Binary STL export for Studio handoff must have 84 + 24 * 50 = 1284 bytes
  const stlFile = exportGroupToBinarySTLFile(group, 'test-handoff');
  assert.equal(stlFile.name, 'test-handoff.stl');
  assert.equal(stlFile.size, 84 + 24 * 50);
});

test('Traditional Chinese (zh-TW) i18n bundle covers every English Studio key', () => {
  const missing = Object.keys(enStrings).filter((k) => !(k in zhTwStrings));
  assert.deepEqual(missing, [], `Missing keys in zh-TW.js: ${missing.join(', ')}`);
});
