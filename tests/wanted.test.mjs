import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WANTED_STATES,
  WANTED_CONFIG,
  ALLOWED_TRANSITIONS,
  createWantedState,
  registerWitnessedCrime,
  triggerBusted,
  completeBustedRespawn,
  stepWanted,
  transitionWanted,
  isLegalTransition,
} from '../src/wanted.js';

test('wanted state machine enforces only legal transitions and rejects illegal ones', () => {
  const s = createWantedState();
  assert.equal(s.status, WANTED_STATES.CLEAN);
  assert.equal(s.walletCents, 50000);

  const illegalPairs = [
    [WANTED_STATES.CLEAN, WANTED_STATES.BUSTED],
    [WANTED_STATES.CLEAN, WANTED_STATES.ESCAPED],
    [WANTED_STATES.CLEAN, WANTED_STATES.SEARCHING],
    [WANTED_STATES.BUSTED, WANTED_STATES.WANTED],
    [WANTED_STATES.BUSTED, WANTED_STATES.ESCAPED],
    [WANTED_STATES.ESCAPED, WANTED_STATES.BUSTED],
    [WANTED_STATES.WANTED, WANTED_STATES.ESCAPED],
  ];
  for (const [from, to] of illegalPairs) {
    assert.equal(isLegalTransition(from, to), false, `Expected ${from} -> ${to} to be illegal`);
    const tmp = createWantedState();
    tmp.status = from;
    assert.throws(() => transitionWanted(tmp, to), /Illegal wanted transition/);
  }

  // Every state has a valid path back to CLEAN or terminal BUSTED/ESCAPED -> CLEAN
  for (const st of Object.values(WANTED_STATES)) {
    assert.ok(ALLOWED_TRANSITIONS[st] && ALLOWED_TRANSITIONS[st].length >= 1, `Dead-end state ${st}`);
  }
});

test('wanted cooldowns transition WANTED -> SEARCHING -> ESCAPED -> CLEAN and resight returns to WANTED', () => {
  const s = createWantedState();
  registerWitnessedCrime(s, 2, 0, 0); // level 2
  assert.equal(s.status, WANTED_STATES.WANTED);
  assert.equal(s.level, 2);

  // Unseen while close (<= 40m) must NOT start SEARCHING
  for (let i = 0; i < 200; i++) {
    stepWanted(s, 0.05, { seenByPolice: false, allPoliceBeyondEscapeDist: false });
  }
  assert.equal(s.status, WANTED_STATES.WANTED);

  // Unseen AND > 40m for 6s -> SEARCHING
  for (let i = 0; i < 121; i++) {
    stepWanted(s, 0.05, { seenByPolice: false, allPoliceBeyondEscapeDist: true });
  }
  assert.equal(s.status, WANTED_STATES.SEARCHING);
  assert.equal(s.level, 2);

  // Resight during SEARCHING immediately returns to WANTED
  stepWanted(s, 0.05, { seenByPolice: true, allPoliceBeyondEscapeDist: false });
  assert.equal(s.status, WANTED_STATES.WANTED);
  assert.equal(s.level, 2);

  // Escape completely: 6s unseen >40m -> SEARCHING, 6s -> 1 star (inside circle), 3s -> ESCAPED (outside circle), ~2.6s -> CLEAN
  for (let i = 0; i < 121; i++) {
    stepWanted(s, 0.05, { seenByPolice: false, allPoliceBeyondEscapeDist: true });
  }
  assert.equal(s.status, WANTED_STATES.SEARCHING);

  for (let i = 0; i < 121; i++) {
    stepWanted(s, 0.05, { seenByPolice: false, allPoliceBeyondEscapeDist: true, outsideSearchCircle: false });
  }
  assert.equal(s.status, WANTED_STATES.SEARCHING);
  assert.equal(s.level, 1);

  for (let i = 0; i < 61; i++) {
    stepWanted(s, 0.05, { seenByPolice: false, allPoliceBeyondEscapeDist: true, outsideSearchCircle: true });
  }
  assert.equal(s.status, WANTED_STATES.ESCAPED);
  assert.equal(s.level, 0);

  for (let i = 0; i < 60; i++) {
    stepWanted(s, 0.05, { seenByPolice: false, allPoliceBeyondEscapeDist: true });
  }
  assert.equal(s.status, WANTED_STATES.CLEAN);
});

test('wanted clamps negative/huge dt, caps stars at 3, and keeps integer-cent wallet >= 0', () => {
  const s = createWantedState(12000); // €120.00
  registerWitnessedCrime(s, 1); // 1 star
  registerWitnessedCrime(s, 1); // 2 stars
  registerWitnessedCrime(s, 1); // 3 stars
  registerWitnessedCrime(s, 2); // capped at 3
  assert.equal(s.level, 3);

  // Negative & NaN dt must be ignored safely
  stepWanted(s, -10, { seenByPolice: false, allPoliceBeyondEscapeDist: true });
  stepWanted(s, Number.NaN, { seenByPolice: false, allPoliceBeyondEscapeDist: true });
  assert.equal(s.unseenTimer, 0);

  // Huge dt (999s) clamped to 0.05s so it does not instant-escape
  stepWanted(s, 999, { seenByPolice: false, allPoliceBeyondEscapeDist: true });
  assert.ok(Math.abs(s.unseenTimer - 0.05) < 1e-9);
  assert.equal(s.status, WANTED_STATES.WANTED);

  // Bust deducts L3 fine (20000 cents) -> wallet clamped cleanly at 0 (never negative)
  const deducted = triggerBusted(s);
  assert.equal(s.status, WANTED_STATES.BUSTED);
  assert.equal(s.walletCents, 0);
  assert.equal(deducted, 12000);
  assert.equal(WANTED_CONFIG.finesCents[1], 5000);
  assert.equal(WANTED_CONFIG.finesCents[2], 10000);
  assert.equal(WANTED_CONFIG.finesCents[3], 20000);

  // Respawn returns BUSTED -> CLEAN
  completeBustedRespawn(s);
  assert.equal(s.status, WANTED_STATES.CLEAN);
  assert.equal(s.level, 0);
});
