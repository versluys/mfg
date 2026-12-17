// Gate: ownership and merge-gate config say what CLAUDE.md says. Owned by the Lead.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs module without types
import { classify } from '../../scripts/ci/gate.mjs';
// @ts-expect-error plain .mjs module without types
import { matchAny } from '../../scripts/ci/changed.mjs';

const gate = JSON.parse(readFileSync('.github/merge-gate.json', 'utf8'));
const own = JSON.parse(readFileSync('.github/ownership.json', 'utf8')).roles;
const cls = (...files: string[]) => classify(files, gate).cls;

describe('merge gate', () => {
  it('game rules, numbers, contract, screens and truth tests need Eric', () => {
    for (const f of ['src/sim/award.ts', 'src/data/shops.ts', 'src/shared/game.ts', 'src/ui/board.ts', 'tests/truth/no-free-complexity.test.ts'])
      expect(cls(f), f).toBe('needs-eric');
  });
  it('docs, CI and QA scripts do not', () => {
    expect(cls('docs/design/x.md', '.github/workflows/ci.yml', 'scripts/qa/run.ts', 'reports/runs/a.md')).toBe('ci-only');
  });
  it('an unlisted path needs Eric', () => {
    expect(cls('somewhere/new.ts')).toBe('needs-eric');
  });
});

describe('ownership', () => {
  it('every role but the Lead is confined, and no role may write gates, workflows or the contract', () => {
    for (const [role, r] of Object.entries<{ allow: string[] }>(own)) {
      if (role === 'lead') continue;
      for (const f of ['tests/gates/x.test.ts', '.github/workflows/ci.yml', 'src/shared/game.ts', 'CLAUDE.md'])
        expect(matchAny(f, r.allow), `${role} may write ${f}`).toBe(false);
    }
  });
  it('only QA writes truth tests, only Sim writes the sim, only the Designer writes data', () => {
    const who = (f: string) => Object.keys(own).filter(k => k !== 'lead' && matchAny(f, own[k].allow));
    expect(who('tests/truth/a.test.ts')).toEqual(['qa']);
    expect(who('src/sim/a.ts')).toEqual(['sim']);
    expect(who('src/data/a.ts')).toEqual(['designer']);
  });
});
