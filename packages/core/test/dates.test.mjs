// parseDate / isoDate: a date with no zone is read in MARKSTAGE_TIME_ZONE (else UTC), the same on every machine.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { dateZone, isoDate, parseDate } from '../src/dates.mjs';

test('a date with a zone is exact', () => {
  assert.equal(isoDate('2026-10-19T21:50:29Z'), '2026-10-19T21:50:29.000Z');
  assert.equal(isoDate('2026-10-19T21:50:29+05:30'), '2026-10-19T16:20:29.000Z');
  assert.equal(isoDate('2026-10-19T21:50:29-0400'), '2026-10-20T01:50:29.000Z');
  assert.equal(isoDate('Mon, 19 Oct 2026 21:50:29 GMT'), '2026-10-19T21:50:29.000Z');
  assert.equal(isoDate(new Date('2026-10-19T21:50:29Z')), '2026-10-19T21:50:29.000Z');
  assert.equal(isoDate(Date.UTC(2026, 9, 19, 21, 50, 29)), '2026-10-19T21:50:29.000Z');
});

test('a date with no zone is UTC when no zone is set', () => {
  assert.equal(isoDate('2026-10-19T21:50:29', { timeZone: 'UTC' }), '2026-10-19T21:50:29.000Z');
  assert.equal(isoDate('2026-10-19 21:50', { timeZone: 'UTC' }), '2026-10-19T21:50:00.000Z');
  assert.equal(isoDate('2026-10-19', { timeZone: 'UTC' }), '2026-10-19T00:00:00.000Z');
  assert.equal(isoDate('Oct 19, 2026 9:50 PM', { timeZone: 'UTC' }), '2026-10-19T21:50:00.000Z');
});

test('a date with no zone is read in the given zone, summer and winter', () => {
  assert.equal(isoDate('2026-10-19T21:50:29', { timeZone: 'Asia/Kolkata' }), '2026-10-19T16:20:29.000Z');
  assert.equal(isoDate('2026-10-19T21:50:29', { timeZone: 'America/Toronto' }), '2026-10-20T01:50:29.000Z', 'EDT, 4 hours behind');
  assert.equal(isoDate('2026-12-19T21:50:29', { timeZone: 'America/Toronto' }), '2026-12-20T02:50:29.000Z', 'EST, 5 hours behind');
  assert.equal(isoDate('2026-10-19', { timeZone: 'America/Toronto' }), '2026-10-19T04:00:00.000Z', 'a day starts at its zone’s midnight');
  assert.equal(isoDate('Oct 19, 2026 9:50 PM', { timeZone: 'Asia/Kolkata' }), '2026-10-19T16:20:00.000Z');
});

test('a time on the day the clocks change is placed on the right side', () => {
  // Toronto springs forward on 8 Mar 2026 (02:00 -> 03:00) and falls back on 1 Nov 2026 (02:00 -> 01:00)
  assert.equal(isoDate('2026-03-08T01:30:00', { timeZone: 'America/Toronto' }), '2026-03-08T06:30:00.000Z');
  assert.equal(isoDate('2026-03-08T03:30:00', { timeZone: 'America/Toronto' }), '2026-03-08T07:30:00.000Z');
  assert.equal(isoDate('2026-11-01T03:30:00', { timeZone: 'America/Toronto' }), '2026-11-01T08:30:00.000Z');
});

test('what is not a date gives nothing', () => {
  for (const v of [undefined, null, '', '  ', 'soon', '2026-13-40', '2026-02-31', {}, [], NaN, new Date('x')]) assert.equal(parseDate(v), null, JSON.stringify(v));
});

test('MARKSTAGE_TIME_ZONE sets the zone; a wrong name falls back to UTC', () => {
  assert.equal(dateZone({}), 'UTC');
  assert.equal(dateZone({ MARKSTAGE_TIME_ZONE: 'America/Toronto' }), 'America/Toronto');
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(dateZone({ MARKSTAGE_TIME_ZONE: 'Mars/Olympus' }), 'UTC');
  } finally {
    console.warn = warn;
  }
});

test('the same answer on machines in different zones', () => {
  const code = `import { isoDate } from ${JSON.stringify(new URL('../src/dates.mjs', import.meta.url).href)}; process.stdout.write(isoDate('2026-10-19T21:50:29') + '|' + isoDate('Oct 19, 2026 9:50 PM'));`;
  const run = (TZ, MARKSTAGE_TIME_ZONE) => {
    const env = { ...process.env, TZ };
    delete env.MARKSTAGE_TIME_ZONE;
    if (MARKSTAGE_TIME_ZONE) env.MARKSTAGE_TIME_ZONE = MARKSTAGE_TIME_ZONE;
    return execFileSync(process.execPath, ['--input-type=module', '-e', code], { env, encoding: 'utf8' });
  };
  const utc = '2026-10-19T21:50:29.000Z|2026-10-19T21:50:00.000Z';
  for (const tz of ['UTC', 'Asia/Kolkata', 'America/Toronto', 'Pacific/Auckland']) assert.equal(run(tz), utc, `TZ=${tz}`);
  const toronto = '2026-10-20T01:50:29.000Z|2026-10-20T01:50:00.000Z';
  for (const tz of ['UTC', 'Asia/Kolkata']) assert.equal(run(tz, 'America/Toronto'), toronto, `TZ=${tz} with MARKSTAGE_TIME_ZONE`);
});
