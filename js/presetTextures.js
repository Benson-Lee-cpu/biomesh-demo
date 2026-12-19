/*
 * Copyright (c) 2026 CNCKitchen (Stefan Hermann) and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import * as THREE from 'three';

const SIZE  = 1024; // preserve native 1024px preset detail (Smart Resolution & smoothing normalise to REF_TEXTURE_SIZE = 512)
// Custom uploads keep up to 2048 px (#89): squeezing an 8K heightmap into
// 512 px left it blocky. 2048² stays inside every GPU and canvas limit and
// costs ~16 MB per RGBA copy. Texture smoothing and Smart Resolution
// normalise to 512 px (see REF_TEXTURE_SIZE in textureAnalysis.js), so their
// behaviour doesn't shift with the map's pixel count.
const CUSTOM_SIZE = 2048;

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeCanvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width  = w;
  c.height = h;
  return c;
}

/** Return { w, h } capped at maxSize on the longest side, preserving aspect ratio. */
function fitDimensions(imgW, imgH, maxSize = SIZE) {
  const scale = Math.min(maxSize / imgW, maxSize / imgH, 1);
  return { w: Math.round(imgW * scale), h: Math.round(imgH * scale) };
}

// ── Canvas readback self-test ─────────────────────────────────────────────────
// Export and bake displace the mesh from getImageData() pixels, while the
// preview samples the same canvas on the GPU. Browsers with canvas
// fingerprinting protection (Firefox resistFingerprinting, LibreWolf, Tor /
// Mullvad Browser) hand getImageData() a random placeholder pattern instead of
// the real pixels: the preview looks right and the export is noise (#161).
// Write a known pattern, read it back, compare. The first answer stands until
// the page is reloaded: textures loaded while readback was blocked keep their
// placeholder pixels (here, in the smoothing/invert copies and in the texture
// analysis), so granting canvas access afterwards must not unlock the export.
let _readbackOk = null;

export function canvasReadbackWorks() {
  if (_readbackOk !== null) return _readbackOk;
  try {
    const N = 16;
    const ctx = makeCanvas(N).getContext('2d', { willReadFrequently: true });
    const src = ctx.createImageData(N, N);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const o = (y * N + x) * 4;
        src.data[o]     = x * 17;
        src.data[o + 1] = y * 17;
        src.data[o + 2] = (x ^ y) * 17;
        src.data[o + 3] = 255;   // opaque: no premultiplication rounding
      }
    }
    ctx.putImageData(src, 0, 0);
    const got = ctx.getImageData(0, 0, N, N).data;
    let diff = 0;
    for (let i = 0; i < got.length; i++) diff += Math.abs(got[i] - src.data[i]);
    // Mean error per channel. Exact in a normal browser; a small tolerance
    // lets through protections that only flip low bits (harmless for a
    // heightmap), while a placeholder pattern is off by ~85 on average.
    _readbackOk = diff / got.length <= 4;
  } catch {
    _readbackOk = false;
  }
  return _readbackOk;
}

// ── Image-based presets ───────────────────────────────────────────────────────
// category: gallery filter group (see PRESET_CATEGORIES).
// credit:   'hero' = derived from Hero Patterns (CC BY 4.0, attribution required),
//           'cc0'  = public-domain map from ambientCG / Poly Haven (`source` = asset page),
//           'ff'   = made with Filter Forge.

const IMAGE_PRESETS = [
  { name: 'Anti-Skid Tiles',      url: 'textures/ph-anti_skid_tiles.png',         thumb: 'textures/thumbs/ph-anti_skid_tiles.webp',         defaultScale: 0.5,  category: 'grip',      credit: 'cc0', source: 'https://polyhaven.com/a/anti_skid_tiles' },
  { name: 'Anti-Slip Concrete',   url: 'textures/ph-anti_slip_concrete.png',      thumb: 'textures/thumbs/ph-anti_slip_concrete.webp',      defaultScale: 0.5,  category: 'mold',      credit: 'cc0', source: 'https://polyhaven.com/a/anti_slip_concrete' },
  { name: 'Arch Paving',          url: 'textures/ph-floor_pattern_02.png',        thumb: 'textures/thumbs/ph-floor_pattern_02.webp',        defaultScale: 0.6,  category: 'patterns',  credit: 'cc0', source: 'https://polyhaven.com/a/floor_pattern_02' },
  { name: 'Armor',                url: 'textures/armor.png',                      thumb: 'textures/thumbs/armor.webp',                      defaultScale: 0.5,  category: 'natural' },
  { name: 'Art Deco',             url: 'textures/artDeco.png',                    thumb: 'textures/thumbs/artDeco.webp',                    defaultScale: 0.5,  category: 'patterns' },
  { name: 'Autumn',               url: 'textures/hero-autumn.png',                thumb: 'textures/thumbs/hero-autumn.webp',                defaultScale: 0.75, category: 'patterns', credit: 'hero' },
  { name: 'Aztec',                url: 'textures/hero-aztec.png',                 thumb: 'textures/thumbs/hero-aztec.webp',                 defaultScale: 0.5,  category: 'patterns', credit: 'hero' },
  { name: 'Bamboo',               url: 'textures/hero-bamboo.png',                thumb: 'textures/thumbs/hero-bamboo.webp',                defaultScale: 0.25, category: 'patterns', credit: 'hero' },
  { name: 'Bamboo Culms',         url: 'textures/bambooCulms.png',                thumb: 'textures/thumbs/bambooCulms.webp',                defaultScale: 0.5,  category: 'natural' },
  { name: 'Bamboo Wall',          url: 'textures/ph-bamboo_wall.png',             thumb: 'textures/thumbs/ph-bamboo_wall.webp',             defaultScale: 0.55, category: 'natural',   credit: 'cc0', source: 'https://polyhaven.com/a/bamboo_wall' },
  { name: 'Bank Note',            url: 'textures/hero-bank-note.png',             thumb: 'textures/thumbs/hero-bank-note.webp',             defaultScale: 0.8,  category: 'patterns', credit: 'hero' },
  { name: 'Bark',                 url: 'textures/bark.png',                       thumb: 'textures/thumbs/bark.webp',                       defaultScale: 0.5,  category: 'natural', credit: 'cc0', source: 'https://ambientcg.com/view?id=Bark001' },
  { name: 'Basket',               url: 'textures/basket.png',                     thumb: 'textures/thumbs/basket.webp',                     defaultScale: 0.5,  category: 'fabric', credit: 'ff' },
  { name: 'Basket 2',             url: 'textures/basket_02.png',                  thumb: 'textures/thumbs/basket_02.webp',                  defaultScale: 0.5,  category: 'fabric' },
  { name: 'Book Cloth',           url: 'textures/ph-book_pattern.png',            thumb: 'textures/thumbs/ph-book_pattern.webp',            defaultScale: 0.4,  category: 'fabric',    credit: 'cc0', source: 'https://polyhaven.com/a/book_pattern' },
  { name: 'Box Profile Sheet',    url: 'textures/ph-box_profile_metal_sheet.png', thumb: 'textures/thumbs/ph-box_profile_metal_sheet.webp', defaultScale: 0.6,  category: 'geometric', credit: 'cc0', source: 'https://polyhaven.com/a/box_profile_metal_sheet' },
  { name: 'Brick',                url: 'textures/brick.png',                      thumb: 'textures/thumbs/brick.webp',                      defaultScale: 0.5,  category: 'geometric', credit: 'ff' },
  { name: 'Brick 2',              url: 'textures/brick_02.png',                   thumb: 'textures/thumbs/brick_02.webp',                   defaultScale: 0.5,  category: 'geometric' },
  { name: 'Brushed',              url: 'textures/brushed.png',                    thumb: 'textures/thumbs/brushed.webp',                    defaultScale: 1.0,  category: 'mold' },
  { name: 'Brushed Concrete',     url: 'textures/ph-brushed_concrete.png',        thumb: 'textures/thumbs/ph-brushed_concrete.webp',        defaultScale: 0.7,  category: 'mold',      credit: 'cc0', source: 'https://polyhaven.com/a/brushed_concrete' },
  { name: 'Bubble',               url: 'textures/bubble.png',                     thumb: 'textures/thumbs/bubble.webp',                     defaultScale: 0.5,  category: 'organic', credit: 'ff' },
  { name: 'Bubbles',              url: 'textures/hero-bubbles.png',               thumb: 'textures/thumbs/hero-bubbles.webp',               defaultScale: 0.8,  category: 'patterns', credit: 'hero' },
  { name: 'Burlap Hessian',       url: 'textures/ph-hessian_380.png',             thumb: 'textures/thumbs/ph-hessian_380.webp',             defaultScale: 0.4,  category: 'fabric',    credit: 'cc0', source: 'https://polyhaven.com/a/hessian_380' },
  { name: 'Cage',                 url: 'textures/hero-cage.png',                  thumb: 'textures/thumbs/hero-cage.webp',                  defaultScale: 0.25, category: 'geometric', credit: 'hero' },
  { name: 'Carbon Fiber',         url: 'textures/carbonFiber.jpg',                thumb: 'textures/thumbs/carbonFiber.webp',                defaultScale: 0.5,  category: 'fabric' },
  { name: 'Carbon Twill',         url: 'textures/carbonTwill.png',                thumb: 'textures/thumbs/carbonTwill.webp',                defaultScale: 0.75, category: 'fabric' },
  { name: 'Castle Slate Wall',    url: 'textures/ph-castle_wall_slates.png',      thumb: 'textures/thumbs/ph-castle_wall_slates.webp',      defaultScale: 0.65, category: 'natural',   credit: 'cc0', source: 'https://polyhaven.com/a/castle_wall_slates' },
  { name: 'Chainmail',            url: 'textures/chainmail.png',                  thumb: 'textures/thumbs/chainmail.webp',                  defaultScale: 0.4,  category: 'fabric' },
  { name: 'Checkered Tiles',      url: 'textures/ph-checkered_pavement_tiles.png',thumb: 'textures/thumbs/ph-checkered_pavement_tiles.webp',defaultScale: 0.5,  category: 'geometric', credit: 'cc0', source: 'https://polyhaven.com/a/checkered_pavement_tiles' },
  { name: 'Chevron',              url: 'textures/chevron.png',                    thumb: 'textures/thumbs/chevron.webp',                    defaultScale: 0.5,  category: 'geometric' },
  { name: 'Circles',              url: 'textures/circles.png',                    thumb: 'textures/thumbs/circles.webp',                    defaultScale: 0.35, category: 'geometric' },
  { name: 'Classic Flutes',       url: 'textures/flutes.png',                     thumb: 'textures/thumbs/flutes.webp',                     defaultScale: 0.35, category: 'geometric' },
  { name: 'Cliff Rock',           url: 'textures/ph-cliff_side.png',              thumb: 'textures/thumbs/ph-cliff_side.webp',              defaultScale: 0.7,  category: 'natural',   credit: 'cc0', source: 'https://polyhaven.com/a/cliff_side' },
  { name: 'Cobblestone',          url: 'textures/cobblestone.png',                thumb: 'textures/thumbs/cobblestone.webp',                defaultScale: 0.5,  category: 'natural' },
  { name: 'Concrete',             url: 'textures/concrete.png',                   thumb: 'textures/thumbs/concrete.webp',                   defaultScale: 0.75, category: 'mold' },
  { name: 'Connections',          url: 'textures/hero-connections.png',           thumb: 'textures/thumbs/hero-connections.webp',           defaultScale: 0.3,  category: 'patterns', credit: 'hero' },
  { name: 'Container Ribbing',    url: 'textures/ph-container_side.png',          thumb: 'textures/thumbs/ph-container_side.webp',          defaultScale: 0.7,  category: 'geometric', credit: 'cc0', source: 'https://polyhaven.com/a/container_side' },
  { name: 'Coral Stone',          url: 'textures/ph-coral_fort_wall_01.png',      thumb: 'textures/thumbs/ph-coral_fort_wall_01.webp',      defaultScale: 0.6,  category: 'organic',   credit: 'cc0', source: 'https://polyhaven.com/a/coral_fort_wall_01' },
  { name: 'Corrugated Metal',     url: 'textures/ph-corrugated_iron.png',         thumb: 'textures/thumbs/ph-corrugated_iron.webp',         defaultScale: 0.5,  category: 'geometric', credit: 'cc0', source: 'https://polyhaven.com/a/corrugated_iron' },
  { name: 'Cracked Earth',        url: 'textures/ph-cracked_red_ground.png',      thumb: 'textures/thumbs/ph-cracked_red_ground.webp',      defaultScale: 0.65, category: 'organic',   credit: 'cc0', source: 'https://polyhaven.com/a/cracked_red_ground' },
  { name: 'Crystal',              url: 'textures/crystal.png',                    thumb: 'textures/thumbs/crystal.webp',                    defaultScale: 0.5,  category: 'organic', credit: 'ff' },
  { name: 'Cubes',                url: 'textures/cubes.png',                      thumb: 'textures/thumbs/cubes.webp',                      defaultScale: 0.5,  category: 'geometric' },
  { name: 'Current',              url: 'textures/hero-current.png',               thumb: 'textures/thumbs/hero-current.webp',               defaultScale: 0.6,  category: 'patterns', credit: 'hero' },
  { name: 'Curtain',              url: 'textures/hero-curtain.png',               thumb: 'textures/thumbs/hero-curtain.webp',               defaultScale: 0.4,  category: 'patterns', credit: 'hero' },
  { name: 'Death Star',           url: 'textures/hero-death-star.png',            thumb: 'textures/thumbs/hero-death-star.webp',            defaultScale: 1.0,  category: 'patterns', credit: 'hero' },
  { name: 'Denim Weave',          url: 'textures/ph-denim_fabric_05.png',         thumb: 'textures/thumbs/ph-denim_fabric_05.webp',         defaultScale: 0.35, category: 'fabric',    credit: 'cc0', source: 'https://polyhaven.com/a/denim_fabric_05' },
  { name: 'Diagonal Parquet',     url: 'textures/ph-diagonal_parquet.png',        thumb: 'textures/thumbs/ph-diagonal_parquet.webp',        defaultScale: 0.6,  category: 'geometric', credit: 'cc0', source: 'https://polyhaven.com/a/diagonal_parquet' },
  { name: 'Dots',                 url: 'textures/dots.png',                       thumb: 'textures/thumbs/dots.webp',                       defaultScale: 0.1,  category: 'geometric' },
  { name: 'Dry Cracked Mud',      url: 'textures/ph-brown_mud_dry.png',           thumb: 'textures/thumbs/ph-brown_mud_dry.webp',           defaultScale: 0.6,  category: 'organic',   credit: 'cc0', source: 'https://polyhaven.com/a/brown_mud_dry' },
  { name: 'Endless Clouds',       url: 'textures/hero-endless-clouds.png',        thumb: 'textures/thumbs/hero-endless-clouds.webp',        defaultScale: 0.45, category: 'patterns', credit: 'hero' },
  { name: 'Eyes',                 url: 'textures/hero-eyes.png',                  thumb: 'textures/thumbs/hero-eyes.webp',                  defaultScale: 0.3,  category: 'patterns', credit: 'hero' },
  { name: 'Falling Triangles',    url: 'textures/hero-falling-triangles.png',     thumb: 'textures/thumbs/hero-falling-triangles.webp',     defaultScale: 0.55, category: 'geometric', credit: 'hero' },
  { name: 'Fan Cobblestone',      url: 'textures/ph-floor_pattern_01.png',        thumb: 'textures/thumbs/ph-floor_pattern_01.webp',        defaultScale: 0.6,  category: 'patterns',  credit: 'cc0', source: 'https://polyhaven.com/a/floor_pattern_01' },
  { name: 'Fine Leather',         url: 'textures/fineLeather.png',                thumb: 'textures/thumbs/fineLeather.webp',                defaultScale: 0.6,  category: 'mold' },
  { name: 'Fine Ribs',            url: 'textures/fineRibs.png',                   thumb: 'textures/thumbs/fineRibs.webp',                   defaultScale: 0.35, category: 'geometric' },
  { name: 'Fine Stipple',         url: 'textures/fineStipple.png',                thumb: 'textures/thumbs/fineStipple.webp',                defaultScale: 0.6,  category: 'mold' },
  { name: 'Fish Scales',          url: 'textures/fishScales.png',                 thumb: 'textures/thumbs/fishScales.webp',                 defaultScale: 0.4,  category: 'natural' },
  { name: 'Flagstone',            url: 'textures/flagstone.png',                  thumb: 'textures/thumbs/flagstone.webp',                  defaultScale: 0.75, category: 'natural' },
  { name: 'Flipped Diamonds',     url: 'textures/hero-flipped-diamonds.png',      thumb: 'textures/thumbs/hero-flipped-diamonds.webp',      defaultScale: 0.5,  category: 'geometric', credit: 'hero' },
  { name: 'Floating Cogs',        url: 'textures/hero-floating-cogs.png',         thumb: 'textures/thumbs/hero-floating-cogs.webp',         defaultScale: 1.0,  category: 'patterns', credit: 'hero' },
  { name: 'Floral Jacquard',      url: 'textures/ph-floral_jacquard.png',         thumb: 'textures/thumbs/ph-floral_jacquard.webp',         defaultScale: 0.6,  category: 'patterns',  credit: 'cc0', source: 'https://polyhaven.com/a/floral_jacquard' },
  { name: 'Formal Invitation',    url: 'textures/hero-formal-invitation.png',     thumb: 'textures/thumbs/hero-formal-invitation.webp',     defaultScale: 0.85, category: 'patterns', credit: 'hero' },
  { name: 'Four Point Stars',     url: 'textures/hero-four-point-stars.png',      thumb: 'textures/thumbs/hero-four-point-stars.webp',      defaultScale: 0.2,  category: 'geometric', credit: 'hero' },
  { name: 'Geometric Relief',     url: 'textures/ph-faux_fur_geometric.png',      thumb: 'textures/thumbs/ph-faux_fur_geometric.webp',      defaultScale: 0.5,  category: 'patterns',  credit: 'cc0', source: 'https://polyhaven.com/a/faux_fur_geometric' },
  { name: 'Grid',                 url: 'textures/grid.png',                       thumb: 'textures/thumbs/grid.webp',                       defaultScale: 1.0,  category: 'geometric' },
  { name: 'Grip Surface',         url: 'textures/gripSurface.png',                thumb: 'textures/thumbs/gripSurface.webp',                defaultScale: 0.5,  category: 'grip' },
  { name: 'Groovy',               url: 'textures/hero-groovy.png',                thumb: 'textures/thumbs/hero-groovy.webp',                defaultScale: 0.6,  category: 'patterns', credit: 'hero' },
  { name: 'Haircell',             url: 'textures/haircell.png',                   thumb: 'textures/thumbs/haircell.webp',                   defaultScale: 0.6,  category: 'mold' },
  { name: 'Hammered',             url: 'textures/hammered.png',                   thumb: 'textures/thumbs/hammered.webp',                   defaultScale: 0.75, category: 'mold' },
  { name: 'Happy Intersection',   url: 'textures/hero-happy-intersection.png',    thumb: 'textures/thumbs/hero-happy-intersection.webp',    defaultScale: 0.7,  category: 'patterns', credit: 'hero' },
  { name: 'Herringbone Parquet',  url: 'textures/ph-herringbone_parquet.png',     thumb: 'textures/thumbs/ph-herringbone_parquet.webp',     defaultScale: 0.6,  category: 'geometric', credit: 'cc0', source: 'https://polyhaven.com/a/herringbone_parquet' },
  { name: 'Herringbone Wool',     url: 'textures/ph-poly_wool_herringbone.png',   thumb: 'textures/thumbs/ph-poly_wool_herringbone.webp',   defaultScale: 0.4,  category: 'fabric',    credit: 'cc0', source: 'https://polyhaven.com/a/poly_wool_herringbone' },
  { name: 'Hexagon',              url: 'textures/hexagon.png',                    thumb: 'textures/thumbs/hexagon.webp',                    defaultScale: 0.5,  category: 'geometric' },
  { name: 'Hexagon Outline',      url: 'textures/hero-hexagons.png',              thumb: 'textures/thumbs/hero-hexagons.webp',              defaultScale: 0.45, category: 'geometric', credit: 'hero' },
  { name: 'Hexagons',             url: 'textures/hexagons.png',                   thumb: 'textures/thumbs/hexagons.webp',                   defaultScale: 1.0,  category: 'geometric' },
  { name: 'Intersecting Circles', url: 'textures/hero-intersecting-circles.png',  thumb: 'textures/thumbs/hero-intersecting-circles.webp',  defaultScale: 0.25, category: 'geometric', credit: 'hero' },
  { name: 'Isogrid',              url: 'textures/isogrid.png',                    thumb: 'textures/thumbs/isogrid.webp',                    defaultScale: 0.5,  category: 'grip' },
  { name: 'Japanese Stone Wall',  url: 'textures/ph-japanese_stone_wall.png',     thumb: 'textures/thumbs/ph-japanese_stone_wall.webp',     defaultScale: 0.65, category: 'natural',   credit: 'cc0', source: 'https://polyhaven.com/a/japanese_stone_wall' },
  { name: 'Knitting',             url: 'textures/knitting.png',                   thumb: 'textures/thumbs/knitting.webp',                   defaultScale: 0.25, category: 'fabric' },
  { name: 'Knurling',             url: 'textures/knurling.png',                   thumb: 'textures/thumbs/knurling.webp',                   defaultScale: 0.15, category: 'grip' },
  { name: 'Labyrinth',            url: 'textures/labyrinth.png',                  thumb: 'textures/thumbs/labyrinth.webp',                  defaultScale: 0.75, category: 'organic' },
  { name: 'Leather 2',            url: 'textures/leather2.png',                   thumb: 'textures/thumbs/leather2.webp',                   defaultScale: 0.5,  category: 'natural', credit: 'ff' },
  { name: 'Leaves',               url: 'textures/leaves.png',                     thumb: 'textures/thumbs/leaves.webp',                     defaultScale: 0.5,  category: 'natural', credit: 'cc0', source: 'https://ambientcg.com/view?id=ScatteredLeaves007' },
  { name: 'Lips',                 url: 'textures/hero-lips.png',                  thumb: 'textures/thumbs/hero-lips.webp',                  defaultScale: 0.9,  category: 'patterns', credit: 'hero' },
  { name: 'Lisbon',               url: 'textures/hero-lisbon.png',                thumb: 'textures/thumbs/hero-lisbon.webp',                defaultScale: 0.6,  category: 'patterns', credit: 'hero' },
  { name: 'Loader Tire',          url: 'textures/tireLoader.png',                 thumb: 'textures/thumbs/tireLoader.webp',                 defaultScale: 0.4,  category: 'tires' },
  { name: 'Lunar Craters',        url: 'textures/ph-moon_01.png',                 thumb: 'textures/thumbs/ph-moon_01.webp',                 defaultScale: 0.75, category: 'organic',   credit: 'cc0', source: 'https://polyhaven.com/a/moon_01' },
  { name: 'Melt',                 url: 'textures/hero-melt.png',                  thumb: 'textures/thumbs/hero-melt.webp',                  defaultScale: 0.2,  category: 'patterns', credit: 'hero' },
  { name: 'Metal Grate',          url: 'textures/ph-metal_grate_rusty.png',       thumb: 'textures/thumbs/ph-metal_grate_rusty.webp',       defaultScale: 0.45, category: 'grip',      credit: 'cc0', source: 'https://polyhaven.com/a/metal_grate_rusty' },
  { name: 'Metal Grid',           url: 'textures/ph-rusty_metal_grid.png',        thumb: 'textures/thumbs/ph-rusty_metal_grid.webp',        defaultScale: 0.45, category: 'grip',      credit: 'cc0', source: 'https://polyhaven.com/a/rusty_metal_grid' },
  { name: 'Moon Surface',         url: 'textures/ph-moon_macro_01.png',           thumb: 'textures/thumbs/ph-moon_macro_01.webp',           defaultScale: 0.65, category: 'organic',   credit: 'cc0', source: 'https://polyhaven.com/a/moon_macro_01' },
  { name: 'Mud-Terrain Tire',     url: 'textures/tireMudTerrain.png',             thumb: 'textures/thumbs/tireMudTerrain.webp',             defaultScale: 0.4,  category: 'tires' },
  { name: 'Noise',                url: 'textures/noise.png',                      thumb: 'textures/thumbs/noise.webp',                      defaultScale: 0.3,  category: 'organic' },
  { name: 'Oak Planks',           url: 'textures/ph-oak_wood_planks.png',         thumb: 'textures/thumbs/ph-oak_wood_planks.webp',         defaultScale: 0.7,  category: 'natural',   credit: 'cc0', source: 'https://polyhaven.com/a/oak_wood_planks' },
  { name: 'Pebbled Leather',      url: 'textures/ph-fabric_leather_02.png',       thumb: 'textures/thumbs/ph-fabric_leather_02.webp',       defaultScale: 0.5,  category: 'natural',   credit: 'cc0', source: 'https://polyhaven.com/a/fabric_leather_02' },
  { name: 'Pine Bark',            url: 'textures/pineBark.png',                   thumb: 'textures/thumbs/pineBark.webp',                   defaultScale: 0.75, category: 'natural', credit: 'cc0', source: 'https://polyhaven.com/a/pine_bark' },
  { name: 'Plain Weave',          url: 'textures/plainWeave.png',                 thumb: 'textures/thumbs/plainWeave.webp',                 defaultScale: 0.5,  category: 'fabric' },
  { name: 'Platanus Bark',        url: 'textures/ph-bark_platanus.png',           thumb: 'textures/thumbs/ph-bark_platanus.webp',           defaultScale: 0.6,  category: 'natural',   credit: 'cc0', source: 'https://polyhaven.com/a/bark_platanus' },
  { name: 'Plus',                 url: 'textures/plus.png',                       thumb: 'textures/thumbs/plus.webp',                       defaultScale: 0.5,  category: 'geometric' },
  { name: 'Quatrefoil Jacquard',  url: 'textures/ph-quatrefoil_jacquard_fabric.png', thumb: 'textures/thumbs/ph-quatrefoil_jacquard_fabric.webp', defaultScale: 0.5, category: 'fabric', credit: 'cc0', source: 'https://polyhaven.com/a/quatrefoil_jacquard_fabric' },
  { name: 'Rain',                 url: 'textures/hero-rain.png',                  thumb: 'textures/thumbs/hero-rain.webp',                  defaultScale: 0.4,  category: 'geometric', credit: 'hero' },
  { name: 'Ribbed Corduroy',      url: 'textures/ph-ribbed_corduroy.png',         thumb: 'textures/thumbs/ph-ribbed_corduroy.webp',         defaultScale: 0.35, category: 'fabric',    credit: 'cc0', source: 'https://polyhaven.com/a/ribbed_corduroy' },
  { name: 'River Pebbles',        url: 'textures/ph-clean_pebbles.png',           thumb: 'textures/thumbs/ph-clean_pebbles.webp',           defaultScale: 0.55, category: 'natural',   credit: 'cc0', source: 'https://polyhaven.com/a/clean_pebbles' },
  { name: 'Roof Tiles',           url: 'textures/roofTiles.png',                  thumb: 'textures/thumbs/roofTiles.webp',                  defaultScale: 0.5,  category: 'natural', credit: 'cc0', source: 'https://ambientcg.com/view?id=RoofingTiles002' },
  { name: 'Roof Tiles 2',         url: 'textures/roofTiles_02.png',               thumb: 'textures/thumbs/roofTiles_02.webp',               defaultScale: 0.75, category: 'natural', credit: 'cc0', source: 'https://ambientcg.com/view?id=RoofingTiles004' },
  { name: 'Sand Matte',           url: 'textures/sandMatte.png',                  thumb: 'textures/thumbs/sandMatte.webp',                  defaultScale: 0.75, category: 'mold' },
  { name: 'Sand Ripples',         url: 'textures/ph-coast_sand_04.png',           thumb: 'textures/thumbs/ph-coast_sand_04.webp',           defaultScale: 0.6,  category: 'organic',   credit: 'cc0', source: 'https://polyhaven.com/a/coast_sand_04' },
  { name: 'Sazanami Ripples',     url: 'textures/sazanami.png',                   thumb: 'textures/thumbs/sazanami.webp',                   defaultScale: 0.5,  category: 'organic' },
  { name: 'Sazanami S-Wave',      url: 'textures/sazanamiSWave.png',              thumb: 'textures/thumbs/sazanamiSWave.webp',              defaultScale: 1.0,  category: 'organic' },
  { name: 'Shingles',             url: 'textures/shingles.png',                   thumb: 'textures/thumbs/shingles.webp',                   defaultScale: 0.5,  category: 'natural', credit: 'cc0', source: 'https://ambientcg.com/view?id=RoofingTiles001' },
  { name: 'Signal',               url: 'textures/hero-signal.png',                thumb: 'textures/thumbs/hero-signal.webp',                defaultScale: 0.75, category: 'geometric', credit: 'hero' },
  { name: 'Spark Erosion',        url: 'textures/sparkErosion.png',               thumb: 'textures/thumbs/sparkErosion.webp',               defaultScale: 0.6,  category: 'mold' },
  { name: 'Speckle',              url: 'textures/hero-texture.png',               thumb: 'textures/thumbs/hero-texture.webp',               defaultScale: 0.1,  category: 'geometric', credit: 'hero' },
  { name: 'Square Setts',         url: 'textures/setts.png',                      thumb: 'textures/thumbs/setts.webp',                      defaultScale: 0.5,  category: 'natural' },
  { name: 'Straw',                url: 'textures/straw.png',                      thumb: 'textures/thumbs/straw.webp',                      defaultScale: 0.5,  category: 'natural', credit: 'cc0', source: 'https://polyhaven.com/a/thatch_roof_angled' },
  { name: 'Stripes 1',            url: 'textures/stripes.png',                    thumb: 'textures/thumbs/stripes.webp',                    defaultScale: 0.5,  category: 'geometric' },
  { name: 'Stripes 2',            url: 'textures/stripes_02.png',                 thumb: 'textures/thumbs/stripes_02.webp',                 defaultScale: 1.0,  category: 'geometric' },
  { name: 'Tachiwaki',            url: 'textures/tachiwaki.png',                  thumb: 'textures/thumbs/tachiwaki.webp',                  defaultScale: 0.4,  category: 'patterns' },
  { name: 'Terracotta Tiles',     url: 'textures/ph-terracotta_floor_tiles.png',  thumb: 'textures/thumbs/ph-terracotta_floor_tiles.webp',  defaultScale: 0.5,  category: 'geometric', credit: 'cc0', source: 'https://polyhaven.com/a/terracotta_floor_tiles' },
  { name: 'Tiles',                url: 'textures/tiles.png',                      thumb: 'textures/thumbs/tiles.webp',                      defaultScale: 0.5,  category: 'geometric' },
  { name: 'Tiny Checkers',        url: 'textures/hero-tiny-checkers.png',         thumb: 'textures/thumbs/hero-tiny-checkers.webp',         defaultScale: 0.1,  category: 'geometric', credit: 'hero' },
  { name: 'Touring Tire',         url: 'textures/tireTouring.png',                thumb: 'textures/thumbs/tireTouring.webp',                defaultScale: 0.4,  category: 'tires' },
  { name: 'Tractor Tire',         url: 'textures/tireTractor.png',                thumb: 'textures/thumbs/tireTractor.webp',                defaultScale: 0.4,  category: 'tires' },
  { name: 'Truck Rib Tire',       url: 'textures/tireTruckRib.png',               thumb: 'textures/thumbs/tireTruckRib.webp',               defaultScale: 0.4,  category: 'tires' },
  { name: 'Twill',                url: 'textures/twill.png',                      thumb: 'textures/thumbs/twill.webp',                      defaultScale: 0.75, category: 'fabric', credit: 'cc0', source: 'https://ambientcg.com/view?id=Fabric004' },
  { name: 'Twill 2',              url: 'textures/twill_02.png',                   thumb: 'textures/thumbs/twill_02.webp',                   defaultScale: 1.0,  category: 'fabric', credit: 'cc0', source: 'https://ambientcg.com/view?id=Fabric015' },
  { name: 'Volcanic Rock',        url: 'textures/ph-dark_rock_02.png',            thumb: 'textures/thumbs/ph-dark_rock_02.webp',            defaultScale: 0.6,  category: 'natural',   credit: 'cc0', source: 'https://polyhaven.com/a/dark_rock_02' },
  { name: 'Voronoi',              url: 'textures/voronoi.png',                    thumb: 'textures/thumbs/voronoi.webp',                    defaultScale: 0.5,  category: 'organic' },
  { name: 'Waffle Pique',         url: 'textures/ph-waffle_pique_cotton.png',     thumb: 'textures/thumbs/ph-waffle_pique_cotton.webp',     defaultScale: 0.35, category: 'fabric',    credit: 'cc0', source: 'https://polyhaven.com/a/waffle_pique_cotton' },
  { name: 'Wavy Reeds',           url: 'textures/wavyReeds.png',                  thumb: 'textures/thumbs/wavyReeds.webp',                  defaultScale: 0.4,  category: 'geometric' },
  { name: 'Weave 1',              url: 'textures/weave.png',                      thumb: 'textures/thumbs/weave.webp',                      defaultScale: 0.5,  category: 'fabric' },
  { name: 'Weave 2',              url: 'textures/weave_02.png',                   thumb: 'textures/thumbs/weave_02.webp',                   defaultScale: 0.5,  category: 'fabric' },
  { name: 'Weave 3',              url: 'textures/weave_03.png',                   thumb: 'textures/thumbs/weave_03.webp',                   defaultScale: 0.5,  category: 'fabric', credit: 'ff' },
  { name: 'Wicker',               url: 'textures/wicker.png',                     thumb: 'textures/thumbs/wicker.webp',                     defaultScale: 1.0,  category: 'fabric', credit: 'cc0', source: 'https://ambientcg.com/view?id=Wicker001' },
  { name: 'Wicker 2',             url: 'textures/wicker_02.png',                  thumb: 'textures/thumbs/wicker_02.webp',                  defaultScale: 0.5,  category: 'fabric', credit: 'cc0', source: 'https://ambientcg.com/view?id=Wicker009A' },
  { name: 'Wood 1',               url: 'textures/wood.png',                       thumb: 'textures/thumbs/wood.webp',                       defaultScale: 0.5,  category: 'natural' },
  { name: 'Wood 2',               url: 'textures/woodgrain_02.jpg',               thumb: 'textures/thumbs/woodgrain_02.webp',               defaultScale: 1.0,  category: 'natural' },
  { name: 'Wood 3',               url: 'textures/woodgrain_03.png',               thumb: 'textures/thumbs/woodgrain_03.webp',               defaultScale: 1.0,  category: 'natural' },
  { name: 'Wood Louvers',         url: 'textures/ph-wood_shutter.png',            thumb: 'textures/thumbs/ph-wood_shutter.webp',            defaultScale: 0.5,  category: 'geometric', credit: 'cc0', source: 'https://polyhaven.com/a/wood_shutter' },
  { name: 'YYY',                  url: 'textures/hero-yyy.png',                   thumb: 'textures/thumbs/hero-yyy.webp',                   defaultScale: 1.0,  category: 'patterns', credit: 'hero' },
];

// Gallery filter groups, in display order. Labels are i18n keys.
const PRESET_CATEGORIES = [
  { id: 'geometric', label: 'gallery.catGeometric' },
  { id: 'patterns',  label: 'gallery.catPatterns' },
  { id: 'organic',   label: 'gallery.catOrganic' },
  { id: 'fabric',    label: 'gallery.catFabric' },
  { id: 'natural',   label: 'gallery.catNatural' },
  { id: 'grip',      label: 'gallery.catGrip' },
  { id: 'mold',      label: 'gallery.catMold' },
  { id: 'tires',     label: 'gallery.catTires' },
];

// Default panel favourites (a 4×3 grid); users star their own in the gallery, and each extra 4
// favourites add another row.
const DEFAULT_FAVOURITES = [
  'Crystal',   'Knurling',     'Carbon Fiber', 'Hexagons',
  'Voronoi',   'Leather 2',    'Weave 1',      'Grip Surface',
  'Labyrinth', 'Square Setts', 'Brick',        'Wood 1',
];

// Cache for full-resolution preset data (keyed by index)
const _fullPresetCache = new Map();

/**
 * Load the full-resolution texture for a preset (on demand).
 * Returns the full entry: { name, fullCanvas, texture, imageData, width, height, defaultScale }.
 * Results are cached so repeated calls for the same index return instantly.
 */
export function loadFullPreset(idx) {
  if (_fullPresetCache.has(idx)) return Promise.resolve(_fullPresetCache.get(idx));
  const preset = IMAGE_PRESETS[idx];
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const { w, h } = fitDimensions(img.width, img.height);
      const full = makeCanvas(w, h);
      const ctx  = full.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);

      const imageData = ctx.getImageData(0, 0, w, h);
      const texture   = new THREE.CanvasTexture(full);
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.generateMipmaps = true;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.name = preset.name;

      const entry = { name: preset.name, fullCanvas: full, texture, imageData, width: w, height: h, defaultScale: preset.defaultScale };
      _fullPresetCache.set(idx, entry);
      resolve(entry);
    };
    img.onerror = () => reject(new Error(`Failed to load preset image: ${preset.url}`));
    img.src = preset.url;
  });
}

export { IMAGE_PRESETS, PRESET_CATEGORIES, DEFAULT_FAVOURITES };


/**
 * ideaMaker .texture files are JSON with the heightmap as a base64 PNG in
 * `image_data` (white = raised, same as ours). Their repeat/rotation/offset
 * settings don't map onto our mm-based scale, so only the image is used.
 * The result is named after the embedded image (never *.texture), because
 * project export saves that name and re-imports the PNG under it.
 */
async function unwrapIdeaMakerTexture(file) {
  const json = JSON.parse(await file.text());
  if (typeof json?.image_data !== 'string') throw new Error('No image data in .texture file');
  const bytes = Uint8Array.from(atob(json.image_data), c => c.charCodeAt(0));
  const name  = (json.header?.texture_name || file.name).replace(/\.texture$/i, '.png');
  return new File([bytes], name);
}

/**
 * Build a THREE.CanvasTexture + ImageData from a user-uploaded image File
 * (or an ideaMaker .texture file).
 */
export async function loadCustomTexture(file) {
  if (/\.texture$/i.test(file.name)) file = await unwrapIdeaMakerTexture(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      // Reject instead of throwing inside onload, which would leave the
      // promise pending forever (e.g. a sizeless SVG decodes as 0×0 in Firefox).
      try {
        if (!img.naturalWidth || !img.naturalHeight) throw new Error('Image has no size');
        const { w, h } = fitDimensions(img.width, img.height, CUSTOM_SIZE);
        const canvas = makeCanvas(w, h);
        const ctx    = canvas.getContext('2d');
        // The default 'low' quality is plain bilinear: on a big downscale
        // (8K → 2048) it skips most source pixels and aliases fine detail
        // into fake moiré and noise, especially on GPU canvases (#89).
        // Presets keep the default — they were QA'd against it.
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        const texture   = new THREE.CanvasTexture(canvas);
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.generateMipmaps = true;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.name = file.name;
        resolve({ name: file.name, fullCanvas: canvas, texture, imageData, width: w, height: h });
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Failed to load image')); };
    img.src = url;
  });
}
