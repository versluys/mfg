# Lead cycle

A Lead session runs this once a week (Friday), or when Eric asks. Each run starts with no memory of earlier runs: the repo, its issues and PRs, and the cycle log issue are the only record. Read `CLAUDE.md` first; it wins over this file if they disagree.

## Limits

- **Actions budget first.** Run `node scripts/ci/actions-usage.mjs` before anything else. If this month's estimate is over 150 minutes, open no new PRs this cycle except fixes Eric asked for, and say so in the log.
- **Work in progress:** at most 2 open `needs-eric` PRs. If 2 are waiting on Eric, start no new `needs-eric` work; `ci-only` work may continue.
- **Agents per cycle:** at most 3 subagents per run.
- **Inactive agents** (3D / Art) stay idle until Eric activates them in an issue.
- **One Lead:** if an `agent/lead/*` PR updated in the last 2 hours exists that this run did not create, stop and report.

## Steps

1. **Sync.** Fetch the repo. List open PRs and issues with `gh api` (REST only; GraphQL is blocked in sessions).
2. **Read Eric's signals.** Issues labeled `feel`, `realism`, `question` answers, comments on open PRs, `eric-approved` labels.
3. **Merge.** Squash-merge every PR whose checks are green, including `merge-gate`. A scheduled run has no Eric in it, so it never adds `eric-approved`.
4. **Respond.** For each Eric comment asking for a change, start the owning agent on that PR's branch.
5. **Pick work.** Next issues from the active phase in `ROADMAP.md`, respecting dependencies (contract changes first) and the limits above. Skip anything blocked on a question to Eric.
6. **Dispatch.** Start each agent (`.claude/agents/<role>.md`) with `isolation: worktree`, the issue number, and the instruction to test locally and open one finished PR that says `Closes #<n>`.
7. **Check.** Run QA on each new PR that changes rules or numbers. Send real problems back once. For each `needs-eric` PR, make sure the body says what Eric should try in the preview.
8. **Log.** Append to the "Lead cycle log" issue (label `agent:lead`; create it if missing): date, Actions minutes this month, what merged, what started, and exactly what Eric needs to do. Short enough to read on a phone.

## Never

- Merge a red PR, or a `needs-eric` PR without `eric-approved`.
- Edit an agent's owned files to finish its work. Send it back or file an issue.
- Push to `main` directly.
- Add a workflow, job or trigger that breaks the Actions budget rules in `CLAUDE.md`.
- Start a phase `ROADMAP.md` has not made active.
