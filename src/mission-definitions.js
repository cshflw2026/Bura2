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
      Object.freeze({ id: 'mara', x: -6.8, y: 0.12, z: 36.0, heading: 2.273, pose: 'idle' }),
      Object.freeze({ id: 'dino', x: -5.5, y: 0.12, z: 34.9, heading: -0.869, pose: 'idle' }),
    ]),
    shots: Object.freeze([
      Object.freeze({
        durationSec: 5.8, fov: 50, easing: 'smooth', shotType: 'establishing',
        posStart: Object.freeze([-2.8, 2.15, 39.8]), pos: Object.freeze([-3.6, 1.95, 38.6]),
        lookAtStart: Object.freeze([-6.3, 1.35, 35.5]), lookAt: Object.freeze([-6.1, 1.35, 35.4]),
        subtitle: Object.freeze({ speaker: 'mara', textKey: 'm1CutIntro1', durationSec: 5.6 }),
      }),
      Object.freeze({
        durationSec: 5.2, fov: 48, easing: 'easeInOut', shotType: 'ots',
        posStart: Object.freeze([-7.5, 1.72, 36.8]), pos: Object.freeze([-7.2, 1.72, 36.6]),
        lookAtStart: Object.freeze([-5.5, 1.42, 34.9]), lookAt: Object.freeze([-5.4, 1.42, 34.8]),
        subtitle: Object.freeze({ speaker: 'dino', textKey: 'm1CutIntro2', durationSec: 5.0 }),
      }),
      Object.freeze({
        durationSec: 6.1, fov: 46, easing: 'smooth', shotType: 'closeup',
        posStart: Object.freeze([-4.8, 1.74, 34.4]), pos: Object.freeze([-4.7, 1.74, 34.7]),
        lookAtStart: Object.freeze([-6.6, 1.44, 35.8]), lookAt: Object.freeze([-6.8, 1.46, 36.0]),
        subtitle: Object.freeze({ speaker: 'mara', textKey: 'm1CutIntro3', durationSec: 6.0 }),
      }),
    ]),
  }),
  m1_outro: Object.freeze({
    id: 'm1_outro',
    cast: Object.freeze([
      Object.freeze({ id: 'dino', x: 384.4, y: 0.12, z: -247.5, heading: 1.65, pose: 'idle' }),
    ]),
    shots: Object.freeze([
      Object.freeze({
        durationSec: 4.5, fov: 50, easing: 'smooth', shotType: 'establishing',
        posStart: Object.freeze([392.4, 2.7, -242.2]), pos: Object.freeze([390.4, 2.2, -244.6]),
        lookAtStart: Object.freeze([387.0, 1.1, -247.8]), lookAt: Object.freeze([385.6, 1.25, -247.6]),
        subtitle: Object.freeze({ speaker: 'dino', textKey: 'm1CutOutro1', durationSec: 4.3 }),
      }),
      Object.freeze({
        durationSec: 4.0, fov: 50, easing: 'easeInOut', shotType: 'ots',
        posStart: Object.freeze([387.6, 1.84, -245.1]), pos: Object.freeze([387.2, 1.80, -245.7]),
        lookAtStart: Object.freeze([384.6, 1.38, -247.4]), lookAt: Object.freeze([384.4, 1.40, -247.5]),
        subtitle: Object.freeze({ speaker: 'mara', remote: 'phone', listener: 'dino', textKey: 'm1CutOutro2', durationSec: 3.8 }),
      }),
      Object.freeze({
        durationSec: 3.5, fov: 46, easing: 'smooth', shotType: 'closeup',
        posStart: Object.freeze([386.9, 1.76, -247.1]), pos: Object.freeze([386.6, 1.76, -247.8]),
        lookAtStart: Object.freeze([384.4, 1.46, -247.5]), lookAt: Object.freeze([384.4, 1.46, -247.5]),
        subtitle: Object.freeze({ speaker: 'dino', textKey: 'm1CutOutro3', durationSec: 3.4 }),
      }),
    ]),
  }),
  m2_intro: Object.freeze({
    id: 'm2_intro',
    cast: Object.freeze([
      Object.freeze({ id: 'mara', x: -6.8, y: 0.12, z: 36.0, heading: 2.273, pose: 'idle' }),
      Object.freeze({ id: 'dino', x: -5.5, y: 0.12, z: 34.9, heading: -0.869, pose: 'idle' }),
    ]),
    shots: Object.freeze([
      Object.freeze({
        durationSec: 5.8, fov: 50, easing: 'smooth', shotType: 'establishing',
        posStart: Object.freeze([-3.0, 2.1, 39.8]), pos: Object.freeze([-3.8, 1.95, 38.2]),
        lookAtStart: Object.freeze([-6.3, 1.35, 35.5]), lookAt: Object.freeze([-6.1, 1.35, 35.4]),
        subtitle: Object.freeze({ speaker: 'mara', textKey: 'm2CutIntro1', durationSec: 5.6 }),
      }),
      Object.freeze({
        durationSec: 5.6, fov: 50, easing: 'linear', shotType: 'ots',
        posStart: Object.freeze([-7.5, 1.75, 36.9]), pos: Object.freeze([-7.2, 1.78, 36.5]),
        lookAtStart: Object.freeze([-5.5, 1.42, 34.9]), lookAt: Object.freeze([-4.8, 1.44, 32.0]),
        subtitle: Object.freeze({ speaker: 'toni', remote: 'radio', listener: 'dino', textKey: 'm2CutIntro2', durationSec: 5.4 }),
      }),
      Object.freeze({
        durationSec: 5.8, fov: 46, easing: 'easeInOut', shotType: 'closeup',
        posStart: Object.freeze([-4.7, 1.74, 34.4]), pos: Object.freeze([-4.8, 1.74, 34.8]),
        lookAtStart: Object.freeze([-6.6, 1.44, 35.8]), lookAt: Object.freeze([-6.8, 1.46, 36.0]),
        subtitle: Object.freeze({ speaker: 'mara', textKey: 'm2CutIntro3', durationSec: 5.6 }),
      }),
    ]),
  }),
  m2_confrontation: Object.freeze({
    id: 'm2_confrontation',
    cast: Object.freeze([
      Object.freeze({ id: 'dino', x: 5.5, y: 0.12, z: -141.5, heading: 1.938, pose: 'idle' }),
      Object.freeze({ id: 'owner', x: 6.8, y: 0.12, z: -142.0, heading: -1.204, pose: 'idle' }),
      Object.freeze({ id: 'ambush_0', x: 6.5, y: 0.12, z: -135.0, heading: -2.989, pose: 'aim' }),
      Object.freeze({ id: 'ambush_1', x: 7.4, y: 0.12, z: -149.0, heading: -0.25, pose: 'aim' }),
      Object.freeze({ id: 'ambush_2', x: -5.6, y: 0.12, z: -142.0, heading: 1.52, pose: 'aim' }),
    ]),
    shots: Object.freeze([
      Object.freeze({
        durationSec: 5.8, fov: 46, easing: 'smooth', shotType: 'closeup',
        posStart: Object.freeze([4.3, 1.78, -140.4]), pos: Object.freeze([4.5, 1.76, -141.1]),
        lookAtStart: Object.freeze([6.8, 1.45, -142.0]), lookAt: Object.freeze([7.2, 1.50, -142.1]),
        subtitle: Object.freeze({ speaker: 'owner', textKey: 'm2CutConf1', durationSec: 5.5 }),
      }),
      Object.freeze({
        durationSec: 5.8, fov: 50, easing: 'easeInOut', shotType: 'ots',
        posStart: Object.freeze([4.9, 1.82, -142.6]), pos: Object.freeze([5.0, 1.80, -142.2]),
        lookAtStart: Object.freeze([6.5, 1.42, -135.5]), lookAt: Object.freeze([6.5, 1.42, -135.0]),
        subtitle: Object.freeze({ speaker: 'enforcer', textKey: 'm2CutConf2', durationSec: 5.5 }),
      }),
      Object.freeze({
        durationSec: 3.5, fov: 46, easing: 'smooth', shotType: 'closeup',
        posStart: Object.freeze([7.6, 1.76, -142.5]), pos: Object.freeze([7.4, 1.76, -142.9]),
        lookAtStart: Object.freeze([5.5, 1.46, -141.5]), lookAt: Object.freeze([5.5, 1.46, -141.5]),
        subtitle: Object.freeze({ speaker: 'dino', textKey: 'm2CutConf3', durationSec: 3.2 }),
      }),
    ]),
  }),
  m2_outro: Object.freeze({
    id: 'm2_outro',
    cast: Object.freeze([
      Object.freeze({ id: 'dino', x: 191.2, y: 0.12, z: 110.5, heading: 1.55, pose: 'idle' }),
    ]),
    shots: Object.freeze([
      Object.freeze({
        durationSec: 4.5, fov: 50, easing: 'smooth', shotType: 'establishing',
        posStart: Object.freeze([199.5, 2.8, 117.5]), pos: Object.freeze([197.5, 2.3, 115.0]),
        lookAtStart: Object.freeze([193.2, 1.2, 110.5]), lookAt: Object.freeze([192.2, 1.28, 110.5]),
        subtitle: Object.freeze({ speaker: 'toni', remote: 'radio', listener: 'dino', textKey: 'm2CutOutro1', durationSec: 4.3 }),
      }),
      Object.freeze({
        durationSec: 4.4, fov: 50, easing: 'easeInOut', shotType: 'ots',
        posStart: Object.freeze([194.6, 1.84, 112.5]), pos: Object.freeze([194.2, 1.80, 111.9]),
        lookAtStart: Object.freeze([191.3, 1.38, 110.5]), lookAt: Object.freeze([191.2, 1.40, 110.5]),
        subtitle: Object.freeze({ speaker: 'mara', remote: 'phone', listener: 'dino', textKey: 'm2CutOutro2', durationSec: 4.2 }),
      }),
      Object.freeze({
        durationSec: 3.5, fov: 46, easing: 'smooth', shotType: 'closeup',
        posStart: Object.freeze([193.7, 1.76, 110.8]), pos: Object.freeze([193.5, 1.76, 110.1]),
        lookAtStart: Object.freeze([191.2, 1.46, 110.5]), lookAt: Object.freeze([191.2, 1.46, 110.5]),
        subtitle: Object.freeze({ speaker: 'dino', textKey: 'm2CutOutro3', durationSec: 3.4 }),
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
        Object.freeze({ speaker: 'toni', remote: 'radio', textKey: 'm1Radio1', durationSec: 5.5 }),
        Object.freeze({ speaker: 'toni', remote: 'radio', textKey: 'm1Radio2', durationSec: 5.2 }),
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
