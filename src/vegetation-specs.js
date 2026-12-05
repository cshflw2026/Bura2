/**
 * Pure procedural vegetation card & tapered-trunk LOD geometry specs.
 * Zero DOM, zero WebGL. Exact triangle counts computed directly from descriptors.
 */

export const OLIVE_LOD0_SPEC = Object.freeze({
  maxTris: 600,
  trunks: Object.freeze([
    { rt: 0.15, rb: 0.24, h: 1.05, seg: 5, x: 0.0, y: 0.52, z: 0.0, rx: 0, ry: 0.2, rz: 0.06, hex: 0x705139 },
    { rt: 0.11, rb: 0.16, h: 0.82, seg: 5, x: -0.05, y: 1.38, z: 0.02, rx: 0.08, ry: 0, rz: -0.14, hex: 0x6b4b34 },
    { rt: 0.06, rb: 0.10, h: 0.85, seg: 4, x: -0.34, y: 1.88, z: 0.14, rx: 0.24, ry: 0.2, rz: 0.56, hex: 0x674831 },
    { rt: 0.06, rb: 0.10, h: 0.82, seg: 4, x: 0.32, y: 1.86, z: -0.16, rx: -0.22, ry: -0.1, rz: -0.52, hex: 0x6d4e36 },
    { rt: 0.05, rb: 0.08, h: 0.72, seg: 4, x: 0.04, y: 1.92, z: 0.28, rx: 0.45, ry: 0, rz: -0.08, hex: 0x684932 },
  ]),
  cards: Object.freeze([
    [0.0, 2.55, 0.0, 1.48, 1.24, 0.18, 0.0, 0.06, 0, 0, 0xedf2e6, 0.82],
    [0.0, 2.55, 0.0, 1.48, 1.24, -0.22, 1.05, -0.08, 0, 0, 0xedf2e6, 0.82],
    [0.0, 2.67, 0.0, 1.36, 1.14, 1.18, 0.45, 0.0, 0, 0, 0xedf2e6, 0.88],
    [-0.68, 2.24, 0.28, 1.28, 1.10, 0.18, 0.92, 0.06, 0, 0, 0xe4eadc, 0.82],
    [-0.68, 2.24, 0.28, 1.28, 1.10, -0.22, 1.97, -0.08, 0, 0, 0xe4eadc, 0.82],
    [-0.68, 2.36, 0.28, 1.18, 1.01, 1.18, 1.37, 0.0, 0, 0, 0xe4eadc, 0.88],
    [0.64, 2.28, -0.24, 1.26, 1.12, 0.18, 1.84, 0.06, 0, 0, 0xd8dfd0, 0.82],
    [0.64, 2.28, -0.24, 1.26, 1.12, -0.22, 2.89, -0.08, 0, 0, 0xd8dfd0, 0.82],
    [0.64, 2.40, -0.24, 1.16, 1.03, 1.18, 2.29, 0.0, 0, 0, 0xd8dfd0, 0.88],
    [0.14, 2.22, 0.56, 1.16, 1.02, 0.18, 2.76, 0.06, 0, 0, 0xe8eee1, 0.82],
    [0.14, 2.22, 0.56, 1.16, 1.02, -0.22, 3.81, -0.08, 0, 0, 0xe8eee1, 0.82],
    [0.14, 2.34, 0.56, 1.07, 0.94, 1.18, 3.21, 0.0, 0, 0, 0xe8eee1, 0.88],
    [-0.22, 2.30, -0.54, 1.14, 1.00, 0.18, 3.68, 0.06, 0, 0, 0xdce3d5, 0.82],
    [-0.22, 2.30, -0.54, 1.14, 1.00, -0.22, 4.73, -0.08, 0, 0, 0xdce3d5, 0.82],
    [-0.22, 2.42, -0.54, 1.05, 0.92, 1.18, 4.13, 0.0, 0, 0, 0xdce3d5, 0.88],
  ]),
});

export const OLIVE_LOD2_SPEC = Object.freeze({
  maxTris: 250,
  trunks: Object.freeze([
    { rt: 0.11, rb: 0.21, h: 1.68, seg: 4, x: 0, y: 0.84, z: 0, rx: 0, ry: 0, rz: 0.04, hex: 0x6b4931 },
  ]),
  cards: Object.freeze([
    [0.0, 2.38, 0.0, 2.25, 1.75, 0.12, 0.2, 0, 0, 0, 0xeaf0e3, 0.84],
    [0.0, 2.38, 0.0, 2.25, 1.75, -0.14, 1.25, 0, 0, 0, 0xe2e8d9, 0.84],
    [0.0, 2.42, 0.0, 2.20, 1.75, 0.10, 2.30, 0, 0, 0, 0xd8dfd0, 0.84],
    [0.0, 2.60, 0.0, 2.05, 1.85, 1.32, 0.60, 0, 0, 0, 0xedf2e6, 0.84],
  ]),
});

export const OLIVE_IMPOSTOR_SPEC = Object.freeze({
  maxTris: 16,
  trunks: Object.freeze([]),
  cards: Object.freeze([
    [0, 1.62, 0, 3.15, 3.25, 0, 0.0, 0, 1, 1, 0xeef3e8, 0.88],
    [0, 1.62, 0, 3.15, 3.25, 0, Math.PI * 0.5, 0, 1, 1, 0xe4eadc, 0.88],
  ]),
});

export const BUSH_SPEC = Object.freeze({
  maxTris: 120,
  trunks: Object.freeze([]),
  cards: Object.freeze([
    [0, 0.44, 0, 1.24, 0.90, 0.22, 0.0, 0, 1, 0, 0xe8efe2, 0.78],
    [0, 0.44, 0, 1.20, 0.90, -0.22, 1.05, 0, 1, 0, 0xdfe7d8, 0.78],
    [0, 0.43, 0, 1.18, 0.88, 0.20, 2.12, 0, 1, 0, 0xd4decb, 0.78],
    [0, 0.54, 0, 1.06, 0.98, 1.26, 0.4, 0, 1, 0, 0xeaf0e4, 0.90],
  ]),
});

export const BOUGAINVILLEA_SPEC = Object.freeze({
  maxTris: 120,
  trunks: Object.freeze([]),
  cards: Object.freeze([
    [0, 0.04, 0.12, 1.32, 1.12, 0.24, 0.0, 0, 0, 1, 0xfaf0f4, 0.86],
    [-0.24, 0.05, 0.15, 1.20, 1.04, -0.22, 0.95, 0.16, 0, 1, 0xf2e4ea, 0.86],
    [0.24, 0.02, 0.14, 1.18, 1.02, 0.22, -0.92, -0.16, 0, 1, 0xffeef4, 0.86],
    [0, 0.22, 0.08, 1.04, 0.92, 1.15, 0.0, 0, 0, 1, 0xf6eaf0, 0.90],
  ]),
});

export function computeVegetationSpecTriangles(spec) {
  let tris = 0;
  for (let i = 0; i < (spec.trunks?.length || 0); i++) {
    tris += spec.trunks[i].seg * 4;
  }
  tris += (spec.cards?.length || 0) * 2;
  return tris;
}
