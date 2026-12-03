/**
 * Pure data definitions for Sidrište Story Arc (Missions 1 & 2 implemented).
 * Zero DOM, zero WebGL, zero Math.random(), zero hard-coded player text.
 */

import { STEP_TYPES } from './missions.js';

export const MISSION_ORDER = Object.freeze(['mission_1', 'mission_2']);
export const MISSION_IDS = Object.freeze(['mission_1', 'mission_2']);

export const SPEAKER_STYLES = Object.freeze({
  dino: Object.freeze({ nameKey: 'speakerDino', color: '#e8eef5' }),
  mara: Object.freeze({ nameKey: 'speakerMara', color: '#5fd3bc' }),
  toni: Object.freeze({ nameKey: 'speakerToni', color: '#f4b942' }),
  owner: Object.freeze({ nameKey: 'speakerOwner', color: '#c8d6e5' }),
  enforcer: Object.freeze({ nameKey: 'speakerEnforcer', color: '#ff7a70' }),
});

export const MISSION_GIVER = Object.freeze({
  id: 'mara_fish_market',
  nameKey: 'speakerMara',
  x: -6.8,
  y: 0.12,
  z: 36.0,
  heading: Math.PI * 0.25,
  triggerRadius: 3.4,
  colorHex: 0xf4c542,
  mapColor: '#f4c542',
  letter: 'M',
});

export const CUTSCENE_DEFINITIONS = Object.freeze({
  m1_intro: Object.freeze({
    id: 'm1_intro',
    cast: Object.freeze([
      Object.freeze({ id: 'mara', x: -6.8, y: 0.12, z: 36.0, heading: 0.4, pose: 'idle' }),
      Object.freeze({ id: 'dino', x: -5.5, y: 0.12, z: 34.9, heading: -2.6, pose: 'idle' }),
    ]),
    shots: Object.freeze([
      Object.freeze({
        durationSec: 5.8,
        fov: 50,
        easing: 'smooth',
        pos: Object.freeze([-3.2, 2.2, 40.4]),
        lookAt: Object.freeze([-6.2, 1.3, 35.4]),
        subtitle: Object.freeze({ speaker: 'mara', textKey: 'm1CutIntro1', durationSec: 5.6 }),
      }),
      Object.freeze({
        durationSec: 5.2,
        fov: 48,
        easing: 'easeInOut',
        pos: Object.freeze([1.4, 1.9, 32.5]),
        lookAt: Object.freeze([-2.15, 0.85, 28.0]),
        subtitle: Object.freeze({ speaker: 'dino', textKey: 'm1CutIntro2', durationSec: 5.0 }),
      }),
      Object.freeze({
        durationSec: 5.8,
        fov: 52,
        easing: 'smooth',
        pos: Object.freeze([-9.2, 2.1, 32.2]),
        lookAt: Object.freeze([-6.2, 1.2, 27.0]),
        subtitle: Object.freeze({ speaker: 'mara', textKey: 'm1CutIntro3', durationSec: 5.7 }),
      }),
    ]),
  }),
  m1_outro: Object.freeze({
    id: 'm1_outro',
    cast: Object.freeze([]),
    shots: Object.freeze([
      Object.freeze({
        durationSec: 4.8,
        fov: 50,
        easing: 'smooth',
        pos: Object.freeze([382.5, 2.6, -241.0]),
        lookAt: Object.freeze([388.25, 1.0, -248.0]),
        subtitle: Object.freeze({ speaker: 'dino', textKey: 'm1CutOutro1', durationSec: 4.5 }),
      }),
      Object.freeze({
        durationSec: 4.2,
        fov: 54,
        easing: 'easeInOut',
        pos: Object.freeze([393.5, 4.2, -256.0]),
        lookAt: Object.freeze([388.25, 0.9, -248.0]),
        subtitle: Object.freeze({ speaker: 'mara', textKey: 'm1CutOutro2', durationSec: 4.0 }),
      }),
    ]),
  }),
  m2_intro: Object.freeze({
    id: 'm2_intro',
    cast: Object.freeze([
      Object.freeze({ id: 'mara', x: -6.8, y: 0.12, z: 36.0, heading: 0.4, pose: 'idle' }),
      Object.freeze({ id: 'dino', x: -5.5, y: 0.12, z: 34.9, heading: -2.6, pose: 'idle' }),
    ]),
    shots: Object.freeze([
      Object.freeze({
        durationSec: 5.8,
        fov: 50,
        easing: 'smooth',
        pos: Object.freeze([-3.4, 2.1, 39.8]),
        lookAt: Object.freeze([-6.2, 1.3, 35.4]),
        subtitle: Object.freeze({ speaker: 'mara', textKey: 'm2CutIntro1', durationSec: 5.6 }),
      }),
      Object.freeze({
        durationSec: 5.6,
        fov: 52,
        easing: 'linear',
        pos: Object.freeze([-4.2, 2.4, 22.0]),
        lookAt: Object.freeze([0.0, 1.6, -12.0]),
        subtitle: Object.freeze({ speaker: 'toni', textKey: 'm2CutIntro2', durationSec: 5.4 }),
      }),
      Object.freeze({
        durationSec: 5.8,
        fov: 48,
        easing: 'easeInOut',
        pos: Object.freeze([-7.8, 1.9, 31.8]),
        lookAt: Object.freeze([-4.5, 1.2, 33.8]),
        subtitle: Object.freeze({ speaker: 'mara', textKey: 'm2CutIntro3', durationSec: 5.6 }),
      }),
    ]),
  }),
  m2_confrontation: Object.freeze({
    id: 'm2_confrontation',
    cast: Object.freeze([
      Object.freeze({ id: 'dino', x: 5.5, y: 0.12, z: -141.5, heading: 0.2, pose: 'idle' }),
      Object.freeze({ id: 'owner', x: 6.8, y: 0.12, z: -142.0, heading: -1.7, pose: 'idle' }),
      Object.freeze({ id: 'ambush_0', x: 6.5, y: 0.12, z: -135.0, heading: Math.PI, pose: 'aim' }),
      Object.freeze({ id: 'ambush_1', x: 7.4, y: 0.12, z: -149.0, heading: 0.0, pose: 'aim' }),
      Object.freeze({ id: 'ambush_2', x: -5.6, y: 0.12, z: -142.0, heading: Math.PI * 0.5, pose: 'aim' }),
    ]),
    shots: Object.freeze([
      Object.freeze({
        durationSec: 5.8,
        fov: 48,
        easing: 'smooth',
        pos: Object.freeze([4.2, 1.9, -138.2]),
        lookAt: Object.freeze([6.4, 1.3, -141.9]),
        subtitle: Object.freeze({ speaker: 'owner', textKey: 'm2CutConf1', durationSec: 5.5 }),
      }),
      Object.freeze({
        durationSec: 5.8,
        fov: 52,
        easing: 'easeInOut',
        pos: Object.freeze([2.8, 2.2, -144.8]),
        lookAt: Object.freeze([6.8, 1.2, -136.5]),
        subtitle: Object.freeze({ speaker: 'enforcer', textKey: 'm2CutConf2', durationSec: 5.5 }),
      }),
      Object.freeze({
        durationSec: 3.5,
        fov: 50,
        easing: 'smooth',
        pos: Object.freeze([4.6, 1.8, -144.6]),
        lookAt: Object.freeze([6.0, 1.2, -138.0]),
        subtitle: Object.freeze({ speaker: 'dino', textKey: 'm2CutConf3', durationSec: 3.2 }),
      }),
    ]),
  }),
  m2_outro: Object.freeze({
    id: 'm2_outro',
    cast: Object.freeze([]),
    shots: Object.freeze([
      Object.freeze({
        durationSec: 4.8,
        fov: 50,
        easing: 'smooth',
        pos: Object.freeze([191.5, 2.4, 117.0]),
        lookAt: Object.freeze([196.75, 0.9, 110.0]),
        subtitle: Object.freeze({ speaker: 'toni', textKey: 'm2CutOutro1', durationSec: 4.5 }),
      }),
      Object.freeze({
        durationSec: 4.4,
        fov: 54,
        easing: 'easeInOut',
        pos: Object.freeze([201.5, 4.0, 102.0]),
        lookAt: Object.freeze([196.75, 0.9, 110.0]),
        subtitle: Object.freeze({ speaker: 'mara', textKey: 'm2CutOutro2', durationSec: 4.2 }),
      }),
    ]),
  }),
});

export const MISSION_1 = Object.freeze({
  id: 'mission_1',
  order: 1,
  titleKey: 'm1Title',
  offerDescKey: 'm1OfferDesc',
  giverId: MISSION_GIVER.id,
  giverNameKey: 'speakerMara',
  rewardCents: 25000,
  usesMissionVehicle: true,
  patrolCruiser: Object.freeze({
    x: 0.0,
    z: -95.0,
    heading: 0.0,
    routeNodes: Object.freeze(['n_0_1', 'n_0_2', 'n_1_2', 'n_1_1']),
  }),
  initialCheckpoint: Object.freeze({
    player: Object.freeze({ x: -5.5, y: 0.12, z: 35.0, heading: Math.PI, mode: 'ON_FOOT' }),
    vehicle: Object.freeze({ id: 'mission_sedan', model: 'sedan', colorIdx: 2, x: -2.15, y: 0.0, z: 28.0, heading: Math.PI }),
    enemies: Object.freeze([]),
  }),
  steps: Object.freeze([
    Object.freeze({
      id: 'm1_intro',
      type: STEP_TYPES.CUTSCENE,
      cutsceneId: 'm1_intro',
      objectiveKey: 'm1ObjIntro',
      trackVehicleAbandon: false,
    }),
    Object.freeze({
      id: 'm1_enter_car',
      type: STEP_TYPES.GET_IN_VEHICLE,
      objectiveKey: 'm1ObjGetInCar',
      target: Object.freeze({ x: -2.15, y: 0.0, z: 28.0 }),
      checkpoint: Object.freeze({
        player: Object.freeze({ x: -5.5, y: 0.12, z: 35.0, heading: Math.PI, mode: 'ON_FOOT' }),
        vehicle: Object.freeze({ id: 'mission_sedan', model: 'sedan', colorIdx: 2, x: -2.15, y: 0.0, z: 28.0, heading: Math.PI }),
        enemies: Object.freeze([]),
      }),
    }),
    Object.freeze({
      id: 'm1_pickup_crate',
      type: STEP_TYPES.GOTO,
      objectiveKey: 'm1ObjPickupCrate',
      target: Object.freeze({ x: -6.2, y: 0.12, z: 20.0 }),
      radius: 3.6,
      onFootOnly: false,
    }),
    Object.freeze({
      id: 'm1_toni_radio',
      type: STEP_TYPES.SPEAK,
      objectiveKey: 'm1ObjDriveWarehouse',
      target: Object.freeze({ x: 388.25, y: 0.0, z: -248.0 }),
      checkpoint: Object.freeze({
        player: Object.freeze({ x: -2.15, y: 0.0, z: 22.0, heading: Math.PI, mode: 'DRIVING' }),
        vehicle: Object.freeze({ id: 'mission_sedan', model: 'sedan', colorIdx: 2, x: -2.15, y: 0.0, z: 22.0, heading: Math.PI }),
        enemies: Object.freeze([]),
      }),
      lines: Object.freeze([
        Object.freeze({ speaker: 'toni', textKey: 'm1Radio1', durationSec: 5.5 }),
        Object.freeze({ speaker: 'toni', textKey: 'm1Radio2', durationSec: 5.2 }),
      ]),
    }),
    Object.freeze({
      id: 'm1_drive_warehouse',
      type: STEP_TYPES.DRIVE_TO,
      objectiveKey: 'm1ObjDriveWarehouse',
      target: Object.freeze({ x: 388.25, y: 0.0, z: -248.0 }),
      radius: 5.5,
      driveOrigin: Object.freeze({ x: -2.15, z: 28.0 }),
    }),
    Object.freeze({
      id: 'm1_outro',
      type: STEP_TYPES.CUTSCENE,
      cutsceneId: 'm1_outro',
      objectiveKey: 'm1ObjOutro',
      trackVehicleAbandon: false,
    }),
  ]),
});

export const MISSION_2 = Object.freeze({
  id: 'mission_2',
  order: 2,
  titleKey: 'm2Title',
  offerDescKey: 'm2OfferDesc',
  giverId: MISSION_GIVER.id,
  giverNameKey: 'speakerMara',
  rewardCents: 45000,
  usesMissionVehicle: true,
  cafeOwner: Object.freeze({ id: 'owner', x: 6.8, y: 0.12, z: -142.0, heading: -Math.PI * 0.5 }),
  initialCheckpoint: Object.freeze({
    player: Object.freeze({ x: -5.5, y: 0.12, z: 35.0, heading: Math.PI, mode: 'ON_FOOT' }),
    vehicle: Object.freeze({ id: 'mission_getaway', model: 'hatchback', colorIdx: 1, x: -2.15, y: 0.0, z: 32.0, heading: Math.PI }),
    enemies: Object.freeze([]),
  }),
  steps: Object.freeze([
    Object.freeze({
      id: 'm2_intro',
      type: STEP_TYPES.CUTSCENE,
      cutsceneId: 'm2_intro',
      objectiveKey: 'm2ObjIntro',
      trackVehicleAbandon: false,
    }),
    Object.freeze({
      id: 'm2_goto_cafe',
      type: STEP_TYPES.GOTO,
      objectiveKey: 'm2ObjGotoCafe',
      target: Object.freeze({ x: 5.8, y: 0.12, z: -142.0 }),
      radius: 4.5,
      requireContactAlive: true,
      checkpoint: Object.freeze({
        player: Object.freeze({ x: -5.5, y: 0.12, z: 35.0, heading: Math.PI, mode: 'ON_FOOT' }),
        vehicle: Object.freeze({ id: 'mission_getaway', model: 'hatchback', colorIdx: 1, x: -2.15, y: 0.0, z: 32.0, heading: Math.PI }),
        enemies: Object.freeze([]),
      }),
    }),
    Object.freeze({
      id: 'm2_confrontation',
      type: STEP_TYPES.CUTSCENE,
      cutsceneId: 'm2_confrontation',
      objectiveKey: 'm2ObjIntro',
      trackVehicleAbandon: false,
      checkpoint: Object.freeze({
        player: Object.freeze({ x: 5.8, y: 0.12, z: -142.0, heading: 0.0, mode: 'ON_FOOT' }),
        vehicle: Object.freeze({ id: 'mission_getaway', model: 'hatchback', colorIdx: 1, x: -2.15, y: 0.0, z: -134.0, heading: Math.PI }),
        enemies: Object.freeze([]),
      }),
    }),
    Object.freeze({
      id: 'm2_eliminate_ambush',
      type: STEP_TYPES.ELIMINATE,
      objectiveKey: 'm2ObjEliminate',
      target: Object.freeze({ x: 6.5, y: 0.12, z: -142.0 }),
      trackVehicleAbandon: false,
      enemies: Object.freeze([
        Object.freeze({ id: 'ambush_0', x: 6.5, y: 0.12, z: -135.0, heading: Math.PI, hp: 54, variant: 0 }),
        Object.freeze({ id: 'ambush_1', x: 7.4, y: 0.12, z: -149.0, heading: 0.0, hp: 54, variant: 1 }),
        Object.freeze({ id: 'ambush_2', x: -5.6, y: 0.12, z: -142.0, heading: Math.PI * 0.5, hp: 54, variant: 2 }),
      ]),
    }),
    Object.freeze({
      id: 'm2_getaway_car',
      type: STEP_TYPES.GET_IN_VEHICLE,
      objectiveKey: 'm2ObjGetawayCar',
      target: Object.freeze({ x: -2.15, y: 0.0, z: -134.0 }),
      checkpoint: Object.freeze({
        player: Object.freeze({ x: 5.8, y: 0.12, z: -142.0, heading: -Math.PI * 0.5, mode: 'ON_FOOT' }),
        vehicle: Object.freeze({ id: 'mission_getaway', model: 'hatchback', colorIdx: 1, x: -2.15, y: 0.0, z: -134.0, heading: Math.PI }),
        enemies: Object.freeze([]),
      }),
    }),
    Object.freeze({
      id: 'm2_lose_wanted',
      type: STEP_TYPES.LOSE_WANTED,
      objectiveKey: 'm2ObjLoseWanted',
      triggerWantedLevel: 2,
    }),
    Object.freeze({
      id: 'm2_dropoff',
      type: STEP_TYPES.DRIVE_TO,
      objectiveKey: 'm2ObjDropoff',
      target: Object.freeze({ x: 196.75, y: 0.0, z: 110.0 }),
      radius: 5.5,
      checkpoint: Object.freeze({
        player: Object.freeze({ x: -2.15, y: 0.0, z: -134.0, heading: Math.PI, mode: 'DRIVING' }),
        vehicle: Object.freeze({ id: 'mission_getaway', model: 'hatchback', colorIdx: 1, x: -2.15, y: 0.0, z: -134.0, heading: Math.PI }),
        enemies: Object.freeze([]),
      }),
    }),
    Object.freeze({
      id: 'm2_outro',
      type: STEP_TYPES.CUTSCENE,
      cutsceneId: 'm2_outro',
      objectiveKey: 'm2ObjOutro',
      trackVehicleAbandon: false,
    }),
  ]),
});

export const MISSIONS_BY_ID = Object.freeze({
  mission_1: MISSION_1,
  mission_2: MISSION_2,
});

export const ALL_MISSIONS = Object.freeze([MISSION_1, MISSION_2]);
