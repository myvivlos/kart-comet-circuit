/**
 * Deterministic seeded PRNG (splitmix32) so AI choices, item rolls,
 * and dev-hook screenshots replay identically across runs.
 */

export function createSeededRng(seed) {
  let state = (seed >>> 0) || 1;

  function next() {
    state = (state + 0x9e3779b9) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    z = (z ^ (z >>> 16)) >>> 0;
    return z / 4294967296;
  }

  function range(min, max) {
    return min + next() * (max - min);
  }

  return { next, range };
}
