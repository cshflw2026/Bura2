/**
 * Pure wanted-level state machine, wallet fines, and transition validation.
 * Zero DOM, zero WebGL, zero per-frame allocations, zero Math.random().
 */

export const WANTED_STATES = Object.freeze({
  CLEAN: 'CLEAN',
  WANTED: 'WANTED',
  SEARCHING: 'SEARCHING',
  BUSTED: 'BUSTED',
  ESCAPED: 'ESCAPED',
});

export const WANTED_CONFIG = Object.freeze({
  maxLevel: 3,
  unseenToSearchingSec: 6.0,
  minEscapeDist: 40.0,
  searchClearStarSec: 6.0,
  searchOutsideCircleClearStarSec: 3.0,
  searchRadii: Object.freeze({
    1: 90.0,
    2: 130.0,
    3: 170.0,
  }),
  escapedBannerSec: 2.6,
  bustedFadeSec: 1.0,
  startWalletCents: 50000,
  finesCents: Object.freeze({
    1: 5000,
    2: 10000,
    3: 20000,
  }),
});

export const ALLOWED_TRANSITIONS = Object.freeze({
  [WANTED_STATES.CLEAN]: Object.freeze([WANTED_STATES.WANTED]),
  [WANTED_STATES.WANTED]: Object.freeze([
    WANTED_STATES.WANTED,
    WANTED_STATES.SEARCHING,
    WANTED_STATES.BUSTED,
  ]),
  [WANTED_STATES.SEARCHING]: Object.freeze([
    WANTED_STATES.WANTED,
    WANTED_STATES.SEARCHING,
    WANTED_STATES.ESCAPED,
  ]),
  [WANTED_STATES.BUSTED]: Object.freeze([WANTED_STATES.CLEAN]),
  [WANTED_STATES.ESCAPED]: Object.freeze([WANTED_STATES.CLEAN, WANTED_STATES.WANTED]),
});

export function clampDt(dt) {
  if (!Number.isFinite(dt) || dt <= 0) return 0;
  return dt > 0.05 ? 0.05 : dt;
}

export function getSearchRadiusForLevel(level) {
  if (!Number.isFinite(level) || level <= 0) return 0;
  const clamped = level <= 1 ? 1 : level >= WANTED_CONFIG.maxLevel ? WANTED_CONFIG.maxLevel : Math.round(level);
  return WANTED_CONFIG.searchRadii[clamped] || WANTED_CONFIG.searchRadii[1];
}

export function isLegalTransition(fromState, toState) {
  const allowed = ALLOWED_TRANSITIONS[fromState];
  return Boolean(allowed && allowed.includes(toState));
}

export function transitionWanted(state, toState) {
  if (!isLegalTransition(state.status, toState)) {
    throw new Error(`Illegal wanted transition: ${state.status} -> ${toState}`);
  }
  state.status = toState;
}

export function createWantedState(startWalletCents = WANTED_CONFIG.startWalletCents) {
  const wallet = Number.isFinite(startWalletCents)
    ? Math.max(0, Math.round(startWalletCents))
    : WANTED_CONFIG.startWalletCents;
  return {
    status: WANTED_STATES.CLEAN,
    level: 0,
    peakLevel: 0,
    walletCents: wallet,
    lastFineCents: 0,
    unseenTimer: 0,
    searchTimer: 0,
    outcomeTimer: 0,
    blinkPhase: 0,
    bustProgress: 0,
    lastKnownX: 0,
    lastKnownZ: 0,
    searchRadius: 0,
    totalCrimes: 0,
    totalBusts: 0,
    totalEscapes: 0,
  };
}

export function getFineForLevel(level) {
  const clamped = level <= 1 ? 1 : level >= WANTED_CONFIG.maxLevel ? WANTED_CONFIG.maxLevel : Math.round(level);
  return WANTED_CONFIG.finesCents[clamped] || WANTED_CONFIG.finesCents[1];
}

/**
 * Raise wanted level from a witnessed crime. Returns new wanted level or 0 if ignored (e.g. while BUSTED).
 */
export function registerWitnessedCrime(state, baseSeverity, posX = null, posZ = null) {
  if (state.status === WANTED_STATES.BUSTED) return 0;
  const sev = baseSeverity >= 2 ? 2 : 1;

  if (state.status === WANTED_STATES.CLEAN || state.status === WANTED_STATES.ESCAPED) {
    transitionWanted(state, WANTED_STATES.WANTED);
    state.level = Math.min(WANTED_CONFIG.maxLevel, sev);
  } else if (state.status === WANTED_STATES.SEARCHING) {
    transitionWanted(state, WANTED_STATES.WANTED);
    state.level = Math.min(WANTED_CONFIG.maxLevel, Math.max(state.level + 1, sev));
  } else {
    transitionWanted(state, WANTED_STATES.WANTED);
    state.level = Math.min(WANTED_CONFIG.maxLevel, Math.max(state.level + 1, sev));
  }

  if (state.level > state.peakLevel) state.peakLevel = state.level;
  if (Number.isFinite(posX) && Number.isFinite(posZ)) {
    state.lastKnownX = posX;
    state.lastKnownZ = posZ;
  }
  state.searchRadius = getSearchRadiusForLevel(state.level);
  state.unseenTimer = 0;
  state.searchTimer = 0;
  state.outcomeTimer = 0;
  state.totalCrimes += 1;
  return state.level;
}

/**
 * Trigger busted state from active pursuit and apply integer-cent fine clamped >= 0.
 */
export function triggerBusted(state) {
  if (state.status === WANTED_STATES.SEARCHING) {
    transitionWanted(state, WANTED_STATES.WANTED);
  }
  if (!isLegalTransition(state.status, WANTED_STATES.BUSTED)) {
    throw new Error(`Illegal wanted transition: ${state.status} -> ${WANTED_STATES.BUSTED}`);
  }
  const fine = getFineForLevel(state.level || state.peakLevel || 1);
  const deducted = Math.min(state.walletCents, fine);
  state.walletCents = Math.max(0, state.walletCents - fine);
  state.lastFineCents = deducted;
  transitionWanted(state, WANTED_STATES.BUSTED);
  state.level = 0;
  state.searchRadius = 0;
  state.unseenTimer = 0;
  state.searchTimer = 0;
  state.outcomeTimer = WANTED_CONFIG.bustedFadeSec;
  state.blinkPhase = 0;
  state.bustProgress = 1;
  state.totalBusts += 1;
  return deducted;
}

export function completeBustedRespawn(state) {
  if (state.status !== WANTED_STATES.BUSTED) {
    throw new Error(`Illegal wanted transition: ${state.status} -> ${WANTED_STATES.CLEAN}`);
  }
  transitionWanted(state, WANTED_STATES.CLEAN);
  state.level = 0;
  state.peakLevel = 0;
  state.searchRadius = 0;
  state.unseenTimer = 0;
  state.searchTimer = 0;
  state.outcomeTimer = 0;
  state.blinkPhase = 0;
  state.bustProgress = 0;
}

export function forceWantedCleanAfterWasted(state) {
  state.status = WANTED_STATES.CLEAN;
  state.level = 0;
  state.peakLevel = 0;
  state.searchRadius = 0;
  state.unseenTimer = 0;
  state.searchTimer = 0;
  state.outcomeTimer = 0;
  state.blinkPhase = 0;
  state.bustProgress = 0;
}

export function tryClearWantedAtHideout(state) {
  if (!state || state.status !== WANTED_STATES.SEARCHING) return false;
  state.level = 0;
  state.searchRadius = 0;
  state.unseenTimer = 0;
  state.searchTimer = 0;
  state.blinkPhase = 0;
  state.outcomeTimer = WANTED_CONFIG.escapedBannerSec;
  state.totalEscapes += 1;
  transitionWanted(state, WANTED_STATES.ESCAPED);
  return true;
}

/**
 * Advance wanted timers using clamped dt.
 * @param {object} state
 * @param {number} dt
 * @param {{seenByPolice?:boolean, allPoliceBeyondEscapeDist?:boolean, bustTriggered?:boolean, bustProgress?:number, lastKnownX?:number, lastKnownZ?:number, playerX?:number, playerZ?:number, outsideSearchCircle?:boolean}} obs
 */
export function stepWanted(state, dt, obs) {
  const stepDt = clampDt(dt);
  if (stepDt === 0) return state.status;

  const seen = Boolean(obs && obs.seenByPolice);
  const beyondEscape = Boolean(obs && obs.allPoliceBeyondEscapeDist);
  const bustNow = Boolean(obs && obs.bustTriggered);
  const bustProg = obs && Number.isFinite(obs.bustProgress) ? Math.max(0, Math.min(1, obs.bustProgress)) : 0;

  if (state.status === WANTED_STATES.CLEAN) {
    state.bustProgress = 0;
    state.searchRadius = 0;
    return state.status;
  }

  if (state.status === WANTED_STATES.BUSTED) {
    if (state.outcomeTimer > 0) {
      state.outcomeTimer = Math.max(0, state.outcomeTimer - stepDt);
    }
    return state.status;
  }

  if (state.status === WANTED_STATES.ESCAPED) {
    state.outcomeTimer -= stepDt;
    if (state.outcomeTimer <= 0) {
      transitionWanted(state, WANTED_STATES.CLEAN);
      state.outcomeTimer = 0;
      state.peakLevel = 0;
      state.blinkPhase = 0;
      state.searchRadius = 0;
    }
    return state.status;
  }

  if (bustNow) {
    triggerBusted(state);
    return state.status;
  }

  state.bustProgress = bustProg;
  state.searchRadius = getSearchRadiusForLevel(state.level);

  if (seen && obs) {
    if (Number.isFinite(obs.lastKnownX) && Number.isFinite(obs.lastKnownZ)) {
      state.lastKnownX = obs.lastKnownX;
      state.lastKnownZ = obs.lastKnownZ;
    } else if (Number.isFinite(obs.playerX) && Number.isFinite(obs.playerZ)) {
      state.lastKnownX = obs.playerX;
      state.lastKnownZ = obs.playerZ;
    }
  }

  if (state.status === WANTED_STATES.WANTED) {
    state.blinkPhase = 0;
    if (!seen && beyondEscape) {
      state.unseenTimer += stepDt;
      if (state.unseenTimer >= WANTED_CONFIG.unseenToSearchingSec) {
        transitionWanted(state, WANTED_STATES.SEARCHING);
        state.unseenTimer = 0;
        state.searchTimer = 0;
        state.searchRadius = getSearchRadiusForLevel(state.level);
      }
    } else {
      state.unseenTimer = 0;
    }
    return state.status;
  }

  if (state.status === WANTED_STATES.SEARCHING) {
    // 1.6 Hz star blink during searching (<= 2 Hz limit)
    state.blinkPhase = (state.blinkPhase + stepDt * 1.6) % 1.0;
    if (seen) {
      transitionWanted(state, WANTED_STATES.WANTED);
      state.unseenTimer = 0;
      state.searchTimer = 0;
      state.blinkPhase = 0;
      return state.status;
    }
    const radius = getSearchRadiusForLevel(state.level);
    let outsideCircle = false;
    if (obs && typeof obs.outsideSearchCircle === 'boolean') {
      outsideCircle = obs.outsideSearchCircle;
    } else if (obs && Number.isFinite(obs.playerX) && Number.isFinite(obs.playerZ)) {
      outsideCircle = Math.hypot(obs.playerX - state.lastKnownX, obs.playerZ - state.lastKnownZ) > radius;
    }
    const clearSec = outsideCircle
      ? WANTED_CONFIG.searchOutsideCircleClearStarSec
      : WANTED_CONFIG.searchClearStarSec;
    state.searchTimer += stepDt;
    while (state.searchTimer >= clearSec && state.status === WANTED_STATES.SEARCHING) {
      state.searchTimer -= clearSec;
      if (state.level > 1) {
        state.level -= 1;
        state.searchRadius = getSearchRadiusForLevel(state.level);
        transitionWanted(state, WANTED_STATES.SEARCHING);
      } else {
        state.level = 0;
        state.searchRadius = 0;
        state.blinkPhase = 0;
        state.searchTimer = 0;
        state.outcomeTimer = WANTED_CONFIG.escapedBannerSec;
        state.totalEscapes += 1;
        transitionWanted(state, WANTED_STATES.ESCAPED);
      }
    }
    return state.status;
  }

  return state.status;
}
