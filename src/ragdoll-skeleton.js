/**
 * Pure 14-particle ragdoll skeleton topology matching character-medium.glb at scale 0.47.
 * Precomputed rest poses, bone distance constraints, and joint angle limits.
 * Zero DOM, zero WebGL, zero Math.random(), zero per-frame allocations.
 */

export const RAGDOLL_PARTICLES = Object.freeze({
  PELVIS: 0,
  CHEST: 1,
  NECK: 2,
  HEAD: 3,
  L_SHOULDER: 4,
  L_ELBOW: 5,
  L_HAND: 6,
  R_SHOULDER: 7,
  R_ELBOW: 8,
  R_HAND: 9,
  L_KNEE: 10,
  L_FOOT: 11,
  R_KNEE: 12,
  R_FOOT: 13,
});

export const PARTICLE_COUNT = 14;

export const PARTICLE_NAMES = Object.freeze([
  'pelvis', 'chest', 'neck', 'head',
  'leftShoulder', 'leftElbow', 'leftHand',
  'rightShoulder', 'rightElbow', 'rightHand',
  'leftKnee', 'leftFoot', 'rightKnee', 'rightFoot',
]);

// Local rest coordinates matching character-medium.glb world joints at scale 0.47 (+Z forward, +X left)
export const REST_POSITIONS = Object.freeze([
  Object.freeze([0.000, 0.584, 0.015]),   // 0: pelvis (Hips)
  Object.freeze([0.000, 1.012, -0.016]),  // 1: chest (UpperChest)
  Object.freeze([0.000, 1.139, -0.016]),  // 2: neck (Neck)
  Object.freeze([0.000, 1.560, 0.004]),   // 3: head (Head center-top)
  Object.freeze([0.158, 1.109, 0.008]),   // 4: leftShoulder (LeftArm)
  Object.freeze([0.378, 1.089, 0.002]),   // 5: leftElbow (LeftForeArm)
  Object.freeze([0.625, 1.070, 0.019]),   // 6: leftHand (LeftHand)
  Object.freeze([-0.158, 1.109, 0.008]),  // 7: rightShoulder (RightArm)
  Object.freeze([-0.378, 1.089, 0.002]),  // 8: rightElbow (RightForeArm)
  Object.freeze([-0.624, 1.070, 0.019]),  // 9: rightHand (RightHand)
  Object.freeze([0.129, 0.367, 0.005]),   // 10: leftKnee (LeftLeg)
  Object.freeze([0.142, 0.091, -0.070]),  // 11: leftFoot (LeftFoot)
  Object.freeze([-0.129, 0.367, 0.005]),  // 12: rightKnee (RightLeg)
  Object.freeze([-0.142, 0.091, -0.070]), // 13: rightFoot (RightFoot)
]);

export const PARTICLE_RADII = Object.freeze([
  0.14, // pelvis
  0.15, // chest
  0.10, // neck
  0.17, // head
  0.10, // leftShoulder
  0.08, // leftElbow
  0.07, // leftHand
  0.10, // rightShoulder
  0.08, // rightElbow
  0.07, // rightHand
  0.09, // leftKnee
  0.08, // leftFoot
  0.09, // rightKnee
  0.08, // rightFoot
]);

export const PARTICLE_INV_MASS = Object.freeze([
  1 / 16, // pelvis
  1 / 18, // chest
  1 / 4,  // neck
  1 / 5,  // head
  1 / 4,  // leftShoulder
  1 / 2.5,// leftElbow
  1 / 1.5,// leftHand
  1 / 4,  // rightShoulder
  1 / 2.5,// rightElbow
  1 / 1.5,// rightHand
  1 / 6,  // leftKnee
  1 / 3.5,// leftFoot
  1 / 6,  // rightKnee
  1 / 3.5,// rightFoot
]);

function distBetween(i, j) {
  const a = REST_POSITIONS[i];
  const b = REST_POSITIONS[j];
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}

const P = RAGDOLL_PARTICLES;

// Structural bone constraints verified for <=2% error
export const BONE_LINKS = Object.freeze([
  [P.PELVIS, P.CHEST, 1.0, false],
  [P.CHEST, P.NECK, 1.0, false],
  [P.NECK, P.HEAD, 1.0, false],
  [P.CHEST, P.L_SHOULDER, 1.0, false],
  [P.CHEST, P.R_SHOULDER, 1.0, false],
  [P.NECK, P.L_SHOULDER, 0.9, false],
  [P.NECK, P.R_SHOULDER, 0.9, false],
  [P.L_SHOULDER, P.R_SHOULDER, 0.95, false],
  [P.L_SHOULDER, P.L_ELBOW, 1.0, false],
  [P.L_ELBOW, P.L_HAND, 1.0, false],
  [P.R_SHOULDER, P.R_ELBOW, 1.0, false],
  [P.R_ELBOW, P.R_HAND, 1.0, false],
  [P.PELVIS, P.L_KNEE, 1.0, false],
  [P.L_KNEE, P.L_FOOT, 1.0, false],
  [P.PELVIS, P.R_KNEE, 1.0, false],
  [P.R_KNEE, P.R_FOOT, 1.0, false],
  // Torso cross braces so spine cannot buckle sideways or fold into shoulders
  [P.PELVIS, P.L_SHOULDER, 0.85, false],
  [P.PELVIS, P.R_SHOULDER, 0.85, false],
  // Minimum separation braces (minOnly = true) so knees/feet/head never fold unnaturally inside torso
  [P.L_KNEE, P.R_KNEE, 0.55, true],
  [P.L_FOOT, P.R_FOOT, 0.45, true],
  [P.PELVIS, P.HEAD, 0.70, true],
].map(([a, b, stiffness, minOnly]) => Object.freeze({
  a,
  b,
  restLen: minOnly
    ? (a === P.PELVIS && b === P.HEAD ? 0.68 : 0.16)
    : distBetween(a, b),
  stiffness,
  minOnly,
})));

export const PRIMARY_BONE_INDICES = Object.freeze([0, 1, 2, 3, 4, 7, 8, 9, 10, 11, 12, 13, 14, 15]);

// Joint interior angle limits (radians): straight limb = PI (180 deg)
export const ANGLE_LIMITS = Object.freeze([
  Object.freeze({ a: P.CHEST, b: P.NECK, c: P.HEAD, minAngle: 2.05, maxAngle: Math.PI, stiffness: 0.7 }),
  Object.freeze({ a: P.L_SHOULDER, b: P.L_ELBOW, c: P.L_HAND, minAngle: 0.65, maxAngle: 3.05, stiffness: 0.65 }),
  Object.freeze({ a: P.R_SHOULDER, b: P.R_ELBOW, c: P.R_HAND, minAngle: 0.65, maxAngle: 3.05, stiffness: 0.65 }),
  Object.freeze({ a: P.PELVIS, b: P.L_KNEE, c: P.L_FOOT, minAngle: 0.70, maxAngle: 3.05, stiffness: 0.72 }),
  Object.freeze({ a: P.PELVIS, b: P.R_KNEE, c: P.R_FOOT, minAngle: 0.70, maxAngle: 3.05, stiffness: 0.72 }),
]);

export function createRagdollBody(id = 0) {
  return {
    id,
    active: false,
    sleeping: false,
    sleepTimer: 0,
    ageSec: 0,
    maxLifetimeSec: 12.0,
    fadeOutSec: 1.0,
    blendTimerSec: 0,
    blendDurationSec: 0.1,
    opacity: 1.0,
    variant: 0,
    kind: 'ped', // 'ped' | 'police' | 'player'
    sourceSlot: -1,
    heading: 0,
    pos: new Float32Array(PARTICLE_COUNT * 3),
    prevPos: new Float32Array(PARTICLE_COUNT * 3),
    startBoneWorldQuats: new Float32Array(PARTICLE_COUNT * 4),
    hasStartPose: false,
  };
}

export function initRagdollPoseFromTransform(body, worldX, worldY, worldZ, heading, vx = 0, vy = 0, vz = 0, fixedDt = 1 / 60) {
  const sinH = Math.sin(heading);
  const cosH = Math.cos(heading);
  const dxStep = vx * fixedDt;
  const dyStep = vy * fixedDt;
  const dzStep = vz * fixedDt;

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const rest = REST_POSITIONS[i];
    const rx = rest[0];
    const ry = rest[1];
    const rz = rest[2];
    const px = worldX + cosH * rx + sinH * rz;
    const py = worldY + ry;
    const pz = worldZ - sinH * rx + cosH * rz;
    const o = i * 3;
    body.pos[o] = px;
    body.pos[o + 1] = py;
    body.pos[o + 2] = pz;
    body.prevPos[o] = px - dxStep;
    body.prevPos[o + 1] = py - dyStep;
    body.prevPos[o + 2] = pz - dzStep;
  }

  body.heading = heading;
  body.sleeping = false;
  body.sleepTimer = 0;
  body.ageSec = 0;
  body.blendTimerSec = 0;
  body.opacity = 1.0;
}
