// Classify a PR as needs-eric or ci-only from the paths it touches. Owned by the Lead.
// Prints the class on stdout and the reasons on stderr.
import { readFileSync } from 'node:fs';
import { changedFiles, matchAny } from './changed.mjs';

export function classify(files, cfg) {
  const needs = files.filter(f => matchAny(f, cfg.needsEric) || !matchAny(f, cfg.ciOnly));
  return { cls: needs.length ? 'needs-eric' : 'ci-only', needs };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const cfg = JSON.parse(readFileSync('.github/merge-gate.json', 'utf8'));
  const files = process.argv.length > 2 ? process.argv.slice(2) : changedFiles();
  const { cls, needs } = classify(files, cfg);
  console.error(needs.length ? `Needs Eric because of:\n  ${needs.join('\n  ')}` : `All ${files.length} changed files are ci-only.`);
  console.log(cls);
}
