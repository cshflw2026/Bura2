import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ICONS_DIR = path.join(ROOT, 'icons');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function renderIcon(size, maskable = false) {
  const buf = Buffer.alloc(size * size * 4);
  const pad = maskable ? 0.14 : 0.0;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      // Normalized coords; maskable keeps focal elements inside central 72%
      const uRaw = px / size;
      const vRaw = py / size;
      const u = maskable ? (uRaw - pad) / (1 - 2 * pad) : uRaw;
      const v = maskable ? (vRaw - pad) / (1 - 2 * pad) : vRaw;

      let r = 59;
      let g = 113;
      let b = 168;

      if (v < 0.55) {
        // Golden hour sky gradient
        const t = clamp(v / 0.55, 0, 1);
        r = lerp(59, 245, t * t);
        g = lerp(113, 182, t);
        b = lerp(168, 122, t);

        // Low golden sun disc
        const dx = u - 0.37;
        const dy = v - 0.42;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 0.13) {
          const edge = clamp((0.13 - dist) / 0.015, 0, 1);
          r = lerp(r, 255, edge);
          g = lerp(g, 232, edge);
          b = lerp(b, 170, edge);
        }
      } else {
        // Turquoise Adriatic sea
        const t = clamp((v - 0.55) / 0.45, 0, 1);
        r = lerp(28, 6, t);
        g = lerp(196, 78, t);
        b = lerp(180, 99, t);

        // Sun glitter stripe on water
        const glitter = Math.exp(-Math.pow((u - 0.37) * 10.0, 2)) * (1 - t * 0.65);
        r = clamp(r + glitter * 170, 0, 255);
        g = clamp(g + glitter * 135, 0, 255);
        b = clamp(b + glitter * 65, 0, 255);

        // Limestone harbor quay + road on right side
        const quayEdge = 0.68 - (v - 0.55) * 0.35;
        if (u > quayEdge) {
          r = 228;
          g = 212;
          b = 180;
          const roadL = quayEdge + 0.07;
          const roadR = quayEdge + 0.32;
          if (u > roadL && u < roadR) {
            r = 70;
            g = 73;
            b = 78;
            // Center dash
            const mid = (roadL + roadR) * 0.5;
            if (Math.abs(u - mid) < 0.012 && Math.sin(v * 45) > 0.1) {
              r = 240;
              g = 232;
              b = 214;
            }
          }
        }
      }

      const idx = (py * size + px) * 4;
      buf[idx] = Math.round(r);
      buf[idx + 1] = Math.round(g);
      buf[idx + 2] = Math.round(b);
      buf[idx + 3] = 255;
    }
  }

  return encodePng(size, size, buf);
}

fs.mkdirSync(ICONS_DIR, { recursive: true });
fs.writeFileSync(path.join(ICONS_DIR, 'icon-192.png'), renderIcon(192, false));
fs.writeFileSync(path.join(ICONS_DIR, 'icon-512.png'), renderIcon(512, false));
fs.writeFileSync(path.join(ICONS_DIR, 'icon-maskable-512.png'), renderIcon(512, true));
fs.writeFileSync(path.join(ICONS_DIR, 'apple-touch-icon.png'), renderIcon(180, false));
console.log('Generated PNG PWA icons in icons/.');
