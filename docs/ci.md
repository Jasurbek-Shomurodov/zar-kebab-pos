# CI checks and the coverage floor

`.github/workflows/checks.yml` runs on every push and pull request, in two
jobs: `audit` (`npm audit --omit=dev --audit-level=high`) and `verify` (`npm ci`,
`npm run test:coverage`, `npm run docs:check` and `npm run build`). Actions are
pinned by commit SHA.

`npm run test:coverage` runs the whole `node --test` suite under Node's built-in
coverage (the PGlite migration tests need no system package) and writes
`coverage/lcov.info`. `scripts/check-coverage-floor.mjs` then compares it with
`scripts/coverage-floor.json`: the job fails when line, branch or function
coverage drops below the recorded floor, or when a file under `src`, `api`,
`bots`, `mcp`, `migrations` or `scripts` that no test runs is missing from the
`untested` list. The floor only rises: when the script reports that coverage is
above the floor or that a listed file is now tested, raise the numbers or shorten
the list in the same change as the new tests.

A high or critical audit finding in a shipped dependency fails the `audit` job.
Fix it by updating the dependency (or an `overrides` entry in `package.json` when
the fix is in a nested package, as for `unzipper` under `exceljs`), not by
relaxing the audit. An advisory appears on the day it is published, so the job
can turn red on a push that changed no dependency.

## Red CI is fixed first

Before pushing, look at the last run on `main`
(`gh run list --branch main --limit 1`). If it is red, read
`gh run view <id> --log-failed`, fix it and push the fix before any other work,
even when the failure predates your change. From 2 to 8 December 2026 twenty-three
pushes in a row landed on a red audit, and no test or build ran in CI for any of
them.

## Before the push

`.githooks/pre-push` (turned on by `npm install`, through the `prepare` script)
runs what CI runs, so a failure is seen before `main` gets it: the audit
(`scripts/pre-push-audit.mjs`; an unreachable registry only warns), then
`npm run test:coverage`, which also holds the `untested` list and the agent-doc
size limits. It takes about a minute. A push that only changes `deliverables/`
or `.claude/` skips the tests. Fix what it reports; never skip it with
`--no-verify`. `tests/prePushChecks.test.js` covers the hook.
