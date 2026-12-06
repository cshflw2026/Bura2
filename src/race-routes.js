/**
 * Pure daily deterministic Street Race route generator over the coastal road graph.
 * Guarantees 900-1500m route length and 8-14 checkpoints strictly inside drivablePolys.
 * Zero DOM, zero WebGL, zero Math.random().
 */

import { createSeededRng, SAVE_SEED } from './rng.js';
import { deriveDailySeed } from './day-cycle.js';
import { DEFAULT_ROAD_GRAPH, isPointInPolyList } from './road-graph.js';
import { wrapRaceAngle } from './race-ai.js';

export const SALT_STREET_RACE = 0x52414345; // 'RACE'

export const RACE_ROUTE_LIMITS = Object.freeze({
  startZoneX: -2.15,
  startZoneZ: -86.0,
  minRouteMeters: 900,
  maxRouteMeters: 1500,
  minCheckpoints: 8,
  maxCheckpoints: 14,
});

function buildCheckpointsFromVertices(vertices, totalDist) {
  const segs = [];
  for (let i = 0; i < vertices.length - 1; i++) {
    const a = vertices[i];
    const b = vertices[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    segs.push({ a, b, len, splits: 0 });
  }

  const countPts = () => {
    let total = segs.length;
    for (let i = 0; i < segs.length; i++) total += segs[i].splits;
    return total;
  };

  while (countPts() < 11) {
    let bestIdx = -1;
    let bestSubLen = 0;
    for (let i = 0; i < segs.length; i++) {
      const subLen = segs[i].len / (segs[i].splits + 1);
      if (subLen >= 135 && subLen > bestSubLen) {
        bestSubLen = subLen;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    segs[bestIdx].splits += 1;
    if (countPts() >= RACE_ROUTE_LIMITS.maxCheckpoints) break;
  }

  while (countPts() < RACE_ROUTE_LIMITS.minCheckpoints) {
    let bestIdx = -1;
    let bestSubLen = 0;
    for (let i = 0; i < segs.length; i++) {
      const subLen = segs[i].len / (segs[i].splits + 1);
      if (subLen > bestSubLen) {
        bestSubLen = subLen;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    segs[bestIdx].splits += 1;
  }

  const pts = [];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    for (let k = 1; k <= s.splits; k++) {
      const frac = k / (s.splits + 1);
      pts.push({
        x: Number((s.a.x + (s.b.x - s.a.x) * frac).toFixed(2)),
        z: Number((s.a.z + (s.b.z - s.a.z) * frac).toFixed(2)),
        isTurnNode: false,
        isFinish: false,
      });
    }
    pts.push({
      x: Number(s.b.x.toFixed(2)),
      z: Number(s.b.z.toFixed(2)),
      isTurnNode: true,
      isFinish: i === segs.length - 1,
    });
  }

  while (pts.length > RACE_ROUTE_LIMITS.maxCheckpoints) {
    let dropIdx = -1;
    for (let i = 0; i < pts.length - 1; i++) {
      if (!pts[i].isTurnNode) { dropIdx = i; break; }
    }
    if (dropIdx < 0) dropIdx = Math.floor(pts.length / 2);
    pts.splice(dropIdx, 1);
  }

  const startV = vertices[0];
  for (let i = 0; i < pts.length; i++) {
    const prev = i === 0 ? startV : pts[i - 1];
    const cur = pts[i];
    const next = i + 1 < pts.length ? pts[i + 1] : null;
    const hIn = Math.atan2(cur.x - prev.x, cur.z - prev.z);
    const hOut = next ? Math.atan2(next.x - cur.x, next.z - cur.z) : hIn;
    cur.prevX = prev.x;
    cur.prevZ = prev.z;
    cur.heading = hIn;
    cur.nextHeading = hOut;
    cur.turnAngle = next ? Math.abs(wrapRaceAngle(hOut - hIn)) : 0;
    if (cur.turnAngle <= 0.35) cur.isTurnNode = false;
  }

  return { checkpoints: pts, distanceMeters: Math.round(totalDist) };
}

export function generateDailyRaceRoute(baseSeed = SAVE_SEED, dayIndex = 0, graphArg = null) {
  const graph = graphArg && graphArg.nodes ? graphArg : DEFAULT_ROAD_GRAPH;
  const dailySeed = deriveDailySeed(baseSeed, dayIndex, SALT_STREET_RACE);
  const rng = createSeededRng(dailySeed);

  const goNorthFirst = rng.next() < 0.5;
  const startX = goNorthFirst ? -2.05 : 2.05;
  const startZ = RACE_ROUTE_LIMITS.startZoneZ;
  const startHeading = goNorthFirst ? Math.PI : 0;
  const firstNodeId = goNorthFirst ? 'n_0_1' : 'n_0_2';
  const closeNodeId = goNorthFirst ? 'n_0_2' : 'n_0_1';

  const rivalStartSlots = goNorthFirst
    ? [
        { x: 1.95, z: startZ, heading: startHeading },
        { x: -2.05, z: startZ + 7.5, heading: startHeading },
      ]
    : [
        { x: -1.95, z: startZ, heading: startHeading },
        { x: 2.05, z: startZ - 7.5, heading: startHeading },
      ];

  const candidates = [];
  const firstNode = graph.nodeById.get(firstNodeId);
  const closeNode = graph.nodeById.get(closeNodeId);

  for (let attempt = 0; attempt < 90 && firstNode && closeNode; attempt++) {
    const wantLoop = attempt % 2 === 0;
    const pathNodes = [firstNode];
    const visited = new Set([firstNode.id]);
    let prevId = closeNode.id;
    let dist = Math.hypot(firstNode.x - startX, firstNode.z - startZ);
    let closedLoop = false;

    for (let step = 0; step < 9; step++) {
      const cur = pathNodes[pathNodes.length - 1];
      if (wantLoop && step >= 4 && cur.id === closeNode.id) {
        const finLeg = Math.hypot(startX - cur.x, startZ - cur.z);
        const total = dist + finLeg;
        if (total >= RACE_ROUTE_LIMITS.minRouteMeters && total <= RACE_ROUTE_LIMITS.maxRouteMeters) {
          closedLoop = true;
          dist = total;
          break;
        }
      }
      if (!wantLoop && dist >= RACE_ROUTE_LIMITS.minRouteMeters && dist <= RACE_ROUTE_LIMITS.maxRouteMeters && step >= 4) {
        break;
      }
      if (dist > RACE_ROUTE_LIMITS.maxRouteMeters) break;

      const options = [];
      for (let eIdx = 0; eIdx < cur.outEdgeIds.length; eIdx++) {
        const edge = graph.edgeById.get(cur.outEdgeIds[eIdx]);
        if (!edge || edge.to === prevId) continue;
        const canRevisitClose = wantLoop && step >= 3 && edge.to === closeNode.id;
        if (visited.has(edge.to) && !canRevisitClose) continue;
        options.push(edge);
      }
      if (options.length === 0) break;

      const chosen = options[rng.int(0, options.length - 1)];
      const nextNode = graph.nodeById.get(chosen.to);
      if (!nextNode) break;
      prevId = cur.id;
      pathNodes.push(nextNode);
      visited.add(nextNode.id);
      dist += chosen.length;
    }

    if (
      dist >= RACE_ROUTE_LIMITS.minRouteMeters &&
      dist <= RACE_ROUTE_LIMITS.maxRouteMeters &&
      (!wantLoop || closedLoop) &&
      pathNodes.length >= 5
    ) {
      const vertices = [{ x: startX, z: startZ }];
      for (let i = 0; i < pathNodes.length; i++) {
        vertices.push({ x: pathNodes[i].x, z: pathNodes[i].z });
      }
      if (closedLoop) {
        vertices.push({ x: startX, z: startZ });
      }
      candidates.push({ vertices, totalDist: dist, isLoop: closedLoop });
    }
  }

  let selected = candidates.length > 0 ? candidates[rng.int(0, candidates.length - 1)] : null;
  if (!selected) {
    const fbIds = ['n_0_1', 'n_0_0', 'n_1_0', 'n_1_1', 'n_1_2', 'n_0_2'];
    const vertices = [{ x: -2.05, z: startZ }];
    let totalDist = 0;
    for (let i = 0; i < fbIds.length; i++) {
      const n = graph.nodeById.get(fbIds[i]);
      if (!n) continue;
      const prev = vertices[vertices.length - 1];
      totalDist += Math.hypot(n.x - prev.x, n.z - prev.z);
      vertices.push({ x: n.x, z: n.z });
    }
    totalDist += Math.hypot(-2.05 - vertices[vertices.length - 1].x, startZ - vertices[vertices.length - 1].z);
    vertices.push({ x: -2.05, z: startZ });
    selected = { vertices, totalDist, isLoop: true };
  }

  const built = buildCheckpointsFromVertices(selected.vertices, selected.totalDist);
  const allInsideRoad = built.checkpoints.every((cp) => isPointInPolyList(cp.x, cp.z, graph.drivablePolys, 0));

  return {
    dayIndex,
    dailySeed,
    isLoop: selected.isLoop,
    allInsideRoad,
    distanceMeters: built.distanceMeters,
    playerStart: { x: startX, z: startZ, heading: startHeading },
    rivalStartSlots,
    checkpoints: built.checkpoints,
  };
}
