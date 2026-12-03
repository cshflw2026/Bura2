import * as THREE from 'three';
import { TRAFFIC_VEHICLE_IDS, VEHICLE_CATALOG, getVehicleSpec } from './vehicles.js';
import { createFootShadowTexture } from './player-rig.js';
import { createAnimSpeedState, computeAnimFromSpeed, applyAnimToActions } from './animation-speed.js';
import { isHiddenForCutscene } from './cutscenes.js';

const PED_PALETTES = [
  { shirt: [198, 72, 62], pants: [46, 60, 82], hair: [42, 28, 20], skin: [242, 192, 160] },
  { shirt: [54, 148, 142], pants: [56, 52, 48], hair: [148, 102, 54], skin: [244, 200, 172] },
  { shirt: [218, 176, 86], pants: [42, 58, 86], hair: [28, 24, 24], skin: [188, 134, 96] },
  { shirt: [226, 220, 206], pants: [54, 68, 92], hair: [118, 80, 48], skin: [236, 184, 148] },
  { shirt: [84, 128, 78], pants: [44, 42, 40], hair: [26, 22, 22], skin: [218, 162, 126] },
  { shirt: [112, 94, 152], pants: [36, 44, 58], hair: [132, 128, 124], skin: [232, 178, 142] },
];

export function cloneSkinnedHierarchy(sourceRoot) {
  const cloneRoot = sourceRoot.clone(true);
  const cloneBySource = new Map();
  const cloneByName = new Map();

  function mapNodes(srcNode, dstNode) {
    cloneBySource.set(srcNode, dstNode);
    if (dstNode.name) cloneByName.set(dstNode.name, dstNode);
    const len = Math.min(srcNode.children.length, dstNode.children.length);
    for (let i = 0; i < len; i++) {
      mapNodes(srcNode.children[i], dstNode.children[i]);
    }
  }
  mapNodes(sourceRoot, cloneRoot);

  function bindSkinned(srcNode, dstNode) {
    if (dstNode.isSkinnedMesh && srcNode.isSkinnedMesh && srcNode.skeleton) {
      const origBones = srcNode.skeleton.bones;
      const newBones = new Array(origBones.length);
      for (let i = 0; i < origBones.length; i++) {
        const ob = origBones[i];
        newBones[i] = cloneBySource.get(ob) || cloneByName.get(ob.name) || ob;
      }
      dstNode.bind(new THREE.Skeleton(newBones, srcNode.skeleton.boneInverses), dstNode.bindMatrix);
    }
    const len = Math.min(srcNode.children.length, dstNode.children.length);
    for (let i = 0; i < len; i++) {
      bindSkinned(srcNode.children[i], dstNode.children[i]);
    }
  }
  bindSkinned(sourceRoot, cloneRoot);

  return cloneRoot;
}

function createPedPaletteMaterial(sourceImg, pal) {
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
        d[i] = pal.hair[0];
        d[i + 1] = pal.hair[1];
        d[i + 2] = pal.hair[2];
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

function buildTrafficSlot({ scene, carGltfs, lampGeo, headlightMat, tailDimMat, shadowGeo, shadowMat }) {
  const root = new THREE.Group();
  root.visible = false;
  const subRigs = {};
  const fadeMat = new THREE.MeshStandardMaterial({
    roughness: 0.27,
    metalness: 0.33,
    envMapIntensity: 1.08,
    transparent: true,
    opacity: 1,
  });

  for (let i = 0; i < TRAFFIC_VEHICLE_IDS.length; i++) {
    const id = TRAFFIC_VEHICLE_IDS[i];
    const spec = VEHICLE_CATALOG[id];
    const gltf = carGltfs[id];
    const model = gltf.scene.clone(true);
    model.scale.setScalar(spec.scale);
    model.visible = false;

    const bodyMeshes = [];
    model.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.name === 'body' || obj.name === 'spoiler' || /wheel/i.test(obj.name)) {
          bodyMeshes.push(obj);
        }
      }
    });

    const r = spec.rig;
    const hlL = new THREE.Mesh(lampGeo, headlightMat);
    const hlR = new THREE.Mesh(lampGeo, headlightMat);
    const tlL = new THREE.Mesh(lampGeo, tailDimMat);
    const tlR = new THREE.Mesh(lampGeo, tailDimMat);
    hlL.position.set(r.hlX, r.hlY, r.hlZ);
    hlR.position.set(-r.hlX, r.hlY, r.hlZ);
    tlL.position.set(r.tlX, r.tlY, r.tlZ);
    tlR.position.set(-r.tlX, r.tlY, r.tlZ);
    model.add(hlL, hlR, tlL, tlR);
    root.add(model);

    subRigs[id] = {
      model,
      bodyMeshes,
      tlL,
      tlR,
      wheels: [
        model.getObjectByName('wheel-front-left'),
        model.getObjectByName('wheel-front-right'),
        model.getObjectByName('wheel-back-left'),
        model.getObjectByName('wheel-back-right'),
      ],
    };
  }

  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.018;
  root.add(shadow);
  scene.add(root);

  return {
    root,
    shadow,
    subRigs,
    fadeMat,
    activeId: '',
    activeColor: '',
    activeSub: null,
    appliedFade: false,
    appliedBrake: false,
    lastMatKey: '',
  };
}

export function buildAgentPools({
  scene,
  carGltfs,
  paintBank,
  charGltf,
  idleGltf,
  walkGltf,
  runGltf,
  skinTex,
  trafficCount,
  pedCount,
}) {
  const headlightMat = new THREE.MeshStandardMaterial({ color: 0xfff5dc, emissive: 0xffdf9e, emissiveIntensity: 0.4, roughness: 0.2 });
  const tailDimMat = new THREE.MeshStandardMaterial({ color: 0x771111, emissive: 0xcc1818, emissiveIntensity: 0.4, roughness: 0.25 });
  const tailBrakeMat = new THREE.MeshStandardMaterial({ color: 0x991414, emissive: 0xff2222, emissiveIntensity: 2.8, roughness: 0.22 });
  const lampGeo = new THREE.BoxGeometry(0.22, 0.1, 0.06);

  const footShadowTex = createFootShadowTexture();
  const carShadowGeo = new THREE.PlaneGeometry(2.3, 4.4);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: footShadowTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });

  const trafficSlots = [];
  for (let i = 0; i < trafficCount; i++) {
    trafficSlots.push(buildTrafficSlot({ scene, carGltfs, lampGeo, headlightMat, tailDimMat, shadowGeo: carShadowGeo, shadowMat }));
  }

  const pedMats = skinTex?.image
    ? PED_PALETTES.map((pal) => createPedPaletteMaterial(skinTex.image, pal))
    : [new THREE.MeshStandardMaterial({ map: skinTex, roughness: 0.74, metalness: 0.04 })];

  const idleClip = THREE.AnimationClip.findByName(idleGltf.animations, 'Idle') || idleGltf.animations[0];
  const walkClip = THREE.AnimationClip.findByName(walkGltf.animations, 'Walk') || walkGltf.animations[0];
  const runClip = THREE.AnimationClip.findByName(runGltf.animations, 'Run') || runGltf.animations[0];
  const pedShadowGeo = new THREE.PlaneGeometry(1.05, 1.05);

  const pedSlots = [];
  for (let i = 0; i < pedCount; i++) {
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
        obj.material = pedMats[i % pedMats.length];
        meshes.push(obj);
      }
    });

    const shadow = new THREE.Mesh(pedShadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.015;
    root.add(shadow, model);
    scene.add(root);

    const mixer = new THREE.AnimationMixer(model);
    const idleAction = mixer.clipAction(idleClip);
    const walkAction = mixer.clipAction(walkClip);
    const runAction = mixer.clipAction(runClip);
    idleAction.play();
    walkAction.play();
    runAction.play();
    idleAction.setEffectiveWeight(1);
    walkAction.setEffectiveWeight(0);
    runAction.setEffectiveWeight(0);

    pedSlots.push({
      root,
      model,
      shadow,
      meshes,
      mixer,
      idleAction,
      walkAction,
      runAction,
      animState: createAnimSpeedState(),
      fadeMat: new THREE.MeshStandardMaterial({ map: pedMats[0].map, roughness: 0.74, metalness: 0.04, transparent: true, opacity: 1 }),
      appliedVariant: i % pedMats.length,
      appliedFade: false,
    });
  }

  return {
    pedMats,
    getPedModel(idx) {
      return pedSlots[idx]?.model || null;
    },
    sync(traffic, pedestrians, isNight, dt, frozen = false, cutsceneRuntime = null) {
      headlightMat.emissiveIntensity = isNight ? 3.0 : 0.4;
      tailDimMat.emissiveIntensity = isNight ? 0.95 : 0.4;

      if (traffic && traffic.pool) {
        for (let i = 0; i < traffic.pool.length && i < trafficSlots.length; i++) {
          const c = traffic.pool[i];
          const s = trafficSlots[i];
          const cutHide = cutsceneRuntime ? isHiddenForCutscene(c.x, c.z, cutsceneRuntime) : false;
          s.root.visible = c.active && !cutHide;
          if (!s.root.visible) continue;

          const spec = getVehicleSpec(c.vehicleId);
          if (s.activeId !== spec.id || !s.activeSub) {
            if (s.activeSub) s.activeSub.model.visible = false;
            s.activeId = spec.id;
            s.activeSub = s.subRigs[spec.id] || s.subRigs.hatchback;
            s.activeSub.model.visible = true;
            s.appliedFade = false;
            s.appliedBrake = false;
            s.lastMatKey = '';
            s.shadow.scale.set(spec.rig.shadowW / 2.3, spec.rig.shadowL / 4.4, 1);
          }

          const blinkHide = (c.deadlockBlinkTimer || 0) > 0 && (c.deadlockBlinkPhase || 0) >= 0.5;
          s.activeSub.model.visible = !blinkHide;

          const op = c.camOpacity !== undefined ? c.camOpacity : 1.0;
          const fading = op < 0.995;
          const matKey = `${spec.id}:${c.colorId}`;
          if (s.appliedFade !== fading || s.lastMatKey !== matKey) {
            s.appliedFade = fading;
            s.lastMatKey = matKey;
            const baseMat = paintBank.get(spec.id, c.colorId);
            if (fading) {
              const prevMap = s.fadeMat.map;
              s.fadeMat.map = baseMat.map || null;
              s.fadeMat.color.copy(baseMat.color);
              if (Boolean(prevMap) !== Boolean(s.fadeMat.map)) s.fadeMat.needsUpdate = true;
            }
            const targetMat = fading ? s.fadeMat : baseMat;
            for (let m = 0; m < s.activeSub.bodyMeshes.length; m++) {
              s.activeSub.bodyMeshes[m].material = targetMat;
            }
          }
          if (fading) s.fadeMat.opacity = Math.max(0.2, Math.min(1.0, op));

          if (s.appliedBrake !== c.braking) {
            s.appliedBrake = c.braking;
            const tMat = c.braking ? tailBrakeMat : tailDimMat;
            s.activeSub.tlL.material = tMat;
            s.activeSub.tlR.material = tMat;
          }

          s.root.position.set(c.x, c.y || 0, c.z);
          s.root.rotation.y = c.heading;
          s.shadow.visible = !c.isLodFar;

          if (!c.isLodFar) {
            for (let w = 0; w < s.activeSub.wheels.length; w++) {
              if (s.activeSub.wheels[w]) s.activeSub.wheels[w].rotation.x = c.wheelSpin;
            }
          }
        }
      }

      if (pedestrians && pedestrians.pool) {
        for (let i = 0; i < pedestrians.pool.length && i < pedSlots.length; i++) {
          const p = pedestrians.pool[i];
          const s = pedSlots[i];
          const cutHide = cutsceneRuntime ? isHiddenForCutscene(p.x, p.z, cutsceneRuntime) : false;
          s.root.visible = p.active && !p.ragdollActive && !cutHide;
          if (!s.root.visible) continue;

          const downed = p.state === 'DOWNED';
          const fading = downed && (p.opacity ?? 1) < 0.995;
          const v = (p.variant || 0) % pedMats.length;
          if (s.appliedVariant !== v || s.appliedFade !== fading) {
            s.appliedVariant = v;
            s.appliedFade = fading;
            const baseMat = pedMats[v];
            if (fading) {
              s.fadeMat.map = baseMat.map;
              s.fadeMat.needsUpdate = true;
            }
            const mat = fading ? s.fadeMat : baseMat;
            for (let m = 0; m < s.meshes.length; m++) {
              s.meshes[m].material = mat;
            }
          }
          if (fading) s.fadeMat.opacity = Math.max(0, p.opacity ?? 1);

          s.root.position.set(p.x, downed ? p.y + 0.16 : p.y, p.z);
          s.root.rotation.y = p.heading;
          s.model.rotation.x = downed ? Math.PI * 0.5 : -(p.flinchLean || 0);
          s.shadow.visible = !p.isLodFar && (!downed || (p.opacity ?? 1) > 0.25);

          const freeze = Boolean(frozen) || !dt || downed;
          const speed = freeze ? 0 : (p.animSpeed ?? p.speed);
          computeAnimFromSpeed(s.animState, speed, freeze);
          const mixerDt = freeze ? 0 : (p.isLodFar ? 0 : dt);
          applyAnimToActions(s.animState, s.idleAction, s.walkAction, s.runAction, s.mixer, mixerDt, freeze);
        }
      }
    },
  };
}
