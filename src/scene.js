import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createAdriaticWater } from './water.js';
import { buildCarRig, createCarPaintBank } from './car-rig.js';
import { createSportsCoupeModel } from './sports-coupe.js';
import { buildHarborEnvironment } from './harbor.js';
import { buildPlayerRig } from './player-rig.js';
import { buildAgentPools } from './agent-pools.js';
import { buildPolicePools } from './police-pools.js';
import { TRAFFIC_CONFIG } from './traffic.js';
import { PED_CONFIG } from './pedestrians.js';
import { POLICE_CONFIG } from './police.js';
import { buildDeliveryMarkers, buildLocationMarkers, buildMissionMarkers } from './delivery-markers.js';
import { WORLD_LOCATIONS } from './locations.js';
import { MISSION_GIVER } from './mission-definitions.js';
import { buildMissionRig } from './mission-rig.js';
import { buildCutsceneProps } from './cutscene-props.js';
import { buildWorldLandmarks } from './landmarks.js';
import { getQualitySpec } from './quality.js';
import { createCombatFxPool } from './combat-fx.js';
import { createBloodFxPool } from './blood-decals.js';
import { buildRagdollRigPool } from './ragdoll-rig.js';
import { auditSceneTextureMemory } from './district-ground-mesh.js';
import { buildActivityRender, getActivitySidewalkColliders } from './activity-render.js';

const _sunOffset = new THREE.Vector3();

const GOLDEN_PRESET = {
  sunDir: new THREE.Vector3(-0.82, 0.2588, -0.51).normalize(), // ~15 deg elevation
  sunColor: 0xffcf88,
  sunIntensity: 2.75,
  hemiSky: 0x8cc0ee,
  hemiGround: 0xb98d5c,
  hemiIntensity: 0.95,
  fogColor: 0xebb686,
  fogDensity: 0.004,
  skyHorizon: 0xf4b179,
  skyZenith: 0x3b71a8,
  skyGlow: 0xffdfa8,
  waterDeep: 0x064e63,
  waterShallow: 0x1ac2b4,
  lampEmissive: 0.15,
  headlightIntensity: 0.0,
  headlightEmissive: 0.35,
};

const NIGHT_PRESET = {
  sunDir: new THREE.Vector3(-0.62, 0.45, -0.64).normalize(),
  sunColor: 0x7da2d6,
  sunIntensity: 0.65,
  hemiSky: 0x263f6b,
  hemiGround: 0x1b1f2a,
  hemiIntensity: 0.52,
  fogColor: 0x142238,
  fogDensity: 0.0052,
  skyHorizon: 0x1f3554,
  skyZenith: 0x091120,
  skyGlow: 0x456391,
  waterDeep: 0x041d2e,
  waterShallow: 0x0c4b5c,
  lampEmissive: 2.6,
  headlightIntensity: 95.0,
  headlightEmissive: 3.0,
};

function createSkyDome() {
  const geometry = new THREE.SphereGeometry(320, 24, 16);
  const uniforms = {
    uHorizonColor: { value: new THREE.Color(GOLDEN_PRESET.skyHorizon) },
    uZenithColor: { value: new THREE.Color(GOLDEN_PRESET.skyZenith) },
    uGlowColor: { value: new THREE.Color(GOLDEN_PRESET.skyGlow) },
    uSunDir: { value: GOLDEN_PRESET.sunDir.clone() },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uHorizonColor;
      uniform vec3 uZenithColor;
      uniform vec3 uGlowColor;
      uniform vec3 uSunDir;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 sky = mix(uHorizonColor, uZenithColor, pow(h, 0.52));
        float sunCos = max(dot(d, normalize(uSunDir)), 0.0);
        float halo = pow(sunCos, 10.0) * 0.42;
        float disc = smoothstep(0.9982, 0.9994, sunCos) * 1.15;
        sky += uGlowColor * (halo + disc);
        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  return { mesh: new THREE.Mesh(geometry, material), uniforms };
}

function detectSoftwareGl() {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export async function createHarborScene(canvas) {
  const isSoftwareGl = detectSoftwareGl();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isSoftwareGl, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  let activeQualitySpec = getQualitySpec('high');
  let resScale = 1.0;
  let appliedPixelRatio = 0;
  function applyPixelRatio() {
    const cap = isSoftwareGl ? Math.min(1.0, activeQualitySpec.dprCap) : activeQualitySpec.dprCap;
    const target = Math.max(0.7, Math.min(window.devicePixelRatio || 1, cap) * resScale);
    if (Math.abs(target - appliedPixelRatio) > 0.01) {
      appliedPixelRatio = target;
      renderer.setPixelRatio(target);
      renderer.setSize(window.innerWidth, window.innerHeight, false);
    }
  }
  applyPixelRatio();
  renderer.setSize(window.innerWidth, window.innerHeight, false);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(GOLDEN_PRESET.fogColor, GOLDEN_PRESET.fogDensity);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / Math.max(1, window.innerHeight), 0.25, 560);
  const sky = createSkyDome();
  scene.add(sky.mesh);
  const hemiLight = new THREE.HemisphereLight(GOLDEN_PRESET.hemiSky, GOLDEN_PRESET.hemiGround, GOLDEN_PRESET.hemiIntensity);
  const sunLight = new THREE.DirectionalLight(GOLDEN_PRESET.sunColor, GOLDEN_PRESET.sunIntensity);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 5; sunLight.shadow.camera.far = 220;
  sunLight.shadow.camera.left = -58; sunLight.shadow.camera.right = 58;
  sunLight.shadow.camera.top = 58; sunLight.shadow.camera.bottom = -58;
  sunLight.shadow.bias = -0.0005; sunLight.shadow.normalBias = 0.025; sunLight.shadow.radius = 2.5;
  scene.add(hemiLight, sunLight, sunLight.target);

  const water = createAdriaticWater(-10.2);
  scene.add(water.mesh);

  const gltfLoader = new GLTFLoader();
  const loadGlb = (p) => new Promise((res, rej) => gltfLoader.load(p, res, undefined, rej));
  const texLoader = new THREE.TextureLoader();
  const loadTex = (p) => new Promise((res, rej) => texLoader.load(p, res, undefined, rej));

  const [
    carStarter, carHatch, carSedan, carVan,
    bSubA, bSubB, bSubC, bSubD, bComA, bComD, bComF,
    palmDetShort, palmDetTall, palmSimple, pineTallA, pineTallB,
    lampGltf, planterGltf, rockAGltf,
    charGltf, idleGltf, walkGltf, runGltf, skinTex,
  ] = await Promise.all([
    loadGlb('./assets/kenney/car-kit/sedan-sports.glb'),
    loadGlb('./assets/kenney/car-kit/hatchback-sports.glb'),
    loadGlb('./assets/kenney/car-kit/sedan.glb'),
    loadGlb('./assets/kenney/car-kit/van.glb'),
    loadGlb('./assets/kenney/city-kit-suburban/building-type-a.glb'),
    loadGlb('./assets/kenney/city-kit-suburban/building-type-b.glb'),
    loadGlb('./assets/kenney/city-kit-suburban/building-type-c.glb'),
    loadGlb('./assets/kenney/city-kit-suburban/building-type-d.glb'),
    loadGlb('./assets/kenney/city-kit-commercial/building-a.glb'),
    loadGlb('./assets/kenney/city-kit-commercial/building-d.glb'),
    loadGlb('./assets/kenney/city-kit-commercial/building-f.glb'),
    loadGlb('./assets/kenney/nature-kit/tree_palmDetailedShort.glb'),
    loadGlb('./assets/kenney/nature-kit/tree_palmDetailedTall.glb'),
    loadGlb('./assets/kenney/nature-kit/tree_palm.glb'),
    loadGlb('./assets/kenney/nature-kit/tree_pineTallA.glb'),
    loadGlb('./assets/kenney/nature-kit/tree_pineTallB.glb'),
    loadGlb('./assets/kenney/city-kit-roads/light-curved.glb'),
    loadGlb('./assets/kenney/city-kit-suburban/planter.glb'),
    loadGlb('./assets/kenney/nature-kit/rock_largeA.glb'),
    loadGlb('./assets/kenney/animated-characters-protagonists/character-medium.glb'),
    loadGlb('./assets/kenney/animated-characters-protagonists/idle.glb'),
    loadGlb('./assets/kenney/animated-characters-protagonists/walk.glb'),
    loadGlb('./assets/kenney/animated-characters-protagonists/run.glb'),
    loadTex('./assets/kenney/animated-characters-protagonists/Skins/skater-masculine.png'),
  ]);

  const carSports = createSportsCoupeModel(THREE);
  const carGltfs = { starter: carStarter, hatchback: carHatch, sedan: carSedan, van: carVan, sports: carSports };
  const paintBank = createCarPaintBank(carGltfs);

  const agentPools = buildAgentPools({
    scene, carGltfs, paintBank, charGltf, idleGltf, walkGltf, runGltf, skinTex,
    trafficCount: TRAFFIC_CONFIG.poolSize, pedCount: PED_CONFIG.poolSize,
  });
  const policePools = buildPolicePools({
    scene, carGltf: carStarter, charGltf, idleGltf, walkGltf, runGltf, skinTex,
    cruiserCount: POLICE_CONFIG.cruiserPoolSize, officerCount: POLICE_CONFIG.officerPoolSize,
  });
  const carRig = buildCarRig(carGltfs, paintBank, GOLDEN_PRESET.headlightEmissive);
  scene.add(carRig.carRoot);
  const playerRig = buildPlayerRig({ charGltf, idleGltf, walkGltf, runGltf, skinTex });
  scene.add(playerRig.playerRoot);
  const missionRig = buildMissionRig({ scene, carGltfs, paintBank, charGltf, idleGltf, walkGltf, runGltf, skinTex });
  const activityRender = buildActivityRender({ scene, carGltfs, paintBank, charGltf, idleGltf, skinTex });
  const ragdollRig = buildRagdollRigPool({
    scene, charGltf, pedMats: agentPools.pedMats, officerMats: policePools.officerMats,
    playerMat: playerRig.skinMat, hostileMats: missionRig.hostileMats, clerkMat: activityRender.clerkMat,
  });
  const combatFx = createCombatFxPool(scene);
  const bloodFx = createBloodFxPool(scene);
  const deliveryMarkers = buildDeliveryMarkers(scene);
  const locationMarkers = buildLocationMarkers(scene, WORLD_LOCATIONS);
  const missionMarkers = buildMissionMarkers(scene, MISSION_GIVER);
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const harbor = await buildHarborEnvironment(
    scene,
    { bSubA, bSubB, bSubC, bSubD, bComA, bComD, bComF, palmDetShort, palmDetTall, palmSimple, pineTallA, pineTallB, lampGltf, planterGltf, rockAGltf, carHatch, carSedan, carVan },
    maxAniso, GOLDEN_PRESET.lampEmissive
  );
  const cutsceneProps = buildCutsceneProps(scene);
  if (harbor.worldColliders?.circles) {
    if (cutsceneProps.propColliders) harbor.worldColliders.circles.push(...cutsceneProps.propColliders);
    harbor.worldColliders.circles.push(...getActivitySidewalkColliders());
  }
  const landmarks = buildWorldLandmarks(scene, { carGltfs, paintBank });

  let isNight = false;

  function setNightMode(night) {
    isNight = Boolean(night);
    const p = isNight ? NIGHT_PRESET : GOLDEN_PRESET;

    sunLight.color.setHex(p.sunColor);
    sunLight.intensity = p.sunIntensity;
    hemiLight.color.setHex(p.hemiSky);
    hemiLight.groundColor.setHex(p.hemiGround);
    hemiLight.intensity = p.hemiIntensity;
    scene.fog.color.setHex(p.fogColor);
    scene.fog.density = p.fogDensity;
    scene.environmentIntensity = isNight ? 0.25 : 0.55;

    sky.uniforms.uHorizonColor.value.setHex(p.skyHorizon);
    sky.uniforms.uZenithColor.value.setHex(p.skyZenith);
    sky.uniforms.uGlowColor.value.setHex(p.skyGlow);
    sky.uniforms.uSunDir.value.copy(p.sunDir);

    water.uniforms.uSunDir.value.copy(p.sunDir);
    water.uniforms.uSunColor.value.setHex(p.sunColor);
    water.uniforms.uDeepColor.value.setHex(p.waterDeep);
    water.uniforms.uShallowColor.value.setHex(p.waterShallow);
    water.uniforms.uSkyHorizonColor.value.setHex(p.skyHorizon);
    water.uniforms.uSkyZenithColor.value.setHex(p.skyZenith);
    water.uniforms.uFogColor.value.setHex(p.fogColor);
    water.uniforms.uFogDensity.value = p.fogDensity;

    harbor.lampBulbMat.emissiveIntensity = p.lampEmissive;
    carRig.setLighting(p.headlightEmissive, p.headlightIntensity);

    const ptIntensity = isNight ? 26.0 : 0.0;
    for (let i = 0; i < harbor.nightLights.length; i++) {
      harbor.nightLights[i].intensity = ptIntensity;
    }
  }

  function afterDraw(cb) {
    const gl = renderer.getContext();
    if (!gl || typeof gl.fenceSync !== 'function') { window.setTimeout(cb, 80); return; }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) window.setTimeout(poll, 5);
      else { if (sync) gl.deleteSync(sync); window.setTimeout(cb, 80); }
    };
    window.setTimeout(poll, 5);
  }

  return {
    renderer, scene, camera, isSoftwareGl, afterDraw, combatFx, bloodFx,
    buildingBoxes: harbor.buildingBoxes, obstacles: harbor.obstacles,
    worldColliders: harbor.worldColliders, getChunkStats: harbor.getChunkStats,
    getTextureAudit: () => auditSceneTextureMemory(scene, sunLight),
    setBloodMode: (mode) => bloodFx.setMode(mode),
    spawnBloodHit: (x, y, z, groundY, dx, dz, speedScale = 1) => bloodFx.spawnHit(x, y, z, groundY, dx, dz, speedScale),
    captureRagdollStartPose(body, kind, slotIdx) {
      const model = kind === 'player' ? playerRig.charModel
        : kind === 'police' ? policePools.getOfficerModel(slotIdx)
        : kind === 'hostile' ? missionRig.getHostileModel(slotIdx)
        : kind === 'clerk' ? activityRender.getClerkModel(slotIdx)
        : agentPools.getPedModel(slotIdx);
      if (model) ragdollRig.captureStartPoseFromModel(body, model);
    },
    setNightMode, getNightMode: () => isNight,
    setLang: (lang) => { cutsceneProps.setLang(lang); activityRender.setLang(lang); },
    setQualityTier(tierId) {
      const next = getQualitySpec(tierId);
      const shadowChanged = sunLight.shadow.mapSize.width !== next.shadowMapSize;
      activeQualitySpec = next;
      harbor.setQualityTier?.(next.id);
      bloodFx.setQualityTier(next.id);
      applyPixelRatio();
      if (shadowChanged) {
        sunLight.shadow.mapSize.set(next.shadowMapSize, next.shadowMapSize);
        if (sunLight.shadow.map) { sunLight.shadow.map.dispose(); sunLight.shadow.map = null; }
      }
      return next;
    },
    getQualityTier: () => activeQualitySpec.id,
    getPixelRatio: () => appliedPixelRatio,
    setResolutionScale(nextScale) {
      const clamped = Number.isFinite(nextScale) ? Math.max(0.7, Math.min(1.0, nextScale)) : 1.0;
      if (Math.abs(clamped - resScale) > 0.005) {
        resScale = clamped;
        applyPixelRatio();
      }
      return resScale;
    },
    getResolutionScale: () => resScale,
    resize() {
      camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
      camera.updateProjectionMatrix();
      applyPixelRatio();
      renderer.setSize(window.innerWidth, window.innerHeight, false);
    },
    syncFrame(car, player, traffic, pedestrians, police, camState, elapsed, dt, delivery = null, locationAvail = null, combat = null, ragdollPool = null, mf = null, worldFrozen = false, af = null) {
      const modalFreeze = (dt || 0) === 0;
      const agentFreeze = Boolean(worldFrozen) || modalFreeze;
      const cutRt = mf?.cutscene || null;
      carRig.sync(car, isNight);
      if (player) playerRig.sync(player, dt || 0, combat, modalFreeze, cutRt);
      agentPools.sync(traffic, pedestrians, isNight, dt || 0, agentFreeze, cutRt);
      policePools.sync(police, isNight, dt || 0, agentFreeze);
      if (mf) { missionRig.sync(mf.actors, mf.car, isNight, dt || 0, agentFreeze, cutRt); missionMarkers.sync(mf.mission, mf.target, elapsed, mf.dimGiver); }
      if (af) activityRender.sync({ ...af, isNight, dt: dt || 0, frozen: agentFreeze, elapsed });
      ragdollRig.sync(ragdollPool, activeQualitySpec.id);
      combatFx.step(dt || 0);
      bloodFx.step(dt || 0);
      deliveryMarkers.sync(delivery, elapsed);
      locationMarkers.sync(locationAvail, elapsed);
      if (camState.fov && Math.abs(camera.fov - camState.fov) > 0.05) { camera.fov = camState.fov; camera.updateProjectionMatrix(); }
      camera.position.set(camState.posX, camState.posY, camState.posZ);
      camera.lookAt(camState.lookX, camState.lookY, camState.lookZ);

      sky.mesh.position.copy(camera.position);
      const activeSunDir = isNight ? NIGHT_PRESET.sunDir : GOLDEN_PRESET.sunDir;
      _sunOffset.copy(activeSunDir).multiplyScalar(95);
      const camCar = player && player.activeCarKind === 'mission' && mf?.car ? mf.car : car;
      const focusX = player && player.visible ? player.x : camCar.x;
      const focusZ = player && player.visible ? player.z : camCar.z;
      const ldx = camState.lookX - camState.posX;
      const ldz = camState.lookZ - camState.posZ;
      const lLen = Math.hypot(ldx, ldz) || 1;
      sunLight.target.position.set(focusX + (ldx / lLen) * 14, 0, focusZ + (ldz / lLen) * 14);
      sunLight.position.copy(sunLight.target.position).add(_sunOffset);
      water.uniforms.uTime.value = elapsed;
      harbor.updateEnvironment?.(elapsed, activeQualitySpec.id);
    },
    render() {
      harbor.updateFrustumCulling(camera, activeQualitySpec);
      landmarks.updateVisibility(camera, activeQualitySpec, harbor.buildingBoxes?.camPropBoxes);
      renderer.render(scene, camera);
    },
  };
}
