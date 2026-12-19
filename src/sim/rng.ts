// Seeded random numbers for the whole simulation (mulberry32). Owned by the Sim agent.
// Every random draw in src/sim/ goes through a generator made here, so a seed and a move log
// replay a game exactly. tests/gates/determinism.test.ts forbids every other source of randomness.
export type Rng = () => number;

/**
 * One step of the generator as a pure function of a 32-bit state. The sim keeps the state in
 * ShopState.rngState, so a saved game resumes the same sequence.
 */
export function nextRandom(state: number): { value: number; state: number } {
  const a = (state + 0x6d2b79f5) >>> 0;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return { value: ((t ^ (t >>> 14)) >>> 0) / 4294967296, state: a };
}

/** The next draw from a game's own generator, 0 up to 1. Advances the state kept in the game. */
export function draw(s: { rngState: number }): number {
  const r = nextRandom(s.rngState);
  s.rngState = r.state;
  return r.value;
}

export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    const r = nextRandom(a);
    a = r.state;
    return r.value;
  };
}
