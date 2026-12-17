// Mileage Log: pure calculation helpers (no DOM). Imported by index.html and the tests.
//
// Sources (checked Dec 2026):
//  - Simplified mileage rates, cars and vans: 55p first 10,000 business miles, 25p after (2026/27).
//    Budget 28 Oct 2026: 55p made permanent; the over-10,000 rate becomes 35p from 6 April 2027.
//    https://www.gov.uk/simpler-income-tax-simplified-expenses/vehicles-
//    https://www.gov.uk/government/publications/increase-to-approved-mileage-allowance-payments-amaps-and-self-employed-simplified-mileage-rates
//  - Electric and hybrid cars use the same rate as petrol and diesel cars.
//  - Class 4 NIC 2026/27: 6% £12,570–£50,270, 2% above.
//  - Income tax 2026/27 (England, Wales, NI): PA £12,570, 20% to £50,270, 40% to £125,140, 45% above.
//    Scotland: 19/20/21/42/45/48 (see SCOTTISH_BANDS).

export const RATES = {
  // Tax year label → pence per mile
  '2025-26': { car: { first: 0.45, after: 0.25 }, motorcycle: 0.24, bicycle: 0.20, passenger: 0.05 },
  '2026-27': { car: { first: 0.55, after: 0.25 }, motorcycle: 0.24, bicycle: 0.20, passenger: 0.05 },
  '2027-28': { car: { first: 0.55, after: 0.35 }, motorcycle: 0.24, bicycle: 0.20, passenger: 0.05 },
};
export const THRESHOLD_MILES = 10000;

/** UK tax year label for a date (tax year runs 6 April to 5 April). */
export function taxYearOf(date) {
  const d = typeof date === 'string' ? new Date(date + 'T12:00:00') : date;
  const y = d.getFullYear();
  const startsThisYear = d.getMonth() > 3 || (d.getMonth() === 3 && d.getDate() >= 6);
  const s = startsThisYear ? y : y - 1;
  return `${s}-${String((s + 1) % 100).padStart(2, '0')}`;
}

export function taxYearRange(label) {
  const s = parseInt(label.slice(0, 4), 10);
  return { start: `${s}-04-06`, end: `${s + 1}-04-05` };
}

export function ratesFor(label) {
  if (RATES[label]) return RATES[label];
  const keys = Object.keys(RATES).sort();
  return label < keys[0] ? RATES[keys[0]] : RATES[keys[keys.length - 1]];
}

/**
 * Mileage allowance for one tax year's trips. Cars and vans share the 10,000-mile threshold
 * per vehicle; we apply it per vehicle (HMRC: the threshold is per vehicle for the self-employed).
 * trips: [{ date, miles, vehicleId, vehicleType: 'car'|'van'|'motorcycle'|'bicycle', passengers }]
 */
export function allowance(trips, label) {
  const r = ratesFor(label);
  const byVehicle = new Map();
  let passengerPay = 0;
  for (const t of [...trips].sort((a, b) => a.date.localeCompare(b.date))) {
    const miles = Number(t.miles) || 0;
    if (miles <= 0) continue;
    const key = t.vehicleId || 'default';
    const v = byVehicle.get(key) || { type: t.vehicleType || 'car', miles: 0, first: 0, after: 0, flat: 0 };
    if (v.type === 'motorcycle' || v.type === 'bicycle') {
      v.flat += miles * r[v.type];
    } else {
      const roomInFirst = Math.max(0, THRESHOLD_MILES - v.miles);
      const inFirst = Math.min(miles, roomInFirst);
      v.first += inFirst;
      v.after += miles - inFirst;
    }
    v.miles += miles;
    passengerPay += miles * (Number(t.passengers) || 0) * r.passenger;
    byVehicle.set(key, v);
  }
  let total = 0, miles = 0;
  const vehicles = [];
  for (const [id, v] of byVehicle) {
    const amount = v.first * r.car.first + v.after * r.car.after + v.flat;
    total += amount;
    miles += v.miles;
    vehicles.push({ id, ...v, amount: round2(amount) });
  }
  return {
    miles: round1(miles),
    total: round2(total),
    // Passenger payments are an employee AMAP item; self-employed simplified expenses do not include them.
    passengerPay: round2(passengerPay),
    vehicles,
    rates: r,
  };
}

/**
 * Parse a PAYE tax code. Only matters if you also have a PAYE job or pension:
 * the code says how much of your Personal Allowance that job is already using.
 */
export function parseTaxCode(raw) {
  const code = String(raw || '').toUpperCase().replace(/\s+/g, '').replace(/(W1|M1|X)$/, '');
  if (!code) return null;
  let region = 'rUK';
  let body = code;
  if (body.startsWith('S')) { region = 'Scotland'; body = body.slice(1); }
  else if (body.startsWith('C')) { region = 'Wales'; body = body.slice(1); }
  const out = { code, region, allowance: null, note: '' };
  if (/^\d+[LMNT]$/.test(body)) {
    out.allowance = parseInt(body, 10) * 10; // 1257L → £12,570
    const letter = body.slice(-1);
    out.note = { L: 'Standard Personal Allowance.', M: 'Marriage Allowance: you receive 10% of your partner\'s allowance.',
      N: 'Marriage Allowance: you transferred 10% of your allowance to your partner.',
      T: 'Other adjustments: HMRC needs to review some items.' }[letter];
  } else if (/^K\d+$/.test(body)) {
    out.allowance = -parseInt(body.slice(1), 10) * 10;
    out.note = 'K code: you owe tax or have benefits worth more than your allowance; this amount is added to taxable pay.';
  } else if (body === 'BR') { out.allowance = 0; out.note = 'All income from this job is taxed at basic rate: your allowance is used elsewhere (often your main job).'; }
  else if (body === 'D0') { out.allowance = 0; out.note = 'All income from this job is taxed at higher rate.'; }
  else if (body === 'D1') { out.allowance = 0; out.note = 'All income from this job is taxed at additional rate.'; }
  else if (body === '0T') { out.allowance = 0; out.note = 'No allowance: used up, or HMRC lacks your details.'; }
  else if (body === 'NT') { out.allowance = null; out.note = 'No tax deducted from this income.'; }
  else { return { code, region, allowance: null, note: 'Not a recognised tax code format. Check your payslip or HMRC app.', invalid: true }; }
  return out;
}

const RUK_BANDS = [ // taxable income above the allowance
  { upto: 37700, rate: 0.20 },
  { upto: 125140, rate: 0.40 },
  { upto: Infinity, rate: 0.45 },
];
// Scottish 2026/27, as limits on income after the £12,570 allowance.
// Starter £12,571–£16,537, basic to £29,526, intermediate to £43,662, higher to £75,000,
// advanced to £125,140, top above.
const SCOTTISH_BANDS = [
  { upto: 16537 - 12570, rate: 0.19 },
  { upto: 29526 - 12570, rate: 0.20 },
  { upto: 43662 - 12570, rate: 0.21 },
  { upto: 75000 - 12570, rate: 0.42 },
  { upto: 125140 - 12570, rate: 0.45 },
  { upto: Infinity, rate: 0.48 },
];

/** Personal Allowance after the £100k taper. */
export function personalAllowance(totalIncome, base = 12570) {
  if (totalIncome <= 100000) return base;
  return Math.max(0, base - Math.floor((totalIncome - 100000) / 2));
}

export function incomeTax(totalIncome, { scottish = false, allowance } = {}) {
  const pa = allowance ?? personalAllowance(totalIncome);
  let remaining = Math.max(0, totalIncome - pa);
  const bands = scottish ? SCOTTISH_BANDS : RUK_BANDS;
  let tax = 0, prev = 0;
  for (const b of bands) {
    const slice = Math.min(remaining, b.upto - prev);
    if (slice <= 0) break;
    tax += slice * b.rate;
    remaining -= slice;
    prev = b.upto;
  }
  return round2(tax);
}

export function class4(profit) {
  const lpl = 12570, upl = 50270;
  const main = Math.max(0, Math.min(profit, upl) - lpl) * 0.06;
  const upper = Math.max(0, profit - upl) * 0.02;
  return round2(main + upper);
}

/**
 * Estimate tax with and without the mileage claim.
 * selfEmployedIncome: turnover (fees) for the year
 * otherExpenses: other allowable business costs
 * payeIncome: salary or pension from a PAYE job (already taxed through the tax code)
 */
export function taxEstimate({ selfEmployedIncome = 0, otherExpenses = 0, payeIncome = 0, mileage = 0, scottish = false }) {
  const calc = (claim) => {
    const profit = Math.max(0, selfEmployedIncome - otherExpenses - claim);
    const total = profit + payeIncome;
    const tax = incomeTax(total, { scottish });
    const taxOnPayeAlone = incomeTax(payeIncome, { scottish });
    const nic = class4(profit);
    return { profit, total, incomeTaxOnSE: round2(tax - taxOnPayeAlone), class4: nic, due: round2(tax - taxOnPayeAlone + nic) };
  };
  const without = calc(0);
  const withClaim = calc(mileage);
  const saving = round2(without.due - withClaim.due);
  return { without, with: withClaim, saving, effectiveRate: mileage > 0 ? saving / mileage : 0 };
}

/** What the trip actually cost in fuel or charging: for comparison only, not claimable with the flat rate. */
export function fuelCost({ miles, mpg, pencePerLitre, kwhPer100mi, pencePerKwh, fuel = 'petrol' }) {
  if (fuel === 'electric') {
    if (!kwhPer100mi || !pencePerKwh) return null;
    return round2((miles / 100) * kwhPer100mi * pencePerKwh / 100);
  }
  if (!mpg || !pencePerLitre) return null;
  const litres = (miles / mpg) * 4.54609; // UK gallon
  return round2(litres * pencePerLitre / 100);
}

/** Great-circle distance in miles (fallback when routing is unavailable). */
export function haversineMiles(a, b) {
  const R = 3958.8;
  const toRad = (x) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat), dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function normaliseReg(reg) {
  return String(reg || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Rough check of a current-style UK plate (AB12CDE) or older formats. */
export function looksLikeUkReg(reg) {
  const r = normaliseReg(reg);
  return /^[A-Z]{2}\d{2}[A-Z]{3}$/.test(r) || /^[A-Z]\d{1,3}[A-Z]{3}$/.test(r) || /^[A-Z]{3}\d{1,3}[A-Z]$/.test(r)
    || /^[A-Z0-9]{2,7}$/.test(r);
}

export function toCsv(trips, vehicles) {
  const vName = (id) => { const v = vehicles.find((x) => x.id === id); return v ? `${v.reg} ${v.make}`.trim() : ''; };
  const head = ['Date', 'From', 'To', 'Purpose', 'Client', 'Miles', 'Return trip', 'Vehicle', 'Tax year'];
  const esc = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const rows = trips.map((t) => [t.date, t.from, t.to, t.purpose, t.client, t.miles, t.returnTrip ? 'yes' : 'no', vName(t.vehicleId), taxYearOf(t.date)]);
  return [head, ...rows].map((r) => r.map(esc).join(',')).join('\n');
}

export const round2 = (n) => Math.round(n * 100) / 100;
export const round1 = (n) => Math.round(n * 10) / 10;

// ---------------- Shifts → trips ----------------

/** Parse an iCalendar (.ics) file into events. Handles folded lines, all-day dates, UTC and TZID times. */
export function parseIcs(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const events = [];
  let ev = null;
  const unesc = (v) => v.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { ev = {}; continue; }
    if (line === 'END:VEVENT') { if (ev && ev.start) events.push(ev); ev = null; continue; }
    if (!ev) continue;
    const i = line.indexOf(':'); if (i < 0) continue;
    const [name, ...params] = line.slice(0, i).split(';');
    const value = line.slice(i + 1);
    const key = name.toUpperCase();
    if (key === 'UID') ev.uid = value.trim();
    else if (key === 'SUMMARY') ev.summary = unesc(value);
    else if (key === 'LOCATION') ev.location = unesc(value);
    else if (key === 'DTSTART') { const d = icsDate(value, params); ev.start = d.date; ev.time = d.time; }
    else if (key === 'DTEND') ev.end = icsDate(value, params).date;
    else if (key === 'STATUS') ev.status = value.trim().toUpperCase();
  }
  return events.filter((e) => e.status !== 'CANCELLED');
}

function icsDate(v, params) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/.exec(v.trim());
  if (!m) return { date: null };
  const [, y, mo, d, h, mi] = m;
  if (h != null && /Z$/.test(v.trim())) {
    // UTC: convert to the UK calendar date (a 23:30Z night shift in summer is the next day in London).
    const dt = new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi));
    const date = dt.toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
    const time = dt.toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });
    return { date, time };
  }
  return { date: `${y}-${mo}-${d}`, time: h != null ? `${h}:${mi}` : null };
}

/**
 * Parse shifts pasted as text, one per line: "2026-12-01 | Night shift | St James's Hospital".
 * Also accepts dd/mm/yyyy dates, and tabs or commas as separators. Falls back to .ics if it looks like one.
 */
export function parseShiftText(text) {
  const t = String(text || '');
  if (/BEGIN:VCALENDAR|BEGIN:VEVENT/.test(t)) return parseIcs(t);
  const out = [];
  for (const raw of t.split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    const parts = line.split(/\s*[|\t]\s*/);
    const date = toIsoDate(parts[0]);
    if (!date) continue;
    out.push({ start: date, summary: (parts[1] || '').trim(), location: parts.slice(2).join(', ').trim() });
  }
  return out;
}

export function toIsoDate(s) {
  s = String(s || '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})/.exec(s); // UK order
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  return null;
}

/** Find the saved workplace a calendar event belongs to, by its name, address or extra keywords. */
export function matchPlace(event, places) {
  const hay = `${event.summary || ''} ${event.location || ''}`.toLowerCase();
  let best = null, bestLen = 0;
  for (const p of places) {
    if (p.kind === 'home') continue;
    const words = [p.name, p.addr, ...String(p.keywords || '').split(',')].map((w) => String(w || '').trim().toLowerCase()).filter((w) => w.length >= 3);
    for (const w of words) if (hay.includes(w) && w.length > bestLen) { best = p; bestLen = w.length; }
  }
  return best;
}

/**
 * Turn calendar events into proposed trips.
 * Each proposal: { key, date, event, place, miles, claimable, reason, duplicate }
 */
export function proposeTrips(events, places, trips, { returnTrip = true, overrides = {} } = {}) {
  const home = places.find((p) => p.kind === 'home');
  const existing = new Set(trips.map((t) => t.shiftKey).filter(Boolean));
  return events.filter((e) => e.start).sort((a, b) => a.start.localeCompare(b.start)).map((event) => {
    const key = event.uid ? `uid:${event.uid}:${event.start}` : `d:${event.start}:${(event.summary || '').toLowerCase()}:${(event.location || '').toLowerCase()}`;
    const place = (overrides[key] && places.find((p) => p.id === overrides[key])) || matchPlace(event, places);
    const oneWay = place ? Number(place.miles) || 0 : 0;
    let claimable = true, reason = '';
    if (!place) { claimable = false; reason = 'No matching workplace: choose one'; }
    else if (place.kind === 'permanent') { claimable = false; reason = 'Permanent workplace: home-to-work is commuting, not claimable'; }
    else if (!oneWay) { claimable = false; reason = 'Set the miles from home for this workplace'; }
    if (!home && place) reason ||= 'Tip: mark one place as Home';
    return {
      key, date: event.start, event, place, claimable,
      miles: round1(returnTrip ? oneWay * 2 : oneWay), reason,
      duplicate: existing.has(key),
    };
  });
}
