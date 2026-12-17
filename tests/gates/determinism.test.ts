// Gate: the simulation is headless and deterministic. Owned by the Lead.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRng } from '../../src/sim/index';

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap(n => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });

const FORBIDDEN: [RegExp, string][] = [
  [/Math\.random\s*\(/, 'Math.random (use src/sim/rng.ts)'],
  [/Date\.now\s*\(/, 'Date.now'],
  [/new\s+Date\s*\(/, 'new Date'],
  [/performance\.now\s*\(/, 'performance.now'],
  [/\b(document|window|localStorage)\./, 'DOM or browser globals'],
  [/from\s+['"][^'"]*\/(ui|render)\//, 'imports from src/ui or src/render'],
];

describe('determinism gate', () => {
  for (const f of files('src/sim')) {
    it(`${f} uses no forbidden sources`, () => {
      const src = readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '');
      for (const [re, what] of FORBIDDEN) expect(re.test(src), `${f} uses ${what}`).toBe(false);
    });
  }

  it('the same seed gives the same sequence', () => {
    const a = createRng(42), b = createRng(42);
    const xs = Array.from({ length: 1000 }, () => a());
    expect(xs).toEqual(Array.from({ length: 1000 }, () => b()));
    expect(xs.every(x => x >= 0 && x < 1)).toBe(true);
  });
});
