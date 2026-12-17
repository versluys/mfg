// Fail if an agent/<role>/... branch writes outside that role's paths. Owned by the Lead.
// Usage: BRANCH=agent/sim/12-award-rule BASE_SHA=<sha> HEAD_SHA=<sha> node scripts/ci/ownership.mjs
import { readFileSync } from 'node:fs';
import { changedFiles, matchAny } from './changed.mjs';

const branch = process.env.BRANCH || '';
const m = branch.match(/^agent\/([a-z-]+)\//);
if (!m) { console.log(`Branch "${branch}" is not an agent branch; ownership check skipped.`); process.exit(0); }

const { roles } = JSON.parse(readFileSync('.github/ownership.json', 'utf8'));
const role = roles[m[1]];
if (!role) { console.error(`Unknown role "${m[1]}" in branch name. Known: ${Object.keys(roles).join(', ')}`); process.exit(1); }

const bad = changedFiles().filter(f => !matchAny(f, role.allow) || matchAny(f, role.deny));
if (bad.length) {
  console.error(`The ${m[1]} agent may not write these files:\n  ${bad.join('\n  ')}\nOpen an issue for the owning agent instead.`);
  process.exit(1);
}
console.log(`Ownership OK for role ${m[1]}.`);
