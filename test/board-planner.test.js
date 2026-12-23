import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// The board's file is a classic script for old iPads, so it is run as one.
const scope = { self: {} };
vm.runInNewContext(readFileSync(new URL('../burrow/overlay/client/public/board/planner.js', import.meta.url), 'utf8'), scope);
const P = scope.self.Planner;
const on = (item, from, to) => Object.keys(P.between([item], from, to));

test('a weekly plan falls on its weekdays, all through 2027', () => {
  const item = { kind: 'weekly', days: [1, 3, 5], from: '2027-01-01', until: null };
  assert.deepEqual(on(item, '2027-07-01', '2027-07-12'), ['2027-07-02', '2027-07-05', '2027-07-07', '2027-07-09', '2027-07-12']);
  const year = on(item, '2027-01-01', '2027-12-31');
  // Counted another way: every Monday, Wednesday and Friday of the year.
  let count = 0;
  for (let t = Date.UTC(2027, 0, 1); t <= Date.UTC(2027, 11, 31); t += 864e5) if ([1, 3, 5].includes(new Date(t).getUTCDay())) count++;
  assert.equal(year.length, count);
});

test('bills: the last day of short months, and every few months across a year end', () => {
  assert.deepEqual(on({ kind: 'bill', day: 31, every: 1, from: '2027-01-01', until: null }, '2027-01-01', '2027-04-30'),
    ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  assert.deepEqual(on({ kind: 'bill', day: 5, every: 3, from: '2026-11-01', until: '2027-08-04' }, '2026-11-01', '2027-12-31'),
    ['2026-11-05', '2027-02-05', '2027-05-05']);
});

test('a 29 February birthday is kept on the 28th in other years', () => {
  const item = { kind: 'birthday', month: 2, day: 29 };
  assert.deepEqual(on(item, '2027-01-01', '2028-12-31'), ['2027-02-28', '2028-02-29']);
});

test('dates run from the first day to the last, and a goal marks its day', () => {
  assert.deepEqual(on({ kind: 'date', from: '2027-08-30', until: '2027-09-01' }, '2027-01-01', '2027-12-31'), ['2027-08-30', '2027-08-31', '2027-09-01']);
  assert.deepEqual(on({ kind: 'goal', by: '2027-06-01' }, '2027-01-01', '2027-12-31'), ['2027-06-01']);
});

test('months start on the right weekday, Monday first', () => {
  for (let m = 1; m <= 12; m++) {
    const rows = P.weeks(2027, m);
    rows.forEach((row) => row.forEach((day, i) => {
      if (day) assert.equal((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7, i);
    }));
    assert.equal(rows.flat().filter(Boolean).length, new Date(Date.UTC(2027, m, 0)).getUTCDate());
  }
});

test('new days from a date on leave the days before as they were', () => {
  const old = { id: 'a', kind: 'weekly', title: 'Gym', days: [1], from: '2027-01-01', until: null };
  const { keep, item } = P.changedFrom(old, { ...old, days: [2] }, '2027-03-10');
  assert.equal(keep.until, '2027-03-09');
  assert.deepEqual(Object.keys(P.between([keep, item], '2027-03-01', '2027-03-20')), ['2027-03-01', '2027-03-08', '2027-03-16']);
  assert.equal(P.changedFrom(old, old, '2027-01-01').keep, null);
});
