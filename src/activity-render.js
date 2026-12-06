/**
 * 3D pooled visuals for repeatable daily activities:
 * - Street Race start grid, checkpoint rings + arrow, finish portal, 2 pooled rival cars
 * - Fish Market Contract Board prop & active contract delivery beacon
 * - 3 sidewalk Kiosk Shopfronts & 3 animated clerks with hands-up pose
 * Zero per-frame heap allocations.
 */

import * as THREE from 'three';
import { VEHICLE_CATALOG, getVehicleSpec } from './vehicles.js';
import { createFootShadowTexture } from './player-rig.js';
import { cloneSkinnedHierarchy } from './agent-pools.js';
import { STREET_RACE_CONFIG, RACE_STATES } from './street-race.js';
import { CONTRACTS_CONFIG, CONTRACT_STATES, getActiveContractTarget } from './delivery-contracts.js';
import { STORE_KIOSKS, STORE_STATES } from './store-robbery.js';
import { t } from './i18n.js';

const RIVAL_CAR_IDS = ['hatchback', 'sedan', 'sports', 'starter'];
const _upY = new THREE.Vector3(0, 1, 0);
const _dirTmp = new THREE.Vector3();
const _qShoulderInv = new THREE.Quaternion();
const _qModelWorld = new THREE.Quaternion();
const _qShWorld = new THREE.Quaternion();
const _qRaiseTmp = new THREE.Quaternion();

function makeSignTexture(bgHex, borderHex, textStr, textHex = '#faf5eb') {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bgHex; ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = borderHex; ctx.lineWidth = 4; ctx.strokeRect(3, 3, 250, 58);
  ctx.fillStyle = textHex; ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(textStr, 128, 34);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
}

function makeCheckerTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 32;
  const ctx = c.getContext('2d');
  for (let y = 0; y < 2; y++) for (let x = 0; x < 8; x++) {
    ctx.fillStyle = (x + y) % 2 === 0 ? '#faf6ec' : '#18222e';
    ctx.fillRect(x * 16, y * 16, 16, 16);
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
}

function createClerkApronMaterial(sourceImg) {
  const w = sourceImg.width || 512;
  const h = sourceImg.height || 512;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(sourceImg, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  for (let py = 0; py < h; py++) {
    const ny = py / h;
    for (let px = 0; px < w; px++) {
      const nx = px / w;
      const i = (py * w + px) * 4;
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const inFace = nx > 0.22 && nx < 0.42 && ny > 0.15 && ny < 0.32;
      if (ny < 0.48 && !inFace && r < 95 && g < 60 && b < 50) {
        d[i] = 48; d[i + 1] = 34; d[i + 2] = 24;
      } else if (ny >= 0.48 && nx > 0.58 && b > r + 15 && g > r + 10) {
        const l = (0.3 * r + 0.59 * g + 0.11 * b) / 80;
        d[i] = Math.min(255, Math.round(38 * l)); d[i + 1] = Math.min(255, Math.round(52 * l)); d[i + 2] = Math.min(255, Math.round(72 * l));
      } else if (ny >= 0.48 && nx < 0.60 && ((r > 180 && g < 145) || (r > 195 && g > 195 && b > 195 && nx < 0.50))) {
        d[i] = 22; d[i + 1] = 148; d[i + 2] = 136;
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false; tex.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.74, metalness: 0.04 });
}

function applyHandsUpPose(clerkSlot, raiseT) {
  if (raiseT <= 0.02 || !clerkSlot.model) return;
  const tBlend = Math.min(1, raiseT);
  clerkSlot.model.updateMatrixWorld(true);
  clerkSlot.model.getWorldQuaternion(_qModelWorld);
  const pairs = [
    [clerkSlot.leftShoulder, clerkSlot.leftArm, -0.35],
    [clerkSlot.rightShoulder, clerkSlot.rightArm, 0.35],
  ];
  for (let i = 0; i < pairs.length; i++) {
    const [sh, arm, sideX] = pairs[i];
    if (!sh || !arm) continue;
    sh.getWorldQuaternion(_qShWorld);
    _qShoulderInv.copy(_qShWorld).invert();
    _dirTmp.set(sideX, 0.92, 0.32).normalize().applyQuaternion(_qModelWorld).applyQuaternion(_qShoulderInv).normalize();
    _qRaiseTmp.setFromUnitVectors(_upY, _dirTmp);
    arm.quaternion.slerp(_qRaiseTmp, tBlend);
  }
}

function buildRivalCarSlot({ scene, carGltfs, lampGeo, headlightMat, tailDimMat, shadowGeo, shadowMat }) {
  const root = new THREE.Group();
  root.visible = false;
  const subRigs = {};
  for (let i = 0; i < RIVAL_CAR_IDS.length; i++) {
    const id = RIVAL_CAR_IDS[i];
    const spec = VEHICLE_CATALOG[id];
    const model = carGltfs[id].scene.clone(true);
    model.scale.setScalar(spec.scale);
    model.visible = false;
    const bodyMeshes = [];
    model.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true;
        if (o.name === 'body' || o.name === 'spoiler' || /wheel/i.test(o.name)) bodyMeshes.push(o);
      }
    });
    const r = spec.rig;
    const hlL = new THREE.Mesh(lampGeo, headlightMat); hlL.position.set(r.hlX, r.hlY, r.hlZ);
    const hlR = new THREE.Mesh(lampGeo, headlightMat); hlR.position.set(-r.hlX, r.hlY, r.hlZ);
    const tlL = new THREE.Mesh(lampGeo, tailDimMat); tlL.position.set(r.tlX, r.tlY, r.tlZ);
    const tlR = new THREE.Mesh(lampGeo, tailDimMat); tlR.position.set(-r.tlX, r.tlY, r.tlZ);
    model.add(hlL, hlR, tlL, tlR);
    root.add(model);
    subRigs[id] = {
      model, bodyMeshes, tlL, tlR,
      wheels: [
        model.getObjectByName('wheel-front-left'), model.getObjectByName('wheel-front-right'),
        model.getObjectByName('wheel-back-left'), model.getObjectByName('wheel-back-right'),
      ],
    };
  }
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.018;
  root.add(shadow);
  scene.add(root);
  return { root, shadow, subRigs, activeId: '', activeSub: null, lastMatKey: '', appliedBrake: false };
}

function addBoxMesh(g, w, h, d, mat, x, y, z, shadow = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = shadow; m.receiveShadow = shadow;
  g.add(m);
  return m;
}

function buildKioskBooth(spec, kioskSignMat, awningMat, counterMat, plasterMat, trimMat) {
  const g = new THREE.Group();
  g.position.set(spec.x, spec.y, spec.z);
  g.rotation.y = spec.heading;
  addBoxMesh(g, 2.6, 2.35, 0.24, plasterMat, 0, 1.18, -1.02);
  addBoxMesh(g, 0.22, 2.35, 1.55, plasterMat, -1.19, 1.18, -0.36);
  addBoxMesh(g, 0.22, 2.35, 1.55, plasterMat, 1.19, 1.18, -0.36);
  addBoxMesh(g, 2.6, 0.92, 0.36, counterMat, 0, 0.46, 0.28);
  addBoxMesh(g, 2.72, 0.08, 0.56, trimMat, 0, 0.94, 0.32);
  addBoxMesh(g, 2.74, 0.42, 1.88, plasterMat, 0, 2.38, -0.18);
  const awning = addBoxMesh(g, 2.84, 0.14, 1.05, awningMat, 0, 2.15, 0.72);
  awning.rotation.x = 0.22;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 0.40), kioskSignMat);
  sign.position.set(0, 2.42, 0.77);
  addBoxMesh(g, 0.32, 0.22, 0.24, trimMat, 0.68, 1.09, 0.30, false);
  addBoxMesh(g, 0.54, 0.56, 0.44, new THREE.MeshStandardMaterial({ color: 0x357a94, roughness: 0.45 }), -0.78, 0.28, -0.68, false);
  g.add(sign);
  return g;
}

function buildNoticeBoard(signMat, plasterMat) {
  const g = new THREE.Group();
  g.position.set(CONTRACTS_CONFIG.boardX, 0.12, CONTRACTS_CONFIG.boardZ);
  g.rotation.y = Math.PI * 0.5;
  const legMat = new THREE.MeshStandardMaterial({ color: 0x5c3e26, roughness: 0.85 });
  addBoxMesh(g, 0.11, 2.15, 0.11, legMat, -0.85, 1.07, 0);
  addBoxMesh(g, 0.11, 2.15, 0.11, legMat, 0.85, 1.07, 0);
  addBoxMesh(g, 1.82, 1.15, 0.09, plasterMat, 0, 1.48, 0);
  addBoxMesh(g, 1.62, 0.86, 0.11, new THREE.MeshStandardMaterial({ color: 0xb98b58, roughness: 0.92 }), 0, 1.42, 0.01, false);
  const paperColors = [0xf7eed8, 0xffe49e, 0xd8f3ec];
  for (let i = 0; i < 3; i++) {
    const note = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.52), new THREE.MeshBasicMaterial({ color: paperColors[i], side: THREE.DoubleSide }));
    note.position.set(-0.48 + i * 0.48, 1.40, 0.07);
    note.rotation.z = (i - 1) * 0.07;
    g.add(note);
  }
  const header = new THREE.Mesh(new THREE.PlaneGeometry(1.32, 0.30), signMat);
  header.position.set(0, 1.98, 0.06);
  const headerBack = header.clone(); headerBack.position.z = -0.06; headerBack.rotation.y = Math.PI;
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.95, 1.25, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x1ac2b4, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false, fog: false })
  );
  ring.position.y = 0.05;
  g.add(header, headerBack, ring);
  return { root: g, ringMat: ring.material };
}

export function getActivitySidewalkColliders() {
  const circles = [{ x: CONTRACTS_CONFIG.boardX, z: CONTRACTS_CONFIG.boardZ, r: 0.65 }];
  for (let i = 0; i < STORE_KIOSKS.length; i++) {
    const s = STORE_KIOSKS[i];
    const sinH = Math.sin(s.heading), cosH = Math.cos(s.heading);
    circles.push(
      { x: s.x - sinH * 0.45, z: s.z - cosH * 0.45, r: 0.85 },
      { x: s.x + sinH * 0.25, z: s.z + cosH * 0.25, r: 0.70 }
    );
  }
  return circles;
}

export function buildActivityRender({ scene, carGltfs, paintBank, charGltf, idleGltf, skinTex }) {
  const checkerMat = new THREE.MeshBasicMaterial({ map: makeCheckerTexture(), side: THREE.DoubleSide });
  const startGrid = new THREE.Group();
  startGrid.position.set(STREET_RACE_CONFIG.startZoneX, 0.03, STREET_RACE_CONFIG.startZoneZ);
  const startLine = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.2), checkerMat); startLine.rotation.x = -Math.PI / 2;
  const startRing = new THREE.Mesh(new THREE.RingGeometry(2.1, 2.55, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf5c542, transparent: true, opacity: 0.84, side: THREE.DoubleSide, depthWrite: false, fog: false }));
  startRing.position.y = 0.02;
  const pylonMat = new THREE.MeshStandardMaterial({ color: 0xf5b820, roughness: 0.4, metalness: 0.15 });
  const pyL = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 2.2, 10), pylonMat); pyL.position.set(-2.45, 1.1, 0);
  const pyR = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 2.2, 10), pylonMat); pyR.position.set(2.45, 1.1, 0);
  startGrid.add(startLine, startRing, pyL, pyR); scene.add(startGrid);

  const cpGroup = new THREE.Group(); cpGroup.visible = false;
  const cpRingMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false });
  const cpRing = new THREE.Mesh(new THREE.RingGeometry(3.4, 4.3, 28).rotateX(-Math.PI / 2), cpRingMat); cpRing.position.y = 0.06;
  const cpPillarMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.25, side: THREE.FrontSide, depthWrite: false, fog: false });
  const cpPillar = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.8, 12, 20, 1, true), cpPillarMat); cpPillar.position.y = 6.0;
  const cpArrowGeo = new THREE.ConeGeometry(0.62, 1.45, 4); cpArrowGeo.rotateX(Math.PI * 0.5);
  const cpArrow = new THREE.Mesh(cpArrowGeo, new THREE.MeshBasicMaterial({ color: 0xffd24a, fog: false })); cpArrow.position.y = 3.2;
  cpGroup.add(cpRing, cpPillar, cpArrow);

  const nextCpRing = new THREE.Mesh(new THREE.RingGeometry(2.9, 3.6, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x8af2ff, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false, fog: false }));
  nextCpRing.visible = false;
  const finishPortal = new THREE.Group(); finishPortal.visible = false;
  const fPostMat = new THREE.MeshStandardMaterial({ color: 0xe6edf5, roughness: 0.35 });
  const fPostL = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 4.4, 10), fPostMat); fPostL.position.set(-4.3, 2.2, 0);
  const fPostR = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 4.4, 10), fPostMat); fPostR.position.set(4.3, 2.2, 0);
  const fBanner = new THREE.Mesh(new THREE.BoxGeometry(8.9, 1.05, 0.22), checkerMat); fBanner.position.set(0, 4.15, 0);
  const fStripe = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 1.4), checkerMat); fStripe.rotation.x = -Math.PI / 2; fStripe.position.y = 0.05;
  finishPortal.add(fPostL, fPostR, fBanner, fStripe); scene.add(cpGroup, nextCpRing, finishPortal);

  const headlightMat = new THREE.MeshStandardMaterial({ color: 0xfff5dc, emissive: 0xffdf9e, emissiveIntensity: 0.4, roughness: 0.2 });
  const tailDimMat = new THREE.MeshStandardMaterial({ color: 0x771111, emissive: 0xcc1818, emissiveIntensity: 0.4, roughness: 0.25 });
  const tailBrakeMat = new THREE.MeshStandardMaterial({ color: 0x991414, emissive: 0xff2222, emissiveIntensity: 2.8, roughness: 0.22 });
  const lampGeo = new THREE.BoxGeometry(0.22, 0.1, 0.06);
  const carShadowGeo = new THREE.PlaneGeometry(2.3, 4.4);
  const shadowMat = new THREE.MeshBasicMaterial({ map: createFootShadowTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
  const rivalSlots = [0, 1].map(() => buildRivalCarSlot({ scene, carGltfs, lampGeo, headlightMat, tailDimMat, shadowGeo: carShadowGeo, shadowMat }));

  let curLang = 'hr';
  const boardSignTexHr = makeSignTexture('#1a394c', '#1ac2b4', t('hr', 'boardSignText'), '#e8fffb');
  const boardSignTexEn = makeSignTexture('#1a394c', '#1ac2b4', t('en', 'boardSignText'), '#e8fffb');
  const boardSignMat = new THREE.MeshBasicMaterial({ map: boardSignTexHr });
  const plasterMat = new THREE.MeshStandardMaterial({ color: 0xf1dec0, roughness: 0.85, metalness: 0.02 });
  const noticeBoard = buildNoticeBoard(boardSignMat, plasterMat);
  scene.add(noticeBoard.root);

  const contractBeacon = new THREE.Group(); contractBeacon.visible = false;
  const cbRingMat = new THREE.MeshBasicMaterial({ color: 0x16d672, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false });
  const cbBeamMat = new THREE.MeshBasicMaterial({ color: 0x16d672, transparent: true, opacity: 0.26, side: THREE.FrontSide, depthWrite: false, fog: false });
  const cbRing = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.65, 24).rotateX(-Math.PI / 2), cbRingMat); cbRing.position.y = 0.05;
  const cbBeam = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.28, 18, 16, 1, true), cbBeamMat); cbBeam.position.y = 9.0;
  contractBeacon.add(cbRing, cbBeam);
  scene.add(contractBeacon);

  const kioskSignTexHr = makeSignTexture('#9a3b26', '#f2dec0', t('hr', 'kioskSignText'), '#fff8ea');
  const kioskSignTexEn = makeSignTexture('#9a3b26', '#f2dec0', t('en', 'kioskSignText'), '#fff8ea');
  const kioskSignMat = new THREE.MeshBasicMaterial({ map: kioskSignTexHr });
  const awningMat = new THREE.MeshStandardMaterial({ color: 0xc95434, roughness: 0.72 });
  const counterMat = new THREE.MeshStandardMaterial({ color: 0xd9b88a, roughness: 0.82 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x3b4856, roughness: 0.55, metalness: 0.25 });
  const clerkMat = skinTex?.image ? createClerkApronMaterial(skinTex.image) : new THREE.MeshStandardMaterial({ map: skinTex, roughness: 0.74, metalness: 0.04 });
  const idleClip = THREE.AnimationClip.findByName(idleGltf.animations, 'Idle') || idleGltf.animations[0];
  const clerkShadowGeo = new THREE.PlaneGeometry(1.0, 1.0);

  const clerkSlots = STORE_KIOSKS.map((s) => {
    scene.add(buildKioskBooth(s, kioskSignMat, awningMat, counterMat, plasterMat, trimMat));
    const root = new THREE.Group();
    const model = cloneSkinnedHierarchy(charGltf.scene);
    model.scale.setScalar(0.47);
    model.traverse((o) => {
      if (o.isMesh || o.isSkinnedMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; o.material = clerkMat; }
    });
    const shadow = new THREE.Mesh(clerkShadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.015;
    root.add(shadow, model);
    root.position.set(s.clerkX, s.y, s.clerkZ);
    root.rotation.y = s.clerkHeading;
    scene.add(root);
    const mixer = new THREE.AnimationMixer(model);
    mixer.clipAction(idleClip).play();
    return {
      id: s.id, root, model, mixer, handsUpT: 0,
      leftShoulder: model.getObjectByName('LeftShoulder'), leftArm: model.getObjectByName('LeftArm'),
      rightShoulder: model.getObjectByName('RightShoulder'), rightArm: model.getObjectByName('RightArm'),
    };
  });

  return {
    clerkMat,
    getClerkModel: (idx) => clerkSlots[idx]?.model || null,
    setLang(lang) {
      if (lang === curLang) return;
      curLang = lang;
      boardSignMat.map = lang === 'en' ? boardSignTexEn : boardSignTexHr;
      boardSignMat.needsUpdate = true;
      kioskSignMat.map = lang === 'en' ? kioskSignTexEn : kioskSignTexHr;
      kioskSignMat.needsUpdate = true;
    },
    sync({ elapsed, dt, frozen, streetRace, contracts, storeRobbery, player, activeCar, isNight, missionBlocked }) {
      const refX = player?.mode === 'DRIVING' && activeCar ? activeCar.x : (player?.x || 0);
      const refZ = player?.mode === 'DRIVING' && activeCar ? activeCar.z : (player?.z || 0);
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 4.2);

      if (streetRace) {
        const distStart = Math.hypot(refX - STREET_RACE_CONFIG.startZoneX, refZ - STREET_RACE_CONFIG.startZoneZ);
        const showStart = (streetRace.status === RACE_STATES.IDLE || streetRace.status === RACE_STATES.COOLDOWN) && distStart <= 105;
        startGrid.visible = showStart;
        if (showStart) startRing.material.opacity = streetRace.status === RACE_STATES.COOLDOWN ? 0.22 : (0.58 + pulse * 0.28);

        const activeRace = streetRace.status === RACE_STATES.COUNTDOWN || streetRace.status === RACE_STATES.RACING;
        const cps = streetRace.route?.checkpoints || [];
        const cpIdx = Math.min(streetRace.playerCheckpointIndex || 0, Math.max(0, cps.length - 1));
        const cp = activeRace && cps[cpIdx] ? cps[cpIdx] : null;
        const nextCp = activeRace && cps[cpIdx + 1] ? cps[cpIdx + 1] : null;

        if (cp && !cp.isFinish) {
          cpGroup.visible = true; cpGroup.position.set(cp.x, 0.05, cp.z);
          cpRingMat.opacity = 0.65 + pulse * 0.25; cpPillarMat.opacity = 0.14 + pulse * 0.1;
          const nextDist = nextCp ? Math.hypot(nextCp.x - refX, nextCp.z - refZ) : 999;
          cpArrow.visible = Boolean(nextCp && nextDist <= 100);
          if (cpArrow.visible) cpArrow.rotation.y = Math.atan2(nextCp.x - cp.x, nextCp.z - cp.z);
          finishPortal.visible = false;
        } else if (cp && cp.isFinish) {
          cpGroup.visible = false; finishPortal.visible = true;
          finishPortal.position.set(cp.x, 0.05, cp.z);
          finishPortal.rotation.y = Math.atan2(cp.x - cp.prevX, cp.z - cp.prevZ);
        } else {
          cpGroup.visible = false; finishPortal.visible = false;
        }

        const nextVisDist = nextCp ? Math.hypot(nextCp.x - refX, nextCp.z - refZ) : 999;
        nextCpRing.visible = Boolean(nextCp && !nextCp.isFinish && nextVisDist <= 100);
        if (nextCpRing.visible) nextCpRing.position.set(nextCp.x, 0.05, nextCp.z);

        headlightMat.emissiveIntensity = isNight ? 3.0 : 0.4;
        tailDimMat.emissiveIntensity = isNight ? 0.95 : 0.4;
        for (let i = 0; i < streetRace.rivals.length && i < rivalSlots.length; i++) {
          const r = streetRace.rivals[i];
          const s = rivalSlots[i];
          s.root.visible = Boolean(r && r.active);
          if (!s.root.visible) continue;
          const spec = getVehicleSpec(r.vehicleId);
          if (s.activeId !== spec.id || !s.activeSub) {
            if (s.activeSub) s.activeSub.model.visible = false;
            s.activeId = spec.id; s.activeSub = s.subRigs[spec.id] || s.subRigs.hatchback;
            s.activeSub.model.visible = true; s.lastMatKey = '';
            s.shadow.scale.set(spec.rig.shadowW / 2.3, spec.rig.shadowL / 4.4, 1);
          }
          const mKey = `${spec.id}:${r.colorId}`;
          if (s.lastMatKey !== mKey) {
            s.lastMatKey = mKey;
            const mat = paintBank.get(spec.id, r.colorId);
            for (let m = 0; m < s.activeSub.bodyMeshes.length; m++) s.activeSub.bodyMeshes[m].material = mat;
          }
          if (s.appliedBrake !== r.braking) {
            s.appliedBrake = r.braking;
            const tMat = r.braking ? tailBrakeMat : tailDimMat;
            s.activeSub.tlL.material = tMat; s.activeSub.tlR.material = tMat;
          }
          s.root.position.set(r.x, r.y || 0, r.z);
          s.root.rotation.set(r.bodyPitch || 0, r.heading, r.bodyRoll || 0, 'YXZ');
          for (let w = 0; w < s.activeSub.wheels.length; w++) {
            if (s.activeSub.wheels[w]) s.activeSub.wheels[w].rotation.x = r.wheelSpin;
          }
        }
      }

      noticeBoard.ringMat.opacity = missionBlocked ? 0.16 : (contracts?.status === CONTRACT_STATES.IDLE ? 0.55 + pulse * 0.25 : 0.22);
      const cTarget = getActiveContractTarget(contracts, activeCar);
      contractBeacon.visible = Boolean(cTarget && !contracts.needsCar);
      if (contractBeacon.visible) {
        contractBeacon.position.set(cTarget.x, 0, cTarget.z);
        cbRingMat.opacity = 0.68 + pulse * 0.25; cbBeamMat.opacity = 0.18 + pulse * 0.08;
      }

      if (storeRobbery?.stores) {
        for (let i = 0; i < storeRobbery.stores.length && i < clerkSlots.length; i++) {
          const st = storeRobbery.stores[i];
          const cs = clerkSlots[i];
          cs.root.visible = !st.clerkDown;
          if (!cs.root.visible) continue;
          const handsTarget = (st.clerkHandsUp || st.status === STORE_STATES.THREATENING || st.status === STORE_STATES.ROBBING) ? 1.0 : 0.0;
          if (!frozen && dt > 0) {
            cs.mixer.update(dt);
            cs.handsUpT += (handsTarget - cs.handsUpT) * Math.min(1, dt * 8.0);
          }
          applyHandsUpPose(cs, cs.handsUpT);
        }
      }
    },
  };
}
