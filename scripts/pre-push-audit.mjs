#!/usr/bin/env node
// The audit CI runs (`npm audit --omit=dev --audit-level=high`), for .githooks/pre-push.
// Exits 1 on a high or critical finding in a package the app ships, and names it.
// When the registry cannot be reached the outcome is unknown, not a failure: the push
// goes on with a warning and the `audit` job in CI still decides.
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const BLOCKING = new Set(['high', 'critical']);

// Reads `npm audit --json` output. Returns { status: 'clean' | 'blocked' | 'unknown', lines }.
export function readAudit(stdout) {
  let report;
  try {
    report = JSON.parse(stdout);
  } catch {
    return { status: 'unknown', lines: ['npm audit gave no readable answer'] };
  }
  if (report.error || !report.vulnerabilities) {
    return { status: 'unknown', lines: [report.error?.summary || report.message || 'npm audit could not reach the registry'] };
  }
  const lines = Object.values(report.vulnerabilities)
    .filter((entry) => BLOCKING.has(entry.severity))
    .map((entry) => {
      const titles = entry.via.filter((via) => typeof via === 'object').map((via) => via.title);
      const through = entry.via.filter((via) => typeof via === 'string');
      const why = titles[0] || (through.length ? `through ${through.join(', ')}` : '');
      const fix = entry.fixAvailable === true
        ? 'npm audit fix'
        : entry.fixAvailable
          ? `update ${entry.fixAvailable.name} to ${entry.fixAvailable.version}${entry.fixAvailable.isSemVerMajor ? ' (major)' : ''}`
          : 'no direct fix: an `overrides` entry or another package';
      return `  ${entry.name} (${entry.severity})${why ? `: ${why}` : ''}. Fix: ${fix}`;
    })
    .sort();
  return { status: lines.length ? 'blocked' : 'clean', lines };
}

function main() {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const run = spawnSync(npm, ['audit', '--omit=dev', '--json'], { encoding: 'utf8', timeout: 30_000, maxBuffer: 32 * 1024 * 1024 });
  const { status, lines } = readAudit(run.stdout || '');
  if (status === 'blocked') {
    console.error(`High or critical findings in shipped packages:\n${lines.join('\n')}`);
    process.exit(1);
  }
  if (status === 'unknown') console.warn(`pre-push: audit skipped (${lines[0]}); CI still runs it.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
