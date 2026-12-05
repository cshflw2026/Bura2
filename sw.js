const CACHE_VERSION = 'lukavala-20261205094405';

const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './styles/app.css',
  './src/main.js',
  './src/i18n.js',
  './src/i18n-story.js',
  './src/physics.js',
  './src/steering.js',
  './src/vehicles.js',
  './src/locations.js',
  './src/dealership.js',
  './src/garage.js',
  './src/unstuck.js',
  './src/rng.js',
  './src/save-schema.js',
  './src/save-storage.js',
  './src/road-graph.js',
  './src/road-routing.js',
  './src/traffic-mutex.js',
  './src/traffic-ai.js',
  './src/traffic.js',
  './src/vehicle-obb.js',
  './src/vehicle-deadlock.js',
  './src/vehicle-collision.js',
  './src/pedestrian-graph.js',
  './src/pedestrians.js',
  './src/interactions.js',
  './src/wanted.js',
  './src/crimes.js',
  './src/combat.js',
  './src/combat-fx.js',
  './src/blood-fx.js',
  './src/blood-decals.js',
  './src/combat-loop.js',
  './src/hit-detection.js',
  './src/police-units.js',
  './src/police-cruiser.js',
  './src/police-combat.js',
  './src/police.js',
  './src/delivery.js',
  './src/delivery-markers.js',
  './src/agent-pools.js',
  './src/police-pools.js',
  './src/ragdoll-skeleton.js',
  './src/ragdoll.js',
  './src/ragdoll-collision.js',
  './src/ragdoll-pool.js',
  './src/ragdoll-pose.js',
  './src/ragdoll-rig.js',
  './src/ragdoll-triggers.js',
  './src/animation-speed.js',
  './src/player-collision.js',
  './src/player.js',
  './src/player-rig.js',
  './src/input-mapper.js',
  './src/touch-controls.js',
  './src/hud-wanted.js',
  './src/hud-delivery.js',
  './src/hud-dealership.js',
  './src/hud-garage.js',
  './src/hud-minimap.js',
  './src/hud-settings.js',
  './src/hud-perf.js',
  './src/perf-report.js',
  './src/debug-bridge.js',
  './src/game-reset.js',
  './src/hud-layout.js',
  './src/hud-combat.js',
  './src/hud-mission.js',
  './src/missions.js',
  './src/mission-definitions.js',
  './src/mission-validator.js',
  './src/subtitles.js',
  './src/cutscenes.js',
  './src/cutscene-player.js',
  './src/cutscene-props.js',
  './src/landmark-data.js',
  './src/landmarks.js',
  './src/mission-actors.js',
  './src/mission-rig.js',
  './src/mission-helpers.js',
  './src/mission-loop.js',
  './src/aim-camera.js',
  './src/camera-occlusion.js',
  './src/camera.js',
  './src/textures.js',
  './src/water.js',
  './src/road-curbs.js',
  './src/road-geometry.js',
  './src/backdrop-hills.js',
  './src/district-layout.js',
  './src/district-occupancy.js',
  './src/district-furniture.js',
  './src/facade-rules.js',
  './src/facade-atlas.js',
  './src/facade-atlas-parts.js',
  './src/district-facades.js',
  './src/district-props.js',
  './src/district-mesh-builders.js',
  './src/district-facade-meshes.js',
  './src/vegetation-specs.js',
  './src/vegetation-atlas.js',
  './src/popin-fade.js',
  './src/culled-batch.js',
  './src/district-ground.js',
  './src/district-ground-mesh.js',
  './src/shadow-decals.js',
  './src/canopy-fade.js',
  './src/district-details.js',
  './src/world-chunks.js',
  './src/district-buildings.js',
  './src/sports-coupe.js',
  './src/car-rig.js',
  './src/harbor.js',
  './src/quality.js',
  './src/scene.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './vendor/three/VERSION',
  './vendor/three/LICENSE',
  './vendor/three/three.core.min.js',
  './vendor/three/three.module.min.js',
  './vendor/three/addons/loaders/GLTFLoader.js',
  './vendor/three/addons/utils/BufferGeometryUtils.js',
  './vendor/three/addons/environments/RoomEnvironment.js',
  './assets/kenney/car-kit/sedan-sports.glb',
  './assets/kenney/car-kit/hatchback-sports.glb',
  './assets/kenney/car-kit/sedan.glb',
  './assets/kenney/car-kit/van.glb',
  './assets/kenney/car-kit/Textures/colormap.png',
  './assets/kenney/city-kit-commercial/building-a.glb',
  './assets/kenney/city-kit-commercial/building-d.glb',
  './assets/kenney/city-kit-commercial/building-f.glb',
  './assets/kenney/city-kit-commercial/Textures/colormap.png',
  './assets/kenney/city-kit-suburban/building-type-a.glb',
  './assets/kenney/city-kit-suburban/building-type-b.glb',
  './assets/kenney/city-kit-suburban/building-type-c.glb',
  './assets/kenney/city-kit-suburban/building-type-d.glb',
  './assets/kenney/city-kit-suburban/planter.glb',
  './assets/kenney/city-kit-suburban/Textures/colormap.png',
  './assets/kenney/city-kit-roads/light-curved.glb',
  './assets/kenney/city-kit-roads/Textures/colormap.png',
  './assets/kenney/nature-kit/tree_palm.glb',
  './assets/kenney/nature-kit/tree_palmDetailedShort.glb',
  './assets/kenney/nature-kit/tree_palmDetailedTall.glb',
  './assets/kenney/nature-kit/tree_pineTallA.glb',
  './assets/kenney/nature-kit/tree_pineTallB.glb',
  './assets/kenney/nature-kit/rock_largeA.glb',
  './assets/kenney/animated-characters-protagonists/character-medium.glb',
  './assets/kenney/animated-characters-protagonists/idle.glb',
  './assets/kenney/animated-characters-protagonists/walk.glb',
  './assets/kenney/animated-characters-protagonists/run.glb',
  './assets/kenney/animated-characters-protagonists/Skins/skater-masculine.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const reqUrl = new URL(event.request.url);
  if (reqUrl.origin !== self.location.origin) return;
  // Never intercept CI screenshots under /screens/
  if (reqUrl.pathname.includes('/screens/')) return;

  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((networkRes) => {
        if (networkRes && networkRes.status === 200) {
          const clone = networkRes.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(event.request, clone));
        }
        return networkRes;
      });
    })
  );
});
