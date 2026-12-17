// Estimate this month's billable GitHub Actions minutes for this repo. Owned by the Lead.
// Run it in a Claude Code session or locally, never in a workflow (that would spend minutes to count minutes).
// GitHub bills each job rounded up to a whole minute, so this sums ceil(job minutes) over every job
// of every run created since the first of the month (UTC). It is an estimate: GitHub's billing page is
// the authority. Public repositories use no minutes, but the runner time still counts toward the account's
// concurrent-job limit, which every repo shares.
// Usage: node scripts/ci/actions-usage.mjs [owner/repo] [warn-minutes]
import { execFileSync } from 'node:child_process';

const repo = process.argv[2] || 'versluys/mfg';
const warnAt = Number(process.argv[3] || 150);
const now = new Date();
const since = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
const api = path => JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8', maxBuffer: 64 << 20 }));

let total = 0; const byWorkflow = {}; let runs = 0;
for (let page = 1; ; page++) {
  const { workflow_runs } = api(`repos/${repo}/actions/runs?created=%3E%3D${since}&per_page=100&page=${page}`);
  if (!workflow_runs.length) break;
  for (const run of workflow_runs) {
    runs++;
    const { jobs } = api(`repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`);
    for (const j of jobs) {
      if (!j.started_at || !j.completed_at || j.conclusion === 'skipped') continue;
      const min = Math.max(1, Math.ceil((Date.parse(j.completed_at) - Date.parse(j.started_at)) / 60000));
      total += min;
      byWorkflow[run.name] = (byWorkflow[run.name] || 0) + min;
    }
  }
  if (workflow_runs.length < 100) break;
}

console.log(`Actions minutes for ${repo} since ${since}: about ${total} (${runs} runs)`);
for (const [w, m] of Object.entries(byWorkflow).sort((a, b) => b[1] - a[1])) console.log(`  ${w}: ${m}`);
if (total > warnAt) {
  console.log(`OVER ${warnAt}: pause non-urgent PRs and tell Eric (CLAUDE.md, Actions budget).`);
  process.exitCode = 2;
}
