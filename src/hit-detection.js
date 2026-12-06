/**
 * Pure hitscan ray detection against static colliders (walls/ground) and character capsules
 * (head zone x2, body x1), plus zero-allocation Aim Assist cone target selection.
 * Zero DOM, zero WebGL, zero per-frame heap allocations.
 */

import { intersectSegmentAABB } from './camera.js';

export const CHARACTER_HITBOX = Object.freeze({
  headCenterY: 1.56,
  headRadius: 0.23,
  bodyMinY: 0.30,
  bodyMaxY: 1.28,
  bodyRadius: 0.34,
  aimTargetY: 1.22,
});

/**
 * Ray-sphere intersection for unit direction (dx, dy, dz). Returns distance t >= 0 or Infinity.
 */
export function intersectRaySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, radius, maxDist) {
  const fx = ox - cx;
  const fy = oy - cy;
  const fz = oz - cz;
  const b = fx * dx + fy * dy + fz * dz;
  const c = fx * fx + fy * fy + fz * fz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const sqrtD = Math.sqrt(disc);
  const t0 = -b - sqrtD;
  if (t0 >= 0 && t0 <= maxDist) return t0;
  const t1 = -b + sqrtD;
  if (t1 >= 0 && t1 <= maxDist) return t1;
  return Infinity;
}

/**
 * Ray-vertical-capsule intersection along segment [y0, y1] at (cx, cz) with radius r.
 * Returns distance t >= 0 or Infinity. Zero allocations.
 */
export function intersectRayVerticalCapsule(ox, oy, oz, dx, dy, dz, cx, y0, y1, cz, radius, maxDist) {
  let best = Infinity;
  const rSq = radius * radius;

  // Finite vertical cylinder [y0, y1]
  const a = dx * dx + dz * dz;
  if (a > 1e-8) {
    const fx = ox - cx;
    const fz = oz - cz;
    const b = 2 * (fx * dx + fz * dz);
    const c = fx * fx + fz * fz - rSq;
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const sqrtD = Math.sqrt(disc);
      const t0 = (-b - sqrtD) / (2 * a);
      if (t0 >= 0 && t0 <= maxDist) {
        const hy = oy + dy * t0;
        if (hy >= y0 && hy <= y1 && t0 < best) best = t0;
      }
      const t1 = (-b + sqrtD) / (2 * a);
      if (t1 >= 0 && t1 <= maxDist) {
        const hy = oy + dy * t1;
        if (hy >= y0 && hy <= y1 && t1 < best) best = t1;
      }
    }
  }

  // End cap spheres
  const tb = intersectRaySphere(ox, oy, oz, dx, dy, dz, cx, y0, cz, radius, maxDist);
  if (tb < best) best = tb;
  const tt = intersectRaySphere(ox, oy, oz, dx, dy, dz, cx, y1, cz, radius, maxDist);
  if (tt < best) best = tt;

  return best;
}

export function traceStaticWallRay(ox, oy, oz, dx, dy, dz, maxDist, buildingBoxes) {
  let bestDist = maxDist;
  let hitStatic = false;
  const sx = dx * maxDist;
  const sy = dy * maxDist;
  const sz = dz * maxDist;

  if (buildingBoxes && buildingBoxes.length > 0) {
    for (let i = 0; i < buildingBoxes.length; i++) {
      const tNorm = intersectSegmentAABB(ox, oy, oz, sx, sy, sz, buildingBoxes[i]);
      if (tNorm < 1.0) {
        const d = tNorm * maxDist;
        if (d < bestDist) {
          bestDist = d;
          hitStatic = true;
        }
      }
    }
  }

  // Ground plane y = 0
  if (dy < -1e-6 && oy > 0) {
    const tGround = (0 - oy) / dy;
    if (tGround >= 0 && tGround < bestDist) {
      bestDist = tGround;
      hitStatic = true;
    }
  }

  return hitStatic ? bestDist : maxDist;
}

export function hasCombatLineOfSight(ax, ay, az, bx, by, bz, buildingBoxes) {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const dist = Math.hypot(dx, dy, dz);
  if (dist <= 1e-4) return true;
  if (!buildingBoxes || buildingBoxes.length === 0) return true;
  for (let i = 0; i < buildingBoxes.length; i++) {
    if (intersectSegmentAABB(ax, ay, az, dx, dy, dz, buildingBoxes[i]) < 0.995) {
      return false;
    }
  }
  return true;
}

export function createRayHitScratch() {
  return {
    hitType: 'none', // 'none' | 'wall' | 'ped' | 'police' | 'player'
    zone: 'none', // 'none' | 'head' | 'body'
    damageMult: 0,
    dist: 0,
    hitX: 0,
    hitY: 0,
    hitZ: 0,
    targetIndex: -1,
    target: null,
  };
}

function testActorAgainstRay(actor, ox, oy, oz, dx, dy, dz, maxDist) {
  const baseY = Number.isFinite(actor.y) ? actor.y : 0.12;
  const headDist = intersectRaySphere(
    ox, oy, oz, dx, dy, dz,
    actor.x, baseY + CHARACTER_HITBOX.headCenterY, actor.z,
    CHARACTER_HITBOX.headRadius, maxDist
  );
  const bodyDist = intersectRayVerticalCapsule(
    ox, oy, oz, dx, dy, dz,
    actor.x, baseY + CHARACTER_HITBOX.bodyMinY, baseY + CHARACTER_HITBOX.bodyMaxY, actor.z,
    CHARACTER_HITBOX.bodyRadius, maxDist
  );

  if (headDist === Infinity && bodyDist === Infinity) return null;
  if (headDist <= bodyDist + 0.08) {
    return { dist: headDist, zone: 'head', mult: 2 };
  }
  return { dist: bodyDist, zone: 'body', mult: 1 };
}

/**
 * Traces a hitscan ray against static colliders and character capsules.
 * Walls block shots beyond the wall distance. Zero allocations.
 */
export function traceCombatShot(
  ox, oy, oz, dx, dy, dz, maxDist,
  buildingBoxes, pedestrians = null, police = null, playerTarget = null,
  out = createRayHitScratch(), hostiles = null, clerks = null
) {
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6 || maxDist <= 0) {
    out.hitType = 'none';
    out.zone = 'none';
    out.damageMult = 0;
    out.dist = 0;
    out.targetIndex = -1;
    out.target = null;
    return out;
  }
  const ndx = dx / len;
  const ndy = dy / len;
  const ndz = dz / len;

  const wallDist = traceStaticWallRay(ox, oy, oz, ndx, ndy, ndz, maxDist, buildingBoxes);
  let bestDist = wallDist;
  let hitType = wallDist < maxDist ? 'wall' : 'none';
  let zone = 'none';
  let mult = 0;
  let targetIndex = -1;
  let hitTarget = null;

  if (pedestrians && pedestrians.pool) {
    for (let i = 0; i < pedestrians.pool.length; i++) {
      const p = pedestrians.pool[i];
      if (!p.active || p.state === 'DOWNED') continue;
      const res = testActorAgainstRay(p, ox, oy, oz, ndx, ndy, ndz, bestDist);
      if (res && res.dist < bestDist) {
        bestDist = res.dist;
        hitType = 'ped';
        zone = res.zone;
        mult = res.mult;
        targetIndex = i;
        hitTarget = p;
      }
    }
  }

  if (police && police.officers) {
    for (let i = 0; i < police.officers.length; i++) {
      const o = police.officers[i];
      if (!o.active || o.state === 'DOWNED') continue;
      const res = testActorAgainstRay(o, ox, oy, oz, ndx, ndy, ndz, bestDist);
      if (res && res.dist < bestDist) {
        bestDist = res.dist;
        hitType = 'police';
        zone = res.zone;
        mult = res.mult;
        targetIndex = i;
        hitTarget = o;
      }
    }
  }

  if (hostiles) {
    for (let i = 0; i < hostiles.length; i++) {
      const h = hostiles[i];
      if (!h.active || h.state === 'DOWNED') continue;
      const res = testActorAgainstRay(h, ox, oy, oz, ndx, ndy, ndz, bestDist);
      if (res && res.dist < bestDist) {
        bestDist = res.dist;
        hitType = 'hostile';
        zone = res.zone;
        mult = res.mult;
        targetIndex = i;
        hitTarget = h;
      }
    }
  }

  if (clerks) {
    for (let i = 0; i < clerks.length; i++) {
      const c = clerks[i];
      if (!c.active || c.state === 'DOWNED') continue;
      const res = testActorAgainstRay(c, ox, oy, oz, ndx, ndy, ndz, bestDist);
      if (res && res.dist < bestDist) {
        bestDist = res.dist;
        hitType = 'clerk';
        zone = res.zone;
        mult = res.mult;
        targetIndex = i;
        hitTarget = c;
      }
    }
  }

  if (playerTarget && playerTarget.visible) {
    const res = testActorAgainstRay(playerTarget, ox, oy, oz, ndx, ndy, ndz, bestDist);
    if (res && res.dist < bestDist) {
      bestDist = res.dist;
      hitType = 'player';
      zone = res.zone;
      mult = res.mult;
      targetIndex = 0;
      hitTarget = playerTarget;
    }
  }

  out.hitType = hitType;
  out.zone = zone;
  out.damageMult = mult;
  out.dist = bestDist;
  out.hitX = ox + ndx * bestDist;
  out.hitY = oy + ndy * bestDist;
  out.hitZ = oz + ndz * bestDist;
  out.targetIndex = targetIndex;
  out.target = hitTarget;
  return out;
}

export function createAimAssistScratch() {
  return {
    found: false,
    targetType: 'none',
    target: null,
    aimX: 0,
    aimY: 0,
    aimZ: 0,
    dist: 0,
    dot: 0,
  };
}

/**
 * Pure Aim Assist target finder: returns nearest angular target within coneDeg (default 8 deg),
 * within weapon maxRange, and with unobstructed line of sight (never through walls).
 */
export function findAimAssistTarget(
  ox, oy, oz, dx, dy, dz, maxRange,
  pedestrians, police, buildingBoxes,
  coneDeg = 8.0,
  out = createAimAssistScratch(),
  hostiles = null,
  clerks = null
) {
  out.found = false;
  out.targetType = 'none';
  out.target = null;

  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6 || maxRange <= 0) return out;
  const ndx = dx / len;
  const ndy = dy / len;
  const ndz = dz / len;
  const cosLimit = Math.cos((coneDeg * Math.PI) / 180);

  let bestScore = -1;

  const considerList = (list, type) => {
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a.active || a.state === 'DOWNED') continue;
      const ay = (Number.isFinite(a.y) ? a.y : 0.12) + CHARACTER_HITBOX.aimTargetY;
      const vx = a.x - ox;
      const vy = ay - oy;
      const vz = a.z - oz;
      const dist = Math.hypot(vx, vy, vz);
      if (dist < 0.35 || dist > maxRange) continue;
      const dot = (vx * ndx + vy * ndy + vz * ndz) / dist;
      if (dot < cosLimit) continue;
      if (!hasCombatLineOfSight(ox, oy, oz, a.x, ay, a.z, buildingBoxes)) continue;

      // Prefer tightest alignment to crosshair, slight bias for closer threats
      const score = dot - dist * 0.0002;
      if (score > bestScore) {
        bestScore = score;
        out.found = true;
        out.targetType = type;
        out.target = a;
        out.aimX = a.x;
        out.aimY = ay;
        out.aimZ = a.z;
        out.dist = dist;
        out.dot = dot;
      }
    }
  };

  considerList(hostiles, 'hostile');
  considerList(police?.officers, 'police');
  considerList(clerks, 'clerk');
  considerList(pedestrians?.pool, 'ped');
  return out;
}
