import * as THREE from 'three';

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

/**
 * Build animated car rig from Kenney sedan-sports.glb:
 * - Separate chassisPivot for suspension roll/pitch
 * - Front wheel steering pivots + all-4 wheel rotation
 * - Headlight emitters + SpotLights, brake/night taillights, contact shadow
 */
export function buildCarRig(carGltf, initialHeadlightEmissive) {
  const carRoot = new THREE.Group();
  const carModel = carGltf.scene;
  carModel.scale.setScalar(1.48);

  const chassisPivot = new THREE.Group();
  carModel.add(chassisPivot);

  const bodyNode = carModel.getObjectByName('body');
  const spoilerNode = carModel.getObjectByName('spoiler');
  if (bodyNode) chassisPivot.add(bodyNode);
  if (spoilerNode) chassisPivot.add(spoilerNode);

  carModel.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (obj.material) {
        obj.material.roughness = 0.26;
        obj.material.metalness = 0.34;
        obj.material.envMapIntensity = 1.1;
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

  const lampGeo = new THREE.BoxGeometry(0.22, 0.1, 0.06);
  const hlLeft = new THREE.Mesh(lampGeo, headlightMat);
  hlLeft.position.set(0.42, 0.44, 1.32);
  const hlRight = new THREE.Mesh(lampGeo, headlightMat);
  hlRight.position.set(-0.42, 0.44, 1.32);
  chassisPivot.add(hlLeft, hlRight);

  const tlLeft = new THREE.Mesh(lampGeo, taillightMat);
  tlLeft.position.set(0.42, 0.50, -1.35);
  const tlRight = new THREE.Mesh(lampGeo, taillightMat);
  tlRight.position.set(-0.42, 0.50, -1.35);
  chassisPivot.add(tlLeft, tlRight);

  const headSpotL = new THREE.SpotLight(0xffe7b8, 0, 56, Math.PI / 4.4, 0.62, 0.8);
  headSpotL.position.set(0.45, 0.55, 1.25);
  headSpotL.target.position.set(0.35, -0.45, 16);
  const headSpotR = new THREE.SpotLight(0xffe7b8, 0, 56, Math.PI / 4.4, 0.62, 0.8);
  headSpotR.position.set(-0.45, 0.55, 1.25);
  headSpotR.target.position.set(-0.35, -0.45, 16);
  chassisPivot.add(headSpotL, headSpotL.target, headSpotR, headSpotR.target);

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
  carRoot.add(contactShadow, carModel);

  return {
    carRoot,
    sync(car, isNight) {
      carRoot.position.set(car.x, car.y, car.z);
      carRoot.rotation.y = car.heading;
      chassisPivot.rotation.z = car.bodyRoll;
      chassisPivot.rotation.x = car.bodyPitch;

      steerPivotFL.rotation.y = car.steerAngle;
      steerPivotFR.rotation.y = car.steerAngle;
      if (wheelFL) wheelFL.rotation.x = car.wheelSpin;
      if (wheelFR) wheelFR.rotation.x = car.wheelSpin;
      if (wheelBL) wheelBL.rotation.x = car.wheelSpin;
      if (wheelBR) wheelBR.rotation.x = car.wheelSpin;

      taillightMat.emissiveIntensity = car.braking ? 2.8 : isNight ? 0.9 : 0.35;
    },
    setLighting(emissiveIntensity, spotIntensity) {
      headlightMat.emissiveIntensity = emissiveIntensity;
      headSpotL.intensity = spotIntensity;
      headSpotR.intensity = spotIntensity;
    },
  };
}
