import * as THREE from 'three';
import { t } from './i18n.js';

/**
 * Low-draw instanced/shared prop dressing for Story Mission cutscenes (North Café "Kafić Sidro").
 * Anchored in the courtyard/sidewalk pocket around (7.6..10.6, -144.8..-137.0), clear of road & buildings.
 */
export function buildCutsceneProps(scene, initialLang = 'hr') {
  const group = new THREE.Group();
  const propColliders = [
    { x: 7.6, z: -144.2, r: 0.6 },
    { x: 9.8, z: -140.6, r: 0.6 },
    { x: 9.8, z: -137.4, r: 0.6 },
    { x: 10.4, z: -142.2, r: 0.55 },
  ];

  const woodMat = new THREE.MeshStandardMaterial({ color: 0x9b6b43, roughness: 0.82, metalness: 0.05 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x26313d, roughness: 0.45, metalness: 0.45 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x226a9c, roughness: 0.72, metalness: 0.04 });
  const creamMat = new THREE.MeshStandardMaterial({ color: 0xf4ead5, roughness: 0.76, metalness: 0.02 });
  const crateMat = new THREE.MeshStandardMaterial({ color: 0xb07c4a, roughness: 0.88, metalness: 0.02 });

  // 3 café tables (instanced tops + stems + 6 chairs) -> only 4 draw calls total!
  const tableCoords = [
    { x: 7.6, z: -144.2, parasol: false },
    { x: 9.8, z: -140.6, parasol: true },
    { x: 9.8, z: -137.4, parasol: true },
  ];
  const topGeo = new THREE.CylinderGeometry(0.58, 0.58, 0.06, 14);
  const stemGeo = new THREE.CylinderGeometry(0.05, 0.24, 0.74, 10);
  const chairSeatGeo = new THREE.BoxGeometry(0.42, 0.46, 0.42);
  const chairBackGeo = new THREE.BoxGeometry(0.42, 0.44, 0.06);

  const topsInst = new THREE.InstancedMesh(topGeo, creamMat, tableCoords.length);
  const stemsInst = new THREE.InstancedMesh(stemGeo, darkMetalMat, tableCoords.length);
  const seatsInst = new THREE.InstancedMesh(chairSeatGeo, woodMat, tableCoords.length * 2);
  const backsInst = new THREE.InstancedMesh(chairBackGeo, woodMat, tableCoords.length * 2);
  [topsInst, stemsInst, seatsInst, backsInst].forEach((m) => { m.castShadow = true; m.receiveShadow = true; });

  const dummy = new THREE.Object3D();
  for (let i = 0; i < tableCoords.length; i++) {
    const tc = tableCoords[i];
    dummy.position.set(tc.x, 0.12 + 0.75, tc.z);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    topsInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tc.x, 0.12 + 0.37, tc.z);
    dummy.updateMatrix();
    stemsInst.setMatrixAt(i, dummy.matrix);

    for (let c = 0; c < 2; c++) {
      const side = c === 0 ? -1 : 1;
      const cx = tc.x;
      const cz = tc.z + side * 0.82;
      const rotY = side < 0 ? 0 : Math.PI;
      dummy.position.set(cx, 0.12 + 0.23, cz);
      dummy.rotation.set(0, rotY, 0);
      dummy.updateMatrix();
      seatsInst.setMatrixAt(i * 2 + c, dummy.matrix);

      dummy.position.set(cx, 0.12 + 0.64, cz + side * 0.18);
      dummy.updateMatrix();
      backsInst.setMatrixAt(i * 2 + c, dummy.matrix);
    }
  }
  group.add(topsInst, stemsInst, seatsInst, backsInst);

  // 2 parasols (instanced poles + canopies) -> 2 draw calls
  const poleGeo = new THREE.CylinderGeometry(0.035, 0.035, 2.35, 8);
  const canopyGeo = new THREE.ConeGeometry(1.45, 0.55, 8);
  const parasols = tableCoords.filter((tItem) => tItem.parasol);
  const polesInst = new THREE.InstancedMesh(poleGeo, darkMetalMat, parasols.length);
  const canopiesInst = new THREE.InstancedMesh(canopyGeo, canopyMat, parasols.length);
  canopiesInst.castShadow = true;
  for (let i = 0; i < parasols.length; i++) {
    const p = parasols[i];
    dummy.position.set(p.x, 0.12 + 1.2, p.z);
    dummy.rotation.set(0, i * 0.4, 0);
    dummy.updateMatrix();
    polesInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(p.x, 0.12 + 2.38, p.z);
    dummy.updateMatrix();
    canopiesInst.setMatrixAt(i, dummy.matrix);
  }
  group.add(polesInst, canopiesInst);

  // Stacked wooden harbor crates near cafe terrace
  const crateGeo = new THREE.BoxGeometry(0.68, 0.56, 0.68);
  const cratesInst = new THREE.InstancedMesh(crateGeo, crateMat, 3);
  cratesInst.castShadow = true;
  cratesInst.receiveShadow = true;
  [
    [10.4, 0.12 + 0.28, -142.2, 0.15],
    [10.5, 0.12 + 0.28, -141.4, -0.18],
    [10.45, 0.12 + 0.84, -141.8, 0.28],
  ].forEach(([x, y, z, ry], idx) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, ry, 0);
    dummy.updateMatrix();
    cratesInst.setMatrixAt(idx, dummy.matrix);
  });
  group.add(cratesInst);

  // Localized Café Sidro signboard facing west toward the street & cutscene cameras
  const signCanvas = document.createElement('canvas');
  signCanvas.width = 512;
  signCanvas.height = 160;
  const signCtx = signCanvas.getContext('2d');
  const signTex = new THREE.CanvasTexture(signCanvas);
  signTex.colorSpace = THREE.SRGBColorSpace;

  function redrawSign(lang) {
    signCtx.fillStyle = '#14263b';
    signCtx.fillRect(0, 0, 512, 160);
    signCtx.strokeStyle = '#e5bd69';
    signCtx.lineWidth = 8;
    signCtx.strokeRect(10, 10, 492, 140);
    signCtx.fillStyle = '#faf3e3';
    signCtx.textAlign = 'center';
    signCtx.textBaseline = 'middle';
    signCtx.font = 'bold 54px system-ui, -apple-system, sans-serif';
    signCtx.fillText(t(lang, 'cafeSignName').toUpperCase(), 256, 82);
    signTex.needsUpdate = true;
  }
  redrawSign(initialLang);

  const signGroup = new THREE.Group();
  signGroup.position.set(8.85, 0.12, -143.1);
  signGroup.rotation.y = -Math.PI * 0.5;
  const postGeo = new THREE.BoxGeometry(0.1, 2.55, 0.1);
  const postL = new THREE.Mesh(postGeo, darkMetalMat);
  postL.position.set(-1.1, 1.275, 0);
  const postR = new THREE.Mesh(postGeo, darkMetalMat);
  postR.position.set(1.1, 1.275, 0);
  const boardMesh = new THREE.Mesh(
    new THREE.BoxGeometry(2.45, 0.82, 0.12),
    [darkMetalMat, darkMetalMat, darkMetalMat, darkMetalMat, new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.45 }), darkMetalMat]
  );
  boardMesh.position.set(0, 2.38, 0);
  boardMesh.castShadow = true;
  signGroup.add(postL, postR, boardMesh);
  group.add(signGroup);

  scene.add(group);
  return {
    group,
    propColliders,
    setLang(nextLang) {
      redrawSign(nextLang);
    },
  };
}

export function applyCutsceneActing(model, actorId, cutsceneRuntime, dt, isActive = true, allowRightArm = true) {
  if (!model) return;
  const spine = model.getObjectByName('Spine');
  const head = model.getObjectByName('Head');
  const rArm = model.getObjectByName('RightArm');
  const active = Boolean(isActive && cutsceneRuntime && cutsceneRuntime.status === 'PLAYING');
  const acting = cutsceneRuntime?.acting;
  const tSec = acting?.timeSec || 0;
  const speaker = acting?.speaker || '';
  const isSpeaking = active && speaker === actorId;
  const alpha = 1 - Math.exp(-8 * Math.max(0.001, dt || 0.016));

  let targetSpineX = 0;
  let targetSpineZ = 0;
  let targetHeadY = 0;
  let targetHeadX = 0;
  let targetArmX = 0;
  let targetArmZ = 0;

  if (active) {
    const phaseOffset = actorId === 'mara' ? 1.1 : actorId === 'owner' ? 2.3 : actorId === 'enforcer' ? 3.5 : 0.2;
    targetSpineX = Math.sin(tSec * 1.4 + phaseOffset) * 0.035;
    targetSpineZ = Math.cos(tSec * 0.9 + phaseOffset) * 0.03;
    if (isSpeaking) {
      targetHeadY = Math.sin(tSec * 2.1 + phaseOffset) * 0.12;
      targetHeadX = Math.sin(tSec * 3.2) * 0.06;
      targetArmX = -0.32 + Math.sin(tSec * 3.8) * 0.12;
      targetArmZ = -0.14 + Math.cos(tSec * 2.5) * 0.06;
    } else if (speaker) {
      const lookDir = actorId === 'dino' ? 0.14 : -0.14;
      targetHeadY = lookDir + Math.sin(tSec * 1.2 + phaseOffset) * 0.06;
      targetHeadX = Math.sin(tSec * 1.8 + phaseOffset) * 0.035;
    }
  }

  if (spine) {
    spine.rotation.x += (targetSpineX - spine.rotation.x) * alpha;
    spine.rotation.z += (targetSpineZ - spine.rotation.z) * alpha;
  }
  if (head) {
    head.rotation.y += (targetHeadY - head.rotation.y) * alpha;
    head.rotation.x += (targetHeadX - head.rotation.x) * alpha;
  }
  if (rArm && isActive && allowRightArm) {
    rArm.rotation.x += (targetArmX - rArm.rotation.x) * alpha;
    rArm.rotation.z += (targetArmZ - rArm.rotation.z) * alpha;
  }
}

