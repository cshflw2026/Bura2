import * as THREE from 'three';
import { createFootShadowTexture } from './player-rig.js';
import { cloneSkinnedHierarchy } from './agent-pools.js';
import { createWeaponSocketForCharacter, applyProceduralArmRaise } from './combat-fx.js';

function createPoliceCruiserMaterial(sourceImg) {
  const canvas = document.createElement('canvas');
  canvas.width = sourceImg.width || 256;
  canvas.height = sourceImg.height || 256;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(sourceImg, 0, 0, canvas.width, canvas.height);
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;

  // Original coastal patrol two-tone livery (crisp white + Adriatic navy, zero insignia)
  for (let py = 0; py < canvas.height; py++) {
    const ny = py / canvas.height;
    for (let px = 0; px < canvas.width; px++) {
      const i = (py * canvas.width + px) * 4;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      if (r > 190 && g > 70 && g < 168 && b < 110) {
        const shade = (0.3 * r + 0.59 * g + 0.11 * b) / 172;
        const isStripe = ny > 0.45 && ny < 0.62;
        const base = isStripe ? [24, 54, 96] : [238, 240, 242];
        d[i] = Math.min(255, Math.round(base[0] * shade));
        d[i + 1] = Math.min(255, Math.round(base[1] * shade));
        d[i + 2] = Math.min(255, Math.round(base[2] * shade));
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.needsUpdate = true;
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.25,
    metalness: 0.34,
    envMapIntensity: 1.1,
  });
}

const OFFICER_PALETTES = [
  { hair: [42, 28, 20], skin: [242, 192, 160] },
  { hair: [164, 118, 62], skin: [246, 204, 176] },
  { hair: [28, 24, 24], skin: [184, 130, 94] },
  { hair: [132, 128, 124], skin: [228, 174, 138] },
];

function createOfficerUniformMaterial(sourceImg, pal) {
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
        d[i] = Math.min(255, Math.round(16 * luma));
        d[i + 1] = Math.min(255, Math.round(28 * luma));
        d[i + 2] = Math.min(255, Math.round(52 * luma));
      } else if (ny >= 0.48 && nx < 0.60) {
        if ((r > 180 && g < 145) || (r > 195 && g > 195 && b > 195 && nx < 0.50)) {
          d[i] = 24;
          d[i + 1] = 48;
          d[i + 2] = 86;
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
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72, metalness: 0.06 });
}

export function buildPolicePools({
  scene,
  carGltf,
  charGltf,
  idleGltf,
  walkGltf,
  runGltf,
  skinTex,
  cruiserCount,
  officerCount,
}) {
  const carImg = carGltf.scene.getObjectByName('body')?.material?.map?.image;
  const cruiserMat = carImg
    ? createPoliceCruiserMaterial(carImg)
    : new THREE.MeshStandardMaterial({ color: 0xeaf0f5, roughness: 0.25, metalness: 0.34 });

  const officerMats = skinTex?.image
    ? OFFICER_PALETTES.map((pal) => createOfficerUniformMaterial(skinTex.image, pal))
    : [new THREE.MeshStandardMaterial({ map: skinTex, roughness: 0.72, metalness: 0.06 })];

  const headlightMat = new THREE.MeshStandardMaterial({ color: 0xfff8e4, emissive: 0xffebb8, emissiveIntensity: 1.5, roughness: 0.2 });
  const tailDimMat = new THREE.MeshStandardMaterial({ color: 0x771111, emissive: 0xcc1818, emissiveIntensity: 0.45, roughness: 0.25 });
  const tailBrakeMat = new THREE.MeshStandardMaterial({ color: 0x991414, emissive: 0xff2222, emissiveIntensity: 2.8, roughness: 0.22 });
  const navyTrimMat = new THREE.MeshStandardMaterial({ color: 0x163b6e, roughness: 0.28, metalness: 0.3 });
  const barBaseMat = new THREE.MeshStandardMaterial({ color: 0x1b2028, roughness: 0.4, metalness: 0.6 });
  const redOnMat = new THREE.MeshStandardMaterial({ color: 0xff2b2b, emissive: 0xff2222, emissiveIntensity: 3.6, roughness: 0.15 });
  const redOffMat = new THREE.MeshStandardMaterial({ color: 0x5c1414, emissive: 0x550c0c, emissiveIntensity: 0.35, roughness: 0.25 });
  const blueOnMat = new THREE.MeshStandardMaterial({ color: 0x2f88ff, emissive: 0x247eff, emissiveIntensity: 3.6, roughness: 0.15 });
  const blueOffMat = new THREE.MeshStandardMaterial({ color: 0x122a54, emissive: 0x0d2144, emissiveIntensity: 0.35, roughness: 0.25 });

  const lampGeo = new THREE.BoxGeometry(0.22, 0.1, 0.06);
  const stripeGeo = new THREE.BoxGeometry(1.29, 0.10, 0.70);
  const barBaseGeo = new THREE.BoxGeometry(0.84, 0.07, 0.20);
  const podGeo = new THREE.BoxGeometry(0.30, 0.09, 0.18);

  const cruiserSlots = [];
  for (let i = 0; i < cruiserCount; i++) {
    const root = new THREE.Group();
    root.visible = false;
    const model = carGltf.scene.clone(true);
    model.scale.setScalar(1.48);

    const bodyMeshes = [];
    const trimMeshes = [];
    model.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (obj.name === 'body') { obj.material = cruiserMat; bodyMeshes.push(obj); }
      else if (obj.name === 'spoiler') { obj.material = navyTrimMat; trimMeshes.push(obj); }
    });

    const sideStripe = new THREE.Mesh(stripeGeo, navyTrimMat);
    sideStripe.position.set(0, 0.50, 0.0);
    trimMeshes.push(sideStripe);

    const barGroup = new THREE.Group();
    barGroup.position.set(0, 1.13, -0.04);
    const barMount = new THREE.Mesh(barBaseGeo, barBaseMat);
    const podRed = new THREE.Mesh(podGeo, redOnMat);
    podRed.position.set(-0.24, 0.025, 0);
    const podBlue = new THREE.Mesh(podGeo, blueOffMat);
    podBlue.position.set(0.24, 0.025, 0);
    barGroup.add(barMount, podRed, podBlue);

    const hlL = new THREE.Mesh(lampGeo, headlightMat);
    const hlR = new THREE.Mesh(lampGeo, headlightMat);
    const tlL = new THREE.Mesh(lampGeo, tailDimMat);
    const tlR = new THREE.Mesh(lampGeo, tailDimMat);
    hlL.position.set(0.42, 0.44, 1.32); hlR.position.set(-0.42, 0.44, 1.32);
    tlL.position.set(0.42, 0.50, -1.35); tlR.position.set(-0.42, 0.50, -1.35);
    model.add(sideStripe, barGroup, hlL, hlR, tlL, tlR);
    root.add(model);
    scene.add(root);

    const fadeMat = new THREE.MeshStandardMaterial({ map: cruiserMat.map || null, color: cruiserMat.color, roughness: 0.25, metalness: 0.34, envMapIntensity: 1.1, transparent: true, opacity: 1 });
    const trimFadeMat = new THREE.MeshStandardMaterial({ color: 0x163b6e, roughness: 0.28, metalness: 0.3, transparent: true, opacity: 1 });
    cruiserSlots.push({
      root, model, bodyMeshes, trimMeshes, fadeMat, trimFadeMat,
      wheels: [
        model.getObjectByName('wheel-front-left'),
        model.getObjectByName('wheel-front-right'),
        model.getObjectByName('wheel-back-left'),
        model.getObjectByName('wheel-back-right'),
      ],
      tlL, tlR, podRed, podBlue, appliedBrake: false, appliedRedOn: true, appliedFade: false,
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

  const capCrownGeo = new THREE.CylinderGeometry(0.425, 0.388, 0.28, 18);
  const capBandGeo = new THREE.CylinderGeometry(0.394, 0.384, 0.085, 18);
  const capVisorGeo = new THREE.BoxGeometry(0.58, 0.055, 0.28);
  const capNavyMat = new THREE.MeshStandardMaterial({ color: 0x132642, roughness: 0.55, metalness: 0.12 });
  const capBandMat = new THREE.MeshStandardMaterial({ color: 0xd9c282, roughness: 0.35, metalness: 0.35 });
  const capVisorMat = new THREE.MeshStandardMaterial({ color: 0x0b121c, roughness: 0.35, metalness: 0.2 });

  const officerSlots = [];
  for (let i = 0; i < officerCount; i++) {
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
        obj.material = officerMats[i % officerMats.length];
        meshes.push(obj);
      }
    });

    const capGroup = new THREE.Group();
    // Match character-medium's oval skull cross-section (narrower X, deeper Z)
    capGroup.scale.set(0.87, 1.0, 1.03);
    capGroup.rotation.x = -0.06;
    const capCrown = new THREE.Mesh(capCrownGeo, capNavyMat);
    capCrown.position.set(0, 0.145, 0);
    capCrown.castShadow = true;
    const capBand = new THREE.Mesh(capBandGeo, capBandMat);
    capBand.position.set(0, 0.015, 0);
    const capVisor = new THREE.Mesh(capVisorGeo, capVisorMat);
    capVisor.position.set(0, -0.012, 0.40);
    capVisor.rotation.x = 0.22;
    capGroup.add(capCrown, capBand, capVisor);

    const headBone = model.getObjectByName('Head');
    if (headBone) {
      capGroup.position.set(0, 0.785, -0.035);
      headBone.add(capGroup);
    } else {
      capGroup.position.set(0, 3.49, -0.035);
      model.add(capGroup);
    }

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

    const weaponRig = createWeaponSocketForCharacter(model);
    weaponRig.setWeapon('pistol');

    const fadeMat = new THREE.MeshStandardMaterial({
      map: officerMats[0].map, roughness: 0.72, metalness: 0.06, transparent: true, opacity: 1,
    });
    officerSlots.push({
      root, model, shadow, weaponRig, meshes, fadeMat, mixer,
      idleAction, walkAction, runAction,
      appliedVariant: i % officerMats.length, appliedFade: false,
    });
  }

  return {
    officerMats,
    getOfficerModel(idx) { return officerSlots[idx]?.model || null; },
    sync(police, isNight, dt) {
      headlightMat.emissiveIntensity = isNight ? 3.2 : 1.5;
      tailDimMat.emissiveIntensity = isNight ? 0.95 : 0.45;
      if (!police) return;

      for (let i = 0; i < police.cruisers.length; i++) {
        const u = police.cruisers[i];
        const s = cruiserSlots[i];
        s.root.visible = u.active;
        if (!u.active) continue;

        s.root.position.set(u.x, u.y, u.z);
        s.root.rotation.y = u.heading;
        const blinkHide = (u.deadlockBlinkTimer || 0) > 0 && (u.deadlockBlinkPhase || 0) >= 0.5;
        s.model.visible = !blinkHide;

        const op = u.camOpacity !== undefined ? u.camOpacity : 1.0;
        const fading = op < 0.995;
        if (s.appliedFade !== fading) {
          s.appliedFade = fading;
          const bm = fading ? s.fadeMat : cruiserMat;
          const tm = fading ? s.trimFadeMat : navyTrimMat;
          for (let m = 0; m < s.bodyMeshes.length; m++) s.bodyMeshes[m].material = bm;
          for (let m = 0; m < s.trimMeshes.length; m++) s.trimMeshes[m].material = tm;
        }
        if (fading) {
          const clampedOp = Math.max(0.2, Math.min(1.0, op));
          s.fadeMat.opacity = clampedOp;
          s.trimFadeMat.opacity = clampedOp;
        }

        if (s.appliedBrake !== u.braking) {
          s.appliedBrake = u.braking;
          const tMat = u.braking ? tailBrakeMat : tailDimMat;
          s.tlL.material = tMat;
          s.tlR.material = tMat;
        }

        const redOn = u.sirenPhase < 0.5;
        if (s.appliedRedOn !== redOn) {
          s.appliedRedOn = redOn;
          s.podRed.material = redOn ? redOnMat : redOffMat;
          s.podBlue.material = redOn ? blueOffMat : blueOnMat;
        }

        for (let w = 0; w < s.wheels.length; w++) {
          if (s.wheels[w]) s.wheels[w].rotation.x = u.wheelSpin;
        }
      }

      for (let i = 0; i < police.officers.length; i++) {
        const o = police.officers[i];
        const s = officerSlots[i];
        s.root.visible = o.active && !o.ragdollActive;
        if (!s.root.visible) continue;

        const downed = o.state === 'DOWNED';
        const fading = downed && (o.opacity ?? 1) < 0.995;
        const v = (o.variant || 0) % officerMats.length;
        if (s.appliedVariant !== v || s.appliedFade !== fading) {
          s.appliedVariant = v;
          s.appliedFade = fading;
          const baseMat = officerMats[v];
          if (fading) s.fadeMat.map = baseMat.map;
          const mat = fading ? s.fadeMat : baseMat;
          for (let m = 0; m < s.meshes.length; m++) {
            s.meshes[m].material = mat;
          }
        }
        if (fading) s.fadeMat.opacity = Math.max(0, o.opacity ?? 1);

        s.root.position.set(o.x, downed ? o.y + 0.16 : o.y, o.z);
        s.root.rotation.y = o.heading;
        s.model.rotation.x = downed ? Math.PI * 0.5 : 0;
        s.shadow.visible = !downed || (o.opacity ?? 1) > 0.25;

        const speed = downed ? 0 : o.animSpeed;
        if (speed <= 0.12) {
          s.idleAction.setEffectiveWeight(1); s.walkAction.setEffectiveWeight(0); s.runAction.setEffectiveWeight(0);
        } else if (speed <= 2.4) {
          const w = Math.min(1, (speed - 0.12) / 1.5);
          s.idleAction.setEffectiveWeight(1 - w); s.walkAction.setEffectiveWeight(w); s.runAction.setEffectiveWeight(0);
          s.walkAction.setEffectiveTimeScale(0.8 + 0.35 * w);
        } else {
          const w = Math.min(1, (speed - 2.4) / 2.1);
          s.idleAction.setEffectiveWeight(0); s.walkAction.setEffectiveWeight(1 - w); s.runAction.setEffectiveWeight(w);
          s.runAction.setEffectiveTimeScale(0.95 + 0.25 * w);
        }
        s.mixer.update(dt);
        if (s.weaponRig) applyProceduralArmRaise(s.weaponRig, s.model, downed ? 0 : (o.armRaiseT || 0), 0);
      }
    },
  };
}
