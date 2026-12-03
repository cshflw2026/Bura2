import * as THREE from 'three';
import { createWeaponSocketForCharacter, applyProceduralArmRaise } from './combat-fx.js';

export function createFootShadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(12, 10, 8, 0.52)');
  grad.addColorStop(0.6, 'rgba(12, 10, 8, 0.24)');
  grad.addColorStop(1, 'rgba(12, 10, 8, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Build animated humanoid character rig from Kenney animated-characters-protagonists.
 * Blends Idle / Walk / Run AnimationClips smoothly by horizontal speed with zero allocations.
 */
export function buildPlayerRig({
  charGltf,
  idleGltf,
  walkGltf,
  runGltf,
  skinTex,
  walkSpeed = 3.6,
  runSpeed = 6.8,
}) {
  const playerRoot = new THREE.Group();
  const charModel = charGltf.scene;
  charModel.scale.setScalar(0.47); // ~1.77 m tall matching car & harbor scale

  skinTex.colorSpace = THREE.SRGBColorSpace;
  skinTex.flipY = false;
  skinTex.needsUpdate = true;

  const skinMat = new THREE.MeshStandardMaterial({
    map: skinTex,
    roughness: 0.72,
    metalness: 0.04,
  });

  charModel.traverse((obj) => {
    if (obj.isMesh || obj.isSkinnedMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false;
      obj.material = skinMat;
    }
  });

  const footShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 1.15),
    new THREE.MeshBasicMaterial({
      map: createFootShadowTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  footShadow.rotation.x = -Math.PI / 2;
  footShadow.position.y = 0.015;
  playerRoot.add(footShadow, charModel);

  const mixer = new THREE.AnimationMixer(charModel);
  const idleClip =
    THREE.AnimationClip.findByName(idleGltf.animations, 'Idle') || idleGltf.animations[0];
  const walkClip =
    THREE.AnimationClip.findByName(walkGltf.animations, 'Walk') || walkGltf.animations[0];
  const runClip =
    THREE.AnimationClip.findByName(runGltf.animations, 'Run') || runGltf.animations[0];

  const idleAction = mixer.clipAction(idleClip);
  const walkAction = mixer.clipAction(walkClip);
  const runAction = mixer.clipAction(runClip);

  idleAction.play();
  walkAction.play();
  runAction.play();
  idleAction.setEffectiveWeight(1);
  walkAction.setEffectiveWeight(0);
  runAction.setEffectiveWeight(0);

  const weaponRig = createWeaponSocketForCharacter(charModel);

  return {
    playerRoot,
    charModel,
    skinMat,
    sync(player, dt, combat = null) {
      playerRoot.visible = player.visible && !player.ragdollActive;
      if (!playerRoot.visible) return;

      playerRoot.position.set(player.x, player.y, player.z);
      playerRoot.rotation.y = player.heading;

      const speed = player.speed;
      if (speed <= 0.12) {
        idleAction.setEffectiveWeight(1);
        walkAction.setEffectiveWeight(0);
        runAction.setEffectiveWeight(0);
      } else if (speed <= walkSpeed) {
        const w = Math.min(1, (speed - 0.12) / Math.max(0.1, walkSpeed - 0.12));
        idleAction.setEffectiveWeight(1 - w);
        walkAction.setEffectiveWeight(w);
        runAction.setEffectiveWeight(0);
        walkAction.setEffectiveTimeScale(0.75 + 0.35 * w);
      } else {
        const w = Math.min(1, (speed - walkSpeed) / Math.max(0.1, runSpeed - walkSpeed));
        idleAction.setEffectiveWeight(0);
        walkAction.setEffectiveWeight(1 - w);
        runAction.setEffectiveWeight(w);
        runAction.setEffectiveTimeScale(0.9 + 0.25 * w);
      }

      mixer.update(dt);
      if (combat) {
        weaponRig.socket.visible = !combat.wasted;
        weaponRig.setWeapon(combat.equippedId);
        applyProceduralArmRaise(weaponRig, charModel, combat.armRaiseT || 0, player.camPitch || 0);
      }
    },
  };
}
