import * as THREE from 'three';

function pseudoRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Create weathered coastal asphalt color + bump textures.
 */
export function createAsphaltTextures(maxAniso = 4) {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d');

  // Base warm coastal charcoal asphalt
  ctx.fillStyle = '#47494d';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  // Subtle tire wear bands along lanes
  const leftTrack = ctx.createLinearGradient(0, 0, size, 0);
  leftTrack.addColorStop(0.0, 'rgba(30,31,34,0.12)');
  leftTrack.addColorStop(0.18, 'rgba(25,26,29,0.22)');
  leftTrack.addColorStop(0.32, 'rgba(55,57,61,0.0)');
  leftTrack.addColorStop(0.48, 'rgba(55,57,61,0.0)');
  leftTrack.addColorStop(0.68, 'rgba(25,26,29,0.20)');
  leftTrack.addColorStop(0.84, 'rgba(30,31,34,0.12)');
  leftTrack.addColorStop(1.0, 'rgba(255,244,225,0.08)');
  ctx.fillStyle = leftTrack;
  ctx.fillRect(0, 0, size, size);

  // Fine coastal mineral aggregate grain
  const rand = pseudoRandom(4219);
  for (let i = 0; i < 10000; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const r = rand();
    const shade = r > 0.72 ? 82 : r < 0.25 ? 58 : 70;
    const warm = r > 0.72 ? 3 : 0;
    ctx.fillStyle = `rgb(${shade + warm}, ${shade + Math.floor(warm * 0.6)}, ${shade})`;
    ctx.fillRect(x, y, 1, 1);

    const bVal = Math.floor(116 + r * 28);
    bctx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    bctx.fillRect(x, y, 2, 2);
  }

  // Sun-bleached center dashed line (cream white)
  ctx.fillStyle = '#e7dfd0';
  for (let y = 24; y < size; y += 128) {
    ctx.fillRect(size / 2 - 5, y, 10, 68);
  }

  // Subtle side edge lines
  ctx.fillStyle = 'rgba(232, 223, 206, 0.55)';
  ctx.fillRect(14, 0, 5, size);
  ctx.fillRect(size - 19, 0, 5, size);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, 24);
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.ClampToEdgeWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(1, 24);
  bumpMap.anisotropy = maxAniso;

  return { map, bumpMap };
}

/**
 * Create Dalmatian pale limestone cobble/paver textures for the promenade & sidewalk.
 */
export function createPromenadeTextures(maxAniso = 4, repeatX = 2, repeatY = 75) {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d');

  // Mortar base (warm recessed limestone joint)
  ctx.fillStyle = '#8b7b63';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#484848';
  bctx.fillRect(0, 0, size, size);

  const rand = pseudoRandom(7731);
  const rows = 8;
  const cols = 4;
  const cellH = size / rows;
  const cellW = size / cols;
  const gap = 5;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (cellW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * cellW + offset + gap * 0.5;
      const y = r * cellH + gap * 0.5;
      const w = cellW - gap;
      const h = cellH - gap;

      const tone = 161 + Math.floor((rand() - 0.5) * 24);
      const red = Math.min(222, tone + 16);
      const green = Math.min(214, tone + 6);
      const blue = Math.max(115, tone - 18);

      ctx.fillStyle = `rgb(${red},${green},${blue})`;
      ctx.fillRect(x, y, w, h);

      // Subtle inner stone bevel highlight
      ctx.fillStyle = 'rgba(255,244,224,0.12)';
      ctx.fillRect(x + 2, y + 2, w - 4, 3);
      ctx.fillStyle = 'rgba(84,72,54,0.18)';
      ctx.fillRect(x + 2, y + h - 4, w - 4, 2);

      const bTone = 175 + Math.floor((rand() - 0.5) * 35);
      bctx.fillStyle = `rgb(${bTone},${bTone},${bTone})`;
      bctx.fillRect(x, y, w, h);
    }
  }

  // Fine weathered grain & faint mortar moss variation across limestone slabs
  for (let i = 0; i < 6500; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const r = rand();
    ctx.fillStyle = r > 0.62
      ? 'rgba(240,232,216,0.07)'
      : r > 0.16
        ? 'rgba(104,90,68,0.10)'
        : 'rgba(86,98,66,0.09)';
    ctx.fillRect(x, y, 2, 2);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(repeatX, repeatY);
  bumpMap.anisotropy = maxAniso;

  return { map, bumpMap };
}

/**
 * Create coursed stone seawall texture with damp darker lower waterline.
 */
export function createSeawallTexture(maxAniso = 4) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#9f937e';
  ctx.fillRect(0, 0, size, size);

  const rand = pseudoRandom(1984);
  const rows = 4;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    const cols = 3;
    const colW = size / cols;
    const off = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const shade = 188 + Math.floor((rand() - 0.5) * 26);
      ctx.fillStyle = `rgb(${shade + 14}, ${shade + 4}, ${shade - 16})`;
      ctx.fillRect(c * colW + off + 2, r * rowH + 2, colW - 4, rowH - 4);
    }
  }

  // Waterline salt & algae darkening near bottom edge
  const waterGrad = ctx.createLinearGradient(0, size * 0.55, 0, size);
  waterGrad.addColorStop(0, 'rgba(30, 52, 48, 0.0)');
  waterGrad.addColorStop(0.6, 'rgba(35, 58, 52, 0.45)');
  waterGrad.addColorStop(1, 'rgba(22, 42, 38, 0.78)');
  ctx.fillStyle = waterGrad;
  ctx.fillRect(0, 0, size, size);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.repeat.set(60, 1);
  map.anisotropy = maxAniso;
  return map;
}
