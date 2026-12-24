/*
 * Copyright (c) 2026 Bio Mesh × BumpMesh Rebuild Contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Lightweight Zero-Dependency ISO/IEC 18004 Offline QR Code Matrix Generator
 * Supports Byte-mode encoding (UTF-8) with Error Correction Level L across
 * QR Versions 1..12 (up to 367 bytes — ample for full Bio Mesh shareable URLs).
 */

// QR Version capacities for ECC Level L: [totalCodewords, ecCodewordsPerBlock, numBlocks1, dataCwBlock1, numBlocks2, dataCwBlock2]
const VERSION_TABLE_L = [
  null,
  [26, 7, 1, 19, 0, 0],     // V1:  21x21 (17 bytes)
  [44, 10, 1, 34, 0, 0],    // V2:  25x25 (32 bytes)
  [70, 15, 1, 55, 0, 0],    // V3:  29x29 (53 bytes)
  [100, 20, 1, 80, 0, 0],   // V4:  33x33 (78 bytes)
  [134, 26, 1, 108, 0, 0],  // V5:  37x37 (106 bytes)
  [172, 18, 2, 68, 0, 0],   // V6:  41x41 (134 bytes)
  [196, 20, 2, 78, 0, 0],   // V7:  45x45 (154 bytes)
  [242, 24, 2, 97, 0, 0],   // V8:  49x49 (192 bytes)
  [292, 30, 2, 116, 0, 0],  // V9:  53x53 (230 bytes)
  [346, 18, 2, 68, 2, 69],  // V10: 57x57 (271 bytes)
  [404, 20, 4, 81, 0, 0],   // V11: 61x61 (321 bytes)
  [466, 24, 2, 92, 2, 93],  // V12: 65x65 (367 bytes)
];

const ALIGNMENT_POS = [
  null,
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
];

// GF(256) log/exp tables with primitive polynomial 0x11D
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function pickVersion(byteLen) {
  for (let v = 1; v < VERSION_TABLE_L.length; v++) {
    const [, , b1, d1, b2, d2] = VERSION_TABLE_L[v];
    const dataCapBits = (b1 * d1 + b2 * d2) * 8;
    const headerBits = 4 + (v < 10 ? 8 : 16);
    if (headerBits + byteLen * 8 <= dataCapBits) return v;
  }
  throw new Error(`QR payload too long (${byteLen} bytes)`);
}

function buildCodewords(bytes, version) {
  const [totalCw, ecLen, b1, d1, b2, d2] = VERSION_TABLE_L[version];
  const totalDataCw = b1 * d1 + b2 * d2;
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  // Mode indicator: 0100 (Byte mode)
  pushBits(0b0100, 4);
  pushBits(bytes.length, version < 10 ? 8 : 16);
  for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

  // Terminator up to 4 zero bits
  const maxBits = totalDataCw * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCw = new Uint8Array(totalDataCw);
  for (let i = 0; i < bits.length / 8; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
    dataCw[i] = b;
  }
  const padBytes = [0xec, 0x11];
  for (let i = bits.length / 8, p = 0; i < totalDataCw; i++, p ^= 1) {
    dataCw[i] = padBytes[p];
  }

  // Split into blocks & compute RS ECC
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (let i = 0; i < b1; i++) {
    const blk = dataCw.slice(offset, offset + d1);
    offset += d1;
    dataBlocks.push(blk);
    ecBlocks.push(rsEncode(blk, ecLen));
  }
  for (let i = 0; i < b2; i++) {
    const blk = dataCw.slice(offset, offset + d2);
    offset += d2;
    dataBlocks.push(blk);
    ecBlocks.push(rsEncode(blk, ecLen));
  }

  // Interleave data and EC codewords
  const out = new Uint8Array(totalCw);
  let pos = 0;
  const maxDataLen = Math.max(d1, d2);
  for (let c = 0; c < maxDataLen; c++) {
    for (const blk of dataBlocks) {
      if (c < blk.length) out[pos++] = blk[c];
    }
  }
  for (let c = 0; c < ecLen; c++) {
    for (const blk of ecBlocks) {
      out[pos++] = blk[c];
    }
  }
  return out;
}

function bchFormatInfo(ecLevelBits, mask) {
  const data = (ecLevelBits << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function bchVersionInfo(version) {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | rem;
}

function penaltyScore(modules, size) {
  let score = 0;
  // Rule 1: 5+ consecutive modules in row/col
  for (let r = 0; r < size; r++) {
    let runH = 1;
    let runV = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === modules[r][c - 1]) {
        runH++;
        if (runH === 5) score += 3;
        else if (runH > 5) score += 1;
      } else runH = 1;

      if (modules[c][r] === modules[c - 1][r]) {
        runV++;
        if (runV === 5) score += 3;
        else if (runV > 5) score += 1;
      } else runV = 1;
    }
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        score += 3;
      }
    }
  }
  return score;
}

/**
 * Encode a UTF-8 string into a square 2D boolean QR matrix (`true` = dark module).
 * @param {string} text
 * @returns {{ size: number, version: number, modules: boolean[][] }}
 */
export function generateQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  const version = pickVersion(bytes.length);
  const size = version * 4 + 17;
  const codewords = buildCodewords(bytes, version);

  const grid = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, dark) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    grid[r][c] = dark ? 1 : 0;
    isFunc[r][c] = 1;
  };

  // Finder patterns + separators
  const drawFinder = (topR, leftC) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const inside7 = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const border = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const core = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(topR + dr, leftC + dc, inside7 && (border || core));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const align = ALIGNMENT_POS[version];
  for (let i = 0; i < align.length; i++) {
    for (let j = 0; j < align.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0)) {
        continue;
      }
      const cr = align[i];
      const cc = align[j];
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFunc(cr + dr, cc + dc, dark);
        }
      }
    }
  }

  // Reserve format info & dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 1 - i, false);
    setFunc(size - 1 - i, 8, false);
  }
  setFunc(size - 8, 8, true); // Dark module

  // Version info (V7+)
  if (version >= 7) {
    const vBits = bchVersionInfo(version);
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(b, a, bit);
      setFunc(a, b, bit);
    }
  }

  // Zig-zag codeword placement
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((size - 1 - right) & 2) === 0;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = right - dc;
        if (!isFunc[r][c]) {
          let dark = false;
          if (bitIdx < totalBits) {
            dark = ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
            bitIdx++;
          }
          grid[r][c] = dark ? 1 : 0;
        }
      }
    }
  }

  // Evaluate 8 mask patterns & choose lowest penalty
  const maskFns = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (_, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ];

  let bestMask = 0;
  let bestScore = Infinity;
  let bestModules = null;

  const stampFormatBits = (target, maskId) => {
    // ECC Level L = 01; ISO/IEC 18004 Fig. 25 bit 14 (MSB) -> bit 0 (LSB)
    const fmt = bchFormatInfo(0b01, maskId);
    const bit = (n) => (fmt >>> n) & 1;
    // Top-left copy: (8,0..5)=14..9, (8,7)=8, (8,8)=7, (7,8)=6, (5..0,8)=5..0
    target[8][0] = bit(14);
    target[8][1] = bit(13);
    target[8][2] = bit(12);
    target[8][3] = bit(11);
    target[8][4] = bit(10);
    target[8][5] = bit(9);
    target[8][7] = bit(8);
    target[8][8] = bit(7);
    target[7][8] = bit(6);
    target[5][8] = bit(5);
    target[4][8] = bit(4);
    target[3][8] = bit(3);
    target[2][8] = bit(2);
    target[1][8] = bit(1);
    target[0][8] = bit(0);

    // Bottom-left vertical (bits 14..8) & Top-right horizontal (bits 7..0)
    for (let i = 0; i < 7; i++) target[size - 1 - i][8] = bit(14 - i);
    for (let i = 0; i < 8; i++) target[8][size - 8 + i] = bit(7 - i);
  };

  for (let m = 0; m < 8; m++) {
    const candidate = grid.map((row, r) =>
      Uint8Array.from(row, (val, c) => (!isFunc[r][c] && maskFns[m](r, c) ? val ^ 1 : val))
    );
    stampFormatBits(candidate, m);
    const sc = penaltyScore(candidate, size);
    if (sc < bestScore) {
      bestScore = sc;
      bestMask = m;
      bestModules = candidate;
    }
  }

  return {
    version,
    size,
    mask: bestMask,
    modules: bestModules.map((row) => Array.from(row, (v) => v === 1)),
  };
}

/**
 * Draw a crisp, rounded-module exhibition QR code onto a 2D canvas context.
 */
export function drawQrToCanvas(ctx, text, x, y, boxSize, {
  darkColor = '#1A1D1B',
  lightColor = '#F4F4F0',
  accentFinderColor = '#8B5A2B',
  quietZone = 3,
} = {}) {
  const qr = generateQrMatrix(text);
  const totalCells = qr.size + quietZone * 2;
  const cell = boxSize / totalCells;

  ctx.save();
  ctx.fillStyle = lightColor;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, boxSize, boxSize, Math.max(6, boxSize * 0.05));
  else ctx.rect(x, y, boxSize, boxSize);
  ctx.fill();

  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (!qr.modules[r][c]) continue;
      const inFinder =
        (r < 7 && c < 7) ||
        (r < 7 && c >= qr.size - 7) ||
        (r >= qr.size - 7 && c < 7);
      ctx.fillStyle = inFinder ? accentFinderColor : darkColor;
      const px = x + (c + quietZone) * cell;
      const py = y + (r + quietZone) * cell;
      ctx.fillRect(px, py, Math.ceil(cell), Math.ceil(cell));
    }
  }
  ctx.restore();
  return qr;
}
