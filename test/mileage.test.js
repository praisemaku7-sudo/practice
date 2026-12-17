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
