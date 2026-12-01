/**
 * Deterministic seeded PRNG (Mulberry32).
 * Same seed yields the exact same sequence; zero Math.random or clock usage.
 */

export const SAVE_SEED = 0x51A7BEEF;

export function createSeededRng(seed = SAVE_SEED) {
  let state = seed >>> 0;

  function next() {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function range(min, max) {
    return min + (max - min) * next();
  }

  function int(minInclusive, maxInclusive) {
    return minInclusive + Math.floor(next() * (maxInclusive - minInclusive + 1));
  }

  return { next, range, int };
}
