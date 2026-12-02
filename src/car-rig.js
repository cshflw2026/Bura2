import * as THREE from 'three';
import { VEHICLE_IDS, VEHICLE_CATALOG, getVehicleSpec, getVehicleColorSpec } from './vehicles.js';

function createContactShadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 60);
  grad.addColorStop(0, 'rgba(12, 10, 8, 0.62)');
  grad.addColorStop(0.55, 'rgba(12, 10, 8, 0.34)');
  grad.addColorStop(1, 'rgba(12, 10, 8, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function isPaintPixel(sourcePaint, r, g, b) {
  if (sourcePaint === 'green') {
    return g > r + 35 && g > b + 15 && r >= 20 && r <= 130 && g >= 115 && b >= 85 && b <= 165;
  }
  if (sourcePaint === 'blue') {
    return b > r + 55 && b > g + 35 && r >= 65 && r <= 140 && g >= 85 && g <= 165 && b >= 175;
  }
  return r > 190 && g > 70 && g < 168 && b < 110;
}

function createRepaintedMaterial(sourceImg, sourcePaint, paintRgb) {
  const canvas = document.createElement('canvas');
  canvas.width = sourceImg.width || 256;
  canvas.height = sourceImg.height || 256;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(sourceImg, 0, 0, canvas.width, canvas.height);
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;
  const baseDiv = sourcePaint === 'green' ? 145 : sourcePaint === 'blue' ? 138 : 172;

  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    if (isPaintPixel(sourcePaint, r, g, b)) {
      const shade = (0.3 * r + 0.59 * g + 0.11 * b) / baseDiv;
      d[i] = Math.min(255, Math.round(paintRgb[0] * shade));
      d[i + 1] = Math.min(255, Math.round(paintRgb[1] * shade));
      d[i + 2] = Math.min(255, Math.round(paintRgb[2] * shade));
    }
  }
  ctx.putImageData(imgData, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.needsUpdate = true;
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.27,
    metalness: 0.33,
    envMapIntensity: 1.08,
  });
}

export function createCarPaintBank(carGltfs) {
  const byKey = new Map();
  for (let i = 0; i < VEHICLE_IDS.length; i++) {
    const id = VEHICLE_IDS[i];
    const spec = VEHICLE_CATALOG[id];
    const gltf = carGltfs[id];
    const srcImg = gltf?.scene?.getObjectByName('body')?.material?.map?.image;
    const fallbackMat = gltf?.scene?.getObjectByName('body')?.material;
    for (let c = 0; c < spec.colors.length; c++) {
      const col = spec.colors[c];
      let mat = fallbackMat;
      if (spec.sourcePaint === 'procedural') {
        mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(col.rgb[0] / 255, col.rgb[1] / 255, col.rgb[2] / 255),
          roughness: 0.27,
          metalness: 0.33,
          envMapIntensity: 1.08,
        });
      } else if (srcImg) {
        mat = createRepaintedMaterial(srcImg, spec.sourcePaint, col.rgb);
      }
      byKey.set(`${id}:${col.id}`, mat);
    }
  }
  return {
    get(vehicleId, colorId) {
      const spec = getVehicleSpec(vehicleId);
      const col = getVehicleColorSpec(spec.id, colorId);
      return byKey.get(`${spec.id}:${col.id}`) || byKey.get(`${spec.id}:${spec.colors[0].id}`);
    },
  };
}

const _sharedLampGeo = new THREE.BoxGeometry(0.22, 0.1, 0.06);

function createVehicleSubRig(gltf, spec, headlightMat, taillightMat) {
  const carModel = gltf.scene.clone(true);
  carModel.scale.setScalar(spec.scale);

  const chassisPivot = new THREE.Group();
  carModel.add(chassisPivot);

  const chassisParts = [];
  for (let i = 0; i < carModel.children.length; i++) {
    const child = carModel.children[i];
    if (child !== chassisPivot && !/^wheel-/i.test(child.name)) {
      chassisParts.push(child);
    }
  }
  for (let i = 0; i < chassisParts.length; i++) {
    chassisPivot.add(chassisParts[i]);
  }

  const bodyMeshes = [];
  carModel.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (!obj.userData.keepMaterial && (obj.name === 'body' || obj.name === 'spoiler' || /wheel/i.test(obj.name))) {
        bodyMeshes.push(obj);
      }
    }
  });

  const wheelFL = carModel.getObjectByName('wheel-front-left');
  const wheelFR = carModel.getObjectByName('wheel-front-right');
  const wheelBL = carModel.getObjectByName('wheel-back-left');
  const wheelBR = carModel.getObjectByName('wheel-back-right');

  const steerPivotFL = new THREE.Group();
  const steerPivotFR = new THREE.Group();
  if (wheelFL) {
    steerPivotFL.position.copy(wheelFL.position);
    wheelFL.position.set(0, 0, 0);
    steerPivotFL.add(wheelFL);
    carModel.add(steerPivotFL);
  }
  if (wheelFR) {
    steerPivotFR.position.copy(wheelFR.position);
    wheelFR.position.set(0, 0, 0);
    steerPivotFR.add(wheelFR);
    carModel.add(steerPivotFR);
  }

  const r = spec.rig;
  const hlLeft = new THREE.Mesh(_sharedLampGeo, headlightMat);
  hlLeft.position.set(r.hlX, r.hlY, r.hlZ);
  const hlRight = new THREE.Mesh(_sharedLampGeo, headlightMat);
  hlRight.position.set(-r.hlX, r.hlY, r.hlZ);
  chassisPivot.add(hlLeft, hlRight);

  const tlLeft = new THREE.Mesh(_sharedLampGeo, taillightMat);
  tlLeft.position.set(r.tlX, r.tlY, r.tlZ);
  const tlRight = new THREE.Mesh(_sharedLampGeo, taillightMat);
  tlRight.position.set(-r.tlX, r.tlY, r.tlZ);
  chassisPivot.add(tlLeft, tlRight);

  return {
    carModel,
    chassisPivot,
    bodyMeshes,
    steerPivotFL,
    steerPivotFR,
    wheelFL,
    wheelFR,
    wheelBL,
    wheelBR,
  };
}

/**
 * Pooled 5-vehicle animated player car rig with zero swap allocations and <= 2 spotlights.
 */
export function buildCarRig(carGltfs, paintBank, initialHeadlightEmissive) {
  const carRoot = new THREE.Group();

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfff5dc,
    emissive: 0xffdf9e,
    emissiveIntensity: initialHeadlightEmissive,
    roughness: 0.2,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0x771111,
    emissive: 0xcc1818,
    emissiveIntensity: 0.35,
    roughness: 0.25,
  });

  const subRigs = {};
  for (let i = 0; i < VEHICLE_IDS.length; i++) {
    const id = VEHICLE_IDS[i];
    const spec = VEHICLE_CATALOG[id];
    const sub = createVehicleSubRig(carGltfs[id], spec, headlightMat, taillightMat);
    sub.carModel.visible = false;
    carRoot.add(sub.carModel);
    subRigs[id] = sub;
  }

  const spotGroup = new THREE.Group();
  const headSpotL = new THREE.SpotLight(0xffe7b8, 0, 56, Math.PI / 4.4, 0.62, 0.8);
  headSpotL.position.set(0.66, 0.82, 1.85);
  headSpotL.target.position.set(0.52, -0.66, 23.6);
  const headSpotR = new THREE.SpotLight(0xffe7b8, 0, 56, Math.PI / 4.4, 0.62, 0.8);
  headSpotR.position.set(-0.66, 0.82, 1.85);
  headSpotR.target.position.set(-0.52, -0.66, 23.6);
  spotGroup.add(headSpotL, headSpotL.target, headSpotR, headSpotR.target);
  carRoot.add(spotGroup);

  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.3, 4.4),
    new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.02;
  carRoot.add(contactShadow);

  const fadeMat = new THREE.MeshStandardMaterial({
    roughness: 0.27,
    metalness: 0.33,
    envMapIntensity: 1.08,
    transparent: true,
    opacity: 1,
  });

  let activeId = '';
  let activeColor = '';
  let activeSub = null;
  let appliedFade = false;
  let lastMatKey = '';

  function applyVehicleVisual(vehicleId, colorId) {
    const spec = getVehicleSpec(vehicleId);
    const col = getVehicleColorSpec(spec.id, colorId);
    if (activeId === spec.id && activeColor === col.id && activeSub) return;

    if (activeSub) activeSub.carModel.visible = false;
    activeId = spec.id;
    activeColor = col.id;
    activeSub = subRigs[spec.id];
    activeSub.carModel.visible = true;
    appliedFade = false;
    lastMatKey = '';

    const mat = paintBank.get(spec.id, col.id);
    for (let i = 0; i < activeSub.bodyMeshes.length; i++) {
      activeSub.bodyMeshes[i].material = mat;
    }

    const r = spec.rig;
    const s = spec.scale;
    headSpotL.position.set(r.hlX * s, (r.hlY + 0.1) * s, r.hlZ * s);
    headSpotR.position.set(-r.hlX * s, (r.hlY + 0.1) * s, r.hlZ * s);
    contactShadow.scale.set(r.shadowW / 2.3, r.shadowL / 4.4, 1);
  }

  applyVehicleVisual('starter', 'coral');

  return {
    carRoot,
    setActiveVehicle: applyVehicleVisual,
    sync(car, isNight) {
      applyVehicleVisual(car.vehicleId, car.colorId);
      const blinkHide = (car.deadlockBlinkTimer || 0) > 0 && (car.deadlockBlinkPhase || 0) >= 0.5;
      activeSub.carModel.visible = !blinkHide;

      const op = car.camOpacity !== undefined ? car.camOpacity : 1.0;
      const fading = op < 0.995;
      const matKey = `${activeId}:${activeColor}`;
      if (appliedFade !== fading || (fading && lastMatKey !== matKey)) {
        appliedFade = fading;
        lastMatKey = matKey;
        const baseMat = paintBank.get(activeId, activeColor);
        if (fading) {
          const prevMap = fadeMat.map;
          fadeMat.map = baseMat.map || null;
          fadeMat.color.copy(baseMat.color);
          if (Boolean(prevMap) !== Boolean(fadeMat.map)) fadeMat.needsUpdate = true;
        }
        const targetMat = fading ? fadeMat : baseMat;
        for (let i = 0; i < activeSub.bodyMeshes.length; i++) {
          activeSub.bodyMeshes[i].material = targetMat;
        }
      }
      if (fading) fadeMat.opacity = Math.max(0.2, Math.min(1.0, op));

      carRoot.position.set(car.x, car.y, car.z);
      carRoot.rotation.set(car.tiltPitch || 0, car.heading, car.tiltRoll || 0, 'YXZ');
      activeSub.chassisPivot.rotation.z = car.bodyRoll;
      activeSub.chassisPivot.rotation.x = car.bodyPitch;
      spotGroup.rotation.z = car.bodyRoll;
      spotGroup.rotation.x = car.bodyPitch;

      activeSub.steerPivotFL.rotation.y = car.steerAngle;
      activeSub.steerPivotFR.rotation.y = car.steerAngle;
      if (activeSub.wheelFL) activeSub.wheelFL.rotation.x = car.wheelSpin;
      if (activeSub.wheelFR) activeSub.wheelFR.rotation.x = car.wheelSpin;
      if (activeSub.wheelBL) activeSub.wheelBL.rotation.x = car.wheelSpin;
      if (activeSub.wheelBR) activeSub.wheelBR.rotation.x = car.wheelSpin;

      taillightMat.emissiveIntensity = car.braking ? 2.8 : isNight ? 0.9 : 0.35;
    },
    setLighting(emissiveIntensity, spotIntensity) {
      headlightMat.emissiveIntensity = emissiveIntensity;
      headSpotL.intensity = spotIntensity;
      headSpotR.intensity = spotIntensity;
    },
  };
}
