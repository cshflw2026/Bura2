import * as THREE from 'three';

const ATLAS_CELL = Object.freeze({
  window: [0, 0],
  shutter: [1, 0],
  door: [2, 0],
  balconyRail: [3, 0],
  ac: [0, 1],
  pipe: [1, 1],
  sign: [2, 1],
  stain: [3, 1],
  ledge: [0, 2],
  rollDoor: [1, 2],
  clerestory: [2, 2],
});

function drawCellRect(ctx, hCtx, rCtx, col, row, fn) {
  const cs = 256;
  const ox = col * cs;
  const oy = row * cs;
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, cs, cs);
  ctx.clip();
  fn(ox, oy, cs);
  ctx.restore();
}

function buildNormalFromHeightCanvas(heightCanvas, size = 512, strength = 2.6) {
  const hCtx = heightCanvas.getContext('2d');
  const hData = hCtx.getImageData(0, 0, size, size).data;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = size;
  outCanvas.height = size;
  const oCtx = outCanvas.getContext('2d');
  const img = oCtx.createImageData(size, size);
  const dst = img.data;

  const sample = (x, y) => {
    const cx = Math.max(0, Math.min(size - 1, x));
    const cy = Math.max(0, Math.min(size - 1, y));
    return hData[(cy * size + cx) * 4] / 255;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hl = sample(x - 1, y);
      const hr = sample(x + 1, y);
      const hu = sample(x, y - 1);
      const hd = sample(x, y + 1);
      const nx = (hl - hr) * strength;
      const ny = (hd - hu) * strength;
      const nz = 1.0;
      const inv = 1.0 / Math.hypot(nx, ny, nz);
      const idx = (y * size + x) * 4;
      dst[idx] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  oCtx.putImageData(img, 0, 0);
  return outCanvas;
}

export function createFacadeAtlasTextures(maxAniso = 4) {
  const size = 1024;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d');

  const hSize = 512;
  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = hSize;
  heightCanvas.height = hSize;
  const hCtx = heightCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = hSize;
  roughCanvas.height = hSize;
  const rCtx = roughCanvas.getContext('2d');

  ctx.clearRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, hSize, hSize);
  rCtx.fillStyle = '#c8c8c8';
  rCtx.fillRect(0, 0, hSize, hSize);

  const hScale = hSize / size;
  const fillH = (x, y, w, h, lum) => {
    hCtx.fillStyle = `rgb(${lum},${lum},${lum})`;
    hCtx.fillRect(x * hScale, y * hScale, Math.max(1, w * hScale), Math.max(1, h * hScale));
  };
  const fillR = (x, y, w, h, val) => {
    rCtx.fillStyle = `rgb(${val},${val},${val})`;
    rCtx.fillRect(x * hScale, y * hScale, Math.max(1, w * hScale), Math.max(1, h * hScale));
  };

  // (0,0) Mediterranean 6-pane window + stone casing + sill + subtle shutter border
  drawCellRect(ctx, hCtx, rCtx, 0, 0, (ox, oy, cs) => {
    ctx.fillStyle = '#cfc2aa';
    ctx.fillRect(ox, oy, cs, cs);
    fillH(ox, oy, cs, cs, 165);
    fillR(ox, oy, cs, cs, 215);

    // Outer recessed stone frame & lintel
    ctx.fillStyle = '#e5dac4';
    ctx.fillRect(ox + 12, oy + 10, cs - 24, 24);
    ctx.fillRect(ox + 10, oy + cs - 28, cs - 20, 22);
    fillH(ox + 12, oy + 10, cs - 24, 24, 220);
    fillH(ox + 10, oy + cs - 28, cs - 20, 22, 235);

    // Dark recessed glass with Adriatic sky reflection gradient
    const gx = ox + 28, gy = oy + 36, gw = cs - 56, gh = cs - 68;
    const grad = ctx.createLinearGradient(gx, gy, gx + gw, gy + gh);
    grad.addColorStop(0, '#2a455a');
    grad.addColorStop(0.55, '#1a2b3a');
    grad.addColorStop(1, '#101a24');
    ctx.fillStyle = grad;
    ctx.fillRect(gx, gy, gw, gh);
    fillH(gx, gy, gw, gh, 65);
    fillR(gx, gy, gw, gh, 48);

    // Glint diagonal
    ctx.fillStyle = 'rgba(244, 228, 198, 0.16)';
    ctx.beginPath();
    ctx.moveTo(gx + 12, gy + 8);
    ctx.lineTo(gx + 70, gy + 8);
    ctx.lineTo(gx + 22, gy + gh - 12);
    ctx.lineTo(gx + 6, gy + gh - 12);
    ctx.closePath();
    ctx.fill();

    // Cream wooden mullions (vertical center + 2 horizontal bars + outer casement)
    ctx.fillStyle = '#efe5d0';
    ctx.fillRect(gx, gy, gw, 10);
    ctx.fillRect(gx, gy + gh - 10, gw, 10);
    ctx.fillRect(gx, gy, 10, gh);
    ctx.fillRect(gx + gw - 10, gy, 10, gh);
    ctx.fillRect(gx + gw * 0.5 - 5, gy, 10, gh);
    ctx.fillRect(gx, gy + gh * 0.34 - 4, gw, 8);
    ctx.fillRect(gx, gy + gh * 0.68 - 4, gw, 8);
    fillH(gx + gw * 0.5 - 5, gy, 10, gh, 175);
    fillH(gx, gy + gh * 0.34 - 4, gw, 8, 175);
    fillH(gx, gy + gh * 0.68 - 4, gw, 8, 175);
    fillR(gx + gw * 0.5 - 5, gy, 10, gh, 165);
  });

  // (1,0) Louvered shutter panel (light neutral base so vertex color tints cleanly)
  drawCellRect(ctx, hCtx, rCtx, 1, 0, (ox, oy, cs) => {
    ctx.fillStyle = '#dcd7cc';
    ctx.fillRect(ox, oy, cs, cs);
    fillH(ox, oy, cs, cs, 170);
    fillR(ox, oy, cs, cs, 165);
    ctx.fillStyle = '#c4beb2';
    ctx.fillRect(ox + 16, oy + 16, cs - 32, cs - 32);
    for (let y = 26; y < cs - 24; y += 16) {
      ctx.fillStyle = 'rgba(28, 32, 36, 0.32)';
      ctx.fillRect(ox + 22, oy + y, cs - 44, 6);
      ctx.fillStyle = 'rgba(255, 250, 240, 0.25)';
      ctx.fillRect(ox + 22, oy + y + 6, cs - 44, 5);
      fillH(ox + 22, oy + y, cs - 44, 6, 95);
      fillH(ox + 22, oy + y + 6, cs - 44, 7, 200);
    }
  });

  // (2,0) Timber courtyard/service door + stone architrave
  drawCellRect(ctx, hCtx, rCtx, 2, 0, (ox, oy, cs) => {
    ctx.fillStyle = '#d4c5aa';
    ctx.fillRect(ox, oy, cs, cs);
    fillH(ox, oy, cs, cs, 210);
    fillR(ox, oy, cs, cs, 220);

    const dx = ox + 26, dy = oy + 22, dw = cs - 52, dh = cs - 26;
    ctx.fillStyle = '#6f4e34';
    ctx.fillRect(dx, dy, dw, dh);
    fillH(dx, dy, dw, dh, 115);
    fillR(dx, dy, dw, dh, 175);
    for (let p = 0; p < 5; p++) {
      const px = dx + p * (dw / 5);
      ctx.fillStyle = 'rgba(28, 18, 12, 0.34)';
      ctx.fillRect(px, dy, 4, dh);
      fillH(px, dy, 4, dh, 82);
    }
    ctx.fillStyle = 'rgba(30, 20, 14, 0.36)';
    ctx.fillRect(dx, dy + dh * 0.28, dw, 10);
    ctx.fillRect(dx, dy + dh * 0.72, dw, 10);
    // Brass handle plate
    ctx.fillStyle = '#d4af52';
    ctx.fillRect(dx + dw - 24, dy + dh * 0.48, 10, 26);
    fillH(dx + dw - 24, dy + dh * 0.48, 10, 26, 225);
    fillR(dx + dw - 24, dy + dh * 0.48, 10, 26, 65);
  });

  // (3,0) Wrought-iron filigree balcony railing (alpha cutout!)
  drawCellRect(ctx, hCtx, rCtx, 3, 0, (ox, oy, cs) => {
    ctx.clearRect(ox, oy, cs, cs);
    ctx.fillStyle = '#252f3a';
    ctx.fillRect(ox, oy + 14, cs, 20);
    ctx.fillRect(ox, oy + cs - 24, cs, 18);
    ctx.fillRect(ox + 6, oy + 14, 14, cs - 24);
    ctx.fillRect(ox + cs - 20, oy + 14, 14, cs - 24);
    for (let i = 1; i <= 7; i++) {
      const x = ox + (i / 8) * cs - 4;
      ctx.fillRect(x, oy + 32, 8, cs - 54);
      fillH(x, oy + 32, 8, cs - 54, 210);
      fillR(x, oy + 32, 8, cs - 54, 95);
    }
    ctx.strokeStyle = '#252f3a';
    ctx.lineWidth = 8;
    for (let i = 0; i < 4; i++) {
      const cx = ox + (i + 0.5) * (cs * 0.25);
      ctx.beginPath();
      ctx.arc(cx, oy + cs * 0.5, cs * 0.11, 0, Math.PI * 2);
      ctx.stroke();
    }
  });

  // (0,1) AC compressor box + circular grille
  drawCellRect(ctx, hCtx, rCtx, 0, 1, (ox, oy, cs) => {
    ctx.fillStyle = '#e5dfd1';
    ctx.fillRect(ox + 8, oy + 18, cs - 16, cs - 36);
    fillH(ox + 8, oy + 18, cs - 16, cs - 36, 195);
    fillR(ox + 8, oy + 18, cs - 16, cs - 36, 130);
    const fx = ox + cs * 0.38, fy = oy + cs * 0.5;
    ctx.fillStyle = '#2b333b';
    ctx.beginPath();
    ctx.arc(fx, fy, 68, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#c8c2b4';
    ctx.lineWidth = 6;
    for (const r of [24, 44, 62]) {
      ctx.beginPath();
      ctx.arc(fx, fy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Louver vents on right
    ctx.fillStyle = '#6c7278';
    for (let y = 52; y < cs - 52; y += 18) {
      ctx.fillRect(ox + cs - 76, oy + y, 52, 8);
      fillH(ox + cs - 76, oy + y, 52, 8, 95);
    }
  });

  // (1,1) Galvanized rainwater downspout pipe + iron brackets
  drawCellRect(ctx, hCtx, rCtx, 1, 1, (ox, oy, cs) => {
    ctx.clearRect(ox, oy, cs, cs);
    // Wall shadow strip + cylindrical shaded pipe
    ctx.fillStyle = 'rgba(30, 26, 22, 0.24)';
    ctx.fillRect(ox + 72, oy, 116, cs);
    const pg = ctx.createLinearGradient(ox + 86, oy, ox + 170, oy);
    pg.addColorStop(0, '#5a636a');
    pg.addColorStop(0.35, '#9ea7ad');
    pg.addColorStop(0.7, '#757e84');
    pg.addColorStop(1, '#464d52');
    ctx.fillStyle = pg;
    ctx.fillRect(ox + 86, oy, 84, cs);
    fillH(ox + 86, oy, 84, cs, 215);
    fillR(ox + 86, oy, 84, cs, 108);
    // Clamps
    ctx.fillStyle = '#2d3338';
    for (const cy of [42, 128, 214]) {
      ctx.fillRect(ox + 76, oy + cy, 104, 16);
      fillH(ox + 76, oy + cy, 104, 16, 240);
    }
  });

  // (2,1) Craft/shop maritime plaque (zero text, anchor + wave crest)
  drawCellRect(ctx, hCtx, rCtx, 2, 1, (ox, oy, cs) => {
    ctx.fillStyle = '#e7ddc6';
    ctx.fillRect(ox + 10, oy + 20, cs - 20, cs - 40);
    fillH(ox + 10, oy + 20, cs - 20, cs - 40, 190);
    fillR(ox + 10, oy + 20, cs - 20, cs - 40, 130);
    ctx.strokeStyle = '#b9934c';
    ctx.lineWidth = 12;
    ctx.strokeRect(ox + 18, oy + 28, cs - 36, cs - 56);
    ctx.fillStyle = '#1f4968';
    ctx.fillRect(ox + 28, oy + 38, cs - 56, cs - 76);
    ctx.strokeStyle = '#f2ead6';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(ox + cs * 0.5, oy + 62);
    ctx.lineTo(ox + cs * 0.5, oy + 176);
    ctx.moveTo(ox + cs * 0.34, oy + 96);
    ctx.lineTo(ox + cs * 0.66, oy + 96);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ox + cs * 0.5, oy + 144, 42, 0.18 * Math.PI, 0.82 * Math.PI);
    ctx.stroke();
  });

  // (3,1) Plaster stain & damp base grime (alpha gradient)
  drawCellRect(ctx, hCtx, rCtx, 3, 1, (ox, oy, cs) => {
    ctx.clearRect(ox, oy, cs, cs);
    const gg = ctx.createLinearGradient(ox, oy, ox, oy + cs);
    gg.addColorStop(0.0, 'rgba(66, 62, 52, 0.0)');
    gg.addColorStop(0.45, 'rgba(68, 63, 49, 0.14)');
    gg.addColorStop(0.82, 'rgba(58, 56, 40, 0.36)');
    gg.addColorStop(1.0, 'rgba(46, 45, 34, 0.52)');
    ctx.fillStyle = gg;
    ctx.fillRect(ox, oy, cs, cs);
    // Vertical damp streaks
    for (let i = 0; i < 12; i++) {
      const sx = ox + 12 + i * 20;
      const sh = 70 + ((i * 53) % 110);
      const sg = ctx.createLinearGradient(sx, oy + cs - sh, sx, oy + cs);
      sg.addColorStop(0, 'rgba(56, 52, 42, 0)');
      sg.addColorStop(1, 'rgba(48, 44, 34, 0.28)');
      ctx.fillStyle = sg;
      ctx.fillRect(sx, oy + cs - sh, 8, sh);
    }
  });

  // (0,2) Dressed stone string-course ledge
  drawCellRect(ctx, hCtx, rCtx, 0, 2, (ox, oy, cs) => {
    ctx.fillStyle = '#ddd1ba';
    ctx.fillRect(ox, oy, cs, cs);
    fillH(ox, oy, cs, cs, 210);
    fillR(ox, oy, cs, cs, 215);
    ctx.fillStyle = 'rgba(255, 249, 238, 0.35)';
    ctx.fillRect(ox, oy, cs, 34);
    ctx.fillStyle = 'rgba(60, 50, 38, 0.32)';
    ctx.fillRect(ox, oy + cs - 34, cs, 34);
    for (let x = 0; x < cs; x += 64) {
      ctx.fillStyle = 'rgba(90, 78, 60, 0.25)';
      ctx.fillRect(ox + x, oy, 4, cs);
      fillH(ox + x, oy, 4, cs, 140);
    }
  });

  // (1,2) Corrugated roll-up warehouse door
  drawCellRect(ctx, hCtx, rCtx, 1, 2, (ox, oy, cs) => {
    ctx.fillStyle = '#4e5d6b';
    ctx.fillRect(ox, oy, cs, cs);
    fillR(ox, oy, cs, cs, 138);
    for (let y = 0; y < cs; y += 16) {
      ctx.fillStyle = '#627280';
      ctx.fillRect(ox, oy + y, cs, 9);
      ctx.fillStyle = '#38444f';
      ctx.fillRect(ox, oy + y + 9, cs, 7);
      fillH(ox, oy + y, cs, 9, 200);
      fillH(ox, oy + y + 9, cs, 7, 105);
    }
    ctx.fillStyle = '#252d35';
    ctx.fillRect(ox, oy + cs - 18, cs, 18);
  });

  const normalCanvas = buildNormalFromHeightCanvas(heightCanvas, hSize, 2.8);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAniso;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.anisotropy = maxAniso;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = maxAniso;

  return { map, normalMap, roughnessMap };
}

