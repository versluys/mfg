// Lists files changed by the PR itself. Owned by the Lead.
// Locally it diffs BASE_SHA...HEAD_SHA (three-dot, from the merge base, so a stale base does not
// blame the PR for newer main commits). In the merge-gate workflow, which checks out no history,
// CHANGED_FILES is set from the REST API instead.
import { execSync } from 'node:child_process';
export function changedFiles(base = process.env.BASE_SHA || 'origin/main', head = process.env.HEAD_SHA || 'HEAD') {
  if (process.env.CHANGED_FILES) return process.env.CHANGED_FILES.split('\n').filter(Boolean);
  return execSync(`git diff --name-only ${base}...${head}`).toString().split('\n').filter(Boolean);
}
const starts = (f, p) => p === '*' || (p.endsWith('/') ? f.startsWith(p) : f === p);
export const matchAny = (f, list = []) => list.some(p => starts(f, p));
