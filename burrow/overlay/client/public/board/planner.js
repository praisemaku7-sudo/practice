/* Which days a plan falls on. Plain dates only ('2027-03-09'), worked out in UTC, so clock changes never move a day.
   Written for iPadOS 12 Safari: no ?. or ??. Loaded by the board as window.Planner and by the tests as a module. */
(function (root) {
  'use strict';

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function key(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }
  /** Days in month `m` (1 to 12). */
  function monthLength(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  function utc(day) { return new Date(day + 'T00:00:00Z'); }
  /** 0 is Sunday. */
  function weekday(day) { return utc(day).getUTCDay(); }
  function shift(day, n) {
    var d = utc(day);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function daysBetween(a, b) { return Math.round((utc(b) - utc(a)) / 86400000); }

  /** Whether one plan falls on `day`. A goal falls on the day it is wanted by. */
  function fallsOn(item, day) {
    var y = +day.slice(0, 4), m = +day.slice(5, 7), d = +day.slice(8, 10);
    switch (item.kind) {
      case 'weekly':
        return day >= item.from && (!item.until || day <= item.until) && item.days.indexOf(weekday(day)) >= 0;
      case 'birthday':
        // Born on 29 February: kept on the 28th in a year without one.
        return m === item.month && d === Math.min(item.day, monthLength(y, m));
      case 'bill': {
        if (day < item.from || (item.until && day > item.until)) return false;
        var months = (y - +item.from.slice(0, 4)) * 12 + m - +item.from.slice(5, 7);
        return months % item.every === 0 && d === Math.min(item.day, monthLength(y, m));
      }
      case 'date':
        return day >= item.from && day <= item.until;
      case 'goal':
        return item.by === day;
    }
    return false;
  }

  /** { '2027-03-09': [item, …] } for every day from `from` to `to` that has something on it. */
  function between(items, from, to) {
    var out = {};
    for (var day = from; day <= to; day = shift(day, 1)) {
      var on = items.filter(function (item) { return fallsOn(item, day); });
      if (on.length) out[day] = on;
    }
    return out;
  }

  /** The weeks of a month, Monday first; a day of another month is null. */
  function weeks(y, m) {
    var cells = [], lead = (weekday(key(y, m, 1)) + 6) % 7, i;
    for (i = 0; i < lead; i++) cells.push(null);
    for (i = 1; i <= monthLength(y, m); i++) cells.push(key(y, m, i));
    while (cells.length % 7) cells.push(null);
    var rows = [];
    for (i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
    return rows;
  }

  /**
   * What to save when a weekly plan or a bill is changed from a day on. The old plan ends the day before, so the days
   * already past stay as they were, and a new one starts. Changed from its first day or before, it is just changed.
   */
  function changedFrom(old, next, day) {
    var copy = {}, k;
    for (k in next) copy[k] = next[k];
    copy.from = day;
    if (day <= old.from) return { keep: null, item: copy };
    var keep = {};
    for (k in old) keep[k] = old[k];
    keep.until = old.until && old.until < shift(day, -1) ? old.until : shift(day, -1);
    return { keep: keep, item: copy };
  }

  var api = {
    key: key, monthLength: monthLength, weekday: weekday, shift: shift, daysBetween: daysBetween,
    fallsOn: fallsOn, between: between, weeks: weeks, changedFrom: changedFrom
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Planner = api;
})(typeof self !== 'undefined' ? self : this);
