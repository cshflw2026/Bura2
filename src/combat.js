/**
 * Pure player health, armor, weapons, ammo, reload, recoil, and garage refill logic.
 * Zero DOM, zero WebGL, zero Math.random(), zero per-frame allocations.
 */

export const WEAPON_IDS = Object.freeze(['pistol', 'smg']);

export const WEAPON_CATALOG = Object.freeze({
  pistol: Object.freeze({
    id: 'pistol',
    nameKey: 'weaponPistol',
    damage: 18,
    fireRate: 3.3,
    cooldownSec: 1 / 3.3,
    magSize: 12,
    reloadSec: 1.4,
    baseSpreadDeg: 1.0,
    spreadPerShotDeg: 0.6,
    spreadMaxDeg: 5.5,
    spreadRecoverDegPerSec: 4.5,
    range: 60,
    type: 'hitscan',
    startReserve: 60,
    maxReserve: 120,
    refillCostCents: 500,
    recoilPitch: 0.018,
    recoilYawMax: 0.005,
  }),
  smg: Object.freeze({
    id: 'smg',
    nameKey: 'weaponSmg',
    damage: 9,
    fireRate: 11,
    cooldownSec: 1 / 11,
    magSize: 30,
    reloadSec: 1.9,
    baseSpreadDeg: 2.0,
    spreadPerShotDeg: 0.5,
    spreadMaxDeg: 8.5,
    spreadRecoverDegPerSec: 6.5,
    range: 45,
    type: 'hitscan',
    startReserve: 120,
    maxReserve: 240,
    refillCostCents: 900,
    recoilPitch: 0.012,
    recoilYawMax: 0.007,
  }),
});

export const PLAYER_COMBAT_CONFIG = Object.freeze({
  maxHealth: 100,
  maxArmor: 50,
  armorAbsorption: 0.5,
  regenDelaySec: 8.0,
  regenRatePerSec: 1,
  wastedFadeSec: 2.2,
  wastedFineCents: 10000,
  redFlashCapPerSec: 3,
  redFlashMinIntervalSec: 1 / 3,
  hitIndicatorFadeSec: 0.6,
  recoilRecoverLambda: 12.0,
});

function clampDt(dt) {
  if (!Number.isFinite(dt) || dt <= 0) return 0;
  return dt > 0.05 ? 0.05 : dt;
}

export function getWeaponSpec(weaponId) {
  return WEAPON_CATALOG[weaponId] || WEAPON_CATALOG.pistol;
}

export function createCombatState() {
  return {
    health: PLAYER_COMBAT_CONFIG.maxHealth,
    armor: 0,
    timeSinceDamageSec: PLAYER_COMBAT_CONFIG.regenDelaySec,
    regenAccumSec: 0,
    wasted: false,
    wastedTimer: 0,
    lastWastedFineCents: 0,
    equippedId: 'pistol',
    aiming: false,
    aimToggleActive: false,
    fireCooldownSec: 0,
    reloading: false,
    reloadTimerSec: 0,
    spreadDeg: WEAPON_CATALOG.pistol.baseSpreadDeg,
    recoilPitchOffset: 0,
    recoilYawOffset: 0,
    armRaiseT: 0,
    flashCooldownSec: 0,
    flashAlpha: 0,
    weapons: {
      pistol: {
        mag: WEAPON_CATALOG.pistol.magSize,
        reserve: WEAPON_CATALOG.pistol.startReserve,
      },
      smg: {
        mag: WEAPON_CATALOG.smg.magSize,
        reserve: WEAPON_CATALOG.smg.startReserve,
      },
    },
  };
}

export function applyPlayerDamage(combat, rawDamage) {
  if (!combat || combat.wasted) return { applied: 0, absorbed: 0, hpDamage: 0, died: false };
  const dmg = Math.max(0, Math.round(Number.isFinite(rawDamage) ? rawDamage : 0));
  if (dmg <= 0) return { applied: 0, absorbed: 0, hpDamage: 0, died: false };

  let absorbed = 0;
  if (combat.armor > 0) {
    const desired = Math.floor(dmg * PLAYER_COMBAT_CONFIG.armorAbsorption);
    absorbed = Math.min(combat.armor, desired);
    combat.armor = Math.max(0, combat.armor - absorbed);
  }
  const hpDamage = dmg - absorbed;
  combat.health = Math.max(0, combat.health - hpDamage);
  combat.timeSinceDamageSec = 0;
  combat.regenAccumSec = 0;

  if (combat.flashCooldownSec <= 0) {
    combat.flashAlpha = 1.0;
    combat.flashCooldownSec = PLAYER_COMBAT_CONFIG.redFlashMinIntervalSec;
  }

  let died = false;
  if (combat.health <= 0) {
    combat.health = 0;
    combat.wasted = true;
    combat.wastedTimer = PLAYER_COMBAT_CONFIG.wastedFadeSec;
    combat.aiming = false;
    combat.aimToggleActive = false;
    combat.reloading = false;
    combat.reloadTimerSec = 0;
    died = true;
  }

  return { applied: dmg, absorbed, hpDamage, died };
}

export function completeWastedRespawn(combat, wanted) {
  let fine = 0;
  if (wanted) {
    const wallet = Math.max(0, Math.round(Number.isFinite(wanted.walletCents) ? wanted.walletCents : 0));
    fine = Math.min(wallet, PLAYER_COMBAT_CONFIG.wastedFineCents);
    wanted.walletCents = Math.max(0, wallet - fine);
  }
  combat.health = PLAYER_COMBAT_CONFIG.maxHealth;
  combat.armor = 0;
  combat.timeSinceDamageSec = PLAYER_COMBAT_CONFIG.regenDelaySec;
  combat.regenAccumSec = 0;
  combat.wasted = false;
  combat.wastedTimer = 0;
  combat.lastWastedFineCents = fine;
  combat.aiming = false;
  combat.aimToggleActive = false;
  combat.fireCooldownSec = 0;
  combat.reloading = false;
  combat.reloadTimerSec = 0;
  combat.recoilPitchOffset = 0;
  combat.recoilYawOffset = 0;
  combat.armRaiseT = 0;
  combat.flashAlpha = 0;
  combat.flashCooldownSec = 0;
  return fine;
}

export function switchWeapon(combat, targetWeaponId = null) {
  if (!combat || combat.wasted) return combat?.equippedId || 'pistol';
  const nextId = targetWeaponId && WEAPON_CATALOG[targetWeaponId]
    ? targetWeaponId
    : combat.equippedId === 'pistol' ? 'smg' : 'pistol';
  if (nextId !== combat.equippedId) {
    combat.equippedId = nextId;
    combat.reloading = false;
    combat.reloadTimerSec = 0;
    combat.fireCooldownSec = Math.min(combat.fireCooldownSec, 0.1);
    combat.spreadDeg = WEAPON_CATALOG[nextId].baseSpreadDeg;
  }
  return combat.equippedId;
}

export function startReload(combat) {
  if (!combat || combat.wasted || combat.reloading) return false;
  const spec = getWeaponSpec(combat.equippedId);
  const slot = combat.weapons[spec.id];
  if (!slot || slot.mag >= spec.magSize || slot.reserve <= 0) return false;
  combat.reloading = true;
  combat.reloadTimerSec = spec.reloadSec;
  return true;
}

export function stepPlayerCombat(combat, rawDt, canUseWeapon = true) {
  const dt = clampDt(rawDt);
  if (!combat) return;

  if (combat.flashCooldownSec > 0) {
    combat.flashCooldownSec = Math.max(0, combat.flashCooldownSec - dt);
  }
  if (combat.flashAlpha > 0) {
    combat.flashAlpha = Math.max(0, combat.flashAlpha - dt * 3.5);
  }

  if (combat.wasted) {
    combat.wastedTimer = Math.max(0, combat.wastedTimer - dt);
    return;
  }

  // Health regeneration: 1 point per second after 8 s without damage
  combat.timeSinceDamageSec += dt;
  if (combat.timeSinceDamageSec >= PLAYER_COMBAT_CONFIG.regenDelaySec && combat.health > 0 && combat.health < PLAYER_COMBAT_CONFIG.maxHealth) {
    combat.regenAccumSec += dt;
    while (combat.regenAccumSec >= 1.0 && combat.health < PLAYER_COMBAT_CONFIG.maxHealth) {
      combat.health += PLAYER_COMBAT_CONFIG.regenRatePerSec;
      combat.regenAccumSec -= 1.0;
    }
    if (combat.health >= PLAYER_COMBAT_CONFIG.maxHealth) {
      combat.health = PLAYER_COMBAT_CONFIG.maxHealth;
      combat.regenAccumSec = 0;
    }
  } else {
    combat.regenAccumSec = 0;
  }

  if (combat.fireCooldownSec > 0) {
    combat.fireCooldownSec = Math.max(0, combat.fireCooldownSec - dt);
  }

  const spec = getWeaponSpec(combat.equippedId);
  if (combat.spreadDeg > spec.baseSpreadDeg) {
    combat.spreadDeg = Math.max(spec.baseSpreadDeg, combat.spreadDeg - spec.spreadRecoverDegPerSec * dt);
  } else if (combat.spreadDeg < spec.baseSpreadDeg) {
    combat.spreadDeg = spec.baseSpreadDeg;
  }

  // Smooth camera recoil recovery
  const recAlpha = 1 - Math.exp(-PLAYER_COMBAT_CONFIG.recoilRecoverLambda * dt);
  combat.recoilPitchOffset += (0 - combat.recoilPitchOffset) * recAlpha;
  combat.recoilYawOffset += (0 - combat.recoilYawOffset) * recAlpha;

  if (combat.reloading) {
    combat.reloadTimerSec = Math.max(0, combat.reloadTimerSec - dt);
    if (combat.reloadTimerSec <= 0) {
      const slot = combat.weapons[spec.id];
      const need = Math.max(0, spec.magSize - slot.mag);
      const load = Math.min(need, Math.max(0, slot.reserve));
      slot.mag += load;
      slot.reserve = Math.max(0, slot.reserve - load);
      combat.reloading = false;
      combat.reloadTimerSec = 0;
    }
  }

  const targetRaise = canUseWeapon && (combat.aiming || combat.fireCooldownSec > 0) ? 1 : 0;
  const raiseAlpha = 1 - Math.exp(-14 * dt);
  combat.armRaiseT += (targetRaise - combat.armRaiseT) * raiseAlpha;
}

export function tryFireWeapon(combat, rng, canUseWeapon = true) {
  if (!combat || combat.wasted || !canUseWeapon) return { fired: false, autoReloadStarted: false };
  if (combat.reloading || combat.fireCooldownSec > 0) return { fired: false, autoReloadStarted: false };

  const spec = getWeaponSpec(combat.equippedId);
  const slot = combat.weapons[spec.id];
  if (!slot || slot.mag <= 0) {
    const autoReloadStarted = startReload(combat);
    return { fired: false, autoReloadStarted };
  }

  const firedSpreadDeg = combat.spreadDeg;
  slot.mag = Math.max(0, slot.mag - 1);
  combat.fireCooldownSec = spec.cooldownSec;
  combat.spreadDeg = Math.min(spec.spreadMaxDeg, combat.spreadDeg + spec.spreadPerShotDeg);
  combat.armRaiseT = 1;

  const yawJitter = rng ? (rng.next() * 2 - 1) * spec.recoilYawMax : 0;
  combat.recoilPitchOffset = Math.min(0.09, combat.recoilPitchOffset + spec.recoilPitch);
  combat.recoilYawOffset = Math.max(-0.04, Math.min(0.04, combat.recoilYawOffset + yawJitter));

  return {
    fired: true,
    autoReloadStarted: false,
    weaponId: spec.id,
    damage: spec.damage,
    range: spec.range,
    spreadDeg: firedSpreadDeg,
  };
}

export function canRefillAnyAmmo(combat) {
  if (!combat) return false;
  for (let i = 0; i < WEAPON_IDS.length; i++) {
    const id = WEAPON_IDS[i];
    const spec = WEAPON_CATALOG[id];
    const slot = combat.weapons[id];
    if (slot && slot.reserve < spec.maxReserve) return true;
  }
  return false;
}

/**
 * Refills reserve ammo at the garage marker on foot (equipped weapon first, then secondary).
 * Charges 500 cents per pistol magazine and 900 cents per SMG magazine up to cap or wallet limit.
 */
export function refillAmmoAtGarage(combat, wanted) {
  if (!combat || !wanted) return { ok: false, reasonKey: 'ammoFull', spentCents: 0, roundsAdded: 0 };
  if (!canRefillAnyAmmo(combat)) {
    return { ok: false, reasonKey: 'ammoFull', spentCents: 0, roundsAdded: 0 };
  }

  let wallet = Math.max(0, Math.round(Number.isFinite(wanted.walletCents) ? wanted.walletCents : 0));
  const order = combat.equippedId === 'smg' ? ['smg', 'pistol'] : ['pistol', 'smg'];
  let spentCents = 0;
  let roundsAdded = 0;

  for (let w = 0; w < order.length; w++) {
    const id = order[w];
    const spec = WEAPON_CATALOG[id];
    const slot = combat.weapons[id];
    while (slot.reserve < spec.maxReserve && wallet >= spec.refillCostCents) {
      const add = Math.min(spec.magSize, spec.maxReserve - slot.reserve);
      slot.reserve += add;
      wallet -= spec.refillCostCents;
      spentCents += spec.refillCostCents;
      roundsAdded += add;
    }
  }

  wanted.walletCents = Math.max(0, wallet);
  if (roundsAdded === 0) {
    return { ok: false, reasonKey: 'dealerInsufficientFunds', spentCents: 0, roundsAdded: 0 };
  }
  return { ok: true, reasonKey: 'ammoRefilledToast', spentCents, roundsAdded };
}
