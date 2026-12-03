/**
 * Pure quaternion & bone-pose solver mapping the 14 Verlet ragdoll particles onto
 * character-medium.glb bone transforms with smooth 0.1 s pose blending and zero allocations.
 * Zero DOM, zero WebGL, zero Math.random().
 */

import { RAGDOLL_PARTICLES } from './ragdoll-skeleton.js';

export const RAGDOLL_BONE_NAMES = Object.freeze([
  'Hips',
  'Neck',
  'LeftArm',
  'LeftForeArm',
  'RightArm',
  'RightForeArm',
  'LeftUpLeg',
  'LeftLeg',
  'RightUpLeg',
  'RightLeg',
]);

export const RIGID_BIND_BONE_NAMES = Object.freeze([
  'Spine',
  'Chest',
  'UpperChest',
  'Head',
  'LeftShoulder',
  'RightShoulder',
  'LeftHand',
  'RightHand',
  'LeftFoot',
  'RightFoot',
]);

const P = RAGDOLL_PARTICLES;

// Local hip offsets relative to Hips in character-medium.glb at scale 0.47
const L_HIP_LOCAL_X = 0.095;
const L_HIP_LOCAL_Y = 0.027;
const R_HIP_LOCAL_X = -0.095;
const R_HIP_LOCAL_Y = 0.027;

export function quatNormalize(out, qx, qy, qz, qw) {
  const len = Math.hypot(qx, qy, qz, qw);
  if (len < 1e-7) {
    out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 1;
    return out;
  }
  const inv = 1 / len;
  out[0] = qx * inv; out[1] = qy * inv; out[2] = qz * inv; out[3] = qw * inv;
  return out;
}

export function quatMul(out, ax, ay, az, aw, bx, by, bz, bw) {
  out[0] = ax * bw + aw * bx + ay * bz - az * by;
  out[1] = ay * bw + aw * by + az * bx - ax * bz;
  out[2] = az * bw + aw * bz + ax * by - ay * bx;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
  return out;
}

export function quatRotateVec(out, qx, qy, qz, qw, vx, vy, vz) {
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  out[0] = vx + qw * tx + (qy * tz - qz * ty);
  out[1] = vy + qw * ty + (qz * tx - qx * tz);
  out[2] = vz + qw * tz + (qx * ty - qy * tx);
  return out;
}

export function quatFromBasis(out, xx, xy, xz, yx, yy, yz, zx, zy, zz) {
  const trace = xx + yy + zz;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1.0);
    out[3] = 0.25 / s;
    out[0] = (yz - zy) * s;
    out[1] = (zx - xz) * s;
    out[2] = (xy - yx) * s;
  } else if (xx > yy && xx > zz) {
    const s = 2.0 * Math.sqrt(1.0 + xx - yy - zz);
    out[3] = (yz - zy) / s;
    out[0] = 0.25 * s;
    out[1] = (yx + xy) / s;
    out[2] = (zx + xz) / s;
  } else if (yy > zz) {
    const s = 2.0 * Math.sqrt(1.0 + yy - xx - zz);
    out[3] = (zx - xz) / s;
    out[0] = (yx + xy) / s;
    out[1] = 0.25 * s;
    out[2] = (zy + yz) / s;
  } else {
    const s = 2.0 * Math.sqrt(1.0 + zz - xx - yy);
    out[3] = (xy - yx) / s;
    out[0] = (zx + xz) / s;
    out[1] = (zy + yz) / s;
    out[2] = 0.25 * s;
  }
  return quatNormalize(out, out[0], out[1], out[2], out[3]);
}

export function quatFromUnitVectors(out, fx, fy, fz, tx, ty, tz) {
  let dot = fx * tx + fy * ty + fz * tz;
  if (dot < -0.999999) {
    let ax = -fz, ay = 0, az = fx;
    if (Math.hypot(ax, ay, az) < 1e-5) { ax = 0; ay = -fz; az = fy; }
    const inv = 1 / Math.hypot(ax, ay, az);
    out[0] = ax * inv; out[1] = ay * inv; out[2] = az * inv; out[3] = 0;
    return out;
  }
  if (dot > 0.999999) {
    out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 1;
    return out;
  }
  const cx = fy * tz - fz * ty;
  const cy = fz * tx - fx * tz;
  const cz = fx * ty - fy * tx;
  return quatNormalize(out, cx, cy, cz, 1 + dot);
}

export function quatSlerp(out, ax, ay, az, aw, bx, by, bz, bw, t) {
  if (t <= 0) { out[0] = ax; out[1] = ay; out[2] = az; out[3] = aw; return out; }
  if (t >= 1) { out[0] = bx; out[1] = by; out[2] = bz; out[3] = bw; return out; }
  let dot = ax * bx + ay * by + az * bz + aw * bw;
  if (dot < 0) {
    bx = -bx; by = -by; bz = -bz; bw = -bw; dot = -dot;
  }
  if (dot > 0.9995) {
    return quatNormalize(
      out,
      ax + (bx - ax) * t,
      ay + (by - ay) * t,
      az + (bz - az) * t,
      aw + (bw - aw) * t
    );
  }
  const theta0 = Math.acos(Math.min(1, dot));
  const theta = theta0 * t;
  const sinTheta = Math.sin(theta);
  const sinTheta0 = Math.sin(theta0);
  const s0 = Math.cos(theta) - dot * (sinTheta / sinTheta0);
  const s1 = sinTheta / sinTheta0;
  out[0] = s0 * ax + s1 * bx;
  out[1] = s0 * ay + s1 * by;
  out[2] = s0 * az + s1 * bz;
  out[3] = s0 * aw + s1 * bw;
  return out;
}

export function createRagdollPoseScratch() {
  return {
    localQuats: new Float32Array(RAGDOLL_BONE_NAMES.length * 4),
    blendedQuats: new Float32Array(RAGDOLL_BONE_NAMES.length * 4),
    qHips: new Float32Array(4),
    qUpperChest: new Float32Array(4),
    qLShW: new Float32Array(4),
    qRShW: new Float32Array(4),
    qTmp1: new Float32Array(4),
    qTmp2: new Float32Array(4),
    qSwing: new Float32Array(4),
    qTargetW: new Float32Array(4),
    vTmp1: new Float32Array(3),
    vTmp2: new Float32Array(3),
  };
}

/**
 * Default bind local quaternions for character-medium.glb (with HipsCtrl identity).
 * When a Three.js scene is available, ragdoll-rig fills these directly from the loaded GLB;
 * this fallback matches the exact verified GLB local quaternions for pure Node testing.
 */
export function createDefaultBindQuats() {
  return {
    spineWorldOffset: [0, 0, 0, 1],
    bindLocalQuats: [
      [0, 0, 0, 1],                    // 0: Hips
      [0.077, 0, 0, 0.997],            // 1: Neck
      [0.084, 0.711, 0.061, 0.696],    // 2: LeftArm (local under LeftShoulder)
      [0.047, 0.013, 0.005, 0.999],    // 3: LeftForeArm
      [0.001, -0.965, 0.104, 0.241],   // 4: RightArm (local under RightShoulder)
      [0.001, -0.005, 0.047, 0.999],   // 5: RightForeArm
      [-0.997, -0.069, 0.021, 0.018],  // 6: LeftUpLeg
      [0.112, 0.012, -0.048, 0.992],   // 7: LeftLeg
      [-0.997, 0.069, 0.024, 0.021],   // 8: RightUpLeg
      [0.112, 0.012, -0.048, 0.992],   // 9: RightLeg
    ],
    leftShoulderWorldOffset: [-0.587, -0.411, -0.548, 0.432],
    rightShoulderWorldOffset: [0.658, -0.508, 0.460, 0.312],
  };
}

function solveSwingBone(outLocal4, parentWorld4, bindLocal4, sx, sy, sz, ex, ey, ez, scratch) {
  let dx = ex - sx, dy = ey - sy, dz = ez - sz;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-5) {
    outLocal4[0] = bindLocal4[0]; outLocal4[1] = bindLocal4[1];
    outLocal4[2] = bindLocal4[2]; outLocal4[3] = bindLocal4[3];
    return parentWorld4;
  }
  const inv = 1 / len;
  dx *= inv; dy *= inv; dz *= inv;

  const qRefW = quatMul(
    scratch.qTmp1,
    parentWorld4[0], parentWorld4[1], parentWorld4[2], parentWorld4[3],
    bindLocal4[0], bindLocal4[1], bindLocal4[2], bindLocal4[3]
  );
  const curY = quatRotateVec(scratch.vTmp1, qRefW[0], qRefW[1], qRefW[2], qRefW[3], 0, 1, 0);
  const qSw = quatFromUnitVectors(scratch.qSwing, curY[0], curY[1], curY[2], dx, dy, dz);
  const qTgtW = quatMul(
    scratch.qTargetW,
    qSw[0], qSw[1], qSw[2], qSw[3],
    qRefW[0], qRefW[1], qRefW[2], qRefW[3]
  );
  // local = conj(parentW) * targetW
  quatMul(
    outLocal4,
    -parentWorld4[0], -parentWorld4[1], -parentWorld4[2], parentWorld4[3],
    qTgtW[0], qTgtW[1], qTgtW[2], qTgtW[3]
  );
  return quatNormalize(outLocal4, outLocal4[0], outLocal4[1], outLocal4[2], outLocal4[3]);
}

/**
 * Computes all 10 driven local bone quaternions from the 14 particles and optionally blends
 * from body.startBoneWorldQuats over blendDurationSec (0.1 s). Zero allocations.
 */
export function computeRagdollBoneQuats(body, bindData, scratch) {
  const pos = body.pos;
  const px = pos[P.PELVIS * 3], py = pos[P.PELVIS * 3 + 1], pz = pos[P.PELVIS * 3 + 2];
  const cx = pos[P.CHEST * 3], cy = pos[P.CHEST * 3 + 1], cz = pos[P.CHEST * 3 + 2];
  const lsx = pos[P.L_SHOULDER * 3], lsy = pos[P.L_SHOULDER * 3 + 1], lsz = pos[P.L_SHOULDER * 3 + 2];
  const rsx = pos[P.R_SHOULDER * 3], rsy = pos[P.R_SHOULDER * 3 + 1], rsz = pos[P.R_SHOULDER * 3 + 2];

  // Y = normalize(chest - pelvis)
  let yx = cx - px, yy = cy - py, yz = cz - pz;
  const yLen = Math.hypot(yx, yy, yz) || 1;
  yx /= yLen; yy /= yLen; yz /= yLen;

  // X_raw = leftShoulder - rightShoulder, Z = normalize(X_raw x Y)
  const rx = lsx - rsx, ry = lsy - rsy, rz = lsz - rsz;
  let zx = ry * yz - rz * yy;
  let zy = rz * yx - rx * yz;
  let zz = rx * yy - ry * yx;
  let zLen = Math.hypot(zx, zy, zz);
  if (zLen < 1e-5) {
    zx = 0; zy = 0; zz = 1;
    zLen = 1;
  }
  zx /= zLen; zy /= zLen; zz /= zLen;

  // X = Y x Z
  const xx = yy * zz - yz * zy;
  const xy = yz * zx - yx * zz;
  const xz = yx * zy - yy * zx;

  const qHips = quatFromBasis(scratch.qHips, xx, xy, xz, yx, yy, yz, zx, zy, zz);
  const out = scratch.localQuats;
  out[0] = qHips[0]; out[1] = qHips[1]; out[2] = qHips[2]; out[3] = qHips[3];

  const qUp = quatMul(
    scratch.qUpperChest,
    qHips[0], qHips[1], qHips[2], qHips[3],
    bindData.spineWorldOffset[0], bindData.spineWorldOffset[1], bindData.spineWorldOffset[2], bindData.spineWorldOffset[3]
  );

  // 1: Neck -> Head
  solveSwingBone(
    scratch.qTmp2, qUp, bindData.bindLocalQuats[1],
    pos[P.NECK * 3], pos[P.NECK * 3 + 1], pos[P.NECK * 3 + 2],
    pos[P.HEAD * 3], pos[P.HEAD * 3 + 1], pos[P.HEAD * 3 + 2],
    scratch
  );
  out[4] = scratch.qTmp2[0]; out[5] = scratch.qTmp2[1]; out[6] = scratch.qTmp2[2]; out[7] = scratch.qTmp2[3];

  // Left Shoulder world = qUp * leftShoulderOffset
  const qLShW = quatMul(
    scratch.qLShW,
    qUp[0], qUp[1], qUp[2], qUp[3],
    bindData.leftShoulderWorldOffset[0], bindData.leftShoulderWorldOffset[1],
    bindData.leftShoulderWorldOffset[2], bindData.leftShoulderWorldOffset[3]
  );
  // 2: LeftArm (L_SHOULDER -> L_ELBOW)
  solveSwingBone(
    scratch.qTmp2, qLShW, bindData.bindLocalQuats[2],
    lsx, lsy, lsz,
    pos[P.L_ELBOW * 3], pos[P.L_ELBOW * 3 + 1], pos[P.L_ELBOW * 3 + 2],
    scratch
  );
  out[8] = scratch.qTmp2[0]; out[9] = scratch.qTmp2[1]; out[10] = scratch.qTmp2[2]; out[11] = scratch.qTmp2[3];
  const qLArmW = quatMul(
    scratch.qTmp1, qLShW[0], qLShW[1], qLShW[2], qLShW[3], out[8], out[9], out[10], out[11]
  );
  // 3: LeftForeArm (L_ELBOW -> L_HAND)
  solveSwingBone(
    scratch.qTmp2, qLArmW, bindData.bindLocalQuats[3],
    pos[P.L_ELBOW * 3], pos[P.L_ELBOW * 3 + 1], pos[P.L_ELBOW * 3 + 2],
    pos[P.L_HAND * 3], pos[P.L_HAND * 3 + 1], pos[P.L_HAND * 3 + 2],
    scratch
  );
  out[12] = scratch.qTmp2[0]; out[13] = scratch.qTmp2[1]; out[14] = scratch.qTmp2[2]; out[15] = scratch.qTmp2[3];

  // Right Shoulder world = qUp * rightShoulderOffset
  const qRShW = quatMul(
    scratch.qRShW,
    qUp[0], qUp[1], qUp[2], qUp[3],
    bindData.rightShoulderWorldOffset[0], bindData.rightShoulderWorldOffset[1],
    bindData.rightShoulderWorldOffset[2], bindData.rightShoulderWorldOffset[3]
  );
  // 4: RightArm (R_SHOULDER -> R_ELBOW)
  solveSwingBone(
    scratch.qTmp2, qRShW, bindData.bindLocalQuats[4],
    rsx, rsy, rsz,
    pos[P.R_ELBOW * 3], pos[P.R_ELBOW * 3 + 1], pos[P.R_ELBOW * 3 + 2],
    scratch
  );
  out[16] = scratch.qTmp2[0]; out[17] = scratch.qTmp2[1]; out[18] = scratch.qTmp2[2]; out[19] = scratch.qTmp2[3];
  const qRArmW = quatMul(
    scratch.qTmp1, qRShW[0], qRShW[1], qRShW[2], qRShW[3], out[16], out[17], out[18], out[19]
  );
  // 5: RightForeArm (R_ELBOW -> R_HAND)
  solveSwingBone(
    scratch.qTmp2, qRArmW, bindData.bindLocalQuats[5],
    pos[P.R_ELBOW * 3], pos[P.R_ELBOW * 3 + 1], pos[P.R_ELBOW * 3 + 2],
    pos[P.R_HAND * 3], pos[P.R_HAND * 3 + 1], pos[P.R_HAND * 3 + 2],
    scratch
  );
  out[20] = scratch.qTmp2[0]; out[21] = scratch.qTmp2[1]; out[22] = scratch.qTmp2[2]; out[23] = scratch.qTmp2[3];

  // 6: LeftUpLeg (hipOffset -> L_KNEE), 7: LeftLeg (L_KNEE -> L_FOOT)
  const lHip = quatRotateVec(scratch.vTmp2, qHips[0], qHips[1], qHips[2], qHips[3], L_HIP_LOCAL_X, L_HIP_LOCAL_Y, 0);
  solveSwingBone(
    scratch.qTmp2, qHips, bindData.bindLocalQuats[6],
    px + lHip[0], py + lHip[1], pz + lHip[2],
    pos[P.L_KNEE * 3], pos[P.L_KNEE * 3 + 1], pos[P.L_KNEE * 3 + 2],
    scratch
  );
  out[24] = scratch.qTmp2[0]; out[25] = scratch.qTmp2[1]; out[26] = scratch.qTmp2[2]; out[27] = scratch.qTmp2[3];
  const qLThighW = quatMul(
    scratch.qTmp1, qHips[0], qHips[1], qHips[2], qHips[3], out[24], out[25], out[26], out[27]
  );
  solveSwingBone(
    scratch.qTmp2, qLThighW, bindData.bindLocalQuats[7],
    pos[P.L_KNEE * 3], pos[P.L_KNEE * 3 + 1], pos[P.L_KNEE * 3 + 2],
    pos[P.L_FOOT * 3], pos[P.L_FOOT * 3 + 1], pos[P.L_FOOT * 3 + 2],
    scratch
  );
  out[28] = scratch.qTmp2[0]; out[29] = scratch.qTmp2[1]; out[30] = scratch.qTmp2[2]; out[31] = scratch.qTmp2[3];

  // 8: RightUpLeg (hipOffset -> R_KNEE), 9: RightLeg (R_KNEE -> R_FOOT)
  const rHip = quatRotateVec(scratch.vTmp2, qHips[0], qHips[1], qHips[2], qHips[3], R_HIP_LOCAL_X, R_HIP_LOCAL_Y, 0);
  solveSwingBone(
    scratch.qTmp2, qHips, bindData.bindLocalQuats[8],
    px + rHip[0], py + rHip[1], pz + rHip[2],
    pos[P.R_KNEE * 3], pos[P.R_KNEE * 3 + 1], pos[P.R_KNEE * 3 + 2],
    scratch
  );
  out[32] = scratch.qTmp2[0]; out[33] = scratch.qTmp2[1]; out[34] = scratch.qTmp2[2]; out[35] = scratch.qTmp2[3];
  const qRThighW = quatMul(
    scratch.qTmp1, qHips[0], qHips[1], qHips[2], qHips[3], out[32], out[33], out[34], out[35]
  );
  solveSwingBone(
    scratch.qTmp2, qRThighW, bindData.bindLocalQuats[9],
    pos[P.R_KNEE * 3], pos[P.R_KNEE * 3 + 1], pos[P.R_KNEE * 3 + 2],
    pos[P.R_FOOT * 3], pos[P.R_FOOT * 3 + 1], pos[P.R_FOOT * 3 + 2],
    scratch
  );
  out[36] = scratch.qTmp2[0]; out[37] = scratch.qTmp2[1]; out[38] = scratch.qTmp2[2]; out[39] = scratch.qTmp2[3];

  const blendDur = body.blendDurationSec > 0 ? body.blendDurationSec : 0.1;
  const alpha = body.hasStartPose ? Math.min(1, Math.max(0, body.blendTimerSec / blendDur)) : 1;
  if (alpha < 1) {
    const start = body.startBoneWorldQuats;
    const blended = scratch.blendedQuats;
    for (let b = 0; b < RAGDOLL_BONE_NAMES.length; b++) {
      const o = b * 4;
      quatSlerp(
        scratch.qTmp2,
        start[o], start[o + 1], start[o + 2], start[o + 3],
        out[o], out[o + 1], out[o + 2], out[o + 3],
        alpha
      );
      blended[o] = scratch.qTmp2[0]; blended[o + 1] = scratch.qTmp2[1];
      blended[o + 2] = scratch.qTmp2[2]; blended[o + 3] = scratch.qTmp2[3];
    }
    return blended;
  }
  return out;
}
