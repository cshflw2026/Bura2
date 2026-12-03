/**
 * Pure mission definition integrity validator.
 * Checks unique IDs, valid step types, transition reachability,
 * i18n key coverage, subtitle reading-time budgets, cutscene durations,
 * road/walk coordinate validity, and Mission 1 drive distance >= 350 m.
 */

import {
  ALLOWED_MISSION_TRANSITIONS,
  MISSION_STATES,
  STEP_TYPES,
  isLegalMissionTransition,
} from './missions.js';
import { CUTSCENE_DEFINITIONS } from './mission-definitions.js';
import { getGraphGroundHeightAt, isPointInPolyList } from './road-graph.js';
import { findClosestNode, findShortestPath } from './road-routing.js';
import { isSpotFree } from './player-collision.js';

export function computeMinSubtitleDurationSec(text) {
  const len = typeof text === 'string' ? text.trim().length : 0;
  return Math.max(2.0, Math.min(8.0, 1.2 + len / 16));
}

export function countSubtitleLines(text) {
  if (typeof text !== 'string' || !text.trim()) return 0;
  const parts = text.split('\n');
  let lines = 0;
  for (let i = 0; i < parts.length; i++) {
    const trimmed = parts[i].trim();
    if (!trimmed) continue;
    lines += Math.max(1, Math.ceil(trimmed.length / 46));
  }
  return lines;
}

function checkSubtitleBudget(errors, dictionary, sub, label) {
  if (!sub || typeof sub.textKey !== 'string') {
    errors.push(`${label}: missing textKey`);
    return;
  }
  if (!dictionary) return;
  for (const lang of ['hr', 'en']) {
    const table = dictionary[lang];
    const txt = table && table[sub.textKey];
    if (typeof txt !== 'string' || txt.trim().length === 0) {
      errors.push(`${label}: missing i18n key "${sub.textKey}" in "${lang}"`);
      continue;
    }
    const minSec = computeMinSubtitleDurationSec(txt);
    if (!Number.isFinite(sub.durationSec) || sub.durationSec < minSec) {
      errors.push(
        `${label}: subtitle "${sub.textKey}" (${lang}) duration ${sub.durationSec}s < min ${minSec.toFixed(2)}s`
      );
    }
    const lineCount = countSubtitleLines(txt);
    if (lineCount > 2) {
      errors.push(`${label}: subtitle "${sub.textKey}" (${lang}) exceeds 2 lines (${lineCount})`);
    }
  }
}

function checkI18nKey(errors, dictionary, key, label) {
  if (typeof key !== 'string' || !key) {
    errors.push(`${label}: empty i18n key`);
    return;
  }
  if (!dictionary) return;
  for (const lang of ['hr', 'en']) {
    if (!dictionary[lang] || typeof dictionary[lang][key] !== 'string' || !dictionary[lang][key].trim()) {
      errors.push(`${label}: missing i18n key "${key}" in "${lang}"`);
    }
  }
}

function checkPoint(errors, roadGraph, colliders, pt, isOnFoot, label) {
  if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.z)) {
    errors.push(`${label}: invalid coordinates`);
    return;
  }
  if (!roadGraph) return;
  const groundY = getGraphGroundHeightAt(roadGraph, pt.x, pt.z);
  if (groundY === null) {
    errors.push(`${label}: (${pt.x}, ${pt.z}) outside road graph bounds`);
    return;
  }
  const polyList = isOnFoot ? roadGraph.walkablePolys : roadGraph.drivablePolys;
  const margin = isOnFoot ? 0.3 : 0.8;
  if (!isPointInPolyList(pt.x, pt.z, polyList, margin)) {
    errors.push(`${label}: (${pt.x}, ${pt.z}) outside ${isOnFoot ? 'walkablePolys' : 'drivablePolys'}`);
  }
  if (colliders && !isSpotFree(pt.x, pt.z, isOnFoot ? 0.55 : 1.05, colliders, null, isOnFoot)) {
    errors.push(`${label}: (${pt.x}, ${pt.z}) collides with static obstacle`);
  }
}

function validateFsmGraph(errors) {
  const states = Object.values(MISSION_STATES);
  for (let i = 0; i < states.length; i++) {
    const start = states[i];
    if (!isLegalMissionTransition(start, MISSION_STATES.IDLE)) {
      errors.push(`FSM: state "${start}" cannot reach IDLE`);
    }
    const nexts = ALLOWED_MISSION_TRANSITIONS[start];
    if (!Array.isArray(nexts) || nexts.length === 0) {
      errors.push(`FSM: state "${start}" has no outgoing transitions`);
    }
  }
}

export function validateMissionDefinitions(
  missions,
  { dictionary = null, roadGraph = null, colliders = null, cutscenes = CUTSCENE_DEFINITIONS, minDriveDistance = 350 } = {}
) {
  const errors = [];
  validateFsmGraph(errors);

  if (!Array.isArray(missions) || missions.length === 0) {
    errors.push('missions must be a non-empty array');
    return { valid: false, errors };
  }

  const seenMissionIds = new Set();
  const validStepTypes = new Set(Object.values(STEP_TYPES));

  for (let m = 0; m < missions.length; m++) {
    const mission = missions[m];
    const mLabel = `mission[${m}](${mission?.id || 'unknown'})`;
    if (!mission || typeof mission.id !== 'string' || !mission.id) {
      errors.push(`${mLabel}: invalid id`);
      continue;
    }
    if (seenMissionIds.has(mission.id)) {
      errors.push(`${mLabel}: duplicate mission id "${mission.id}"`);
    }
    seenMissionIds.add(mission.id);

    if (!Number.isInteger(mission.rewardCents) || mission.rewardCents < 0) {
      errors.push(`${mLabel}: rewardCents must be a non-negative integer`);
    }
    checkI18nKey(errors, dictionary, mission.titleKey, `${mLabel}.titleKey`);
    checkI18nKey(errors, dictionary, mission.offerDescKey, `${mLabel}.offerDescKey`);
    checkI18nKey(errors, dictionary, mission.giverNameKey, `${mLabel}.giverNameKey`);

    if (!Array.isArray(mission.steps) || mission.steps.length === 0) {
      errors.push(`${mLabel}: steps must be non-empty`);
      continue;
    }

    if (mission.initialCheckpoint) {
      const cp = mission.initialCheckpoint;
      if (cp.player) checkPoint(errors, roadGraph, colliders, cp.player, cp.player.mode !== 'DRIVING', `${mLabel}.initialCheckpoint.player`);
      if (cp.vehicle) checkPoint(errors, roadGraph, colliders, cp.vehicle, false, `${mLabel}.initialCheckpoint.vehicle`);
    }

    const stepIds = new Set();
    for (let s = 0; s < mission.steps.length; s++) {
      const step = mission.steps[s];
      const sLabel = `${mLabel}.steps[${s}](${step?.id || 'unknown'})`;
      if (!step || typeof step.id !== 'string' || !step.id) {
        errors.push(`${sLabel}: invalid step id`);
        continue;
      }
      if (stepIds.has(step.id)) {
        errors.push(`${sLabel}: duplicate step id "${step.id}"`);
      }
      stepIds.add(step.id);

      if (!validStepTypes.has(step.type)) {
        errors.push(`${sLabel}: unknown step type "${step.type}"`);
      }
      checkI18nKey(errors, dictionary, step.objectiveKey, `${sLabel}.objectiveKey`);

      if (step.type === STEP_TYPES.CUTSCENE) {
        const cs = cutscenes && cutscenes[step.cutsceneId];
        if (!cs || !Array.isArray(cs.shots) || cs.shots.length === 0) {
          errors.push(`${sLabel}: invalid or empty cutscene "${step.cutsceneId}"`);
        } else {
          for (let sh = 0; sh < cs.shots.length; sh++) {
            const shot = cs.shots[sh];
            if (!Number.isFinite(shot.durationSec) || shot.durationSec <= 0) {
              errors.push(`${sLabel}.cutscene[${sh}]: shot duration must be > 0`);
            }
            if (shot.subtitle) {
              checkSubtitleBudget(errors, dictionary, shot.subtitle, `${sLabel}.cutscene[${sh}]`);
            }
          }
        }
      }

      if (step.type === STEP_TYPES.SPEAK) {
        if (!Array.isArray(step.lines) || step.lines.length === 0) {
          errors.push(`${sLabel}: SPEAK step has no lines`);
        } else {
          for (let l = 0; l < step.lines.length; l++) {
            checkSubtitleBudget(errors, dictionary, step.lines[l], `${sLabel}.lines[${l}]`);
          }
        }
      }

      if (step.type === STEP_TYPES.GOTO && step.target) {
        checkPoint(errors, roadGraph, colliders, step.target, true, `${sLabel}.target`);
      }
      if (step.type === STEP_TYPES.DRIVE_TO && step.target) {
        checkPoint(errors, roadGraph, colliders, step.target, false, `${sLabel}.target`);
        if (mission.id === 'mission_1' && roadGraph && step.driveOrigin) {
          const nA = findClosestNode(roadGraph, step.driveOrigin.x, step.driveOrigin.z);
          const nB = findClosestNode(roadGraph, step.target.x, step.target.z);
          const path = nA && nB ? findShortestPath(roadGraph, nA.id, nB.id) : null;
          if (!path || path.distance < minDriveDistance) {
            errors.push(
              `${sLabel}: Mission 1 DRIVE_TO road distance ${path ? path.distance : 0}m < ${minDriveDistance}m`
            );
          }
        }
      }

      if (Array.isArray(step.enemies)) {
        for (let e = 0; e < step.enemies.length; e++) {
          checkPoint(errors, roadGraph, colliders, step.enemies[e], true, `${sLabel}.enemies[${e}]`);
        }
      }

      if (step.checkpoint) {
        if (step.checkpoint.player) {
          checkPoint(errors, roadGraph, colliders, step.checkpoint.player, step.checkpoint.player.mode !== 'DRIVING', `${sLabel}.cp.player`);
        }
        if (step.checkpoint.vehicle) {
          checkPoint(errors, roadGraph, colliders, step.checkpoint.vehicle, false, `${sLabel}.cp.vehicle`);
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}
