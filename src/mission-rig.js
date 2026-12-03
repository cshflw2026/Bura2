import * as THREE from 'three';
import { getVehicleSpec, getVehicleColorSpec } from './vehicles.js';
import { createFootShadowTexture } from './player-rig.js';
import { cloneSkinnedHierarchy } from './agent-pools.js';
import { createWeaponSocketForCharacter, applyProceduralArmRaise } from './combat-fx.js';
import { createAnimSpeedState, computeAnimFromSpeed, applyAnimToActions } from './animation-speed.js';
import { applyCutsceneActing } from './cutscene-props.js';

const HOSTILE_PALETTES = [
  { shirt: [122, 38, 42], pants: [36, 38, 44], hair: [28, 22, 20], skin: [226, 174, 138] },
  { shirt: [52, 56, 62], pants: [28, 30, 36], hair: [96, 62, 38], skin: [236, 186, 152] },
  { shirt: [68, 86, 56], pants: [42, 44, 38], hair: [40, 34, 30], skin: [188, 136, 98] },
];

const CAST_PALETTES = {
  mara: { shirt: [42, 152, 138], pants: [38, 52, 74], hair: [72, 42, 30], skin: [232, 182, 150] },
  owner: { shirt: [212, 198, 172], pants: [54, 48, 42], hair: [132, 128, 124], skin: [228, 178, 146] },
};

function createCharacterPaletteMaterial(sourceImg, pal) {
  const w = sourceImg.width || 512;
  const h = sourceImg.height || 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(sourceImg, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  for (let py = 0; py < h; py++) {
    const ny = py / h;
    for (let px = 0; px < w; px++) {
      const nx = px / w;
      const i = (py * w + px) * 4;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const inFaceBox = nx > 0.22 && nx < 0.42 && ny > 0.15 && ny < 0.32;

      if (ny < 0.48 && !inFaceBox && r < 95 && g < 60 && b < 50) {
        d[i] = pal.hair[0]; d[i + 1] = pal.hair[1]; d[i + 2] = pal.hair[2];
      } else if (ny >= 0.48 && nx > 0.58 && b > r + 15 && g > r + 10) {
        const luma = (0.3 * r + 0.59 * g + 0.11 * b) / 80;
        d[i] = Math.min(255, Math.round(pal.pants[0] * luma));
        d[i + 1] = Math.min(255, Math.round(pal.pants[1] * luma));
        d[i + 2] = Math.min(255, Math.round(pal.pants[2] * luma));
      } else if (ny >= 0.48 && nx < 0.60) {
        if ((r > 180 && g < 145) || (r > 195 && g > 195 && b > 195 && nx < 0.50)) {
          const factor = r > 195 && g > 195 ? 0.88 : 1.0;
          d[i] = Math.min(255, Math.round(pal.shirt[0] * factor));
          d[i + 1] = Math.min(255, Math.round(pal.shirt[1] * factor));
          d[i + 2] = Math.min(255, Math.round(pal.shirt[2] * factor));
        }
      } else if (!inFaceBox && r > 185 && g > 110 && g < 185 && b > 70 && b < 155) {
        const shade = (0.3 * r + 0.59 * g + 0.11 * b) / 182;
        d[i] = Math.min(255, Math.round(pal.skin[0] * shade));
        d[i + 1] = Math.min(255, Math.round(pal.skin[1] * shade));
        d[i + 2] = Math.min(255, Math.round(pal.skin[2] * shade));
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.74, metalness: 0.04 });
}

function buildHumanSlot({ scene, charGltf, idleClip, walkClip, runClip, shadowGeo, shadowMat, mat, hasWeapon }) {
  const root = new THREE.Group();
  root.visible = false;
  const model = cloneSkinnedHierarchy(charGltf.scene);
  model.scale.setScalar(0.47);
  const meshes = [];
  model.traverse((obj) => {
    if (obj.isMesh || obj.isSkinnedMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false;
      obj.material = mat;
      meshes.push(obj);
    }
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  root.add(shadow, model);
  scene.add(root);

  const mixer = new THREE.AnimationMixer(model);
  const idleAction = mixer.clipAction(idleClip);
  const walkAction = mixer.clipAction(walkClip);
  const runAction = runClip ? mixer.clipAction(runClip) : null;
  idleAction.play();
  walkAction.play();
  if (runAction) runAction.play();
  idleAction.setEffectiveWeight(1);
  walkAction.setEffectiveWeight(0);
  if (runAction) runAction.setEffectiveWeight(0);

  let weaponRig = null;
  if (hasWeapon) {
    weaponRig = createWeaponSocketForCharacter(model);
    weaponRig.setWeapon('pistol');
  }

  return {
    root, model, shadow, meshes, mixer, idleAction, walkAction, runAction, weaponRig,
    animState: createAnimSpeedState(),
    fadeMat: new THREE.MeshStandardMaterial({ map: mat.map, roughness: 0.74, metalness: 0.04, transparent: true, opacity: 1 }),
    appliedVariant: -1,
    appliedFade: false,
  };
}

function buildMissionCarVisual(scene, carGltfs, paintBank) {
  const carRoot = new THREE.Group();
  carRoot.visible = false;
  const headlightMat = new THREE.MeshStandardMaterial({ color: 0xfff5dc, emissive: 0xffdf9e, emissiveIntensity: 0.4, roughness: 0.2 });
  const taillightMat = new THREE.MeshStandardMaterial({ color: 0x771111, emissive: 0xcc1818, emissiveIntensity: 0.35, roughness: 0.25 });
  const lampGeo = new THREE.BoxGeometry(0.22, 0.1, 0.06);

  const subRigs = {};
  const ids = ['sedan', 'hatchback'];
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const spec = getVehicleSpec(id);
    const gltf = carGltfs[id];
    const carModel = gltf.scene.clone(true);
    carModel.scale.setScalar(spec.scale);
    carModel.visible = false;

    const bodyMeshes = [];
    carModel.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.name === 'body' || obj.name === 'spoiler' || /wheel/i.test(obj.name)) bodyMeshes.push(obj);
      }
    });

    const r = spec.rig;
    const hlL = new THREE.Mesh(lampGeo, headlightMat); hlL.position.set(r.hlX, r.hlY, r.hlZ);
    const hlR = new THREE.Mesh(lampGeo, headlightMat); hlR.position.set(-r.hlX, r.hlY, r.hlZ);
    const tlL = new THREE.Mesh(lampGeo, taillightMat); tlL.position.set(r.tlX, r.tlY, r.tlZ);
    const tlR = new THREE.Mesh(lampGeo, taillightMat); tlR.position.set(-r.tlX, r.tlY, r.tlZ);
    carModel.add(hlL, hlR, tlL, tlR);
    carRoot.add(carModel);

    subRigs[id] = {
      carModel,
      bodyMeshes,
      wheels: [
        carModel.getObjectByName('wheel-front-left'),
        carModel.getObjectByName('wheel-front-right'),
        carModel.getObjectByName('wheel-back-left'),
        carModel.getObjectByName('wheel-back-right'),
      ],
    };
  }
  scene.add(carRoot);

  const fadeMat = new THREE.MeshStandardMaterial({ roughness: 0.27, metalness: 0.33, envMapIntensity: 1.08, transparent: true, opacity: 1 });
  let activeId = '';
  let activeColor = '';
  let activeSub = null;
  let appliedFade = false;

  return {
    sync(missionCar, isNight) {
      headlightMat.emissiveIntensity = isNight ? 3.0 : 0.35;
      taillightMat.emissiveIntensity = missionCar?.braking ? 2.8 : isNight ? 0.9 : 0.35;
      if (!missionCar || !missionCar.active) {
        carRoot.visible = false;
        return;
      }
      carRoot.visible = true;
      const spec = getVehicleSpec(missionCar.vehicleId === 'hatchback' ? 'hatchback' : 'sedan');
      const col = getVehicleColorSpec(spec.id, missionCar.colorId);
      const sub = subRigs[spec.id];
      if (activeId !== spec.id || activeColor !== col.id || activeSub !== sub) {
        if (activeSub) activeSub.carModel.visible = false;
        activeId = spec.id;
        activeColor = col.id;
        activeSub = sub;
        sub.carModel.visible = true;
        appliedFade = false;
        const baseMat = paintBank.get(spec.id, col.id);
        for (let i = 0; i < sub.bodyMeshes.length; i++) sub.bodyMeshes[i].material = baseMat;
      }

      const op = missionCar.camOpacity !== undefined ? missionCar.camOpacity : 1.0;
      const fading = op < 0.995;
      if (appliedFade !== fading) {
        appliedFade = fading;
        const baseMat = paintBank.get(spec.id, col.id);
        if (fading) {
          fadeMat.map = baseMat.map || null;
          fadeMat.color.copy(baseMat.color);
          fadeMat.needsUpdate = true;
        }
        const m = fading ? fadeMat : baseMat;
        for (let i = 0; i < sub.bodyMeshes.length; i++) sub.bodyMeshes[i].material = m;
      }
      if (fading) fadeMat.opacity = Math.max(0.2, Math.min(1.0, op));

      carRoot.position.set(missionCar.x, missionCar.y, missionCar.z);
      carRoot.rotation.set(missionCar.tiltPitch || 0, missionCar.heading, missionCar.tiltRoll || 0, 'YXZ');
      for (let w = 0; w < sub.wheels.length; w++) {
        if (sub.wheels[w]) sub.wheels[w].rotation.x = missionCar.wheelSpin;
      }
    },
  };
}

export function buildMissionRig({ scene, carGltfs, paintBank, charGltf, idleGltf, walkGltf, runGltf, skinTex }) {
  const hostileMats = skinTex?.image
    ? HOSTILE_PALETTES.map((p) => createCharacterPaletteMaterial(skinTex.image, p))
    : [new THREE.MeshStandardMaterial({ map: skinTex, roughness: 0.74, metalness: 0.04 })];
  const maraMat = skinTex?.image ? createCharacterPaletteMaterial(skinTex.image, CAST_PALETTES.mara) : hostileMats[0];
  const ownerMat = skinTex?.image ? createCharacterPaletteMaterial(skinTex.image, CAST_PALETTES.owner) : hostileMats[0];

  const idleClip = THREE.AnimationClip.findByName(idleGltf.animations, 'Idle') || idleGltf.animations[0];
  const walkClip = THREE.AnimationClip.findByName(walkGltf.animations, 'Walk') || walkGltf.animations[0];
  const runClip = runGltf ? (THREE.AnimationClip.findByName(runGltf.animations, 'Run') || runGltf.animations[0]) : walkClip;
  const shadowGeo = new THREE.PlaneGeometry(1.05, 1.05);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: createFootShadowTexture(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });

  const maraSlot = buildHumanSlot({ scene, charGltf, idleClip, walkClip, runClip, shadowGeo, shadowMat, mat: maraMat, hasWeapon: false });
  const ownerSlot = buildHumanSlot({ scene, charGltf, idleClip, walkClip, runClip, shadowGeo, shadowMat, mat: ownerMat, hasWeapon: false });
  const hostileSlots = [0, 1, 2].map((i) =>
    buildHumanSlot({ scene, charGltf, idleClip, walkClip, runClip, shadowGeo, shadowMat, mat: hostileMats[i % hostileMats.length], hasWeapon: true })
  );

  // Sealed fish crate prop
  const crateGroup = new THREE.Group();
  crateGroup.visible = false;
  const crateMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.96, 0.74, 0.96),
    new THREE.MeshStandardMaterial({ color: 0xa47449, roughness: 0.85, metalness: 0.04 })
  );
  crateMesh.position.y = 0.37;
  crateMesh.castShadow = true;
  crateMesh.receiveShadow = true;
  const bandMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.0, 0.14, 1.0),
    new THREE.MeshStandardMaterial({ color: 0x3b444e, roughness: 0.45, metalness: 0.5 })
  );
  bandMesh.position.y = 0.38;
  crateGroup.add(crateMesh, bandMesh);
  scene.add(crateGroup);

  const carVisual = buildMissionCarVisual(scene, carGltfs, paintBank);

  function syncCastSlot(slot, state, dt, actorId, cutsceneRuntime) {
    slot.root.visible = Boolean(state && state.active);
    if (!slot.root.visible) return;
    slot.root.position.set(state.x, state.y, state.z);
    slot.root.rotation.y = state.heading;
    slot.idleAction.setEffectiveWeight(1);
    slot.walkAction.setEffectiveWeight(0);
    if (slot.runAction) slot.runAction.setEffectiveWeight(0);
    slot.mixer.update(dt);
    applyCutsceneActing(slot.model, actorId, cutsceneRuntime, dt, true);
  }

  return {
    hostileMats,
    getHostileModel(idx) { return hostileSlots[idx]?.model || null; },
    sync(missionActors, missionCar, isNight, dt, frozen = false, cutsceneRuntime = null) {
      carVisual.sync(missionCar, isNight);
      if (!missionActors) {
        maraSlot.root.visible = false;
        ownerSlot.root.visible = false;
        crateGroup.visible = false;
        for (let i = 0; i < hostileSlots.length; i++) hostileSlots[i].root.visible = false;
        return;
      }

      syncCastSlot(maraSlot, missionActors.cast.mara, dt, 'mara', cutsceneRuntime);
      syncCastSlot(ownerSlot, missionActors.cast.owner, dt, 'owner', cutsceneRuntime);
      crateGroup.visible = Boolean(missionActors.crate.visible);
      if (crateGroup.visible) crateGroup.position.set(missionActors.crate.x, missionActors.crate.y, missionActors.crate.z);

      for (let i = 0; i < missionActors.hostiles.length && i < hostileSlots.length; i++) {
        const h = missionActors.hostiles[i];
        const s = hostileSlots[i];
        s.root.visible = h.active && !h.ragdollActive;
        if (!s.root.visible) continue;

        const downed = h.state === 'DOWNED';
        const fading = downed && (h.opacity ?? 1) < 0.995;
        const v = (h.variant || 0) % hostileMats.length;
        if (s.appliedVariant !== v || s.appliedFade !== fading) {
          s.appliedVariant = v;
          s.appliedFade = fading;
          const baseMat = hostileMats[v];
          if (fading) s.fadeMat.map = baseMat.map;
          const mat = fading ? s.fadeMat : baseMat;
          for (let m = 0; m < s.meshes.length; m++) s.meshes[m].material = mat;
        }
        if (fading) s.fadeMat.opacity = Math.max(0, h.opacity ?? 1);

        s.root.position.set(h.x, downed ? h.y + 0.16 : h.y, h.z);
        s.root.rotation.y = h.heading;
        s.model.rotation.x = downed ? Math.PI * 0.5 : 0;
        s.shadow.visible = !downed || (h.opacity ?? 1) > 0.25;

        const freeze = Boolean(frozen) || !dt || downed;
        const spd = freeze ? 0 : (h.animSpeed || 0);
        computeAnimFromSpeed(s.animState, spd, freeze);
        applyAnimToActions(s.animState, s.idleAction, s.walkAction, s.runAction, s.mixer, dt, freeze);
        if (s.weaponRig) applyProceduralArmRaise(s.weaponRig, s.model, downed ? 0 : (h.armRaiseT || 0), 0);
        const inCut = Boolean(cutsceneRuntime && cutsceneRuntime.status === 'PLAYING' && !downed);
        applyCutsceneActing(s.model, i === 0 ? 'enforcer' : 'ambush', cutsceneRuntime, dt, inCut, (h.armRaiseT || 0) <= 0.05);
      }
    },
  };
}
