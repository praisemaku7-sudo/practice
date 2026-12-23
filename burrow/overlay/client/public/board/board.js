/* The iPad board. One classic script for iPadOS 12 Safari and up: no build step, no ?. or ??, no framework.
   Every word from the server goes in as text, never as markup. */
(function () {
  'use strict';

  var P = window.Planner;
  var API = '/api/panel';
  var TABS = [['today', 'Today'], ['calendar', 'Calendar'], ['chores', 'Chores'], ['shopping', 'Shopping'], ['home', 'Home'], ['year', 'Year']];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var WEEK = [1, 2, 3, 4, 5, 6, 0];
  var KINDS = {
    weekly: 'Every week', birthday: 'Birthday', bill: 'Bill', date: 'Date or holiday', goal: 'Saving for'
  };
  var IDLE_MS = 120000;

  var S = {
    view: 'today', panel: null, shop: null, plan: { items: [], birthdays: [], people: [] }, months: {},
    tz: undefined, today: null, month: null, day: null, year: null, part: 'plans',
    home: null, homeSays: '', words: '', found: null, to: 'all',
    pass: null, list: null, rewards: null, lost: false, seen: Date.now()
  };
  var el = {};
  ['app', 'scene', 'sky-words', 'tabs', 'view', 'sheet', 'toast', 'print'].forEach(function (id) { el[id] = document.getElementById(id); });

  // ── small tools ──

  /** An element: h('b.name', { onclick: f }, 'words', child, [children]). */
  function h(what, props) {
    var bits = what.split('.'), node = document.createElement(bits[0]), k, i;
    if (bits.length > 1) node.className = bits.slice(1).join(' ');
    for (k in props || {}) {
      if (props[k] === undefined || props[k] === null) continue;
      if (k === 'style') node.setAttribute('style', props[k]);
      else if (k === 'class') node.className += ' ' + props[k];
      else if (k.slice(0, 2) === 'on') node[k] = props[k];
      else node.setAttribute(k, props[k]);
    }
    for (i = 2; i < arguments.length; i++) put(node, arguments[i]);
    return node;
  }
  function put(node, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) child.forEach(function (c) { put(node, c); });
    else node.appendChild(typeof child === 'object' ? child : document.createTextNode(String(child)));
  }
  function fill(node) {
    node.textContent = '';
    for (var i = 1; i < arguments.length; i++) put(node, arguments[i]);
  }
  function button(words, does, look) { return h('button.btn', { type: 'button', onclick: does, 'class': look }, words); }
  function many(n, one, more) { return n + ' ' + (n === 1 ? one : more || one + 's'); }
  function money(n) { return '£' + String(n).replace(/\B(?=(\d{3})+$)/g, ','); }
  function hue(n) { return 'var(--p' + n + ')'; }
  function randomKey() {
    var b = new Uint8Array(16);
    crypto.getRandomValues(b);
    return Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }

  /** The clock at home, wherever the iPad thinks it is. */
  function houseNow() {
    var parts = {};
    new Intl.DateTimeFormat('en-GB', { timeZone: S.tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
      .formatToParts(new Date()).forEach(function (p) { parts[p.type] = p.value; });
    return { day: parts.year + '-' + parts.month + '-' + parts.day, hour: +parts.hour % 24, minute: +parts.minute };
  }
  function clockOf(iso) {
    return new Intl.DateTimeFormat('en-GB', { timeZone: S.tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
  }
  function dayWords(day, full) {
    var d = +day.slice(8, 10), m = MONTHS[+day.slice(5, 7) - 1];
    return (full ? DAYS[P.weekday(day)] : DAYS[P.weekday(day)].slice(0, 3)) + ' ' + d + ' ' + (full ? m : m.slice(0, 3));
  }
  function away(day) {
    var n = P.daysBetween(S.today, day);
    return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n < 7 ? DAYS[P.weekday(day)] : dayWords(day);
  }

  function call(path, method, body, pass) {
    var head = {};
    if (body !== undefined) head['content-type'] = 'application/json';
    if (pass) head['x-burrow-wall-session'] = pass;
    return fetch(API + path, { method: method || 'GET', headers: head, cache: 'no-store', body: body === undefined ? undefined : JSON.stringify(body) })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (answer) {
          if (r.ok) return answer;
          var e = new Error(answer.message || answer.words || 'That did not work. Try again.');
          e.status = r.status;
          throw e;
        });
      }, function () { throw new Error('The home computer is not answering. Is it switched on?'); });
  }

  var toastTimer;
  function toast(words, act, does) {
    clearTimeout(toastTimer);
    fill(el.toast, words, act && h('button', { type: 'button', onclick: function () { el.toast.hidden = true; does(); } }, act));
    el.toast.hidden = false;
    toastTimer = setTimeout(function () { el.toast.hidden = true; }, act ? 7000 : 4000);
  }
  function complain(e) { toast(e.message); }

  // ── people ──

  function people() { return S.plan.people; }
  function hueOf(id) {
    for (var i = 0; i < people().length; i++) if (people()[i].id === id) return hue(i % 7);
    return hue(6);
  }
  function nameOf(id) {
    var p = people().filter(function (x) { return x.id === id; })[0];
    return p ? p.name : null;
  }

  // ── what is on a day ──

  /** Everything planned, the family's own birthdays included. */
  function plans() {
    return S.plan.items.concat(S.plan.birthdays.map(function (b) {
      return { kind: 'birthday', title: b.title, month: b.month, day: b.day, person: b.person };
    }));
  }
  /* Colour says who, or everyone. A birthday and a bill have a colour of their own, and a shape in the year. */
  var ALL = 'var(--act)', BDAY = 'var(--bday)', BILL = 'var(--bill)';
  function planHue(item) {
    return item.kind === 'birthday' ? BDAY : item.kind === 'bill' ? BILL : item.person ? hueOf(item.person) : ALL;
  }
  function painted(hue) { return 'background:' + hue + (hue === ALL ? ';color:var(--on-act)' : hue === BDAY ? ';color:#fff' : ';color:var(--mark)'); }
  function planWords(item) {
    if (item.kind === 'birthday') return item.title + '’s birthday';
    if (item.kind === 'bill') return item.title + (item.amount === null ? '' : ', ' + money(item.amount));
    if (item.kind === 'goal') return item.title + ' (savings date)';
    return item.title;
  }
  function eventsOn(day) {
    var month = S.months[day.slice(0, 7)], list = month ? month.events : [];
    if (day === S.today && S.panel && S.panel.blocks.calendar) list = S.panel.blocks.calendar.events;
    return list.filter(function (e) {
      return e.all_day ? day >= e.start_date && day <= e.end_date : e.start && dayAt(e.start) <= day && dayAt(e.end || e.start) >= day;
    });
  }
  function dayAt(iso) {
    if (iso.length === 10) return iso;
    var p = {};
    new Intl.DateTimeFormat('en-GB', { timeZone: S.tz, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(new Date(iso)).forEach(function (x) { p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day;
  }
  /** One day, in order: all day first, then by the clock. */
  function dayList(day, planned) {
    var now = Date.now();
    var out = eventsOn(day).map(function (e) {
      var whole = e.all_day || (e.start && dayAt(e.start) < day);
      return {
        time: whole ? '' : clockOf(e.start), end: whole || !e.end ? '' : clockOf(e.end), title: e.title, hue: ALL, id: e.added_by === undefined ? null : e.id,
        past: !e.all_day && new Date(e.end || e.start).getTime() <= now, note: ''
      };
    });
    (planned || P.between(plans(), day, day)[day] || []).forEach(function (item) {
      var n = houseNow();
      out.push({
        time: item.time || '', end: '', title: planWords(item), hue: planHue(item), note: item.person && item.kind !== 'birthday' ? nameOf(item.person) : KINDS[item.kind],
        past: day === S.today && !!item.time && item.time < clockWords(n), plan: true
      });
    });
    return out.sort(function (a, b) { return a.time < b.time ? -1 : a.time > b.time ? 1 : 0; });
  }
  function clockWords(n) { return ('0' + n.hour).slice(-2) + ':' + ('0' + n.minute).slice(-2); }
  function dayRow(x, remove) {
    return h('div.row', { 'class': x.past ? 'past' : '' },
      h('span.when', null, x.time || 'All day'), h('i.dot', { style: 'background:' + x.hue }),
      h('span.grow', null, h('b', null, x.title), x.note || x.end ? h('span.soft.small', null, x.end ? 'until ' + x.end : x.note) : null),
      remove && x.id ? button('Remove', function () { remove(x); }) : null);
  }

  // ── the sky: the one picture, and it tells the time ──

  function drawSky() {
    var n = houseNow(), t = n.hour + n.minute / 60;
    var night = t < 6 || t >= 21, W = 320;
    var look = night ? ['#0b1030', '#2b2f6b', '#1d2350', '#141a3f', '#fff']
      : t < 9 ? ['#ffb37a', '#ffe3a3', '#6fae8f', '#2f6f68', '#17202e']
      : t < 17 ? ['#58b4f5', '#c9ebff', '#58bd8b', '#1f7f66', '#17202e']
      : ['#5a3f9e', '#ff9471', '#59407f', '#33285c', '#fff'];
    // Up at 6, highest at 13:30, down at 21; the moon has the other nine hours.
    var along = night ? ((t + 3) % 24) / 9 : (t - 6) / 15;
    var x = 40 + along * (W - 80), y = 400 - Math.sin(along * Math.PI) * 130;
    // Held upright the panel is a wide strip, so it shows the horizon only.
    el.scene.setAttribute('viewBox', window.innerWidth <= 820 ? '-140 372 700 192' : '0 0 320 768');
    var stars = '';
    if (night) for (var i = 0; i < 34; i++) stars += '<circle cx="' + (i * 97 % 320) + '" cy="' + (i * 61 % 470) + '" r="' + (i % 3 ? 1.1 : 1.9) + '" fill="#fff" opacity=".8"/>';
    var lit = night || t >= 17 ? '#ffd057' : '#eaf6ff';
    el.scene.innerHTML =
      '<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + look[0] + '"/><stop offset=".78" stop-color="' + look[1] + '"/></linearGradient></defs>' +
      '<rect x="-400" width="1200" height="768" fill="url(#g)"/>' + stars +
      (night ? '<path transform="translate(' + x + ' ' + y + ')" d="M8-33A34 34 0 1 0 33 8 27 27 0 1 1 8-33Z" fill="#f4f1dc"/>'
        : '<circle cx="' + x + '" cy="' + y + '" r="34" fill="' + (t >= 17 ? '#ffd9a0' : '#fff3b8') + '"/>') +
      '<path d="M0 520C70 452 130 470 190 508S290 520 320 476C400 380 560 540 800 470V768H-400V500C-260 440-80 590 0 520Z" fill="' + look[2] + '"/>' +
      '<g transform="translate(196 446)"><path d="M0 34 34 4 68 34V84H0Z" fill="#fff"/><path d="M34 4 68 34V84H40Z" fill="#d9e2ee"/><path d="M-8 38 34 0 76 38 70 44 34 12-2 44Z" fill="#e4573d"/>' +
      '<rect x="10" y="44" width="15" height="15" rx="2" fill="' + lit + '"/><rect x="44" y="44" width="15" height="15" rx="2" fill="' + lit + '"/><path d="M28 84V62h13v22Z" fill="#2447d6"/></g>' +
      '<path d="M0 560C90 508 170 560 230 548S300 520 320 528C420 570 600 500 800 540V768H-400V540C-280 600-80 610 0 560Z" fill="' + look[3] + '"/>';
    document.body.className = night ? 'night' : '';
    document.documentElement.style.setProperty('--sky-ink', look[4]);
    document.documentElement.style.background = night ? '#10151f' : '#fff';

    var next = null, dinner = null, weather = null;
    if (S.panel) {
      next = dayList(S.today).filter(function (e) { return e.time && !e.past; })[0];
      dinner = (S.panel.blocks.grocery && S.panel.blocks.grocery.dinner || []).filter(function (d) { return d.day === S.today; })[0];
      weather = S.panel.blocks.map && S.panel.blocks.map.weather && S.panel.blocks.map.weather.now;
    }
    fill(el['sky-words'],
      h('div.clock', null, clockWords(n)),
      h('div.date', null, dayWords(n.day, true)),
      weather && !weather.stale && typeof weather.temperature === 'number' ? h('div.sky-weather', null, Math.round(weather.temperature) + '° ' + String(weather.condition || '').replace(/[-_]/g, ' ')) : null,
      S.lost ? h('div.next', null, h('span', null, 'Not connected'), h('b', null, 'The home computer is not answering')) : [
        next && h('div.next', null, h('span', null, 'Next, ' + next.time), h('b', null, next.title)),
        dinner && h('div.next', null, h('span', null, 'Dinner'), h('b', null, dinner.dish))
      ]);
  }

  // ── today ──

  function todayView() {
    var on = dayList(S.today), soon = [], ahead = P.between(plans(), P.shift(S.today, 1), P.shift(S.today, 35)), day, i;
    for (i = 1; i <= 35; i++) {
      day = P.shift(S.today, i);
      (ahead[day] || []).filter(function (x) { return x.kind !== 'weekly' && !(x.kind === 'date' && x.from < day); })
        .forEach(function (x) { soon.push([day, planWords(x), planHue(x)]); });
      if (i <= 7) eventsOn(day).filter(function (e) { return (e.start_date || dayAt(e.start)) === day; })
        .forEach(function (e) { soon.push([day, e.title, ALL]); });
    }
    var kids = S.panel.blocks.tasks ? S.panel.blocks.tasks.lists : [];
    var needs = S.shop ? S.shop.items : [];
    return h('div.today', null,
      h('div', null,
        h('section', null, h('h2', null, 'Today'), on.length ? on.map(function (x) { return dayRow(x); }) : h('p.empty', null, 'Nothing planned. Enjoy it.')),
        h('section', null, h('h2', null, 'Coming up'),
          soon.length ? soon.slice(0, 6).map(function (x) {
            return h('div.row', null, h('span.when', { style: 'width:104px' }, away(x[0])), h('i.dot', { style: 'background:' + x[2] }), h('span.grow', null, h('b', null, x[1])));
          }) : h('p.empty', null, 'Nothing in the next five weeks.'))),
      h('div', null,
        h('section', null, h('h2', null, 'Chores'), kids.length ? kids.map(function (k) {
          var done = k.items.filter(function (t) { return t.done; }).length, of = k.items.length;
          return h('button.kid', { type: 'button', onclick: function () { openChores(k.id); } },
            h('span.face', { style: 'background:' + hueOf(k.id) }, k.name.charAt(0)),
            h('span', { style: 'flex:1' }, h('b', null, k.name), h('div.bar', null, h('i', { style: 'width:' + (of ? done / of * 100 : 0) + '%;background:' + hueOf(k.id) }))),
            h('span.count', null, of ? done === of ? 'Done' : done + ' of ' + of : 'None'));
        }) : h('p.empty', null, 'No children in the family file yet.')),
        h('section', null, h('h2', null, 'Shopping'),
          h('button', { type: 'button', style: 'width:100%;min-height:48px', onclick: function () { go('shopping'); } },
            needs.length ? needs.slice(0, 5).map(function (x) { return x.name; }).join(', ') + (needs.length > 5 ? ' and ' + (needs.length - 5) + ' more' : '') : h('span.soft', null, 'The list is empty. Tap to add.')))));
  }

  // ── calendar ──

  function stepMonth(n) {
    var y = +S.month.slice(0, 4), m = +S.month.slice(5) - 1 + n;
    S.month = P.key(y + Math.floor(m / 12), ((m % 12) + 12) % 12 + 1, 1).slice(0, 7);
    S.day = S.month === S.today.slice(0, 7) ? S.today : S.month + '-01';
    render();
    loadMonth(S.month);
  }
  /** One month's table. `cell(day)` draws the inside of a day. */
  function monthTable(y, m, look, letters, cell) {
    var rows = P.weeks(y, m);
    return h('table', { 'class': look + (rows.length > 5 ? ' six' : '') },
      h('thead', null, h('tr', null, WEEK.map(function (d) { return h('th', null, DAYS[d].slice(0, letters)); }))),
      h('tbody', null, rows.map(function (row) { return h('tr', null, row.map(function (day) { return cell(day) || h('td'); })); })));
  }
  function calendarView() {
    var y = +S.month.slice(0, 4), m = +S.month.slice(5), planned = P.between(plans(), S.month + '-01', P.key(y, m, P.monthLength(y, m)));
    var kept = S.months[S.month] && S.months[S.month].kept;
    var canAdd = S.day >= S.today && P.daysBetween(S.today, S.day) <= 60;
    var list = dayList(S.day, planned[S.day] || []);
    return h('div', null,
      h('div.head', null, h('h1', null, MONTHS[m - 1] + ' ' + y),
        button('Today', function () { S.month = S.today.slice(0, 7); S.day = S.today; render(); }),
        button('‹', function () { stepMonth(-1); }, 'round'), button('›', function () { stepMonth(1); }, 'round')),
      monthTable(y, m, 'month', 3, function (day) {
        if (!day) return null;
        var on = dayList(day, planned[day] || []), room = on.length > 3 ? 2 : 3;
        return h('td', null, h('button.day', {
          type: 'button', 'aria-label': dayWords(day, true) + ', ' + many(on.length, 'plan'), 'class': (day === S.day ? 'on ' : '') + (day === S.today ? 'now' : ''),
          onclick: function () { S.day = day; render(); }
        }, h('b', null, +day.slice(8)), on.slice(0, room).map(function (x) {
          return h('span.chip', { style: painted(x.hue) }, x.title);
        }), on.length > room ? h('div.more', null, (on.length - room) + ' more') : null));
      }),
      h('section.agenda', null,
        h('div.head', { style: 'margin:0' }, h('h2', { style: 'flex:1' }, dayWords(S.day, true)), canAdd ? button('Add event', addEvent, 'main') : null),
        list.length ? list.map(function (x) { return dayRow(x, removeEvent); }) : h('p.empty', null, 'Nothing planned.'),
        kept && S.day > kept.to ? h('p.soft.small', null, 'Events reach ' + dayWords(kept.to) + '. For later dates, a parent can add a plan under Year.') : null));
  }
  function addEvent() {
    var f = form('Add an event', [
      ['title', 'What is it?', 'text', ''], ['day', 'Day', 'date', S.day],
      ['all', 'When', 'pick', [['no', 'At a time'], ['yes', 'All day']], 'no'],
      ['start', 'Starts', 'time', '16:00', 'half'], ['end', 'Ends', 'time', '17:00', 'half']
    ], 'Add', function (v, fail) {
      if (!v.title) return fail('Give it a name.');
      if (v.all === 'no' && v.end <= v.start) return fail('The end comes after the start.');
      var body = { key: null, title: v.title, day: v.day, all_day: v.all === 'yes' };
      if (v.all === 'no') { body.start = v.start; body.end = v.end; }
      // One key for this event however often it is sent, so a repeated tap adds it once.
      body.key = f.key;
      askWho('Who is adding it?', people(), function (pass) {
        call('/m/calendar/wall/events', 'POST', body, pass).then(function (answer) {
          closeSheet();
          S.day = v.day; S.month = v.day.slice(0, 7);
          toast(answer.words || 'Added.');
          return Promise.all([loadPanel(), loadMonth(S.month)]);
        }).catch(complain);
      });
    });
    f.key = uuidKey();
  }
  /** Only events added here: whoever added one, or a parent, takes it off. */
  function removeEvent(x) {
    askWho('Who is removing ' + x.title + '?', people(), function (pass) {
      call('/m/calendar/wall/events/' + encodeURIComponent(x.id), 'DELETE', undefined, pass).then(function (answer) {
        closeSheet();
        toast(answer.words || 'Removed.');
        return Promise.all([loadPanel(), loadMonth(S.month)]);
      }).catch(complain);
    });
  }
  function uuidKey() {
    var b = randomKey();
    return b.slice(0, 8) + '-' + b.slice(8, 12) + '-4' + b.slice(13, 16) + '-a' + b.slice(17, 20) + '-' + b.slice(20);
  }

  // ── chores ──

  function openChores(id) {
    var kid = S.panel.blocks.tasks.lists.filter(function (k) { return k.id === id; })[0];
    askPin(id, kid.name, function (pass) {
      S.pass = pass; S.kid = id; S.view = 'chores';
      closeSheet();
      loadList();
    });
  }
  function endPass() {
    if (S.pass) call('/m/tasks/close', 'DELETE', undefined, S.pass).catch(function () { /* it runs out by itself in a minute */ });
    S.pass = S.list = S.rewards = S.kid = null;
  }
  function passFailed(e) {
    complain(e);
    if (e.status === 403) { S.pass = null; endPass(); render(); }
  }
  function loadList() {
    var pass = S.pass;
    return Promise.all([call('/m/tasks/list', 'GET', undefined, pass), call('/m/tasks/koin/shop', 'GET', undefined, pass).catch(function () { return null; })])
      .then(function (a) { if (S.pass === pass) { S.list = a[0]; S.rewards = a[1]; render(); } }).catch(passFailed);
  }
  function choresView() {
    var lists = S.panel.blocks.tasks ? S.panel.blocks.tasks.lists : [];
    if (S.pass && S.list) return choreList();
    return h('div', null, h('div.head', null, h('h1', null, 'Chores')),
      lists.length ? h('div.people', null, lists.map(function (k) {
        var left = k.items.filter(function (t) { return !t.done; }).length;
        return h('button.person', { type: 'button', style: 'background:' + hueOf(k.id), onclick: function () { openChores(k.id); } },
          h('strong', null, k.name), h('span', null, k.koin ? many(k.koin.balance, 'coin') : ''),
          h('em', null, left || (k.items.length ? '✓' : '0')), h('span', null, left ? 'left today' : k.items.length ? 'All done' : 'Nothing today'));
      })) : h('p.empty', null, 'Add children to the family file to give them chores.'));
  }
  function choreList() {
    var items = S.list.items || (S.list.today && S.list.today.items) || [], shop = S.rewards;
    return h('div', { style: '--who:' + hueOf(S.kid) },
      h('div.head', null, h('span.face', { style: 'margin:0;background:' + hueOf(S.kid) }, (nameOf(S.kid) || '?').charAt(0)), h('h1', null, nameOf(S.kid)),
        shop ? h('b', null, many(shop.balance, 'coin')) : null, button('Finished', function () { endPass(); go('today'); })),
      h('div.two', null,
        h('div', null, items.map(function (t) {
          return h('button.tick', { type: 'button', 'aria-pressed': String(t.done), 'class': t.done ? 'done' : '', onclick: function () { tick(t); } },
            boxFor(t.done), h('span.name', null, t.name, h('span.soft.small', { style: 'display:block;font-weight:500' }, { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening', anytime: 'Any time' }[t.part])),
            t.pays ? h('span.count', null, '+' + t.pays) : null);
        }), items.length ? null : h('p.empty', null, 'Nothing today.')),
        shop ? h('div', null, h('h2', null, 'Rewards'), shop.items.map(function (r) {
          return h('div.row', null, h('span.grow', null, h('b', null, r.name), h('span.soft.small', null, many(r.price, 'coin'))),
            r.asked ? h('span.count', null, 'Asked') : r.can ? button('Ask', function () { askFor(r); }) : h('span.count', null, r.more ? r.more + ' more' : ''));
        }), shop.items.length ? h('p.soft.small', { style: 'margin-top:10px' }, 'A parent says yes on their phone.') : h('p.empty', null, 'No rewards set up yet.')) : null));
  }
  function boxFor(done) {
    var box = h('span.box');
    if (done) box.innerHTML = '<svg width="34" height="34" viewBox="0 0 34 34"><path d="M9 18l5.5 5.5L25 12" fill="none" stroke="#17202e" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    return box;
  }
  function tick(t) {
    if (t.busy) return;
    t.busy = true;
    t.done = !t.done;
    render();
    call('/m/tasks/marks', 'POST', { task_id: t.id, user_id: S.kid, part: t.part, day: t.day, done: t.done }, S.pass)
      .then(loadList, function (e) { t.busy = false; t.done = !t.done; render(); passFailed(e); }).then(loadPanel);
  }
  function askFor(r) {
    call('/m/tasks/koin/requests', 'POST', { item_id: r.id, request_key: randomKey(), price: r.price, name: r.name }, S.pass)
      .then(function (a) { if (a.shop) S.rewards = a.shop; toast('Asked for ' + r.name + '.'); render(); }).catch(passFailed);
  }

  // ── shopping ──

  function shoppingView() {
    var items = S.shop ? S.shop.items : [];
    var input = h('input', { type: 'text', placeholder: 'Milk', 'aria-label': 'Add to the shopping list', maxlength: 60, autocapitalize: 'sentences', id: 'shop-add' });
    return h('div', null, h('div.head', null, h('h1', null, 'Shopping'), h('span.soft', null, many(items.length, 'thing'))),
      h('form.add', {
        onsubmit: function (e) {
          e.preventDefault();
          var name = input.value.trim();
          if (!name) return;
          call('/m/grocery/items', 'POST', { name: name }).then(loadShop).then(function () {
            render();
            var again = document.getElementById('shop-add');
            if (again) again.focus();
          }).catch(complain);
        }
      }, input, h('button.btn.main', { type: 'submit' }, 'Add')),
      items.length ? h('ul.list2', null, items.map(function (x) {
        return h('li', null, h('button.tick', { type: 'button', onclick: function () { gotIt(x); } }, boxFor(false), h('span.name', null, x.name), x.qty_note ? h('span.count', null, x.qty_note) : null));
      })) : h('p.empty', null, 'Nothing needed.'));
  }
  function gotIt(x) {
    call('/m/grocery/items/' + encodeURIComponent(x.id) + '/done', 'POST').then(function (state) {
      S.shop = state;
      render();
      toast('Got ' + x.name + '.', 'Put back', function () {
        call('/m/grocery/items/' + encodeURIComponent(x.id) + '/undo', 'POST').then(function (s) { S.shop = s; render(); }).catch(complain);
      });
    }).catch(complain);
  }

  // ── the year ──

  function yearGrid(y, big) {
    var planned = P.between(plans(), y + '-01-01', y + '-12-31');
    return h('div.year', null, MONTHS.map(function (name, i) {
      var month = P.key(y, i + 1, 1).slice(0, 7);
      return h(big ? 'div.mini' : 'button.mini', {
        type: big ? undefined : 'button', 'class': month === S.today.slice(0, 7) ? 'now' : '',
        onclick: big ? undefined : function () { S.month = month; S.day = month === S.today.slice(0, 7) ? S.today : month + '-01'; go('calendar'); loadMonth(month); }
      }, h('h3', null, name), monthTable(y, i + 1, '', 1, function (day) {
        if (!day) return null;
        var hues = [];
        var on = planned[day] || [], is = function (kind) { return on.some(function (x) { return x.kind === kind; }); };
        on.forEach(function (x) { var c = planHue(x); if (c !== BILL && c !== BDAY && hues.indexOf(c) < 0 && hues.length < 3) hues.push(c); });
        if (is('birthday')) hues = [BDAY];
        // Half a cell of the strong blue would hide the number, so a shared day takes its light one.
        if (hues.length > 1) hues = hues.map(function (c) { return c === ALL ? '#9db4ff' : c; });
        var stops = hues.map(function (c, n) { return c + ' ' + n / hues.length * 100 + '%,' + c + ' ' + (n + 1) / hues.length * 100 + '%'; });
        return h('td', {
          'class': (is('birthday') ? 'bday ' : '') + (is('bill') ? 'bill ' : '') + (day === S.today ? 'today-cell' : ''),
          style: hues.length === 1 ? painted(hues[0]) : hues.length ? 'color:var(--mark);background:linear-gradient(90deg,' + stops.join(',') + ')' : undefined
        }, +day.slice(8));
      }));
    }));
  }
  /** What each mark means, only for what is there. */
  function keyRow(y) {
    var seen = {};
    plans().forEach(function (x) {
      for (var m = 1; m <= 12; m++) if (Object.keys(P.between([x], P.key(y, m, 1), P.key(y, m, P.monthLength(y, m)))).length) { seen[planHue(x)] = 1; return; }
    });
    var out = people().map(function (p) { return [hueOf(p.id), p.name, '']; }).concat([[ALL, 'Everyone', ''], [BDAY, 'Birthday', 'bday'], [BILL, 'Bill', 'bill']]);
    return h('div.key', null, out.filter(function (x) { return seen[x[0]]; }).map(function (x) {
      return h('span', null, h('i', { 'class': x[2], style: x[2] === 'bill' ? undefined : 'background:' + x[0] }), x[1]);
    }));
  }
  function goalCard(g) {
    var share = Math.min(1, g.saved / g.target), full = Math.floor(share * 50), squares = [], left = g.target - g.saved, i;
    for (i = 0; i < 50; i++) squares.push(h('i', { 'class': i < full ? 'full' : '' }));
    var months = g.by ? Math.max(1, Math.ceil(P.daysBetween(S.today, g.by) / 30.44)) : 0;
    return h('div.goal', null, h('h2', null, g.title), h('b', null, money(g.saved)),
      h('p.soft', null, left <= 0 ? 'You made it to ' + money(g.target) + '.' : 'of ' + money(g.target) +
        (g.by ? g.by > S.today ? ', about ' + money(Math.ceil(left / months)) + ' a month until ' + dayWords(g.by).slice(4) + ' ' + g.by.slice(0, 4) : ', due ' + dayWords(g.by) : '')),
      h('div.squares', null, squares), h('p.soft.small', null, 'Each square is ' + (g.target >= 50 ? money(Math.round(g.target / 50)) : 'a fiftieth') + '.'));
  }
  function goals() { return S.plan.items.filter(function (x) { return x.kind === 'goal'; }); }
  function yearView() {
    var head = h('div.head', null, h('div.picks', { style: 'flex:1' }, [['plans', 'Year'], ['savings', 'Savings'], ['edit', 'All plans']].map(function (t) {
      return h('button', { type: 'button', 'aria-pressed': String(S.part === t[0]), onclick: function () { S.part = t[0]; render(); } }, t[1]);
    })), button('Add plan', function () { chooseKind(); }, 'main'));
    var body;
    if (S.part === 'plans') {
      body = [h('div.head', null, button('‹', function () { S.year--; render(); }, 'round'), h('h1', { style: 'flex:none' }, S.year), button('›', function () { S.year++; render(); }, 'round'),
        h('div.keys', null, keyRow(S.year)), button('Print', printPlanner)), yearGrid(S.year)];
    }
    else if (S.part === 'savings') {
      body = goals().length ? h('div.goals', null, goals().map(function (g) {
        var card = goalCard(g);
        card.appendChild(h('div', { style: 'margin-top:12px' }, button('Add money', function () { addMoney(g); })));
        return card;
      })) : h('p.empty', null, 'Nothing yet. Add a plan and choose “Saving for”.');
    } else {
      body = S.plan.items.length ? S.plan.items.map(function (x) {
        return h('button.row', { type: 'button', onclick: function () { editPlan(x); } }, h('i.dot', { style: 'background:' + planHue(x) }),
          h('span.grow', null, h('b', null, x.title), h('span.soft.small', null, about(x))), h('span.count', null, 'Change'));
      }) : h('p.empty', null, 'Add what happens every week, birthdays, bills, holidays and what you are saving for.');
      if (S.plan.birthdays.length) body = [body, h('p.soft.small', { style: 'margin-top:14px' }, 'The family’s own birthdays come from the family file: ' + S.plan.birthdays.map(function (b) { return b.title; }).join(', ') + '.')];
    }
    return h('div', null, head, body);
  }
  function yearDay(day) { return dayWords(day).slice(4) + ' ' + day.slice(0, 4); }
  function about(x) {
    var who = x.person ? nameOf(x.person) : null, until = x.until ? ' until ' + yearDay(x.until) : '';
    if (x.kind === 'weekly') {
      return [WEEK.filter(function (d) { return x.days.indexOf(d) >= 0; }).map(function (d) { return DAYS[d].slice(0, 3); }).join(', ') + (x.time ? ' at ' + x.time : ''),
        'from ' + yearDay(x.from) + until, who].filter(Boolean).join(', ');
    }
    if (x.kind === 'birthday') return x.day + ' ' + MONTHS[x.month - 1];
    if (x.kind === 'bill') return (x.every === 1 ? 'Every month' : x.every === 12 ? 'Once a year, ' + MONTHS[+x.from.slice(5, 7) - 1] : 'Every ' + x.every + ' months from ' + MONTHS[+x.from.slice(5, 7) - 1]) + ' on day ' + x.day + (x.amount === null ? '' : ', ' + money(x.amount)) + until;
    if (x.kind === 'date') return (x.from === x.until ? yearDay(x.from) : yearDay(x.from) + ' to ' + yearDay(x.until)) + (who ? ', ' + who : '');
    return money(x.saved) + ' of ' + money(x.target) + (x.by ? ' by ' + yearDay(x.by) : '');
  }

  function chooseKind() {
    openSheet(h('div.card', null, h('h1', null, 'What kind of plan?'), Object.keys(KINDS).map(function (k) {
      return h('button.row', { type: 'button', onclick: function () { editPlan(null, k); } }, h('span.grow', null, h('b', null, KINDS[k])));
    }), h('div.foot', null, button('Cancel', closeSheet))));
  }
  function amount(v) { return v === '' ? null : Math.round(Number(String(v).replace(/[£,\s]/g, ''))); }
  function editPlan(old, kind) {
    var x = old || { kind: kind, title: '' }, today = S.today, fields = [['title', { weekly: 'What happens?', birthday: 'Whose birthday?', bill: 'Which bill?', date: 'What is it?', goal: 'What are you saving for?' }[x.kind], 'text', x.title]];
    var who = [['', 'Everyone']].concat(people().map(function (p) { return [p.id, p.name]; }));
    if (x.kind === 'weekly') {
      fields.push(['days', 'Which days?', 'days', x.days || []], ['time', 'Time, if it has one', 'time', x.time || '', 'half'],
        ['from', old ? 'New days start' : 'Starts', 'date', old ? (old.from > today ? old.from : today) : today, 'half'], ['until', 'Last day, if it ends', 'date', x.until || ''], ['person', 'Who for?', 'pick', who, x.person || '']);
    }
    if (x.kind === 'birthday') fields.push(['date', 'Day and month', 'date', old ? P.key(2024, x.month, x.day) : '']);
    if (x.kind === 'bill') {
      fields.push(['amount', 'Amount in pounds, if you want it shown', 'number', x.amount === null || x.amount === undefined ? '' : x.amount],
        ['from', 'First payment', 'date', old ? P.key(+x.from.slice(0, 4), +x.from.slice(5, 7), Math.min(x.day, P.monthLength(+x.from.slice(0, 4), +x.from.slice(5, 7)))) : '', 'half'], ['until', 'Last payment, if it ends', 'date', x.until || '', 'half'],
        ['every', 'How often?', 'pick', [['1', 'Monthly'], ['3', 'Every 3 months'], ['6', 'Every 6 months'], ['12', 'Yearly']], String(x.every || 1)]);
    }
    if (x.kind === 'date') fields.push(['from', 'First day', 'date', x.from || today, 'half'], ['until', 'Last day', 'date', x.until || today, 'half'], ['person', 'Who for?', 'pick', who, x.person || '']);
    if (x.kind === 'goal') fields.push(['target', 'How much, in pounds?', 'number', x.target || '', 'half'], ['saved', 'Saved so far', 'number', x.saved || 0, 'half'], ['by', 'By when, if there is a date', 'date', x.by || '']);
    form(old ? 'Change ' + old.title : KINDS[x.kind], fields, 'Save', function (v, fail) {
      var item = { kind: x.kind, title: v.title }, saves;
      if (!v.title) return fail('Give it a name.');
      if ((v.from === '' && x.kind !== 'goal') || v.date === '') return fail('Choose a date.');
      if (v.until && v.until < v.from) return fail('The last day comes after the first.');
      if (x.kind === 'weekly') {
        if (!v.days.length) return fail('Choose at least one day of the week.');
        item.days = v.days; item.time = v.time || null; item.until = v.until || null; item.person = v.person || null; item.from = v.from;
      } else if (x.kind === 'birthday') {
        item.month = +v.date.slice(5, 7); item.day = +v.date.slice(8, 10);
      } else if (x.kind === 'bill') {
        item.day = +v.from.slice(8, 10); item.from = v.from.slice(0, 8) + '01'; item.every = +v.every; item.until = v.until || null; item.amount = amount(v.amount);
        // "The 31st" shown as the 28th in February is still the 31st unless the date was changed.
        if (old && v.from === fields[2][3]) item.day = old.day;
      } else if (x.kind === 'date') {
        item.from = v.from; item.until = v.until || v.from; item.person = v.person || null;
      } else {
        item.target = amount(v.target); item.saved = amount(v.saved) || 0; item.by = v.by || null;
        if (!item.target) return fail('Say how much you are saving.');
      }
      if ([item.amount, item.target, item.saved].some(function (n) { return typeof n === 'number' && !(n >= 0); })) return fail('Amounts are whole pounds.');
      if (!old) saves = [['', 'POST', item]];
      else {
        saves = [['/' + old.id, 'PUT', item]];
        // New days: the weeks already past keep the old ones. A new name alone changes the plan throughout.
        if (x.kind === 'weekly' && v.from > old.from) {
          if (v.days.slice().sort().join() === old.days.join() && item.time === old.time && item.person === old.person) item.from = old.from;
          else {
            var split = P.changedFrom(old, item, v.from);
            delete split.keep.id;
            saves = [['', 'POST', split.item], ['/' + old.id, 'PUT', split.keep]];
          }
        }
      }
      savePlans(saves);
    }, old && function () { savePlans([['/' + old.id, 'DELETE']], 'Deleted ' + old.title + '.'); });
  }
  function savePlans(saves, words) {
    askWho('A parent’s PIN', people().filter(function (p) { return p.parent; }), function (pass) {
      saves.reduce(function (before, s) {
        return before.then(function () { return call('/m/calendar/planner' + s[0], s[1], s[2], pass); });
      }, Promise.resolve()).then(function (plan) { S.plan = plan; closeSheet(); toast(words || 'Saved.'); render(); })
        .catch(function (e) { complain(e); loadPlan().then(render, function () {}); });
    });
  }
  function addMoney(g) {
    form('Add money to ' + g.title, [['more', 'How much, in pounds?', 'number', '']], 'Add', function (v, fail) {
      var more = amount(v.more);
      if (!more || !(g.saved + more >= 0)) return fail('Type a whole number of pounds.');
      savePlans([['/' + g.id, 'PUT', { kind: 'goal', title: g.title, target: g.target, saved: g.saved + more, by: g.by }]], 'Added ' + money(more) + '.');
    });
  }

  // ── paper: the year, twelve months, a week with no dates, savings ──

  function printPlanner() {
    var y = S.year, page = function (title, body) { return h('div.sheet-page', null, h('h1', null, title), body); };
    fill(el.print, page(y, [keyRow(y), yearGrid(y, true)]),
      MONTHS.map(function (name, i) {
        var planned = P.between(plans(), P.key(y, i + 1, 1), P.key(y, i + 1, P.monthLength(y, i + 1)));
        return page(name + ' ' + y, monthTable(y, i + 1, 'month', 9, function (day) {
          return day && h('td', null, h('b', null, +day.slice(8)), (planned[day] || []).slice(0, 6).map(function (x) {
            return h('span.chip', { style: painted(planHue(x)) }, (x.time ? x.time + ' ' : '') + planWords(x));
          }));
        }));
      }),
      page('This week', h('div.week', null, WEEK.map(function (d) { return h('div', null, DAYS[d]); }), h('div', null, 'Notes'))),
      page('Savings', goals().length ? goals().map(function (g) { return goalCard(g); }) : [1, 2, 3].map(function () {
        var squares = [], i;
        for (i = 0; i < 50; i++) squares.push(h('i'));
        return h('div.goal', null, h('h2', null, 'Saving for ______________________  £________'), h('div.squares', null, squares));
      })));
    window.print();
  }

  // ── sheets: forms and PINs ──

  function openSheet(card) { el.toast.hidden = true; fill(el.sheet, card); el.sheet.hidden = false; el.sheet.scrollTop = 0; }
  function closeSheet() { el.sheet.hidden = true; fill(el.sheet); }
  el.sheet.onclick = function (e) { if (e.target === el.sheet) closeSheet(); };

  /** fields: [name, label, type, value] or [name, label, 'pick', options, chosen]; a last 'half' puts two side by side. */
  function form(title, fields, act, done, remove) {
    var get = {}, say = h('p.say', { role: 'alert' }), rows = [], pair = null, self = {};
    fields.forEach(function (f) {
      var name = f[0], node, chosen;
      if (f[2] === 'pick') {
        chosen = f[4];
        node = picker(f[3], function (v) { return v === chosen; }, function (v) { chosen = v; });
        get[name] = function () { return chosen; };
      } else if (f[2] === 'days') {
        chosen = f[3].slice();
        node = picker(WEEK.map(function (d) { return [d, DAYS[d].slice(0, 3)]; }), function (d) { return chosen.indexOf(d) >= 0; }, function (d) {
          if (chosen.indexOf(d) >= 0) chosen.splice(chosen.indexOf(d), 1); else chosen.push(d);
        });
        get[name] = function () { return chosen; };
      } else {
        node = h('input', { id: 'f-' + name, type: f[2] === 'number' ? 'text' : f[2], inputmode: f[2] === 'number' ? 'numeric' : undefined, maxlength: f[2] === 'text' ? 40 : undefined, autocomplete: 'off' });
        node.value = f[3];
        get[name] = function () { return node.value.trim(); };
      }
      var row = h('div', null, h('label', { 'for': 'f-' + name }, f[1]), node);
      if (f[f.length - 1] === 'half') {
        if (pair) { pair.appendChild(row); pair = null; } else { pair = h('div.pair', null, row); rows.push(pair); }
      } else { pair = null; rows.push(row); }
    });
    var card = h('form.card', {
      novalidate: '',
      oninput: function () { say.textContent = ''; },
      onsubmit: function (e) {
        e.preventDefault();
        var v = {}, k;
        for (k in get) v[k] = get[k]();
        say.textContent = '';
        done(v, function (words) { say.textContent = words; });
      }
    }, h('h1', null, title), rows, say, h('div.foot', null, remove ? button('Delete', remove, 'warn') : null, button('Cancel', closeSheet), h('button.btn.main', { type: 'submit' }, act)));
    openSheet(card);
    return self;
  }
  function picker(options, isOn, choose) {
    var box = h('div.picks');
    var draw = function () {
      fill(box, options.map(function (o) {
        return h('button', { type: 'button', 'aria-pressed': String(isOn(o[0])), onclick: function () { choose(o[0]); draw(); } }, o[1]);
      }));
    };
    draw();
    return box;
  }
  function askWho(title, from, then) {
    if (from.length === 1) return askPin(from[0].id, from[0].name, then, true);
    var held = el.sheet.firstChild;
    if (held) el.sheet.removeChild(held);
    var back = function () { if (held) openSheet(held); else closeSheet(); };
    openSheet(h('div.card', null, h('h1', null, title), h('div.people', { style: 'grid-template-columns:1fr 1fr' }, from.map(function (p) {
      return h('button.kid', { type: 'button', onclick: function () { fill(el.sheet); if (held) el.sheet.appendChild(held); askPin(p.id, p.name, then, true); } }, h('span.face', { style: 'background:' + hueOf(p.id) }, p.name.charAt(0)), h('b', null, p.name));
    })), h('div.foot', null, button('Back', back))));
  }
  /** Asks for a PIN, then hands over the pass it opens. `back` returns to the form underneath. */
  function askPin(id, name, then, back) {
    var pin = '', busy = false, dots = h('div.dots'), say = h('p.say', { role: 'alert' });
    var held = back ? el.sheet.firstChild : null;
    if (held) el.sheet.removeChild(held);
    var leave = function () { if (held) openSheet(held); else closeSheet(); };
    var draw = function () { fill(dots, [0, 1, 2, 3].map(function (i) { return h('i', { 'class': i < pin.length ? 'full' : '' }); })); };
    var press = function (n) {
      if (busy || pin.length === 4) return;
      pin += n; say.textContent = ''; draw();
      if (pin.length < 4) return;
      busy = true;
      call('/m/tasks/open', 'POST', { user_id: id, pin: pin }).then(function (a) {
        busy = false; pin = ''; draw();
        if (a.state === 'open') { if (held) openSheet(held); then(a.wall_session); return; }
        say.textContent = a.state === 'wait' ? 'Too many tries. Wait ' + a.wait_seconds + ' seconds.' : 'That is not the PIN.';
      }, function (e) { busy = false; pin = ''; draw(); say.textContent = e.message; });
    };
    draw();
    openSheet(h('div.card.pin', null, h('h1', null, name + '’s PIN'), dots,
      h('div.pad', null, [1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (n) { return h('button', { type: 'button', onclick: function () { press(n); } }, n); }),
        h('button.word', { type: 'button', onclick: leave }, 'Back'), h('button', { type: 'button', onclick: function () { press(0); } }, 0),
        h('button.word', { type: 'button', onclick: function () { if (!busy) { pin = pin.slice(0, -1); draw(); } } }, 'Delete')), say));
  }

  // ── home: lights, routines and music, through Home Assistant ──

  var BOARD = '/m/map/board';
  function gotHome(home) { S.home = home; S.homeSays = ''; if (S.view === 'home' && !typing()) render(); }
  function typing() { return document.activeElement && document.activeElement.tagName === 'INPUT'; }
  function loadHome() {
    return call(BOARD).then(gotHome, function (e) { S.homeSays = e.message; if (S.view === 'home' && !typing()) render(); });
  }
  /** One tap, one command: the button waits until the house has answered. */
  function tell(path, body, node) {
    if (node) node.disabled = true;
    return call(BOARD + path, 'POST', body).then(function (home) { gotHome(home); }, function (e) { complain(e); if (node) node.disabled = false; });
  }
  function lightTile(t) {
    var turns = t.kind === 'light' || t.kind === 'switch';
    return h('button.thing', {
      type: 'button', 'class': turns && t.on ? 'lit' : '', disabled: t.online ? undefined : '', 'aria-pressed': turns ? String(t.on) : undefined,
      onclick: function () { var at = this; tell('/press', turns ? { id: t.id, on: !t.on } : { id: t.id }, at).then(function () { if (!turns) at.disabled = false; }); if (!turns) toast(t.name + ' started.'); }
    }, h('b', null, t.name), h('span', null, !t.online ? 'Not answering' : turns ? (t.area ? t.area + (t.on ? ', on' : ', off') : t.on ? 'On' : 'Off') : 'Tap to start'));
  }
  function play(words, by) {
    var names = S.home.speakers.filter(function (s) { return s.id === S.to; });
    return call(BOARD + '/play', 'POST', { to: S.to, words: words, by: by || undefined }).then(function () {
      toast('Asked Alexa for ' + words + (names.length ? ' on ' + names[0].name : ' everywhere') + '.');
      setTimeout(loadHome, 4000);
    }).catch(complain);
  }
  function searchMusic(e) {
    e.preventDefault();
    var words = S.words.trim();
    if (!words) return;
    if (document.activeElement) document.activeElement.blur();
    S.found = { words: words, list: null, says: 'Looking…' }; render();
    call(BOARD + '/search?q=' + encodeURIComponent(words)).then(function (a) { return { words: words, list: a.found, says: a.found.length ? '' : 'Nothing by that name. Alexa may still know it.' }; },
      function (err) { return { words: words, list: [], says: err.message }; })
      .then(function (found) { if (S.found && S.found.words === words) { S.found = found; if (S.view === 'home') render(); } });
  }
  function song(words, by, first) {
    return h('li', null, h('button.row', { type: 'button', onclick: function () { play(words, by); } },
      h('span.grow', null, h('b', null, first ? 'Play “' + words + '”' : words), h('span.soft.small', null, first ? 'Alexa picks the best match' : by || 'Artist')), h('span.play', { 'aria-hidden': 'true' }, '▶\uFE0E')));
  }
  function playingRow(s) {
    var control = function (words, label, action, more) {
      return h('button.btn.round', { type: 'button', 'aria-label': label + ' on ' + s.name, onclick: function () { var b = { id: s.id, action: action }; if (more !== undefined) b.volume = more; tell('/control', b, this); } }, words);
    };
    var on = s.state === 'playing', can = function (k) { return s.can.indexOf(k) >= 0; };
    return h('div.player', null, h('div', null, h('b', null, s.title || s.name), h('span.soft.small', null, (s.title ? [s.artist, s.name].filter(Boolean).join(', ') : 'Nothing playing'))),
      h('div.keys2', null, on && can('pause') ? control('❚❚', 'Pause', 'pause') : !on && s.title && can('play') ? control('▶\uFE0E', 'Play', 'play') : null,
        can('next') && s.title ? control('⏭\uFE0E', 'Next', 'next') : null,
        s.volume === null ? null : [control('−', 'Quieter', 'volume', Math.max(0, s.volume - 10)), h('span.count', { style: 'margin:0 8px' }, s.volume), control('+', 'Louder', 'volume', Math.min(100, s.volume + 10))]));
  }
  function homeView() {
    var home = S.home;
    if (!home) return h('p.empty', null, S.homeSays || 'Asking the house…');
    if (!home.connected) return h('div', null, h('h1', null, 'Lights and music'), h('p.empty', null, 'These need Home Assistant on the home computer. The guide in burrow/README.md has the steps.'));
    var turns = function (t) { return t.kind === 'light' || t.kind === 'switch'; };
    var lights = home.things.filter(turns), routines = home.things.filter(function (t) { return !turns(t); });
    var speakers = home.speakers.filter(function (s) { return s.online; }), single = speakers.filter(function (s) { return !s.group; });
    if (S.to !== 'all' && !speakers.some(function (s) { return s.id === S.to; })) S.to = 'all';
    var box = h('input', { 'aria-label': 'Song, artist or playlist', placeholder: 'Song, artist or playlist', maxlength: 100, autocomplete: 'off', oninput: function () { S.words = this.value; } });
    box.value = S.words;
    return h('div', null, S.homeSays ? h('p.empty', { role: 'alert' }, S.homeSays) : null, h('div.today', null,
      h('div', null,
        routines.length ? h('section', null, h('h2', null, 'Routines'), h('div.things', null, routines.map(lightTile))) : null,
        lights.length ? h('section', null, h('h2', null, 'Lights'), h('div.things', null, lights.map(lightTile))) : null,
        home.things.length ? null : h('section', null, h('h2', null, 'Lights and routines'), h('p.empty', null, 'None chosen yet. In Home Assistant, give the ones you want here the label Board.'))),
      h('div', null, h('section', null, h('h2', null, 'Music'), !speakers.length ? h('p.empty', null, 'No Alexa speakers found. Add Alexa Devices in Home Assistant.') : [
        h('p.lab', { style: 'margin-top:0' }, 'Play on'),
        picker([['all', 'All speakers']].concat(speakers.map(function (s) { return [s.id, s.name]; })), function (v) { return v === S.to; }, function (v) { S.to = v; }),
        h('form.add', { onsubmit: searchMusic, style: 'margin-top:12px' }, box, h('button.btn.main', { type: 'submit' }, 'Search')),
        S.found ? h('ul', null, song(S.found.words, '', true), S.found.says ? h('li.empty', null, S.found.says) : null, (S.found.list || []).map(function (x) { return song(x.title, x.by); })) : null,
        h('div.head', { style: 'margin:22px 0 4px' }, h('h2', { style: 'flex:1;margin:0' }, 'Speakers'), button('Stop all', function () { tell('/control', { id: 'all', action: 'stop' }, this); })),
        single.map(playingRow)]))));
  }

  // ── loading and drawing ──

  function render() {
    fill(el.tabs, TABS.map(function (t) {
      return h('button', { type: 'button', 'aria-current': S.view === t[0] ? 'page' : undefined, onclick: function () { go(t[0]); } }, t[1]);
    }));
    drawSky();
    if (!S.panel) { fill(el.view, h('p.empty', null, S.lost ? 'Waiting for the home computer. The board comes back by itself.' : 'Opening…')); return; }
    fill(el.view, { today: todayView, calendar: calendarView, chores: choresView, shopping: shoppingView, home: homeView, year: yearView }[S.view]());
  }
  function go(view) {
    if (view !== 'chores' || S.view === 'chores') endPass();
    S.view = view;
    render();
    el.view.scrollTop = 0;
    if (view === 'calendar') loadMonth(S.month);
    if (view === 'home') { S.words = ''; S.found = null; loadHome(); }
  }
  function loadPanel() {
    return call('').then(function (panel) {
      S.panel = panel; S.lost = false; S.tz = panel.tz;
      newDay();
    }, function (e) { if (!e.status) S.lost = true; throw e; });
  }
  function loadShop() { return call('/m/grocery/state').then(function (s) { S.shop = s; }); }
  function loadPlan() { return call('/m/calendar/planner').then(function (p) { S.plan = p; }); }
  function loadMonth(month) {
    return call('/m/calendar/month?month=' + month).then(function (m) { S.months[month] = m; if (S.view === 'calendar' && S.month === month) render(); }).catch(function () { /* the next refresh asks again */ });
  }
  function newDay() {
    var today = houseNow().day;
    if (today === S.today) return;
    var following = !S.day || S.day === S.today;
    S.today = today;
    if (following) { S.day = today; S.month = today.slice(0, 7); }
    // From December the year worth planning is the next one.
    if (!S.year) S.year = +today.slice(0, 4) + (today.slice(5, 7) === '12' ? 1 : 0);
  }
  /** True while a redraw would take something out from under a finger or a keyboard. */
  function inUse() {
    var on = document.activeElement;
    return !el.sheet.hidden || !!S.pass || (on && on.tagName === 'INPUT');
  }
  function refresh() {
    var next = S.today && P.shift(S.today, 7).slice(0, 7);
    return loadPanel().then(function () {
      if (S.view === 'home') loadHome();
      var asks = [loadShop(), loadPlan(), loadMonth(S.today.slice(0, 7))];
      if (next && next !== S.today.slice(0, 7)) asks.push(loadMonth(next));
      return Promise.all(asks);
    }).catch(function () { /* drawn as not connected; asked again in half a minute */ }).then(function () { if (inUse()) drawSky(); else render(); });
  }

  document.addEventListener('touchstart', function () { S.seen = Date.now(); }, false);
  document.addEventListener('click', function () { S.seen = Date.now(); }, true);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
  setInterval(refresh, 30000);
  setInterval(function () {
    if (S.panel) newDay();
    drawSky();
    var idle = Date.now() - S.seen;
    if (S.pass && idle < 60000) call('/m/tasks/touch', 'POST', {}, S.pass).catch(passFailed);
    if (idle > IDLE_MS && (S.view !== 'today' || !el.sheet.hidden)) { closeSheet(); if (S.panel) { S.day = S.today; S.month = S.today.slice(0, 7); } go('today'); }
  }, 15000);
  render();
  refresh().then(refresh);
})();
