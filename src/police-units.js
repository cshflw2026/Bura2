/**
 * Low-level police cruiser separation and on-foot officer pursuit stepping.
 * Pure logic, zero per-frame allocations.
 */

const CAR_OFFSETS = [-1.15, 0, 1.15];

export function wrapPoliceAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function isPoliceSpawnClear(x, z, cruisers, playerCar, traffic) {
  if (playerCar && Math.abs(playerCar.z - z) < 12 && Math.abs(playerCar.x - x) < 4) return false;
  for (let i = 0; i < cruisers.length; i++) {
    const u = cruisers[i];
    if (u.active && Math.hypot(u.x - x, u.z - z) < 8.5) return false;
  }
  if (traffic && traffic.pool) {
    for (let i = 0; i < traffic.pool.length; i++) {
      const c = traffic.pool[i];
      if (c.active && Math.abs(c.z - z) < 6.5 && Math.abs(c.x - x) < 2.4) return false;
    }
  }
  return true;
}

export function separateCruiserPairs(cruisers, roadMinX, roadMaxX) {
  const minD = 1.92;
  const minDSq = minD * minD;
  for (let i = 0; i < cruisers.length; i++) {
    const a = cruisers[i];
    if (!a.active) continue;
    const aSin = Math.sin(a.heading);
    const aCos = Math.cos(a.heading);
    for (let j = i + 1; j < cruisers.length; j++) {
      const b = cruisers[j];
      if (!b.active) continue;
      if (Math.abs(a.x - b.x) > 4.2 || Math.abs(a.z - b.z) > 4.8) continue;
      const bSin = Math.sin(b.heading);
      const bCos = Math.cos(b.heading);
      let hit = false;
      for (let ca = 0; ca < 3; ca++) {
        const ax = a.x + aSin * CAR_OFFSETS[ca];
        const az = a.z + aCos * CAR_OFFSETS[ca];
        for (let cb = 0; cb < 3; cb++) {
          const bx = b.x + bSin * CAR_OFFSETS[cb];
          const bz = b.z + bCos * CAR_OFFSETS[cb];
          const dx = ax - bx;
          const dz = az - bz;
          const dSq = dx * dx + dz * dz;
          if (dSq < minDSq) {
            hit = true;
            const d = dSq > 1e-6 ? Math.sqrt(dSq) : 0.01;
            const push = (minD - d) * 0.5;
            const nx = dSq > 1e-6 ? dx / d : 1;
            const nz = dSq > 1e-6 ? dz / d : 0;
            a.x += nx * push;
            a.z += nz * push;
            b.x -= nx * push;
            b.z -= nz * push;
          }
        }
      }
      if (hit) {
        a.x = Math.max(roadMinX, Math.min(roadMaxX, a.x));
        b.x = Math.max(roadMinX, Math.min(roadMaxX, b.x));
        a.speed *= 0.85;
        b.speed *= 0.85;
      }
    }
  }
}

export function stepSingleOfficer(o, dt, targetX, targetZ, colliders, playerCar, cruisers, bounds) {
  const dx = targetX - o.x;
  const dz = targetZ - o.z;
  const dist = Math.hypot(dx, dz);
  if (dist > 0.1) {
    const desired = Math.atan2(dx, dz);
    const diff = wrapPoliceAngle(desired - o.heading);
    o.heading = wrapPoliceAngle(o.heading + diff * Math.min(1, dt * 8.0));
  }
  const desiredSpeed = dist > 1.2 ? bounds.officerJogSpeed : 0;
  o.speed += (desiredSpeed - o.speed) * Math.min(1, dt * 7.0);
  o.x += Math.sin(o.heading) * o.speed * dt;
  o.z += Math.cos(o.heading) * o.speed * dt;
  o.animSpeed = o.speed;

  if (o.x < bounds.seaSideMinX) o.x = bounds.seaSideMinX;
  if (o.x > bounds.townSideMaxX) o.x = bounds.townSideMaxX;
  if (o.z < bounds.minZ) o.z = bounds.minZ;
  if (o.z > bounds.maxZ) o.z = bounds.maxZ;

  const r = 0.42;
  if (colliders && colliders.boxes) {
    for (let i = 0; i < colliders.boxes.length; i++) {
      const b = colliders.boxes[i];
      const cx = o.x < b.minX ? b.minX : o.x > b.maxX ? b.maxX : o.x;
      const cz = o.z < b.minZ ? b.minZ : o.z > b.maxZ ? b.maxZ : o.z;
      const pdx = o.x - cx;
      const pdz = o.z - cz;
      const dSq = pdx * pdx + pdz * pdz;
      if (dSq < r * r && dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        o.x += (pdx / d) * (r - d);
        o.z += (pdz / d) * (r - d);
      }
    }
  }
  if (colliders && colliders.circles) {
    for (let i = 0; i < colliders.circles.length; i++) {
      const c = colliders.circles[i];
      const pdx = o.x - c.x;
      const pdz = o.z - c.z;
      const minD = r + c.r;
      const dSq = pdx * pdx + pdz * pdz;
      if (dSq < minD * minD && dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        o.x += (pdx / d) * (minD - d);
        o.z += (pdz / d) * (minD - d);
      }
    }
  }
  const minCarR = r + 1.0;
  for (let i = 0; i < cruisers.length; i++) {
    const u = cruisers[i];
    if (!u.active) continue;
    const pdx = o.x - u.x;
    const pdz = o.z - u.z;
    if (Math.abs(pdx) < 2.2 && Math.abs(pdz) < 2.6) {
      const d = Math.hypot(pdx, pdz);
      if (d > 1e-4 && d < minCarR) {
        o.x += (pdx / d) * (minCarR - d);
        o.z += (pdz / d) * (minCarR - d);
      }
    }
  }
  if (playerCar) {
    const pdx = o.x - playerCar.x;
    const pdz = o.z - playerCar.z;
    if (Math.abs(pdx) < 2.2 && Math.abs(pdz) < 2.6) {
      const d = Math.hypot(pdx, pdz);
      if (d > 1e-4 && d < minCarR) {
        o.x += (pdx / d) * (minCarR - d);
        o.z += (pdz / d) * (minCarR - d);
      }
    }
  }
  o.y = Math.abs(o.x) >= 4.4 ? 0.16 : 0;
}
