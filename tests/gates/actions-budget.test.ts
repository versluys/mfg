// Gate: GitHub Actions stays inside the minutes budget in CLAUDE.md. Owned by the Lead.
// Eric's repos share one account's concurrent-job limit, so this repo keeps its workflows light.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const DIR = '.github/workflows';
const workflows = readdirSync(DIR).filter(f => /\.ya?ml$/.test(f));
// Comments are stripped so a rule can be explained in a workflow without tripping its own check.
const read = (f: string) => readFileSync(`${DIR}/${f}`, 'utf8').replace(/^\s*#.*$/gm, '');

describe('actions budget gate', () => {
  it('has only the three budgeted workflows', () => {
    expect(workflows.sort()).toEqual(['ci.yml', 'deploy.yml', 'merge-gate.yml']);
  });

  for (const f of workflows) {
    const y = read(f);
    it(`${f}: every job has a timeout`, () => {
      const jobs = (y.match(/^\s+runs-on:/gm) ?? []).length;
      const timeouts = (y.match(/^\s{4}timeout-minutes:\s*\d+/gm) ?? []).length;
      expect(timeouts, 'each job needs timeout-minutes').toBe(jobs);
      for (const m of y.matchAll(/^\s{4}timeout-minutes:\s*(\d+)/gm)) expect(Number(m[1])).toBeLessThanOrEqual(10);
    });
    it(`${f}: no browsers, matrices, schedules or large runners`, () => {
      expect(y).not.toMatch(/playwright|puppeteer|chromium/i);
      expect(y).not.toMatch(/^\s+matrix:/m);
      expect(y).not.toMatch(/^\s+schedule:/m);
      for (const m of y.matchAll(/runs-on:\s*(.+)$/gm)) expect(m[1]!.trim()).toBe('ubuntu-latest');
    });
  }

  it('ci.yml is path-filtered, skips drafts and has one job', () => {
    const y = read('ci.yml');
    expect(y).toMatch(/^\s+paths:/m);
    expect(y).not.toMatch(/'docs\/\*\*'|'reports\/\*\*'|'\.claude\/\*\*'/);
    expect(y).toMatch(/pull_request\.draft/);
    expect((y.match(/^\s+runs-on:/gm) ?? []).length).toBe(1);
  });

  it('merge-gate.yml installs nothing and skips unrelated label events', () => {
    const y = read('merge-gate.yml');
    expect(y).not.toMatch(/npm (ci|install)|setup-node/);
    expect(y).toMatch(/sparse-checkout/);
    expect(y).toMatch(/github\.event\.label\.name == 'eric-approved'/);
  });

  it('deploy.yml is path-filtered and coalesces', () => {
    const y = read('deploy.yml');
    expect(y).toMatch(/^\s+paths:/m);
    expect(y).toMatch(/group: deploy-production/);
    expect(y).not.toMatch(/npm test/);
  });
});
