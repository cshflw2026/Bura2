/**
 * Original low-poly weapon meshes, procedural right-arm aim pose, and strictly capped
 * pooled combat effects (1-frame muzzle flash sprites, tracer lines, neutral dust puffs).
 * Zero per-frame heap allocations, zero blood/gore.
 */

import * as THREE from 'three';

const _upY = new THREE.Vector3(0, 1, 0);
const _targetModelDir = new THREE.Vector3();
const _targetLocalDir = new THREE.Vector3();
const _shoulderWorldQuat = new THREE.Quaternion();
const _modelWorldQuat = new THREE.Quaternion();
const _invShoulderQuat = new THREE.Quaternion();
const _qArmTarget = new THREE.Quaternion();
const _qForeTarget = new THREE.Quaternion(0, 0, 0.05, 0.9987).normalize();
const _qHandTarget = new THREE.Quaternion(0, 0.14, 0, 0.9901).normalize();

let _sharedMetalMat = null;
let _sharedGripMat = null;
let _sharedTrimMat = null;
let _sharedFlashTex = null;
let _sharedDustTex = null;

function ensureSharedMaterials() {
  if (_sharedMetalMat) return;
  _sharedMetalMat = new THREE.MeshStandardMaterial({ color: 0x39434d, roughness: 0.34, metalness: 0.72 });
  _sharedGripMat = new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.78, metalness: 0.12 });
  _sharedTrimMat = new THREE.MeshStandardMaterial({ color: 0x7c6850, roughness: 0.55, metalness: 0.28 });
}

export function createWeaponSocketForCharacter(model) {
  ensureSharedMaterials();
  const socket = new THREE.Group();
  // Rotate so weapon +Z barrel aligns with RightHand +Y (fingers) and -Y grip sits in RightHand +Z (palm)
  socket.rotation.x = -Math.PI * 0.5;
  socket.position.set(0.0, 0.24, 0.05);

  const pistol = new THREE.Group();
  const pSlide = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.13, 0.46), _sharedMetalMat);
  pSlide.position.set(0, 0.08, 0.10);
  const pGrip = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.26, 0.14), _sharedGripMat);
  pGrip.position.set(0, -0.08, -0.05);
  pGrip.rotation.x = -0.22;
  const pBarrel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.10), _sharedGripMat);
  pBarrel.position.set(0, 0.08, 0.35);
  pistol.add(pSlide, pGrip, pBarrel);

  const smg = new THREE.Group();
  const sBody = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.18, 0.72), _sharedMetalMat);
  sBody.position.set(0, 0.08, 0.16);
  const sStock = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.14, 0.26), _sharedTrimMat);
  sStock.position.set(0, 0.06, -0.26);
  const sGrip = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.26, 0.13), _sharedGripMat);
  sGrip.position.set(0, -0.09, -0.02);
  sGrip.rotation.x = -0.2;
  const sMag = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 0.11), _sharedGripMat);
  sMag.position.set(0, -0.14, 0.24);
  sMag.rotation.x = 0.18;
  const sShroud = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.24), _sharedGripMat);
  sShroud.position.set(0, 0.08, 0.60);
  smg.add(sBody, sStock, sGrip, sMag, sShroud);
  smg.visible = false;

  socket.add(pistol, smg);

  const hand = model.getObjectByName('RightHand');
  if (hand) {
    hand.add(socket);
  } else {
    socket.position.set(-0.35, 2.4, 0.55);
    socket.rotation.set(0, 0, 0);
    model.add(socket);
  }

  return {
    socket,
    pistol,
    smg,
    rightShoulder: model.getObjectByName('RightShoulder'),
    rightArm: model.getObjectByName('RightArm'),
    rightForeArm: model.getObjectByName('RightForeArm'),
    rightHand: hand,
    setWeapon(weaponId) {
      const isSmg = weaponId === 'smg';
      pistol.visible = !isSmg;
      smg.visible = isSmg;
    },
  };
}

export function applyProceduralArmRaise(rigRefs, model, armRaiseT, pitchRad = 0) {
  if (!rigRefs || !rigRefs.rightArm || !rigRefs.rightShoulder || armRaiseT <= 0.01) return;
  const t = armRaiseT > 1 ? 1 : armRaiseT;

  model.updateMatrixWorld(true);
  model.getWorldQuaternion(_modelWorldQuat);
  rigRefs.rightShoulder.getWorldQuaternion(_shoulderWorldQuat);

  // World-aligned forward direction in model-root space (+Z forward, slight inward aim toward crosshair)
  const clampedPitch = Math.max(-0.45, Math.min(0.45, pitchRad));
  _targetModelDir.set(0.14, 0.06 - clampedPitch * 0.75, 1.0).normalize();
  _targetModelDir.applyQuaternion(_modelWorldQuat);

  _invShoulderQuat.copy(_shoulderWorldQuat).invert();
  _targetLocalDir.copy(_targetModelDir).applyQuaternion(_invShoulderQuat).normalize();

  _qArmTarget.setFromUnitVectors(_upY, _targetLocalDir);
  rigRefs.rightArm.quaternion.slerp(_qArmTarget, t);

  if (rigRefs.rightForeArm) {
    rigRefs.rightForeArm.quaternion.slerp(_qForeTarget, t * 0.85);
  }
  if (rigRefs.rightHand) {
    rigRefs.rightHand.quaternion.slerp(_qHandTarget, t * 0.55);
  }
}

function getFlashTexture() {
  if (_sharedFlashTex) return _sharedFlashTex;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255, 252, 230, 1.0)');
  g.addColorStop(0.35, 'rgba(255, 206, 108, 0.9)');
  g.addColorStop(0.75, 'rgba(255, 148, 52, 0.35)');
  g.addColorStop(1, 'rgba(255, 120, 30, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  _sharedFlashTex = new THREE.CanvasTexture(canvas);
  _sharedFlashTex.colorSpace = THREE.SRGBColorSpace;
  return _sharedFlashTex;
}

function getDustTexture() {
  if (_sharedDustTex) return _sharedDustTex;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(226, 214, 194, 0.85)');
  g.addColorStop(0.55, 'rgba(210, 198, 178, 0.42)');
  g.addColorStop(1, 'rgba(200, 190, 172, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  _sharedDustTex = new THREE.CanvasTexture(canvas);
  _sharedDustTex.colorSpace = THREE.SRGBColorSpace;
  return _sharedDustTex;
}

export const COMBAT_FX_CAPS = Object.freeze({
  flashes: 8,
  tracers: 14,
  dustPuffs: 18,
});

export function createCombatFxPool(scene) {
  const flashTex = getFlashTexture();
  const dustTex = getDustTexture();

  const flashes = [];
  for (let i = 0; i < COMBAT_FX_CAPS.flashes; i++) {
    const mat = new THREE.SpriteMaterial({
      map: flashTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    sprite.scale.setScalar(0.45);
    scene.add(sprite);
    flashes.push({ sprite, framesLeft: 0 });
  }

  const tracers = [];
  for (let i = 0; i < COMBAT_FX_CAPS.tracers; i++) {
    const geo = new THREE.BufferGeometry();
    const verts = new Float32Array(6);
    const posAttr = new THREE.BufferAttribute(verts, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    const mat = new THREE.LineBasicMaterial({
      color: 0xffe4a0,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const line = new THREE.Line(geo, mat);
    line.visible = false;
    line.frustumCulled = false;
    scene.add(line);
    tracers.push({ line, posAttr, mat, life: 0, maxLife: 0.07 });
  }

  const puffs = [];
  for (let i = 0; i < COMBAT_FX_CAPS.dustPuffs; i++) {
    const mat = new THREE.SpriteMaterial({
      map: dustTex,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    scene.add(sprite);
    puffs.push({ sprite, mat, life: 0, maxLife: 0.30, baseScale: 0.35 });
  }

  let flashCursor = 0;
  let tracerCursor = 0;
  let puffCursor = 0;

  return {
    spawnMuzzleFlash(x, y, z, scale = 0.42) {
      const slot = flashes[flashCursor];
      flashCursor = (flashCursor + 1) % flashes.length;
      slot.sprite.position.set(x, y, z);
      slot.sprite.scale.setScalar(scale);
      slot.sprite.visible = true;
      slot.framesLeft = 1; // Strictly visible for max 1 rendered frame at 60 fps
    },

    spawnTracer(x0, y0, z0, x1, y1, z1) {
      const slot = tracers[tracerCursor];
      tracerCursor = (tracerCursor + 1) % tracers.length;
      slot.posAttr.setXYZ(0, x0, y0, z0);
      slot.posAttr.setXYZ(1, x1, y1, z1);
      slot.posAttr.needsUpdate = true;
      slot.line.visible = true;
      slot.life = slot.maxLife;
      slot.mat.opacity = 0.85;
    },

    spawnImpactDust(x, y, z, scale = 0.38) {
      const slot = puffs[puffCursor];
      puffCursor = (puffCursor + 1) % puffs.length;
      slot.sprite.position.set(x, y, z);
      slot.baseScale = scale;
      slot.sprite.scale.setScalar(scale);
      slot.sprite.visible = true;
      slot.life = slot.maxLife;
      slot.mat.opacity = 0.72;
    },

    step(dt) {
      for (let i = 0; i < flashes.length; i++) {
        const f = flashes[i];
        if (!f.sprite.visible) continue;
        if (f.framesLeft <= 0) {
          f.sprite.visible = false;
        } else {
          f.framesLeft -= 1;
        }
      }
      for (let i = 0; i < tracers.length; i++) {
        const tr = tracers[i];
        if (!tr.line.visible) continue;
        tr.life -= dt;
        if (tr.life <= 0) {
          tr.line.visible = false;
        } else {
          tr.mat.opacity = (tr.life / tr.maxLife) * 0.85;
        }
      }
      for (let i = 0; i < puffs.length; i++) {
        const pf = puffs[i];
        if (!pf.sprite.visible) continue;
        pf.life -= dt;
        if (pf.life <= 0) {
          pf.sprite.visible = false;
        } else {
          const prog = 1 - pf.life / pf.maxLife;
          pf.sprite.scale.setScalar(pf.baseScale * (1 + prog * 1.4));
          pf.mat.opacity = 0.72 * (1 - prog);
        }
      }
    },

    reset() {
      for (let i = 0; i < flashes.length; i++) { flashes[i].sprite.visible = false; flashes[i].framesLeft = 0; }
      for (let i = 0; i < tracers.length; i++) { tracers[i].line.visible = false; tracers[i].life = 0; }
      for (let i = 0; i < puffs.length; i++) { puffs[i].sprite.visible = false; puffs[i].life = 0; }
    },
  };
}
