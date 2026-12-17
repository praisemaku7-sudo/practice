import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  taxYearOf, allowance, parseTaxCode, incomeTax, class4, taxEstimate, fuelCost, personalAllowance, haversineMiles,
} from '../public/mileage/calc.js';

test('tax year boundaries', () => {
  assert.equal(taxYearOf('2026-04-05'), '2025-26');
  assert.equal(taxYearOf('2026-04-06'), '2026-27');
  assert.equal(taxYearOf('2027-01-15'), '2026-27');
});

test('55p up to 10,000 miles then 25p in 2026-27', () => {
  const a = allowance([{ date: '2026-05-01', miles: 12000, vehicleId: 'v1' }], '2026-27');
  assert.equal(a.total, 10000 * 0.55 + 2000 * 0.25);
});

test('2027-28 uses 35p above 10,000', () => {
  const a = allowance([{ date: '2027-05-01', miles: 11000, vehicleId: 'v1' }], '2027-28');
  assert.equal(a.total, 5500 + 350);
});

test('threshold applies per vehicle, motorcycle flat', () => {
  const a = allowance([
    { date: '2026-05-01', miles: 100, vehicleId: 'car' },
    { date: '2026-05-02', miles: 100, vehicleId: 'bike', vehicleType: 'motorcycle' },
  ], '2026-27');
  assert.equal(a.total, 55 + 24);
});

test('tax codes', () => {
  assert.equal(parseTaxCode('1257L').allowance, 12570);
  assert.equal(parseTaxCode('S1257L').region, 'Scotland');
  assert.equal(parseTaxCode('K475').allowance, -4750);
  assert.equal(parseTaxCode('BR').allowance, 0);
  assert.equal(parseTaxCode('1257L W1').allowance, 12570);
  assert.ok(parseTaxCode('hello').invalid);
});

test('income tax rUK and Scotland', () => {
  assert.equal(incomeTax(30000), (30000 - 12570) * 0.2);
  assert.equal(incomeTax(60000), 37700 * 0.2 + (60000 - 50270) * 0.4);
  assert.equal(personalAllowance(110000), 7570);
  // Scotland £30,000: 3967*19% + 12989*20% + 474*21%
  assert.equal(incomeTax(30000, { scottish: true }), Math.round((3967 * 0.19 + 12989 * 0.2 + 474 * 0.21) * 100) / 100);
});

test('class 4', () => {
  assert.equal(class4(27000), 865.8);
  assert.equal(class4(60000), 37700 * 0.06 + 9730 * 0.02);
});

test('mileage saving at basic rate is 26% (20% tax + 6% NIC)', () => {
  const e = taxEstimate({ selfEmployedIncome: 40000, mileage: 1000 });
  assert.equal(e.saving, 260);
});

test('higher-rate locum with PAYE job saves 46%', () => {
  const e = taxEstimate({ selfEmployedIncome: 30000, payeIncome: 40000, mileage: 1000 });
  assert.equal(e.saving, 460); // 40% tax (total income over £50,270) + 6% Class 4 (profit under £50,270)
});

test('fuel cost', () => {
  assert.equal(fuelCost({ miles: 45.4609, mpg: 45.4609, pencePerLitre: 150 }), 6.82);
  assert.equal(fuelCost({ miles: 100, kwhPer100mi: 30, pencePerKwh: 25, fuel: 'electric' }), 7.5);
});

test('haversine London–Manchester about 163 miles', () => {
  const d = haversineMiles({ lat: 51.5074, lon: -0.1278 }, { lat: 53.4808, lon: -2.2426 });
  assert.ok(d > 160 && d < 166);
});

import { parseIcs, parseShiftText, matchPlace, proposeTrips, toIsoDate } from '../public/mileage/calc.js';

const ICS = `BEGIN:VCALENDAR\r
BEGIN:VEVENT\r
UID:abc1\r
DTSTART;TZID=Europe/London:20261201T080000\r
SUMMARY:Locum A&E shift\r
LOCATION:St James's University Hospital\\, Leeds LS9 7TF\r
END:VEVENT\r
BEGIN:VEVENT\r
UID:abc2\r
DTSTART:20260701T233000Z\r
SUMMARY:Night - Pinderfields\r
END:VEVENT\r
BEGIN:VEVENT\r
UID:abc3\r
DTSTART;VALUE=DATE:20261205\r
SUMMARY:Cancelled shift\r
STATUS:CANCELLED\r
END:VEVENT\r
BEGIN:VEVENT\r
UID:abc4\r
DTSTART;VALUE=DATE:20261206\r
SUMMARY:Admin day at the main\r
  surgery\r
END:VEVENT\r
END:VCALENDAR`;

test('ics parsing: TZID, UTC→London date, cancelled skipped, folded lines', () => {
  const ev = parseIcs(ICS);
  assert.equal(ev.length, 3);
  assert.equal(ev[0].start, '2026-12-01');
  assert.equal(ev[0].location, "St James's University Hospital, Leeds LS9 7TF");
  assert.equal(ev[1].start, '2026-07-02'); // 23:30 UTC in BST is 00:30 next day
  assert.equal(ev[2].summary, 'Admin day at the main surgery');
});

test('pasted shift lines', () => {
  const ev = parseShiftText('2026-12-01 | Night | Pinderfields\n03/12/2026\tDay\tSt James\nrubbish');
  assert.equal(ev.length, 2);
  assert.equal(ev[1].start, '2026-12-03');
  assert.equal(toIsoDate('3/1/27'), '2027-01-03');
});

test('matching and proposals', () => {
  const places = [
    { id: 'h', name: 'Home', kind: 'home', addr: 'LS6 1AA' },
    { id: 'sj', name: "St James's", kind: 'temporary', miles: 4.2, keywords: 'LS9 7TF' },
    { id: 'pf', name: 'Pinderfields', kind: 'temporary', miles: 11 },
    { id: 'gp', name: 'Main surgery', kind: 'permanent', miles: 2 },
  ];
  const ev = parseIcs(ICS);
  assert.equal(matchPlace(ev[0], places).id, 'sj');
  const p = proposeTrips(ev, places, [{ shiftKey: 'uid:abc2:2026-07-02' }]);
  assert.equal(p[0].place.id, 'pf'); assert.equal(p[0].miles, 22); assert.ok(p[0].duplicate);
  assert.equal(p[1].miles, 8.4); assert.ok(p[1].claimable);
  assert.equal(p[2].place.id, 'gp'); assert.equal(p[2].claimable, false);
});

test('manual workplace choice overrides matching', () => {
  const places = [{ id: 'a', name: 'Alpha', kind: 'temporary', miles: 5 }, { id: 'b', name: 'Beta', kind: 'temporary', miles: 9 }];
  const ev = [{ start: '2026-12-01', summary: 'Alpha clinic' }];
  const key = proposeTrips(ev, places, [])[0].key;
  const p = proposeTrips(ev, places, [], { overrides: { [key]: 'b' } })[0];
  assert.equal(p.place.id, 'b'); assert.equal(p.miles, 18);
});
