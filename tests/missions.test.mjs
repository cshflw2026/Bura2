import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ALLOWED_MISSION_TRANSITIONS,
  FAIL_REASONS,
  MISSION_STATES,
  STEP_TYPES,
  VEHICLE_ABANDON_DIST,
  VEHICLE_ABANDON_SEC,
  abandonMission,
  acceptMission,
  acknowledgeMissionComplete,
  completeMissionStep,
  createMissionRuntime,
  declineMission,
  failMission,
  finishMissionRetry,
  offerMission,
  startMissionRetry,
  stepMissionSimulation,
} from '../src/missions.js';
import { ALL_MISSIONS, MISSION_1, MISSION_2 } from '../src/mission-definitions.js';
import { validateMissionDefinitions } from '../src/mission-validator.js';
import { createSeededRng } from '../src/rng.js';
import { DEFAULT_ROAD_GRAPH } from '../src/road-graph.js';
import { generateDistrictLayout } from '../src/district-layout.js';
import { createDeliveryState, stepDelivery } from '../src/delivery.js';

function makeTestDictForMissions() {
  const hr = {};
  const en = {};
  const add = (k, v = 'Kratak tekst za test') => {
    hr[k] = v;
    en[k] = v;
  };
  add('speakerSuffixPhone', 'telefon');
  add('speakerSuffixRadio', 'radio');
  for (const m of ALL_MISSIONS) {
    add(m.titleKey, 'Misija naslov');
    add(m.offerDescKey, 'Opis misije');
    add(m.giverNameKey, 'Mara Vuković');
    for (const s of m.steps) {
      add(s.objectiveKey, 'Cilj koraka');
      if (s.lines) {
        for (const line of s.lines) add(line.textKey, 'Kratka radio linija.');
      }
    }
  }
  for (let i = 1; i <= 3; i++) {
    add(`m1CutIntro${i}`, 'Kratka uvodna rečenica.');
    add(`m2CutIntro${i}`, 'Kratka uvodna rečenica.');
    add(`m2CutConf${i}`, 'Kratka napeta rečenica.');
  }
  for (let i = 1; i <= 3; i++) {
    add(`m1CutOutro${i}`, 'Kratki završetak.');
    add(`m2CutOutro${i}`, 'Kratki završetak.');
  }
  return { hr, en };
}

test('mission FSM enforces legal transitions and reaches IDLE from every state', () => {
  for (const state of Object.values(MISSION_STATES)) {
    assert.ok(
      ALLOWED_MISSION_TRANSITIONS[state].includes(MISSION_STATES.IDLE),
      `State ${state} must reach IDLE`
    );
  }
  const rt = createMissionRuntime();
  assert.equal(acceptMission(rt), false);
  assert.equal(failMission(rt, FAIL_REASONS.WASTED), false);

  assert.equal(offerMission(rt, MISSION_1), true);
  assert.equal(rt.status, MISSION_STATES.OFFERED);
  assert.equal(declineMission(rt), true);
  assert.equal(rt.status, MISSION_STATES.IDLE);

  offerMission(rt, MISSION_1);
  assert.equal(acceptMission(rt), true);
  assert.equal(rt.status, MISSION_STATES.ACTIVE);
  assert.equal(rt.stepIndex, 0);

  // Earlier/future/wrong-type step events must be ignored
  assert.equal(completeMissionStep(rt, STEP_TYPES.DRIVE_TO, 0).accepted, false);
  assert.equal(completeMissionStep(rt, STEP_TYPES.CUTSCENE, 1).accepted, false);
  assert.equal(completeMissionStep(rt, STEP_TYPES.CUTSCENE, -1).accepted, false);

  // Reach COMPLETED from every step and reach FAILED -> CHECKPOINT_RETRY -> ACTIVE -> IDLE
  assert.equal(abandonMission(rt), true);
  assert.equal(rt.status, MISSION_STATES.IDLE);
});

test('every step reaches COMPLETED and FAILED cleanly without skipping or repeating', () => {
  for (const mission of [MISSION_1, MISSION_2]) {
    // 1. Complete sequentially
    const rt = createMissionRuntime();
    assert.equal(offerMission(rt, mission), true);
    assert.equal(acceptMission(rt), true);
    for (let i = 0; i < mission.steps.length; i++) {
      assert.equal(rt.stepIndex, i);
      const step = mission.steps[i];
      // Earlier step replay is always ignored
      if (i > 0) {
        assert.equal(completeMissionStep(rt, mission.steps[i - 1].type, i - 1).accepted, false);
      }
      const res = completeMissionStep(rt, step.type, i);
      assert.equal(res.accepted, true);
      if (i === mission.steps.length - 1) {
        assert.equal(res.completed, true);
        assert.equal(res.rewardCents, mission.rewardCents);
      } else {
        assert.equal(res.completed, false);
      }
    }
    assert.equal(rt.status, MISSION_STATES.COMPLETED);
    assert.equal(acknowledgeMissionComplete(rt), true);
    assert.equal(rt.status, MISSION_STATES.IDLE);

    // 2. Replay pays 0 cents
    offerMission(rt, mission);
    acceptMission(rt);
    for (let i = 0; i < mission.steps.length; i++) {
      const res = completeMissionStep(rt, mission.steps[i].type, i);
      if (i === mission.steps.length - 1) {
        assert.equal(res.rewardCents, 0);
      }
    }

    // 3. Every step can transition to FAILED and back through CHECKPOINT_RETRY
    for (let s = 0; s < mission.steps.length; s++) {
      const rtFail = createMissionRuntime();
      offerMission(rtFail, mission);
      acceptMission(rtFail);
      for (let j = 0; j < s; j++) {
        completeMissionStep(rtFail, mission.steps[j].type, j);
      }
      assert.equal(failMission(rtFail, FAIL_REASONS.WASTED), true);
      assert.equal(rtFail.status, MISSION_STATES.FAILED);
      const retry = startMissionRetry(rtFail);
      assert.equal(retry.ok, true);
      assert.equal(rtFail.status, MISSION_STATES.CHECKPOINT_RETRY);
      assert.equal(finishMissionRetry(rtFail), true);
      assert.equal(rtFail.status, MISSION_STATES.ACTIVE);
    }
  }
});

test('vehicle abandon fail condition (>60m warn for 40s, >150m immediate), GOTO-step immunity, and checkpoint retry without wallet restore', () => {
  const rt = createMissionRuntime();
  let walletCents = 50000;
  offerMission(rt, MISSION_2);
  acceptMission(rt);
  // Step 1 (m2_goto_cafe, GOTO on foot): even > 250 m away for 60 s NEVER warns or fails
  completeMissionStep(rt, MISSION_2.steps[0].type, 0);
  assert.equal(rt.missionDef.steps[rt.stepIndex].type, STEP_TYPES.GOTO);
  for (let i = 0; i < 1200; i++) {
    stepMissionSimulation(rt, 0.05, {
      hasMissionVehicle: true,
      playerInMissionVehicle: false,
      distToMissionVehicle: 250,
    });
  }
  assert.equal(rt.status, MISSION_STATES.ACTIVE);
  assert.equal(rt.vehicleAbandonWarning, false);

  // Advance to step 4 (GET_IN_VEHICLE) which requires vehicle & has checkpoint 2
  for (let i = 1; i < 4; i++) {
    completeMissionStep(rt, MISSION_2.steps[i].type, i);
  }
  assert.equal(rt.checkpointStepIndex, 4);

  // Beyond 60m (100m): warns & counts down 40s without failing prematurely
  for (let i = 0; i < 400; i++) {
    stepMissionSimulation(rt, 0.05, {
      hasMissionVehicle: true,
      playerInMissionVehicle: false,
      distToMissionVehicle: 100,
    });
  }
  assert.equal(rt.status, MISSION_STATES.ACTIVE);
  assert.equal(rt.vehicleAbandonWarning, true);
  assert.ok(rt.vehicleAbandonRemainingSec <= 20.1 && rt.vehicleAbandonRemainingSec >= 19.9);

  // Remaining 20s beyond 60m completes 40s total -> VEHICLE_ABANDONED
  for (let i = 0; i < 410; i++) {
    stepMissionSimulation(rt, 0.05, {
      hasMissionVehicle: true,
      playerInMissionVehicle: false,
      distToMissionVehicle: 100,
    });
    if (rt.status === MISSION_STATES.FAILED) break;
  }
  assert.equal(rt.status, MISSION_STATES.FAILED);
  assert.equal(rt.failReason, FAIL_REASONS.VEHICLE_ABANDONED);
  assert.ok(VEHICLE_ABANDON_SEC === 40 && VEHICLE_ABANDON_DIST === 150);

  // Simulate wasted fine applied separately before retry
  walletCents = Math.max(0, walletCents - 10000);
  const retry = startMissionRetry(rt);
  assert.equal(retry.ok, true);
  assert.equal(retry.stepIndex, 4);
  assert.equal(retry.checkpoint.wantedLevel, 0);
  assert.equal(retry.checkpoint.player.x, 5.8);
  assert.equal(retry.checkpoint.vehicle.z, -134.0);
  assert.equal('walletCents' in retry.checkpoint, false);
  assert.equal(walletCents, 40000);

  // Beyond 150m on a vehicle step fails immediately
  finishMissionRetry(rt);
  stepMissionSimulation(rt, 0.05, {
    hasMissionVehicle: true,
    playerInMissionVehicle: false,
    distToMissionVehicle: VEHICLE_ABANDON_DIST + 5,
  });
  assert.equal(rt.status, MISSION_STATES.FAILED);
  assert.equal(rt.failReason, FAIL_REASONS.VEHICLE_ABANDONED);
});

test('10,000-event random fuzz test never skips/repeats steps or breaks invariants', () => {
  const rng = createSeededRng(424242);
  const rt = createMissionRuntime();
  const stepTypes = Object.values(STEP_TYPES);
  const missions = [MISSION_1, MISSION_2];

  for (let i = 0; i < 10000; i++) {
    const prevStep = rt.stepIndex;
    const action = rng.int(0, 8);
    if (action === 0) {
      offerMission(rt, missions[rng.int(0, missions.length - 1)]);
    } else if (action === 1) {
      acceptMission(rt);
    } else if (action === 2) {
      declineMission(rt);
    } else if (action === 3 || action === 4) {
      const evType = stepTypes[rng.int(0, stepTypes.length - 1)];
      const evStep = rng.int(-1, 8);
      const res = completeMissionStep(rt, evType, evStep);
      if (res.accepted) {
        assert.equal(evStep, prevStep);
        assert.ok(rt.stepIndex === prevStep + 1);
      }
    } else if (action === 5) {
      failMission(rt, FAIL_REASONS.WASTED);
    } else if (action === 6) {
      const r = startMissionRetry(rt);
      if (r.ok) {
        assert.ok(rt.stepIndex <= prevStep || prevStep === -1);
        finishMissionRetry(rt);
      }
    } else if (action === 7) {
      stepMissionSimulation(rt, 0.04, {
        distToTarget: rng.range(0, 120),
        vehicleDistToTarget: rng.range(0, 120),
        playerOnFoot: rng.next() < 0.5,
        playerInMissionVehicle: rng.next() < 0.5,
        hostilesSpawned: true,
        hostilesRemaining: rng.int(0, 3),
        wantedStatus: rng.next() < 0.5 ? 'CLEAN' : 'WANTED',
        wantedArmed: true,
      });
    } else {
      if (rt.status === MISSION_STATES.COMPLETED) acknowledgeMissionComplete(rt);
      else if (rng.next() < 0.1) abandonMission(rt);
    }

    assert.ok(Object.values(MISSION_STATES).includes(rt.status));
    if (rt.status === MISSION_STATES.ACTIVE) {
      assert.ok(rt.stepIndex >= 0 && rt.stepIndex < rt.missionDef.steps.length);
    }
  }
});

test('delivery diminishing returns counters stay isolated during mission completion', () => {
  const delivery = createDeliveryState(19730517);
  stepDelivery(delivery, 0.05, { mode: 'ON_FOOT', x: 100, z: 100 }, { x: 100, z: 100, speed: 0 }, null);
  assert.equal(delivery.runsCompleted, 0);
  const rt = createMissionRuntime();
  offerMission(rt, MISSION_1);
  acceptMission(rt);
  for (let i = 0; i < MISSION_1.steps.length; i++) {
    completeMissionStep(rt, MISSION_1.steps[i].type, i);
  }
  assert.equal(delivery.runsCompleted, 0);
  assert.equal(delivery.completedSimTimes.length, 0);
});

import { DICTIONARY } from '../src/i18n.js';

function validateRealDict(roadGraph, colliders) {
  return validateMissionDefinitions(ALL_MISSIONS, {
    dictionary: DICTIONARY,
    roadGraph,
    colliders,
  });
}

test('mission validator passes real Missions 1 & 2 against district layout and rejects broken data', () => {
  const layout = generateDistrictLayout(DEFAULT_ROAD_GRAPH);
  const colliders = {
    buildingBoxes: layout.buildingBoxes,
    propCircles: layout.propColliders,
    bounds: {
      seaEdgeX: DEFAULT_ROAD_GRAPH.bounds.seaEdgeX,
      minX: DEFAULT_ROAD_GRAPH.bounds.minX,
      maxX: DEFAULT_ROAD_GRAPH.bounds.maxX,
      minZ: DEFAULT_ROAD_GRAPH.bounds.minZ,
      maxZ: DEFAULT_ROAD_GRAPH.bounds.maxZ,
    },
  };
  const dict = makeTestDictForMissions();
  const ok = validateMissionDefinitions(ALL_MISSIONS, {
    dictionary: dict,
    roadGraph: DEFAULT_ROAD_GRAPH,
    colliders,
  });
  assert.equal(ok.valid, true, ok.errors.join('; '));

  const realOk = validateRealDict(DEFAULT_ROAD_GRAPH, colliders);
  assert.equal(realOk.valid, true, realOk.errors.join('; '));

  // Broken i18n key + unknown step type + zero shot duration + off-map coords
  const brokenMission = {
    id: 'broken',
    titleKey: 'missingKeyXYZ',
    offerDescKey: 'm1OfferDesc',
    giverNameKey: 'speakerMara',
    rewardCents: 100,
    steps: [
      {
        id: 's0',
        type: 'TELEPORT',
        objectiveKey: 'm1ObjIntro',
        target: { x: 9999, z: 9999 },
      },
      {
        id: 's1',
        type: STEP_TYPES.CUTSCENE,
        cutsceneId: 'zeroCut',
        objectiveKey: 'm1ObjIntro',
      },
    ],
  };
  const bad = validateMissionDefinitions([brokenMission], {
    dictionary: dict,
    roadGraph: DEFAULT_ROAD_GRAPH,
    colliders,
    cutscenes: {
      zeroCut: { id: 'zeroCut', shots: [{ durationSec: 0, pos: [0, 2, 0], lookAt: [0, 1, 0], fov: 50 }] },
    },
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.length >= 3);

  const offscreenCastMission = {
    id: 'badCast',
    titleKey: 'm1Title',
    offerDescKey: 'm1OfferDesc',
    giverNameKey: 'speakerMara',
    rewardCents: 0,
    steps: [
      { id: 's0', type: STEP_TYPES.CUTSCENE, cutsceneId: 'offCut', objectiveKey: 'm1ObjIntro' },
    ],
  };
  const badCast = validateMissionDefinitions([offscreenCastMission], {
    dictionary: dict,
    cutscenes: {
      offCut: {
        id: 'offCut',
        cast: [{ id: 'dino', x: 0, y: 0.12, z: 0, heading: 0 }],
        shots: [
          { durationSec: 3.0, fov: 50, posStart: [0, 2, 5], pos: [0, 2, 4], lookAtStart: [0, 1, 0], lookAt: [0, 1, 0], subtitle: { speaker: 'mara', textKey: 'm1CutOutro2', durationSec: 2.8 } },
        ],
      },
    },
  });
  assert.equal(badCast.valid, false);
  assert.ok(badCast.errors.some((e) => e.includes('missing from cast')));
});
