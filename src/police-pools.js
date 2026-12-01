import * as THREE from 'three';
import { createFootShadowTexture } from './player-rig.js';
import { cloneSkinnedHierarchy } from './agent-pools.js';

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

function createOfficerUniformMaterial(sourceImg) {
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

      if (ny >= 0.48 && nx > 0.58 && b > r + 15 && g > r + 10) {
        const luma = (0.3 * r + 0.59 * g + 0.11 * b) / 80;
        d[i] = Math.min(255, Math.round(22 * luma));
        d[i + 1] = Math.min(255, Math.round(38 * luma));
        d[i + 2] = Math.min(255, Math.round(64 * luma));
      } else if (ny >= 0.48 && nx < 0.60) {
        if ((r > 180 && g < 145) || (r > 195 && g > 195 && b > 195 && nx < 0.50)) {
          d[i] = 32;
          d[i + 1] = 66;
          d[i + 2] = 112;
        }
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

  const officerMat = skinTex?.image
    ? createOfficerUniformMaterial(skinTex.image)
    : new THREE.MeshStandardMaterial({ map: skinTex, roughness: 0.72, metalness: 0.06 });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfff8e4,
    emissive: 0xffebb8,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });
  const tailDimMat = new THREE.MeshStandardMaterial({
    color: 0x771111,
    emissive: 0xcc1818,
    emissiveIntensity: 0.45,
    roughness: 0.25,
  });
  const tailBrakeMat = new THREE.MeshStandardMaterial({
    color: 0x991414,
    emissive: 0xff2222,
    emissiveIntensity: 2.8,
    roughness: 0.22,
  });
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

    model.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (obj.name === 'body') {
        obj.material = cruiserMat;
      } else if (obj.name === 'spoiler') {
        obj.material = navyTrimMat;
      }
    });

    const sideStripe = new THREE.Mesh(stripeGeo, navyTrimMat);
    sideStripe.position.set(0, 0.50, 0.0);

    // sedan-sports.glb body node t=[0, 0.15, -0.025], mesh maxY=0.95 => roof top at local y=1.10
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
    hlL.position.set(0.42, 0.44, 1.32);
    hlR.position.set(-0.42, 0.44, 1.32);
    tlL.position.set(0.42, 0.50, -1.35);
    tlR.position.set(-0.42, 0.50, -1.35);
    model.add(sideStripe, barGroup, hlL, hlR, tlL, tlR);
    root.add(model);
    scene.add(root);

    cruiserSlots.push({
      root,
      wheels: [
        model.getObjectByName('wheel-front-left'),
        model.getObjectByName('wheel-front-right'),
        model.getObjectByName('wheel-back-left'),
        model.getObjectByName('wheel-back-right'),
      ],
      tlL,
      tlR,
      podRed,
      podBlue,
      appliedBrake: false,
      appliedRedOn: true,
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

  const officerSlots = [];
  for (let i = 0; i < officerCount; i++) {
    const root = new THREE.Group();
    root.visible = false;
    const model = cloneSkinnedHierarchy(charGltf.scene);
    model.scale.setScalar(0.47);
    model.traverse((obj) => {
      if (obj.isMesh || obj.isSkinnedMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
        obj.material = officerMat;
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

    officerSlots.push({
      root,
      mixer,
      idleAction,
      walkAction,
      runAction,
    });
  }

  return {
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
        s.root.visible = o.active;
        if (!o.active) continue;

        s.root.position.set(o.x, o.y, o.z);
        s.root.rotation.y = o.heading;

        const speed = o.animSpeed;
        if (speed <= 0.12) {
          s.idleAction.setEffectiveWeight(1);
          s.walkAction.setEffectiveWeight(0);
          s.runAction.setEffectiveWeight(0);
        } else if (speed <= 2.4) {
          const w = Math.min(1, (speed - 0.12) / 1.5);
          s.idleAction.setEffectiveWeight(1 - w);
          s.walkAction.setEffectiveWeight(w);
          s.runAction.setEffectiveWeight(0);
          s.walkAction.setEffectiveTimeScale(0.8 + 0.35 * w);
        } else {
          const w = Math.min(1, (speed - 2.4) / 2.1);
          s.idleAction.setEffectiveWeight(0);
          s.walkAction.setEffectiveWeight(1 - w);
          s.runAction.setEffectiveWeight(w);
          s.runAction.setEffectiveTimeScale(0.95 + 0.25 * w);
        }
        s.mixer.update(dt);
      }
    },
  };
}
