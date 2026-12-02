import test from 'node:test';
import assert from 'node:assert/strict';

import { SAVE_SEED } from '../src/rng.js';
import { createCarState } from '../src/physics.js';
import { createPlayerState, PLAYER_MODES } from '../src/player.js';
import { createPedestrianState } from '../src/pedestrians.js';
import { createTrafficState } from '../src/traffic.js';
import {
  resetCrimeImpactEvents,
  resolvePlayerCarVsTraffic,
  resolveCarsVsPedestrians,
  resolvePlayerCarVsPolice,
} from '../src/interactions.js';
import { createWantedState, WANTED_STATES } from '../src/wanted.js';
import {
  CRIME_TYPES,
  createCrimeDetectorState,
  hasCrimeWitness,
  stepCrimeDetection,
} from '../src/crimes.js';

function makeMockPolice(cruiserX, cruiserZ) {
  return {
    cruisers: [{ active: true, x: cruiserX, z: cruiserZ, heading: Math.PI, speed: 0, braking: false }],
    officers: [],
  };
}

test('crimes require a witness within 25m with clear line of sight', () => {
  const peds = createPedestrianState(SAVE_SEED);
  const w = peds.pool[0];
  w.active = true;
  w.x = 5.8;
  w.z = 40;
  w.heading = Math.atan2(-5.8, 0); // Looking toward road at (0, 40)

  // Clear LOS within 25m
  assert.equal(hasCrimeWitness(0, 40, peds, null, []), true);

  // Blocked by building wall between road and sidewalk witness
  const wallBoxes = [{ minX: 3.5, maxX: 4.5, minZ: 30, maxZ: 50 }];
  assert.equal(hasCrimeWitness(0, 40, peds, null, wallBoxes), false);

  // Too far (> 25m)
  w.z = 70;
  assert.equal(hasCrimeWitness(0, 40, peds, null, []), false);

  // Pedestrian hit with NO other witnesses raises 0 stars
  const wanted = createWantedState();
  const crimes = createCrimeDetectorState();
  const player = createPlayerState();
  player.mode = PLAYER_MODES.DRIVING;
  const car = createCarState();
  car.x = 5.8;
  car.z = 69.5;
  car.speed = 10.0;
  resetCrimeImpactEvents(crimes.impactEvents);
  resolveCarsVsPedestrians(car, null, peds, crimes.impactEvents);
  const raised = stepCrimeDetection(crimes, 1 / 60, wanted, player, car, peds, null, []);
  assert.equal(raised, null);
  assert.equal(wanted.status, WANTED_STATES.CLEAN);
  assert.equal(wanted.level, 0);
});

test('witnessed crimes raise wanted level with fixed severity and +1 repeat cap at 3', () => {
  const wanted = createWantedState();
  const crimes = createCrimeDetectorState();
  const player = createPlayerState();
  player.mode = PLAYER_MODES.DRIVING;

  const car = createCarState();
  car.x = -2.15;
  car.z = 40.0;
  car.heading = Math.PI;
  car.speed = 12.0;

  const traffic = createTrafficState(SAVE_SEED);
  const tc = traffic.pool[0];
  tc.active = true;
  tc.lane = 0;
  tc.dir = -1;
  tc.x = -2.15;
  tc.z = 38.0;
  tc.speed = 4.0;

  const peds = createPedestrianState(SAVE_SEED);
  const witness = peds.pool[0];
  witness.active = true;
  witness.x = -6.0;
  witness.z = 39.0;
  witness.heading = Math.atan2(4, 0);

  // 1) Hard ram ambient car -> 1 star
  resetCrimeImpactEvents(crimes.impactEvents);
  resolvePlayerCarVsTraffic(car, traffic, crimes.impactEvents);
  const c1 = stepCrimeDetection(crimes, 1 / 60, wanted, player, car, peds, null, []);
  assert.equal(c1, CRIME_TYPES.RAM_CAR);
  assert.equal(wanted.status, WANTED_STATES.WANTED);
  assert.equal(wanted.level, 1);

  // 2) Speeding > 90 km/h (25.5 m/s) within 15m of police cruiser -> +1 = 2 stars
  car.speed = 25.6;
  const police = makeMockPolice(-2.15, 28.0);
  resetCrimeImpactEvents(crimes.impactEvents);
  const c2 = stepCrimeDetection(crimes, 1 / 60, wanted, player, car, peds, police, []);
  assert.equal(c2, CRIME_TYPES.SPEEDING_NEAR_POLICE);
  assert.equal(wanted.level, 2);

  // 3) Crashing into police cruiser from CLEAN starts at 2 stars; while at 2 raises to 3
  car.x = -2.15;
  car.z = 29.8;
  car.speed = 10.0;
  resetCrimeImpactEvents(crimes.impactEvents);
  resolvePlayerCarVsPolice(car, police, crimes.impactEvents);
  const c3 = stepCrimeDetection(crimes, 1 / 60, wanted, player, car, peds, police, []);
  assert.equal(c3, CRIME_TYPES.CRASH_POLICE);
  assert.equal(wanted.level, 3);

  // Fresh CLEAN state crashing into police cruiser -> directly 2 stars
  const wanted2 = createWantedState();
  const crimes2 = createCrimeDetectorState();
  car.x = -2.15;
  car.z = 29.8;
  car.speed = 10.0;
  police.cruisers[0].x = -2.15;
  police.cruisers[0].z = 28.0;
  resetCrimeImpactEvents(crimes2.impactEvents);
  resolvePlayerCarVsPolice(car, police, crimes2.impactEvents);
  const c4 = stepCrimeDetection(crimes2, 1 / 60, wanted2, player, car, peds, police, []);
  assert.equal(c4, CRIME_TYPES.CRASH_POLICE);
  assert.equal(wanted2.level, 2);
});

test('shooting pedestrian requires witness for 1 star; shooting police gives 2 stars capped at 3', async () => {
  const { reportPlayerShotCrime } = await import('../src/crimes.js');
  const peds = createPedestrianState(SAVE_SEED);
  const victim = peds.pool[0];
  victim.active = true;
  victim.x = -6.0;
  victim.z = 30.0;

  // Unwitnessed shot at pedestrian -> 0 stars
  const wanted1 = createWantedState();
  const crimes1 = createCrimeDetectorState();
  const pedHit = { hitType: 'ped', targetIndex: 0, hitX: -6.0, hitY: 1.1, hitZ: 30.0, dist: 5 };
  const rNone = reportPlayerShotCrime(crimes1, wanted1, pedHit, -6, 1.3, 25, 0, 0, 1, 60, peds, null, []);
  assert.equal(rNone, null);
  assert.equal(wanted1.level, 0);

  // Witnessed shot at pedestrian -> 1 star
  const witness = peds.pool[1];
  witness.active = true;
  witness.x = -6.0;
  witness.z = 36.0;
  witness.heading = Math.PI; // looking toward z=30
  crimes1.shotPedCooldown = 0;
  const rPed = reportPlayerShotCrime(crimes1, wanted1, pedHit, -6, 1.3, 25, 0, 0, 1, 60, peds, null, []);
  assert.equal(rPed, CRIME_TYPES.SHOOT_PEDESTRIAN);
  assert.equal(wanted1.level, 1);

  // Shooting at or hitting police from CLEAN -> 2 stars, repeat -> cap at 3
  const wanted2 = createWantedState();
  const crimes2 = createCrimeDetectorState();
  const police = makeMockPolice(-2.15, 45.0);
  const missNearCruiser = { hitType: 'none', hitX: -2.15, hitY: 0.9, hitZ: 46.0, dist: 46 };
  const rPol1 = reportPlayerShotCrime(crimes2, wanted2, missNearCruiser, -2.15, 1.2, 20, 0, 0, 1, 60, peds, police, []);
  assert.equal(rPol1, CRIME_TYPES.SHOOT_POLICE);
  assert.equal(wanted2.level, 2);

  crimes2.shotPoliceCooldown = 0;
  const officerHit = { hitType: 'police', targetIndex: 0, hitX: -2.15, hitY: 1.2, hitZ: 40.0, dist: 20 };
  const rPol2 = reportPlayerShotCrime(crimes2, wanted2, officerHit, -2.15, 1.2, 20, 0, 0, 1, 60, peds, police, []);
  assert.equal(rPol2, CRIME_TYPES.SHOOT_POLICE);
  assert.equal(wanted2.level, 3);
});
