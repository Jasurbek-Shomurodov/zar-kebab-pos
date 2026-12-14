import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readAudit } from '../scripts/pre-push-audit.mjs';

const hook = readFileSync(new URL('../.githooks/pre-push', import.meta.url), 'utf8');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('a high or critical finding in a shipped package blocks the push and names its fix', () => {
  const report = {
    vulnerabilities: {
      'react-router': { name: 'react-router', severity: 'high', via: [{ title: 'Open redirect' }], fixAvailable: { name: 'react-router-dom', version: '7.18.7', isSemVerMajor: true } },
      'react-router-dom': { name: 'react-router-dom', severity: 'high', via: ['react-router'], fixAvailable: true },
      unzipper: { name: 'unzipper', severity: 'critical', via: [{ title: 'Zip Slip' }], fixAvailable: false },
      uuid: { name: 'uuid', severity: 'moderate', via: [{ title: 'Bounds check' }], fixAvailable: false },
    },
  };
  const { status, lines } = readAudit(JSON.stringify(report));
  assert.equal(status, 'blocked');
  assert.deepEqual(lines, [
    '  react-router (high): Open redirect. Fix: update react-router-dom to 7.18.7 (major)',
    '  react-router-dom (high): through react-router. Fix: npm audit fix',
    '  unzipper (critical): Zip Slip. Fix: no direct fix: an `overrides` entry or another package',
  ]);
});

test('moderate findings pass, and an unreachable registry is unknown rather than a failure', () => {
  assert.equal(readAudit(JSON.stringify({ vulnerabilities: { uuid: { name: 'uuid', severity: 'moderate', via: [], fixAvailable: false } } })).status, 'clean');
  assert.equal(readAudit(JSON.stringify({ vulnerabilities: {} })).status, 'clean');
  assert.deepEqual(readAudit(JSON.stringify({ error: { code: 'ENOTFOUND', summary: 'request to registry failed' } })), { status: 'unknown', lines: ['request to registry failed'] });
  assert.equal(readAudit('').status, 'unknown');
});

test('npm install turns the hooks on, and the hook runs the same audit and test command as CI', () => {
  assert.match(pkg.scripts.prepare, /git config core\.hooksPath \.githooks/);
  const workflow = readFileSync(new URL('../.github/workflows/checks.yml', import.meta.url), 'utf8');
  assert.match(workflow, /npm audit --omit=dev --audit-level=high/);
  assert.match(readFileSync(new URL('../scripts/pre-push-audit.mjs', import.meta.url), 'utf8'), /\['audit', '--omit=dev', '--json'\]/);
  assert.match(workflow, /npm run test:coverage/);
  assert.match(hook, /TZ=Asia\/Tashkent npm run --silent test:coverage/);
});

// Inside a real pre-push hook git exports GIT_DIR (and friends) pointing at this repository;
// inherited by the throwaway repository's git commands they would write into the real
// .git/config (core.bare, user.name). Drop every GIT_* variable so only the temp repo is touched.
export function isolatedGitEnv(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith('GIT_')));
}

// Runs the real hook in a throwaway repository whose audit and npm are stand-ins that
// record what was called, so the test never starts the suite it belongs to.
function runHook({ files, audit = 0, tests = 0 }) {
  const dir = mkdtempSync(join(tmpdir(), 'pre-push-'));
  const gitEnv = isolatedGitEnv();
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: gitEnv }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  git('config', 'commit.gpgsign', 'false');
  mkdirSync(join(dir, '.githooks'));
  mkdirSync(join(dir, 'scripts'));
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, '.githooks/pre-push'), hook);
  writeFileSync(join(dir, 'scripts/pre-push-audit.mjs'), `import { appendFileSync } from 'node:fs'; appendFileSync('calls.log', 'audit\\n'); process.exit(${audit});\n`);
  writeFileSync(join(dir, 'bin/npm'), `#!/bin/sh\necho "npm $*" >> calls.log\necho "✖ a failing test"\nexit ${tests}\n`);
  chmodSync(join(dir, '.githooks/pre-push'), 0o755);
  chmodSync(join(dir, 'bin/npm'), 0o755);
  writeFileSync(join(dir, 'README.md'), 'base\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  const base = git('rev-parse', 'HEAD');
  for (const file of files) {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), 'change\n');
  }
  git('add', '-A');
  git('commit', '-q', '-m', 'change');
  const head = git('rev-parse', 'HEAD');
  const run = spawnSync('sh', ['.githooks/pre-push', 'origin', 'url'], {
    cwd: dir,
    input: `refs/heads/main ${head} refs/heads/main ${base}\n`,
    encoding: 'utf8',
    env: { ...gitEnv, PATH: `${join(dir, 'bin')}:${process.env.PATH}` },
  });
  let calls = '';
  try { calls = readFileSync(join(dir, 'calls.log'), 'utf8'); } catch { /* nothing ran */ }
  return { status: run.status, calls, stderr: run.stderr, stdout: run.stdout };
}

test('a push that changes code runs the audit and then every test with the coverage floor', () => {
  const run = runHook({ files: ['src/pages/New.jsx'] });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.calls, 'audit\nnpm run --silent test:coverage\n');
});

test('a push of data files only runs the audit and skips the tests', () => {
  const run = runHook({ files: ['deliverables/yandex-menu-regular.yml', '.claude/notes.md'] });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.calls, 'audit\n');
  assert.match(run.stdout, /only data files changed/);
});

test('a failing audit or a failing test refuses the push', () => {
  const audited = runHook({ files: ['src/a.js'], audit: 1 });
  assert.equal(audited.status, 1);
  assert.equal(audited.calls, 'audit\n');
  const tested = runHook({ files: ['src/a.js'], tests: 1 });
  assert.equal(tested.status, 1);
  assert.match(tested.stderr, /✖ a failing test/);
  assert.match(tested.stderr, /push aborted/);
});

test('the throwaway hook repository ignores the GIT_* variables a real pre-push exports', () => {
  const env = isolatedGitEnv({ GIT_DIR: '/repo/.git', GIT_WORK_TREE: '/repo', GIT_INDEX_FILE: '/repo/.git/index', PATH: '/bin', HOME: '/home' });
  assert.deepEqual(env, { PATH: '/bin', HOME: '/home' });
  // Run under a hook-style GIT_DIR pointing at a decoy repository (never this checkout's own
  // .git): the decoy's config must come out unchanged.
  const decoy = mkdtempSync(join(tmpdir(), 'pre-push-decoy-'));
  execFileSync('git', ['init', '-q', decoy], { env: isolatedGitEnv() });
  const decoyConfig = join(decoy, '.git', 'config');
  const before = readFileSync(decoyConfig, 'utf8');
  const saved = process.env.GIT_DIR;
  process.env.GIT_DIR = join(decoy, '.git');
  try { runHook({ files: ['README.md'] }); } finally { if (saved === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = saved; }
  assert.equal(readFileSync(decoyConfig, 'utf8'), before);
});
