/**
 * Pure district sidewalk & crosswalk helpers for ambient pedestrians.
 * Zero DOM, zero WebGL, zero per-frame heap allocations.
 */

import { DEFAULT_ROAD_GRAPH, isPointInPolyList, clampPointToPolyList } from './road-graph.js';
import { isSpotFree } from './player-collision.js';

export function extractPedFocus(focusOrPos, playerCar, player) {
  if (focusOrPos && typeof focusOrPos === 'object') {
    return { x: focusOrPos.x || 0, z: focusOrPos.z || 0 };
  }
  const z = typeof focusOrPos === 'number' ? focusOrPos : 0;
  const x = player && player.visible ? player.x : (playerCar ? playerCar.x : 0);
  return { x, z };
}

export function getWalkPolyAxis(poly) {
  if (!poly) return 'z';
  return (poly.maxX - poly.minX) > (poly.maxZ - poly.minZ) ? 'x' : 'z';
}

export function clampCoordToPoly(p, poly, margin = 0.45) {
  if (!poly) return;
  const minX = poly.minX + margin;
  const maxX = Math.max(minX, poly.maxX - margin);
  const minZ = poly.minZ + margin;
  const maxZ = Math.max(minZ, poly.maxZ - margin);
  if (p.walkAxis === 'x') {
    p.laneCoord = Math.max(minZ, Math.min(maxZ, p.laneCoord));
  } else {
    p.laneCoord = Math.max(minX, Math.min(maxX, p.laneCoord));
  }
}

export function findContainingWalkPoly(graph, x, z, preferredIdx = -1) {
  const polys = graph.walkablePolys;
  if (preferredIdx >= 0 && preferredIdx < polys.length) {
    const p = polys[preferredIdx];
    if (x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ) return preferredIdx;
  }
  for (let i = 0; i < polys.length; i++) {
    const p = polys[i];
    if (x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ) return i;
  }
  return -1;
}

export function isPointInCrosswalkList(x, z, crosswalks, pad = 0.35) {
  for (let i = 0; i < crosswalks.length; i++) {
    const c = crosswalks[i];
    if (x >= c.minX - pad && x <= c.maxX + pad && z >= c.minZ - pad && z <= c.maxZ + pad) {
      return true;
    }
  }
  return false;
}

export function pickWalkableSpawn(rng, graph, focusX, focusZ, worldColliders, playerCar, radius, initialSpread) {
  const polys = graph.walkablePolys;
  const minD = initialSpread ? 2.5 : 34.0;
  const maxD = initialSpread ? 92.0 : 94.0;

  for (let tries = 0; tries < 28; tries++) {
    const idx = rng.int(0, polys.length - 1);
    const poly = polys[idx];
    const pad = 0.55;
    if (poly.maxX - poly.minX < pad * 2 || poly.maxZ - poly.minZ < pad * 2) continue;
    const cx = Math.max(poly.minX + pad, Math.min(poly.maxX - pad, focusX));
    const cz = Math.max(poly.minZ + pad, Math.min(poly.maxZ - pad, focusZ));
    if (Math.hypot(cx - focusX, cz - focusZ) > maxD) continue;

    const loX = Math.max(poly.minX + pad, -9.55, focusX - maxD);
    const hiX = Math.min(poly.maxX - pad, focusX + maxD);
    const loZ = Math.max(poly.minZ + pad, focusZ - maxD);
    const hiZ = Math.min(poly.maxZ - pad, focusZ + maxD);
    if (loX >= hiX || loZ >= hiZ) continue;

    const x = rng.range(loX, hiX);
    const z = rng.range(loZ, hiZ);
    const dist = Math.hypot(x - focusX, z - focusZ);
    if (dist < minD || dist > maxD) continue;
    if (!isSpotFree(x, z, radius + 0.15, worldColliders, playerCar, false)) continue;

    const axis = getWalkPolyAxis(poly);
    return {
      polyIdx: idx,
      axis,
      laneCoord: axis === 'z' ? x : z,
      x,
      z,
    };
  }
  return null;
}

export function isCrosswalkClear(cw, traffic, playerCar, police = null) {
  const halfLen = (cw.width || 9.2) * 0.5 + 1.4;
  const checkCar = (cx, cz) => {
    if (cw.axis === 'x') {
      return Math.abs(cx - cw.x) <= halfLen && Math.abs(cz - cw.z) < 16.0;
    }
    return Math.abs(cz - cw.z) <= halfLen && Math.abs(cx - cw.x) < 16.0;
  };
  if (playerCar && checkCar(playerCar.x, playerCar.z)) return false;
  if (traffic && traffic.pool) {
    for (let i = 0; i < traffic.pool.length; i++) {
      const c = traffic.pool[i];
      if (c.active && checkCar(c.x, c.z)) return false;
    }
  }
  if (police && police.cruisers) {
    for (let i = 0; i < police.cruisers.length; i++) {
      const u = police.cruisers[i];
      if (u.active && checkCar(u.x, u.z)) return false;
    }
  }
  return true;
}

export function tryStartCrosswalk(p, rng, graph, traffic, playerCar) {
  const cws = graph.crosswalks;
  for (let i = 0; i < cws.length; i++) {
    const cw = cws[i];
    if (cw.axis === 'x') {
      if (Math.abs(p.z - cw.z) > 1.05) continue;
      const onLeft = p.x >= cw.minX - 4.2 && p.x <= cw.minX + 0.3;
      const onRight = p.x <= cw.maxX + 4.2 && p.x >= cw.maxX - 0.3;
      if (!onLeft && !onRight) continue;
      if (rng.next() >= 0.085 || !isCrosswalkClear(cw, traffic, playerCar)) continue;
      p.crossAxis = 'x';
      p.crossZ = cw.z;
      p.crossTargetX = onLeft ? cw.maxX + 0.95 : cw.minX - 0.95;
      p.crossTargetZ = cw.z;
      p.crossMinX = cw.minX - 1.2;
      p.crossMaxX = cw.maxX + 1.2;
      p.crossMinZ = cw.minZ + 0.25;
      p.crossMaxZ = cw.maxZ - 0.25;
      return true;
    } else {
      if (Math.abs(p.x - cw.x) > 1.05) continue;
      const onTop = p.z >= cw.minZ - 4.2 && p.z <= cw.minZ + 0.3;
      const onBot = p.z <= cw.maxZ + 4.2 && p.z >= cw.maxZ - 0.3;
      if (!onTop && !onBot) continue;
      if (rng.next() >= 0.085 || !isCrosswalkClear(cw, traffic, playerCar)) continue;
      p.crossAxis = 'z';
      p.crossZ = cw.z;
      p.crossTargetX = cw.x;
      p.crossTargetZ = onTop ? cw.maxZ + 0.95 : cw.minZ - 0.95;
      p.crossMinX = cw.minX + 0.25;
      p.crossMaxX = cw.maxX - 0.25;
      p.crossMinZ = cw.minZ - 1.2;
      p.crossMaxZ = cw.maxZ + 1.2;
      return true;
    }
  }
  return false;
}

export function steerTowardWalkable(p, graph, outDir) {
  let tmpX = p.x;
  let tmpZ = p.z;
  const pt = { x: tmpX, z: tmpZ };
  clampPointToPolyList(pt, graph.walkablePolys, 0.5);
  outDir.x = pt.x - p.x;
  outDir.z = pt.z - p.z;
  if (Math.abs(outDir.x) < 0.05 && Math.abs(outDir.z) < 0.05) {
    outDir.x = p.x < 0 ? -1 : 1;
    outDir.z = 0;
  }
}

export function isOnDrivableRoad(x, z, graph = DEFAULT_ROAD_GRAPH) {
  return isPointInPolyList(x, z, graph.drivablePolys, 0.05);
}

export function resolvePedWalkProgress(p, graph, stepDt, targetSpeed, actualSpeed) {
  if (targetSpeed <= 0.1 || p.state !== 'WALK') {
    p.stuckTimer = 0;
    return;
  }
  if (actualSpeed < targetSpeed * 0.25) {
    p.stuckTimer = (p.stuckTimer || 0) + stepDt;
    if (p.stuckTimer > 0.45) {
      p.stuckTimer = 0;
      const poly = graph.walkablePolys[p.polyIdx];
      if (poly) {
        if (p.walkAxis === 'z') {
          const mid = (poly.minX + poly.maxX) * 0.5;
          p.laneCoord = p.x > mid ? Math.max(poly.minX + 0.6, p.laneCoord - 0.95) : Math.min(poly.maxX - 0.6, p.laneCoord + 0.95);
        } else {
          const mid = (poly.minZ + poly.maxZ) * 0.5;
          p.laneCoord = p.z > mid ? Math.max(poly.minZ + 0.6, p.laneCoord - 0.95) : Math.min(poly.maxZ - 0.6, p.laneCoord + 0.95);
        }
      } else {
        p.dirSign = -p.dirSign;
      }
    }
  } else {
    p.stuckTimer = Math.max(0, (p.stuckTimer || 0) - stepDt * 2.0);
  }
}
