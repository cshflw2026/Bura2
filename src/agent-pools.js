import * as THREE from 'three';
import { createFootShadowTexture } from './player-rig.js';
import { TRAFFIC_VEHICLE_IDS, VEHICLE_CATALOG, getVehicleSpec } from './vehicles.js';

const PED_PALETTES = [
  { shirt: [58, 126, 178], pants: [204, 188, 156], hair: [58, 38, 26], skin: [242, 192, 160] },
  { shirt: [232, 224, 206], pants: [46, 68, 102], hair: [178, 128, 66], skin: [246, 204, 176] },
  { shirt: [92, 134, 86], pants: [76, 78, 84], hair: [34, 28, 26], skin: [188, 134, 98] },
  { shirt: [218, 154, 56], pants: [42, 58, 84], hair: [92, 52, 32], skin: [232, 176, 140] },
  { shirt: [174, 72, 66], pants: [214, 206, 192], hair: [148, 142, 134], skin: [238, 194, 166] },
  { shirt: [46, 144, 138], pants: [66, 62, 58], hair: [44, 30, 22], skin: [152, 102, 72] },
];

function createPedestrianVariantMaterial(sourceImg, pal) {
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
      } else if (ny >= 0.48 && nx > 0.58) {
        if (b > r + 15 && g > r + 10) {
          const luma = (0.3 * r + 0.59 * g + 0.11 * b) / 80;
          d[i] = Math.min(255, Math.round(pal.pants[0] * luma));
          d[i + 1] = Math.min(255, Math.round(pal.pants[1] * luma));
          d[i + 2] = Math.min(255, Math.round(pal.pants[2] * luma));
        }
      } else if (ny >= 0.48 && nx < 0.60) {
        if (r > 180 && g < 145) {
          d[i] = pal.shirt[0];
          d[i + 1] = pal.shirt[1];
          d[i + 2] = pal.shirt[2];
        } else if (r > 195 && g > 195 && b > 195 && nx < 0.50) {
          d[i] = Math.min(255, Math.round(pal.shirt[0] * 0.88));
          d[i + 1] = Math.min(255, Math.round(pal.shirt[1] * 0.88));
          d[i + 2] = Math.min(255, Math.round(pal.shirt[2] * 0.88));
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

export function cloneSkinnedHierarchy(source) {
  const sourceLookup = new Map();
  const skinnedMeshes = [];

  function cloneNode(src) {
    const dst = src.clone(false);
    sourceLookup.set(src, dst);
    if (src.isSkinnedMesh) skinnedMeshes.push([src, dst]);
    for (let i = 0; i < src.children.length; i++) {
      dst.add(cloneNode(src.children[i]));
    }
    return dst;
  }

  const root = cloneNode(source);
  for (let i = 0; i < skinnedMeshes.length; i++) {
    const [srcMesh, dstMesh] = skinnedMeshes[i];
    const clonedBones = [];
    for (let b = 0; b < srcMesh.skeleton.bones.length; b++) {
      clonedBones.push(sourceLookup.get(srcMesh.skeleton.bones[b]));
    }
    dstMesh.bind(new THREE.Skeleton(clonedBones, srcMesh.skeleton.boneInverses), dstMesh.bindMatrix);
  }
  return root;
}

function buildTrafficVariantModel(gltf, spec, lampGeo, headlightMat, tailDimMat) {
  const model = gltf.scene.clone(true);
  model.scale.setScalar(spec.scale);
  model.visible = false;

  const meshes = [];
  const bodyMeshes = [];
  model.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    meshes.push(obj);
    if (obj.name === 'body' || obj.name === 'spoiler' || /wheel/i.test(obj.name)) {
      bodyMeshes.push(obj);
    }
  });

  const wheels = [
    model.getObjectByName('wheel-front-left'),
    model.getObjectByName('wheel-front-right'),
    model.getObjectByName('wheel-back-left'),
    model.getObjectByName('wheel-back-right'),
  ];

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

  return { model, meshes, bodyMeshes, wheels, tlL, tlR };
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
  const pedMats = skinTex?.image
    ? PED_PALETTES.map((pal) => createPedestrianVariantMaterial(skinTex.image, pal))
    : [new THREE.MeshStandardMaterial({ map: skinTex, roughness: 0.74, metalness: 0.04 })];

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfff6dd,
    emissive: 0xffe4a8,
    emissiveIntensity: 1.15,
    roughness: 0.2,
  });
  const tailDimMat = new THREE.MeshStandardMaterial({
    color: 0x771111,
    emissive: 0xcc1818,
    emissiveIntensity: 0.35,
    roughness: 0.25,
  });
  const tailBrakeMat = new THREE.MeshStandardMaterial({
    color: 0x991414,
    emissive: 0xff2222,
    emissiveIntensity: 2.8,
    roughness: 0.22,
  });
  const lampGeo = new THREE.BoxGeometry(0.22, 0.1, 0.06);

  const carSlots = [];
  for (let i = 0; i < trafficCount; i++) {
    const root = new THREE.Group();
    root.visible = false;
    const modelsByType = {};
    for (let t = 0; t < TRAFFIC_VEHICLE_IDS.length; t++) {
      const vId = TRAFFIC_VEHICLE_IDS[t];
      const sub = buildTrafficVariantModel(carGltfs[vId], VEHICLE_CATALOG[vId], lampGeo, headlightMat, tailDimMat);
      root.add(sub.model);
      modelsByType[vId] = sub;
    }
    scene.add(root);

    carSlots.push({
      root,
      modelsByType,
      fadeMat: new THREE.MeshStandardMaterial({ roughness: 0.27, metalness: 0.33, envMapIntensity: 1.08, transparent: true, opacity: 1 }),
      activeSub: null,
      appliedVehicleId: '',
      appliedColorId: '',
      appliedFade: false,
      appliedBrake: false,
      appliedLodFar: false,
    });
  }

  const idleClip = THREE.AnimationClip.findByName(idleGltf.animations, 'Idle') || idleGltf.animations[0];
  const walkClip = THREE.AnimationClip.findByName(walkGltf.animations, 'Walk') || walkGltf.animations[0];
  const runClip = THREE.AnimationClip.findByName(runGltf.animations, 'Run') || runGltf.animations[0];
  const footShadowGeo = new THREE.PlaneGeometry(1.05, 1.05);
  const footShadowMat = new THREE.MeshBasicMaterial({
    map: createFootShadowTexture(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });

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
        meshes.push(obj);
      }
    });

    const shadow = new THREE.Mesh(footShadowGeo, footShadowMat);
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

    const fadeMat = new THREE.MeshStandardMaterial({
      map: pedMats[0].map, roughness: 0.74, metalness: 0.04, transparent: true, opacity: 1,
    });
    pedSlots.push({
      root,
      model,
      shadow,
      meshes,
      fadeMat,
      mixer,
      idleAction,
      walkAction,
      runAction,
      appliedVariant: -1,
      appliedFade: false,
      appliedLodFar: false,
    });
  }

  return {
    pedMats,
    getPedModel(idx) { return pedSlots[idx]?.model || null; },
    sync(traffic, pedestrians, isNight, dt) {
      headlightMat.emissiveIntensity = isNight ? 3.0 : 1.15;
      tailDimMat.emissiveIntensity = isNight ? 0.9 : 0.35;

      if (traffic && traffic.pool) {
        for (let i = 0; i < traffic.pool.length; i++) {
          const c = traffic.pool[i];
          const s = carSlots[i];
          s.root.visible = c.active;
          if (!c.active) continue;

          s.root.position.set(c.x, c.y, c.z);
          s.root.rotation.y = c.heading;

          const vId = c.vehicleId && s.modelsByType[c.vehicleId] ? c.vehicleId : 'sedan';
          const cId = c.colorId || getVehicleSpec(vId).colors[0].id;
          if (s.appliedVehicleId !== vId) {
            if (s.activeSub) s.activeSub.model.visible = false;
            s.appliedVehicleId = vId;
            s.activeSub = s.modelsByType[vId];
            s.appliedColorId = '';
            s.appliedFade = false;
            s.appliedBrake = !c.braking;
            s.appliedLodFar = !c.isLodFar;
          }

          const sub = s.activeSub;
          const blinkHide = (c.deadlockBlinkTimer || 0) > 0 && (c.deadlockBlinkPhase || 0) >= 0.5;
          sub.model.visible = !blinkHide;

          const op = c.camOpacity !== undefined ? c.camOpacity : 1.0;
          const fading = op < 0.995;
          if (s.appliedColorId !== cId || s.appliedFade !== fading) {
            s.appliedColorId = cId;
            s.appliedFade = fading;
            const baseMat = paintBank.get(vId, cId);
            if (fading) {
              const prevMap = s.fadeMat.map;
              s.fadeMat.map = baseMat.map || null;
              s.fadeMat.color.copy(baseMat.color);
              if (Boolean(prevMap) !== Boolean(s.fadeMat.map)) s.fadeMat.needsUpdate = true;
            }
            const mat = fading ? s.fadeMat : baseMat;
            for (let m = 0; m < sub.bodyMeshes.length; m++) sub.bodyMeshes[m].material = mat;
          }
          if (fading) s.fadeMat.opacity = Math.max(0.2, Math.min(1.0, op));

          if (s.appliedBrake !== c.braking) {
            s.appliedBrake = c.braking;
            const tailMat = c.braking ? tailBrakeMat : tailDimMat;
            sub.tlL.material = tailMat;
            sub.tlR.material = tailMat;
          }

          if (s.appliedLodFar !== c.isLodFar) {
            s.appliedLodFar = c.isLodFar;
            for (let m = 0; m < sub.meshes.length; m++) {
              sub.meshes[m].castShadow = !c.isLodFar;
            }
          }

          if (!c.isLodFar) {
            for (let w = 0; w < sub.wheels.length; w++) {
              if (sub.wheels[w]) sub.wheels[w].rotation.x = c.wheelSpin;
            }
          }
        }
      }

      if (pedestrians && pedestrians.pool) {
        for (let i = 0; i < pedestrians.pool.length; i++) {
          const p = pedestrians.pool[i];
          const s = pedSlots[i];
          s.root.visible = p.active && !p.ragdollActive;
          if (!s.root.visible) continue;

          const downed = p.state === 'DOWNED';
          const fading = downed && p.opacity < 0.995;
          s.root.position.set(p.x, downed ? p.y + 0.16 : p.y, p.z);
          s.root.rotation.y = p.heading;
          s.model.rotation.x = downed ? Math.PI * 0.5 : -p.flinchLean;
          s.shadow.visible = !downed || p.opacity > 0.25;

          if (s.appliedVariant !== p.variant || s.appliedFade !== fading) {
            s.appliedVariant = p.variant;
            s.appliedFade = fading;
            const baseMat = pedMats[p.variant % pedMats.length];
            if (fading) s.fadeMat.map = baseMat.map;
            const mat = fading ? s.fadeMat : baseMat;
            for (let m = 0; m < s.meshes.length; m++) {
              s.meshes[m].material = mat;
            }
          }
          if (fading) s.fadeMat.opacity = Math.max(0, p.opacity);

          const wantShadow = !p.isLodFar && !downed;
          if (s.appliedLodFar !== !wantShadow) {
            s.appliedLodFar = !wantShadow;
            for (let m = 0; m < s.meshes.length; m++) {
              s.meshes[m].castShadow = wantShadow;
            }
          }

          if (p.isLodFar) continue;

          const speed = downed ? 0 : p.speed;
          if (speed <= 0.12) {
            s.idleAction.setEffectiveWeight(1);
            s.walkAction.setEffectiveWeight(0);
            s.runAction.setEffectiveWeight(0);
          } else if (speed <= 2.4) {
            const w = Math.min(1, (speed - 0.12) / 1.5);
            s.idleAction.setEffectiveWeight(1 - w);
            s.walkAction.setEffectiveWeight(w);
            s.runAction.setEffectiveWeight(0);
            s.walkAction.setEffectiveTimeScale(0.75 + 0.35 * w);
          } else {
            const w = Math.min(1, (speed - 2.4) / 2.1);
            s.idleAction.setEffectiveWeight(0);
            s.walkAction.setEffectiveWeight(1 - w);
            s.runAction.setEffectiveWeight(w);
            s.runAction.setEffectiveTimeScale(0.9 + 0.25 * w);
          }
          s.mixer.update(dt);
        }
      }
    },
  };
}
