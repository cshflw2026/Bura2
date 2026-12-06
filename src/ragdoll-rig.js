import * as THREE from 'three';
import { cloneSkinnedHierarchy } from './agent-pools.js';
import { RAGDOLL_POOL_SIZE } from './ragdoll-pool.js';
import {
  RAGDOLL_BONE_NAMES,
  RIGID_BIND_BONE_NAMES,
  createRagdollPoseScratch,
  computeRagdollBoneQuats,
} from './ragdoll-pose.js';

const _qWorld = new THREE.Quaternion();
const _qUpper = new THREE.Quaternion();
const _qSh = new THREE.Quaternion();
const _qInv = new THREE.Quaternion();
const _qRel = new THREE.Quaternion();

function extractBindPoseData(charScene) {
  const probe = cloneSkinnedHierarchy(charScene);
  const hipsCtrl = probe.getObjectByName('HipsCtrl');
  const hips = probe.getObjectByName('Hips');
  if (hipsCtrl) {
    hipsCtrl.position.set(0, 0, 0);
    hipsCtrl.quaternion.identity();
  }
  if (hips) {
    hips.position.set(0, 0, 0);
    hips.quaternion.identity();
  }
  probe.updateMatrixWorld(true);

  const upperChest = probe.getObjectByName('UpperChest');
  const leftShoulder = probe.getObjectByName('LeftShoulder');
  const rightShoulder = probe.getObjectByName('RightShoulder');

  hips.getWorldQuaternion(_qWorld);
  upperChest.getWorldQuaternion(_qUpper);
  _qInv.copy(_qWorld).invert();
  _qRel.copy(_qInv).multiply(_qUpper);
  const spineWorldOffset = [_qRel.x, _qRel.y, _qRel.z, _qRel.w];

  _qInv.copy(_qUpper).invert();
  leftShoulder.getWorldQuaternion(_qSh);
  _qRel.copy(_qInv).multiply(_qSh);
  const leftShoulderWorldOffset = [_qRel.x, _qRel.y, _qRel.z, _qRel.w];

  rightShoulder.getWorldQuaternion(_qSh);
  _qRel.copy(_qInv).multiply(_qSh);
  const rightShoulderWorldOffset = [_qRel.x, _qRel.y, _qRel.z, _qRel.w];

  const bindLocalQuats = RAGDOLL_BONE_NAMES.map((name) => {
    const b = probe.getObjectByName(name);
    if (!b) return [0, 0, 0, 1];
    return [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w];
  });

  const rigidBindQuats = RIGID_BIND_BONE_NAMES.map((name) => {
    const b = probe.getObjectByName(name);
    if (!b) return [0, 0, 0, 1];
    return [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w];
  });

  return {
    spineWorldOffset,
    leftShoulderWorldOffset,
    rightShoulderWorldOffset,
    bindLocalQuats,
    rigidBindQuats,
  };
}

export function captureRigStartPose(body, sourceModel) {
  if (!body || !sourceModel) return false;
  sourceModel.updateMatrixWorld(true);
  const dst = body.startBoneWorldQuats;
  for (let i = 0; i < RAGDOLL_BONE_NAMES.length; i++) {
    const bone = sourceModel.getObjectByName(RAGDOLL_BONE_NAMES[i]);
    if (!bone) {
      dst[i * 4] = 0; dst[i * 4 + 1] = 0; dst[i * 4 + 2] = 0; dst[i * 4 + 3] = 1;
      continue;
    }
    if (i === 0) {
      bone.getWorldQuaternion(_qWorld);
      dst[0] = _qWorld.x; dst[1] = _qWorld.y; dst[2] = _qWorld.z; dst[3] = _qWorld.w;
    } else {
      const q = bone.quaternion;
      dst[i * 4] = q.x; dst[i * 4 + 1] = q.y; dst[i * 4 + 2] = q.z; dst[i * 4 + 3] = q.w;
    }
  }
  body.hasStartPose = true;
  body.blendTimerSec = 0;
  return true;
}

export function buildRagdollRigPool({ scene, charGltf, pedMats, officerMats, playerMat, hostileMats = [], clerkMat = null }) {
  const bindData = extractBindPoseData(charGltf.scene);
  const poseScratch = createRagdollPoseScratch();

  const capCrownGeo = new THREE.CylinderGeometry(0.425, 0.388, 0.28, 16);
  const capBandGeo = new THREE.CylinderGeometry(0.394, 0.384, 0.085, 16);
  const capVisorGeo = new THREE.BoxGeometry(0.58, 0.055, 0.28);
  const capNavyMat = new THREE.MeshStandardMaterial({ color: 0x132642, roughness: 0.55, metalness: 0.12 });
  const capBandMat = new THREE.MeshStandardMaterial({ color: 0xd9c282, roughness: 0.35, metalness: 0.35 });
  const capVisorMat = new THREE.MeshStandardMaterial({ color: 0x0b121c, roughness: 0.35, metalness: 0.2 });

  const slots = [];
  for (let i = 0; i < RAGDOLL_POOL_SIZE; i++) {
    const root = new THREE.Group();
    root.visible = false;
    const model = cloneSkinnedHierarchy(charGltf.scene);
    model.scale.setScalar(0.47);

    const hipsCtrl = model.getObjectByName('HipsCtrl');
    if (hipsCtrl) {
      hipsCtrl.position.set(0, 0, 0);
      hipsCtrl.quaternion.identity();
    }
    const hips = model.getObjectByName('Hips');
    if (hips) {
      hips.position.set(0, 0, 0);
    }

    const meshes = [];
    model.traverse((obj) => {
      if (obj.isMesh || obj.isSkinnedMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
        meshes.push(obj);
      }
    });

    const bones = RAGDOLL_BONE_NAMES.map((name) => model.getObjectByName(name));
    RIGID_BIND_BONE_NAMES.forEach((name, idx) => {
      const rb = model.getObjectByName(name);
      const q = bindData.rigidBindQuats[idx];
      if (rb && q) rb.quaternion.set(q[0], q[1], q[2], q[3]);
    });

    const capGroup = new THREE.Group();
    capGroup.scale.set(0.87, 1.0, 1.03);
    capGroup.rotation.x = -0.06;
    const capCrown = new THREE.Mesh(capCrownGeo, capNavyMat);
    capCrown.position.set(0, 0.145, 0);
    const capBand = new THREE.Mesh(capBandGeo, capBandMat);
    capBand.position.set(0, 0.015, 0);
    const capVisor = new THREE.Mesh(capVisorGeo, capVisorMat);
    capVisor.position.set(0, -0.012, 0.40);
    capVisor.rotation.x = 0.22;
    capGroup.add(capCrown, capBand, capVisor);
    capGroup.visible = false;

    const headBone = model.getObjectByName('Head');
    if (headBone) {
      capGroup.position.set(0, 0.785, -0.035);
      headBone.add(capGroup);
    }

    const fadeMat = new THREE.MeshStandardMaterial({
      map: pedMats[0].map, roughness: 0.74, metalness: 0.04, transparent: true, opacity: 1,
    });

    root.add(model);
    scene.add(root);

    slots.push({
      root,
      model,
      meshes,
      bones,
      capGroup,
      fadeMat,
      appliedKind: '',
      appliedVariant: -1,
      appliedFade: false,
      appliedShadow: true,
    });
  }

  return {
    bindData,
    captureStartPoseFromModel: captureRigStartPose,
    sync(ragdollPool, qualityTier = 'high') {
      if (!ragdollPool || !ragdollPool.bodies) return;
      const bodies = ragdollPool.bodies;

      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        const b = bodies[i];
        if (!b || !b.active) {
          s.root.visible = false;
          continue;
        }
        s.root.visible = true;
        s.root.position.set(b.pos[0], b.pos[1], b.pos[2]);

        const quats = computeRagdollBoneQuats(b, bindData, poseScratch);
        for (let k = 0; k < s.bones.length; k++) {
          const bone = s.bones[k];
          if (!bone) continue;
          const o = k * 4;
          bone.quaternion.set(quats[o], quats[o + 1], quats[o + 2], quats[o + 3]);
        }

        const isPolice = b.kind === 'police';
        if (s.capGroup.visible !== isPolice) s.capGroup.visible = isPolice;

        const fading = b.opacity < 0.995;
        const variant = b.variant || 0;
        if (s.appliedKind !== b.kind || s.appliedVariant !== variant || s.appliedFade !== fading) {
          s.appliedKind = b.kind;
          s.appliedVariant = variant;
          s.appliedFade = fading;
          const baseMat = b.kind === 'player'
            ? playerMat
            : (isPolice ? officerMats[variant % officerMats.length]
              : (b.kind === 'clerk' && clerkMat
                ? clerkMat
                : (b.kind === 'hostile' && hostileMats.length > 0
                  ? hostileMats[variant % hostileMats.length]
                  : pedMats[variant % pedMats.length])));
          if (fading) {
            s.fadeMat.map = baseMat.map;
            s.fadeMat.needsUpdate = true;
          }
          const mat = fading ? s.fadeMat : baseMat;
          for (let m = 0; m < s.meshes.length; m++) {
            s.meshes[m].material = mat;
          }
        }
        if (fading) {
          s.fadeMat.opacity = Math.max(0, Math.min(1, b.opacity));
        }

        const wantShadow = !fading && qualityTier !== 'low';
        if (s.appliedShadow !== wantShadow) {
          s.appliedShadow = wantShadow;
          for (let m = 0; m < s.meshes.length; m++) {
            s.meshes[m].castShadow = wantShadow;
          }
        }
      }
    },
  };
}
