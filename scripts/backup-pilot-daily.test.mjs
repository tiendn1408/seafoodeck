import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SCRIPT = resolve('scripts/backup-pilot-daily.sh');

function setup(fakeBody = 'mkdir -p "$1" && echo "select 1;" > "$1/db.sql"') {
  const cwd = mkdtempSync(join(tmpdir(), 'daily-backup-'));
  const fake = join(cwd, 'fake-backup.sh');
  writeFileSync(fake, `#!/bin/sh\necho "$1" >> "${cwd}/calls.txt"\n${fakeBody}\n`, { mode: 0o755 });
  return { cwd, fake };
}
function run(cwd, env = {}) {
  return spawnSync('sh', [SCRIPT], { cwd, encoding: 'utf8', env: { ...process.env, BACKUP_CMD: `sh ${join(cwd, 'fake-backup.sh')}`, BACKUP_MIN_FREE_MB: '1', ...env } });
}
const daily = (cwd) => readdirSync(join(cwd, '_backups')).filter((n) => /^daily-\d{8}-\d{4}$/.test(n)).sort();
const calls = (cwd) => (existsSync(join(cwd, 'calls.txt')) ? readFileSync(join(cwd, 'calls.txt'), 'utf8').trim().split('\n') : []);
const seed = (cwd, names) => names.forEach((n) => { mkdirSync(join(cwd, '_backups', n), { recursive: true }); writeFileSync(join(cwd, '_backups', n, 'db.sql'), 'x'); });
const clean = (cwd) => rmSync(cwd, { recursive: true, force: true });

test('a run makes one daily snapshot under _backups and releases the lock', () => {
  const { cwd } = setup();
  try {
    const r = run(cwd);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(daily(cwd).length, 1);
    assert.match(calls(cwd)[0], /^_backups\/daily-\d{8}-\d{4}$/);
    assert.equal(existsSync(join(cwd, '_backups', '.daily.lock')), false);
  } finally { clean(cwd); }
});

test('a second run in the same minute keeps the first snapshot and makes no backup', () => {
  // The second run fails if it gets to back up, so a removal of "its" (= the first) folder would show.
  const { cwd } = setup('mkdir -p "$1"; echo second > "$1/db.sql"; exit 1');
  try {
    // Seed this minute and the next, so the run hits an existing name even across a minute boundary.
    const pad = (n) => String(n).padStart(2, '0');
    const name = (d) => `daily-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
    const now = new Date();
    const names = [...new Set([name(now), name(new Date(now.getTime() + 60_000))])];
    seed(cwd, names);
    const r = run(cwd);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /already exists/);
    assert.equal(calls(cwd).length, 0);
    assert.deepEqual(daily(cwd), names.sort());
    for (const n of names) assert.equal(readFileSync(join(cwd, '_backups', n, 'db.sql'), 'utf8'), 'x');
    assert.equal(existsSync(join(cwd, '_backups', '.daily.lock')), false);
  } finally { clean(cwd); }
});

test('retention keeps the newest BACKUP_KEEP daily snapshots and touches nothing else', () => {
  const { cwd } = setup();
  try {
    seed(cwd, ['daily-20200101-0300', 'daily-20200102-0300', 'daily-20200103-0300', 'daily-20200104-0300', 'before-web-split', 'daily-notes']);
    const r = run(cwd, { BACKUP_KEEP: '3' });
    assert.equal(r.status, 0, r.stderr);
    const left = daily(cwd);
    assert.equal(left.length, 3);
    assert.ok(left.includes('daily-20200104-0300') && left.includes('daily-20200103-0300'));
    assert.ok(!left.includes('daily-20200101-0300') && !left.includes('daily-20200102-0300'));
    assert.ok(existsSync(join(cwd, '_backups', 'before-web-split')));
    assert.ok(existsSync(join(cwd, '_backups', 'daily-notes')));
  } finally { clean(cwd); }
});

test('a failed backup removes its partial folder and keeps every older snapshot', () => {
  const { cwd } = setup('mkdir -p "$1"; echo partial > "$1/db.sql"; exit 1');
  try {
    seed(cwd, ['daily-20200101-0300', 'daily-20200102-0300']);
    const r = run(cwd, { BACKUP_KEEP: '1' });
    assert.notEqual(r.status, 0);
    assert.deepEqual(daily(cwd), ['daily-20200101-0300', 'daily-20200102-0300']);
    assert.equal(existsSync(join(cwd, '_backups', '.daily.lock')), false);
  } finally { clean(cwd); }
});

test('an empty db.sql counts as a failure (exit 5) and nothing old is removed', () => {
  const { cwd } = setup('mkdir -p "$1"; : > "$1/db.sql"');
  try {
    seed(cwd, ['daily-20200101-0300', 'daily-20200102-0300']);
    const r = run(cwd, { BACKUP_KEEP: '1' });
    assert.equal(r.status, 5);
    assert.deepEqual(daily(cwd), ['daily-20200101-0300', 'daily-20200102-0300']);
  } finally { clean(cwd); }
});

test('too little free disk stops before any backup or removal (exit 4)', () => {
  const { cwd } = setup();
  try {
    seed(cwd, ['daily-20200101-0300']);
    const r = run(cwd, { BACKUP_MIN_FREE_MB: '999999999' });
    assert.equal(r.status, 4);
    assert.match(r.stdout, /Not enough free disk/);
    assert.equal(calls(cwd).length, 0);
    assert.deepEqual(daily(cwd), ['daily-20200101-0300']);
  } finally { clean(cwd); }
});

test('a live lock skips the run (exit 3); a stale lock is replaced', () => {
  const { cwd } = setup();
  try {
    mkdirSync(join(cwd, '_backups', '.daily.lock'), { recursive: true });
    writeFileSync(join(cwd, '_backups', '.daily.lock', 'pid'), String(process.pid));
    assert.equal(run(cwd).status, 3);
    assert.equal(calls(cwd).length, 0);
    writeFileSync(join(cwd, '_backups', '.daily.lock', 'pid'), '999999');
    const r = run(cwd);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /stale lock/);
    assert.equal(daily(cwd).length, 1);
  } finally { clean(cwd); }
});

test('the offsite hook gets the snapshot path; its failure is exit 6 and keeps the snapshot', () => {
  const { cwd } = setup();
  try {
    const hook = join(cwd, 'offsite.sh');
    writeFileSync(hook, `#!/bin/sh\necho "$1" > "${cwd}/offsite.txt"\n`, { mode: 0o755 });
    assert.equal(run(cwd, { BACKUP_OFFSITE_CMD: `sh ${hook}` }).status, 0);
    assert.match(readFileSync(join(cwd, 'offsite.txt'), 'utf8'), /^_backups\/daily-\d{8}-\d{4}\n$/);
  } finally { clean(cwd); }
  const b = setup();
  try {
    const r = run(b.cwd, { BACKUP_OFFSITE_CMD: 'false' });
    assert.equal(r.status, 6);
    assert.equal(daily(b.cwd).length, 1);
  } finally { clean(b.cwd); }
});

test('bad BACKUP_KEEP or BACKUP_MIN_FREE_MB is refused before anything runs (exit 2)', () => {
  const { cwd } = setup();
  try {
    for (const env of [{ BACKUP_KEEP: '0' }, { BACKUP_KEEP: 'abc' }, { BACKUP_KEEP: '-1' }, { BACKUP_MIN_FREE_MB: 'x' }])
      assert.equal(run(cwd, env).status, 2, JSON.stringify(env));
    assert.equal(calls(cwd).length, 0);
  } finally { clean(cwd); }
});
