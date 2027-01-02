(() => {
  const $ = id => document.getElementById(id);
  const cfg = window.JOB_STATUS_CONFIG, db = supabase.createClient(cfg.url, cfg.key), DAY = 864e5;
  const num = v => v == null ? '—' : v.toLocaleString('en-IN');
  const one = v => v == null ? '—' : (Math.round(v * 10) / 10).toLocaleString('en-IN');
  const pct = v => v == null ? '—' : one(v) + '%';
  const utc = d => new Date(d + 'T00:00:00Z'), iso = t => new Date(t).toISOString().slice(0, 10), add = (d, n) => iso(utc(d).getTime() + n * DAY);
  const day = d => utc(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const short = (d, g) => utc(d).toLocaleDateString('en-GB', g === 'month' ? { month: 'short', year: '2-digit', timeZone: 'UTC' } : { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const bucket = (d, g) => g === 'day' ? d : g === 'month' ? d.slice(0, 7) + '-01' : add(d, -((utc(d).getUTCDay() + 6) % 7));
  const span = (a, b) => Math.round((utc(b) - utc(a)) / DAY) + 1, step = (k, g) => g === 'day' ? add(k, 1) : g === 'month' ? bucket(add(k, 32), g) : add(k, 7);
  const keysFor = (a, b, g) => { const o = []; for (let k = bucket(a, g); k <= b; k = step(k, g)) o.push(k); return o; };
  // from and date are the first and last day shown
  const S = { from: null, date: null, page: 'summary', grain: 'month', msgs: 50, apps: 100, days: 30, did: 50, target: '', open: new Set() };
  let data = null, firstApp = null, first = null, last = null, userId = null, trackedFrom = null;

  const clamp = x => x < first ? first : x > last ? last : x, rangeText = () => S.from === S.date ? day(S.date) : day(S.from) + ' to ' + day(S.date);

  async function all(table, order) {              // Supabase returns at most 1,000 rows a request
    const rows = [];
    for (let from = 0; ; from += 1000) {
      let q = db.from(table).select('*'); for (const c of order) q = q.order(c);
      const { data: page, error } = await q.range(from, from + 999);
      if (error) throw error;
      rows.push(...page); if (page.length < 1000) return rows;
    }
  }

  async function load() {
    $('message').textContent = 'Loading…'; for (const p of ['bar', 'summary', 'details']) $(p).hidden = true;
    try {
      const [apps, status, events, daily, messages, todo, ints, rounds, target_companies, target_roles] = await Promise.all([
        all('job_applications', ['applied_on', 'id']), all('job_status_daily', ['status_date', 'application_id']), all('application_events', ['event_date', 'application_id', 'event']),
        all('naukri_daily_applies', ['applied_on']), all('recruiter_messages', ['received_on', 'id']), all('todo_items', ['opened_on', 'item']),
        all('interview_processes', ['id']), all('interview_rounds', ['held_on', 'process_id', 'label']), all('target_companies', ['name']), all('target_roles', ['name'])]);
      data = { target_companies, target_roles, apps, status, daily, messages, todo, ints: ints.map(i => ({ ...i, rounds: rounds.filter(r => r.process_id === i.id).sort((a, b) => a.held_on.localeCompare(b.held_on) || (a.round_no || 0) - (b.round_no || 0)) })) };
      const by = new Map(apps.map(a => [a.id, a])); for (const a of apps) a.ev = {};
      for (const e of events) if (by.has(e.application_id)) by.get(e.application_id).ev[e.event] = e.event_date;
      for (const i of data.ints) { const r = i.rounds.find(r => r.attended), a = by.get(i.application_id); if (r && a) a.ev.interviewed = r.held_on; }
      // nobody reports views of a referred application, so the company's first email, interview or rejection counts as the view
      for (const a of by.values()) if (a.channel === 'Referred' && !a.ev.viewed) { const on = [a.ev.emailed, a.ev.interviewed, a.ev.rejected].filter(Boolean).sort()[0]; if (on) a.ev.viewed = on; }
    } catch (e) { $('message').textContent = 'The data could not be loaded: ' + e.message; return; }
    const dates = [...data.apps.map(a => a.applied_on), ...data.daily.map(d => d.applied_on), ...data.status.map(s => s.status_date), ...data.messages.map(m => m.received_on)].sort();
    if (!dates.length) { $('message').textContent = 'No data to show. Either nothing is saved yet, or this account is not on the viewer list.'; return; }
    first = dates[0]; last = dates[dates.length - 1]; firstApp = [...data.apps.map(a => a.applied_on), ...data.daily.map(r => r.applied_on)].sort()[0] || first; trackedFrom = data.apps.filter(a => a.tracked).map(a => a.applied_on).sort()[0] || last;
    $('message').textContent = ''; $('bar').hidden = false; for (const i of ['from', 'date']) { $(i).min = first; $(i).max = last; }
    const [p, a, b] = location.hash.slice(1).split('/'), ok = x => /^\d{4}-\d\d-\d\d$/.test(x || '') && x >= first && x <= last;
    S.page = p === 'details' ? 'details' : 'summary'; S.date = ok(b) ? b : last; S.from = ok(a) && ok(b) && a <= b ? a : clamp(add(S.date, -29));
    render();
  }

  // ---- figures as they stood at the end of date d
  const LI_RESUME_TO = '2025-11-04';   // the last weekly LinkedIn email that listed resume downloads
  const has = (a, e, d) => a.ev[e] && a.ev[e] <= d;
  const viewed = (a, d) => ['viewed', 'resume_viewed', 'contact_viewed', 'shortlisted'].some(e => has(a, e, d));
  const shortlisted = (a, d) => has(a, 'shortlisted', d);
  const resume = (a, d) => has(a, 'resume_viewed', d);
  const contacted = (a, d) => has(a, 'contact_viewed', d) || has(a, 'emailed', d) || has(a, 'interviewed', d);
  const LABEL = { Naukri: 'Naukri Easy Apply', 'Naukri Direct': 'Naukri-Company', LinkedIn: 'LinkedIn Easy Apply', Referred: 'Referred', Others: 'Others' };
  const msgChannel = m => m.source === 'Naukri' ? 'Naukri' : m.source === 'Referral' ? 'Referred' : 'Others';
  const fits = x => !$('fit').value || x.relevant === ($('fit').value === 'yes');
  const through = m => fits(m) && (!$('channel').value || ($('channel').value === 'LinkedIn' ? m.source === 'LinkedIn' : msgChannel(m) === $('channel').value));
  const picked = () => data.apps.filter(a => fits(a) && (!$('channel').value || a.channel === $('channel').value) && (!$('by').value || a.sent_by === $('by').value));
  const dailyOn = () => ['', 'Naukri'].includes($('channel').value) && $('by').value !== 'Claude' && !$('fit').value ? data.daily : [];
  const inRange = x => x >= S.from && x <= S.date;
  const inside = (x, a, b) => x >= a && x <= b;
  const sumDaily = (a, b) => dailyOn().reduce((t, r) => t + (inside(r.applied_on, a, b) ? r.count : 0), 0);
  function statusOf(a, d) {
    for (const [e, l] of [['rejected', 'Not selected'], ['interviewed', 'Interviewed'], ['shortlisted', 'Shortlisted']]) if (has(a, e, d)) return [l, a.ev[e]];
    if (contacted(a, d)) return ['Contacted', [a.ev.contact_viewed, a.ev.emailed, a.ev.interviewed].filter(x => x && x <= d).sort()[0]];
    if (has(a, 'resume_viewed', d)) return ['Resume viewed', a.ev.resume_viewed];
    if (has(a, 'viewed', d)) return ['Viewed', a.ev.viewed];
    return [a.tracked ? 'No activity yet' : 'Sent, not tracked', null];
  }
  function msgStatus(m, d) {
    if (m.kind !== 'Email') return m.replied_on && m.replied_on <= d ? 'Applied' : m.relevant ? 'Not applied' : 'Not relevant';
    return m.replied_on && m.replied_on <= d ? 'Replied' : m.relevant ? 'Not replied' : 'Not relevant';      // only a reply sent from Gmail counts
  }

  // Interviews always show the latest result, whatever dates are picked. A round that was not moved counts as attended.
  // No next round or offer 30 days after the last round counts as a no, also when it was put on hold.
  const WAIT = 30, roundName = r => r.round_no ? 'round ' + r.round_no : r.label.toLowerCase();
  function interviews(everything) {       // everything leaves the filters out
    const now = iso(Date.now() + 19800000), d = now > last ? now : last;      // today in India
    return $('fit').value === 'no' && !everything ? [] : data.ints.filter(i => everything || (!$('channel').value || i.channel === $('channel').value) && (!$('by').value || i.sent_by === $('by').value)).map(i => {
      const seen = i.rounds.filter(r => r.invited_on <= d), went = seen.filter(r => r.attended && r.held_on <= d), next = seen.find(r => r.attended && r.held_on > d), end = went[went.length - 1];
      let st, cls, why = i.note;
      if (i.offered_on && i.offered_on <= d) [st, cls, why] = ['Offer', 'good', day(i.offered_on)];
      else if (next) [st, cls, why] = ['Scheduled', 'good', next.label + ' on ' + day(next.held_on)];
      else if (!end) [st, cls] = ['Did not take place', 'none'];
      else if (i.rejected_on && i.rejected_on <= d) [st, cls, why] = ['Not selected after ' + roundName(end), 'bad', 'They emailed you on ' + day(i.rejected_on)];
      else if (i.on_hold_on && i.on_hold_on <= d && add(i.on_hold_on, WAIT) >= d) [st, cls] = ['On hold', 'none'];
      else if (add(end.held_on, WAIT) < d) [st, cls, why] = ['Not selected after ' + roundName(end), 'bad', i.on_hold_on ? 'Put on hold, then no next round within ' + WAIT + ' days' : 'No next round or offer within ' + WAIT + ' days'];
      else [st, cls, why] = ['Waiting for the result', 'good', 'Finished ' + roundName(end) + '. Counts as not selected after ' + day(add(end.held_on, WAIT))];
      return { ...i, seen, went, end, st, cls, why: why || '' };
    }).filter(i => i.seen.length);
  }

  const intInRange = i => i.seen.some(r => inRange(r.held_on));

  function table(id, rows, cells, empty) {
    const body = $(id); body.replaceChildren();
    if (!rows.length) { const c = body.insertRow().insertCell(); c.colSpan = 12; c.textContent = empty; c.className = 'muted'; }
    for (const r of rows) { const tr = body.insertRow(); for (const [v, cls] of cells(r, tr)) { const c = tr.insertCell(); if (cls) c.className = cls; v instanceof Node ? c.append(v) : c.textContent = v || v === 0 ? v : '—'; } }
  }
  const tag = (t, c) => { const s = document.createElement('span'); s.className = 'tag ' + c; s.textContent = t; return s; };
  const matchCell = a => { if (a.match == null) return 'NA'; const s = document.createElement('span'); s.textContent = a.match + '%'; s.title = a.match_note || ''; return s; };
  const roleCell = a => {
    if (a.id.startsWith('li-') && a.role.startsWith('Job title is')) { const l = document.createElement('a'); l.textContent = 'See job title in the email'; l.target = '_blank'; l.rel = 'noopener'; l.href = 'https://mail.google.com/mail/#all/' + encodeURIComponent(a.id.slice(3)); return l; }
    if (a.relevant) return a.role; const e = document.createElement('div'), s = document.createElement('small'); s.textContent = 'Not relevant'; e.append(a.role, document.createElement('br'), s); return e; };
  const button = (t, f) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.onclick = f; return b; };

  function render() {
    history.replaceState(null, '', '#' + S.page + '/' + S.from + '/' + S.date);
    $('from').value = S.from; $('date').value = S.date; $('prev').disabled = S.from <= first; $('next').disabled = S.date >= last;
    for (const p of ['summary', 'details']) { $(p).hidden = S.page !== p; S.page === p ? $('tab-' + p).setAttribute('aria-current', 'page') : $('tab-' + p).removeAttribute('aria-current'); }
    for (const b of $('grain').children) { b.setAttribute('aria-pressed', String(b.dataset.g === S.grain)); }
    const since = 'Naukri insights start on ' + day(trackedFrom) + ($('fit').value && first < trackedFrom ? '. Older Naukri applications are left out here, because their job titles are not known' : '') + '.'; $('since').dataset.tip = since; $('since').setAttribute('aria-label', since);
    S.page === 'summary' ? summary() : details();
  }

  // explanations show when you point at a heading, so the page stays free of repeated text
  const hint = (id, text) => { $(id).closest('.card').querySelector('h2').title = text; };

  // ---- page 1
  function summary() {
    const d = S.date, from = S.from, len = span(from, d), apps = picked().filter(a => a.applied_on <= d);
    const now = apps.filter(a => a.applied_on >= from), allDays = span(first, d), appSpan = Math.max(len, span(firstApp, d)), whole = from <= first;
    const T = now.filter(a => a.tracked), TA = apps.filter(a => a.tracked), rate = (l, f) => l.length ? 100 * l.filter(a => f(a, last)).length / l.length : null;
    const sent = now.length + sumDaily(from, d), sentAll = apps.length + sumDaily(first, d);
    const msgs = data.messages.filter(m => m.received_on <= d && through(m)), mNow = msgs.filter(m => m.received_on >= from), need = msgs.filter(m => m.kind === 'Email' && (m.relevant || $('fit').value)), needNow = need.filter(m => m.received_on >= from), done = m => msgStatus(m, last) === 'Replied';
    const rr = l => l.length ? 100 * l.filter(done).length / l.length : null, per = len === 1 ? ' a day' : ' per ' + len + ' days', box = $('tiles'); box.replaceChildren();
    const count = l => f => l.filter(a => f(a, last)).length;
    // compact tiles: icon, big number, change, line for the selected dates, a bar split by channel and one row per channel
    const el = (t, cls, text) => { const e = document.createElement(t); e.className = cls; if (text != null) e.textContent = text; return e; };
    const mark = (x, text, inv) => el('span', 'pill' + (x ? (x > 0) !== !!inv ? ' pos' : ' neg' : ''), (x > 0 ? '▲ ' : x < 0 ? '▼ ' : '') + text), pts = (x, inv) => mark(x, Math.abs(x) + ' pts', inv), whole0 = v => v > 0 && v < .5 ? '<1%' : Math.round(v) + '%', withPct = (n, v) => { const e = el('span', 'v', n + ' '); if (v != null) e.append(el('small', '', '(' + whole0(v) + ')')); return e; };
    const svg = (cls, view, label, shapes) => { const NS = 'http://www.w3.org/2000/svg', g = document.createElementNS(NS, 'svg'); g.setAttribute('viewBox', view); g.setAttribute('class', cls); if (label) { g.setAttribute('role', 'img'); g.setAttribute('aria-label', label); } else g.setAttribute('aria-hidden', 'true'); for (const [tag, at] of shapes) { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); g.append(e); } return g; };
    const ICON = { send: [['path', { d: 'M10 14 21 3M21 3l-6.5 18a.55.55 0 0 1-1 0L10 14l-7-3.500a.55.55 0 0 1 0-1Z' }]], eye: [['path', { d: 'M2.500 12C5 7.500 8.200 5.300 12 5.300s7 2.200 9.500 6.700c-2.500 4.500-5.700 6.700-9.500 6.700S5 16.500 2.500 12Z' }], ['circle', { cx: 12, cy: 12, r: 2.8 }]],
      file: [['path', { d: 'M14 3H7a1.500 1.500 0 0 0-1.500 1.500v15A1.500 1.500 0 0 0 7 21h10a1.500 1.500 0 0 0 1.500-1.500V7.500ZM14 3v4.500h4.500M9 12.500h6M9 16.500h6' }]], chat: [['path', { d: 'M4 5h16v11h-8.500L7 20v-4H4ZM8 9h8M8 12h5' }]], star: [['path', { d: 'm12 3.500 2.600 5.400 5.900.8-4.300 4.100 1.050 5.900L12 16.900l-5.250 2.800L7.800 13.800 3.500 9.700l5.900-.8Z' }]],
      mail: [['path', { d: 'M3.500 5.500h17v13h-17ZM4 6l8 7 8-7' }]], reply: [['path', { d: 'M9 6 4 11l5 5M4 11h10a6 6 0 0 1 6 6v1' }]], date: [['path', { d: 'M4 6h16v14H4ZM4 10.500h16M8 3.500V7M16 3.500V7M9 15l2 2 4-4' }]], no: [['circle', { cx: 12, cy: 12, r: 8.500 }], ['path', { d: 'm9 9 6 6M15 9l-6 6' }]] };
    const lineBy = len <= 31 ? 'day' : len <= 183 ? 'week' : 'month';   // the small lines cover the selected dates
    const spark = (rows, what) => {   // rows: [date, count]
      const mk = keysFor(from, d, lineBy), mv = mk.map(() => 0), mi = new Map(mk.map((k, i) => [k, i])); for (const [x, k] of rows) if (x >= from && x <= d) mv[mi.get(bucket(x, lineBy))] += k;
      const max = Math.max(...mv); if (mk.length < 2 || !max) return '';
      const P = mv.map((v, i) => [5 + i * 90 / (mk.length - 1), 33 - 27 * v / max]), e = P[P.length - 1]; let p = 'M' + P[0].join(' ');
      for (let i = 1; i < P.length; i++) { const m = (P[i - 1][0] + P[i][0]) / 2; p += 'C' + [m, P[i - 1][1], m, P[i][1], ...P[i]].join(' '); }
      return svg('spark', '0 0 100 38', what + ' per ' + lineBy + ': ' + mk.map((k, i) => short(k, lineBy) + ' ' + num(mv[i])).join(', '), [['path', { d: p + 'L95 36L5 36Z', class: 'area' }], ['path', { d: p, class: 'line' }], ['circle', { cx: e[0], cy: e[1], r: 2.8 }]]);
    };
    const CH = [['Naukri', 'Naukri', 1], ['LinkedIn', 'LinkedIn', 5], ['Naukri Direct', 'N-Comp', 4], ['Referred', 'Ref', 6], ['Others', 'Others', 2]].map(([ch, name, k]) => ({ ch, name, color: 'var(--s' + k + ')' }));
    const compact = ({ color, name, icon, big, side, sideTip, pill, tip, line, chip, chipTip, chipPill, rows }) => {   // rows: {name, color, n, cells, tip}
      const c = el('div', 'card compact t-' + color), p = el('p', ''), i = el('span', 'icon'), top = el('div', 'top'); i.append(svg('', '0 0 24 24', '', ICON[icon])); p.append(i, name);
      if (chip) { const x = el('span', 'chip', chip); x.title = chipTip; if (chipPill) x.append(' ', chipPill); p.append(x); }
      top.append(el('b', '', big), side ? Object.assign(el('small', 'side', side), { title: sideTip }) : '', pill || '', line || ''); if (pill) pill.title = tip; c.append(p, top);
      if (rows.length > 1 || rows.length && !$('channel').value) {
        const bar = el('div', 'split'), list = el('div', 'shares' + (whole ? ' plain' : ''));
        for (const r of rows) { const e = el('div', 'row'), dot = el('i', ''); e.title = r.tip; dot.style.background = r.color; e.append(dot, el('span', 'l', r.name), ...r.cells); list.append(e); if (r.n) { const seg = el('i', ''); seg.style.cssText = 'flex:' + r.n + ' 1 0;background:' + r.color; seg.title = r.tip; bar.append(seg); } }
        if (bar.children.length) c.append(bar); c.append(list);
      }
      box.append(c);
    };
    // a count with its change in % against the average. rows: [{name, color, n, all, full}], days: how many days the history covers
    const countTile = ({ rows, events, what, total, all, days, cell, chipCount, ...o }) => {
      const grow = (n, a) => { const b = a * len / days, x = !n && b < .5 ? 0 : b ? Math.round(100 * (n / b - 1)) : 0; return [mark(x, num(Math.abs(x)) + '%'), whole ? '' : '. Average ' + one(b) + per]; }, [pill, tip] = grow(total, all);
      compact({ ...o, chipPill: whole || !chipCount ? null : grow(...chipCount)[0], big: num(total), pill: whole ? null : pill, tip: tip.slice(2), line: spark(events, what), rows: rows.filter(p => p.all).map(p => { const [g, t] = grow(p.n, p.all); return { ...p, tip: (p.full || p.name) + ': ' + num(p.n) + t, cells: [cell ? cell(p) : el('span', 'v', num(p.n)), whole ? '' : g] }; }) });
    };
    // one rule everywhere: of the applications sent in these dates, how many were viewed, contacted and so on, with their latest result. The dates only decide which applications are included
    const rateTile = ({ f, list, all, word, inv, note = {}, ...o }) => {
      const r = rate(list, f), b = rate(all, f), hit = list.filter(a => f(a, last)), of = num(hit.length) + ' of ' + num(list.length);
      compact({ ...o, big: r == null ? '—' : whole0(r), pill: whole || r == null || b == null ? null : pts(Math.round(r - b), inv), tip: r == null ? '' : 'Actual ' + pct(r) + ', average ' + pct(b), line: spark(hit.map(a => [a.applied_on, 1]), word + ', by the date you applied,'), chip: list.length ? of : '', chipTip: of + ' applications sent in these dates',
        rows: CH.map(p => ({ ...p, L: list.filter(a => a.channel === p.ch), A: all.filter(a => a.channel === p.ch)})).map(p => ({ ...p, n: count(p.L)(f) })).filter(p => p.A.length).map(p => { const a = rate(p.L, f), z = rate(p.A, f);
          return { ...p, tip: LABEL[p.ch] + ': ' + (a == null ? 'No applications sent in these dates' : num(p.n) + ' of ' + num(p.L.length) + ' sent in these dates, ' + pct(a) + (whole ? '' : '. Average ' + pct(z))) + (note[p.ch] || ''), cells: [a == null ? el('span', 'v', '—') : withPct(num(p.n), a), whole ? '' : a == null || z == null ? el('span', '') : pts(Math.round(a - z), inv)] }; }) });
    };
    const nCh = (l, ch, a) => l.filter(x => x.channel === ch).length + (ch === 'Naukri' ? sumDaily(a, d) : 0);
    countTile({ color: 'blue', name: 'Applications sent', icon: 'send', what: 'Sent', total: sent, all: sentAll, days: appSpan, events: [...apps.map(a => [a.applied_on, 1]), ...dailyOn().map(x => [x.applied_on, x.count])], rows: CH.map(p => ({ ...p, full: LABEL[p.ch], n: nCh(now, p.ch, from), all: nCh(apps, p.ch, first) })) });
    // LinkedIn emails you when a company views the application. Its weekly email also listed resume downloads, until LI_RESUME_TO.
    const isLi = a => a.channel === 'LinkedIn', isRef = a => a.channel === 'Referred', withLi = a => a.tracked || isLi(a) || isRef(a), VT = now.filter(withLi), VA = apps.filter(withLi);
    const isRes = a => a.tracked || isLi(a);
    rateTile({ color: 'sun', name: 'Viewed by recruiter', icon: 'eye', f: viewed, list: VT, all: VA, word: 'Viewed' });
    rateTile({ color: 'sun', name: 'Resume viewed', icon: 'file', f: resume, list: now.filter(isRes), all: apps.filter(isRes), word: 'Resume viewed', note: { LinkedIn: d > LI_RESUME_TO ? '. LinkedIn stopped emailing resume downloads after ' + day(LI_RESUME_TO) : '' } });
    rateTile({ color: 'green', name: 'Contacted you', icon: 'chat', f: contacted, list: now, all: apps, word: 'Contacted' });
    rateTile({ color: 'green', name: 'Shortlisted', icon: 'star', f: (a, x) => has(a, 'shortlisted', x), list: T, all: TA, word: 'Shortlisted' });
    const ints = interviews(), went = ints.flatMap(i => i.went.filter(r => r.held_on <= d).map(r => ({ ...r, co: i.company, ch: i.channel }))), wNow = went.filter(r => r.held_on >= from), firms = l => new Set(l.map(r => r.co)).size;
    const ofSent = n => sent ? '(' + one(100 * n / sent) + '%)' : '';   // against the applications sent in these dates
    countTile({ chipCount: [firms(wNow), firms(went)], side: ofSent(wNow.length), sideTip: 'Rounds as a share of the ' + num(sent) + ' applications sent in these dates', cell: p => { const k = nCh(now, p.ch, from), e = el('span', 'v', num(p.n) + ' '); if (k) e.append(el('small', '', '(' + one(100 * p.n / k) + '%)')); return e; }, color: 'green', name: 'Interview rounds', icon: 'date', what: 'Rounds', total: wNow.length, all: went.length, days: allDays, events: went.map(r => [r.held_on, 1]), chip: num(firms(wNow)) + (firms(wNow) === 1 ? ' company ' : ' companies ') + ofSent(firms(wNow)), chipTip: 'Companies you had these rounds with, and their share of the applications sent in these dates', rows: CH.map(p => ({ ...p, full: LABEL[p.ch], n: wNow.filter(r => r.ch === p.ch).length, all: went.filter(r => r.ch === p.ch).length })) });
    const FROM = [['Invites', 'Naukri invites', 1, m => m.kind === 'Naukri invite'], ['Naukri', 'Naukri emails', 4, m => m.kind === 'Email' && m.source === 'Naukri'], ['Ref', 'Referrals', 6, m => msgChannel(m) === 'Referred'], ['Others', 'Other emails and LinkedIn messages', 2, m => msgChannel(m) === 'Others']].map(([name, full, k, f]) => ({ name, full, f, color: 'var(--s' + k + ')' }));
    countTile({ color: 'pink', name: 'Recruiters reached out', icon: 'mail', what: 'Messages and invites', total: mNow.length, all: msgs.length, days: allDays, events: msgs.map(m => [m.received_on, 1]), rows: FROM.map(p => ({ ...p, n: mNow.filter(p.f).length, all: msgs.filter(p.f).length })) });
    {
      const a = rr(needNow), b = rr(need), of = l => num(l.filter(done).length) + ' of ' + num(l.length);
      compact({ color: 'pink', name: 'You replied', icon: 'reply', big: a == null ? '—' : whole0(a), pill: whole || a == null ? null : pts(Math.round(a - b)), tip: a == null ? '' : 'Actual ' + pct(a) + ', average ' + pct(b), line: spark(need.filter(done).map(m => [m.replied_on, 1]), 'Replies'), chip: need.length ? of(needNow) : '', chipTip: 'Recruiter emails' + ($('fit').value ? '' : ' for relevant jobs') + ' in these dates that you answered from Gmail',
        rows: FROM.slice(1).map(p => ({ ...p, L: needNow.filter(p.f), A: need.filter(p.f) })).filter(p => p.A.length).map(p => { const x = rr(p.L), z = rr(p.A), n = p.L.filter(done).length; return { ...p, n, tip: p.full + ': replied to ' + of(p.L) + (whole ? '' : '. Average ' + pct(z)), cells: [x == null ? el('span', 'v', '—') : withPct(num(n) + '/' + num(p.L.length), x), whole ? '' : x == null ? el('span', '') : pts(Math.round(x - z))] }; }) });
    }
    rateTile({ color: 'blue', name: 'Not selected', icon: 'no', f: (a, x) => has(a, 'rejected', x), list: now, all: apps, word: 'Not selected', inv: true });

    // good news first: the best true facts for these dates
    const wins = [[count(T)((a, x) => has(a, 'shortlisted', x)), n => n === 1 ? 'application shortlisted' : 'applications shortlisted'], [count(now)(contacted), n => (n === 1 ? 'application' : 'applications') + ' where a recruiter emailed you or opened your contact details'],
      [wNow.length, n => (n === 1 ? 'interview round' : 'interview rounds') + ' attended, with ' + num(firms(wNow)) + (firms(wNow) === 1 ? ' company' : ' companies')], [mNow.length, () => 'recruiter messages and invites'], [count(VT)(viewed), n => (n === 1 ? 'application' : 'applications') + ' opened by a recruiter'], [sent, () => 'applications sent. That takes persistence']].filter(w => w[0]).slice(0, 4);
    $('hero-title').textContent = mNow.length ? 'Recruiters reached out to you ' + (mNow.length === 1 ? 'once' : num(mNow.length) + ' times') + (len === 1 ? ' on this day' : '') : wins.length ? 'Every application is moving you forward' : 'Your progress will show up here';
    $('wins').replaceChildren(...wins.map(([n, l]) => { const e = document.createElement('div'), b = document.createElement('b'), t = document.createElement('span'); b.textContent = num(n); t.textContent = l(n); e.append(b, t); return e; }));

    // the charts always cover the 12 months that end on the To date, whatever the From date is
    let ys = bucket(d, 'month'); for (let i = 0; i < 11; i++) ys = bucket(add(ys, -1), 'month'); if (ys < first) ys = bucket(first, 'month');
    const year = apps.filter(a => a.applied_on >= ys), yearText = (span(ys, d) > 334 ? 'The 12 months to ' + day(d) : 'From ' + day(first) + ', when your data starts, to ' + day(d)) + '. ';
    // applications over time
    const g = S.grain, cs = g === 'day' ? [add(d, -29), first].sort()[1] : ys, trend = year.filter(a => a.applied_on >= cs), trendText = g === 'day' ? 'The ' + num(span(cs, d)) + ' days to ' + day(d) + '. ' : yearText;   // daily bars cover 30 days
    const keys = keysFor(cs, d, g), at = new Map(keys.map((k, i) => [k, i])), zero = () => keys.map(() => 0);
    const s1 = [['Naukri', 1], ['Naukri Direct', 4], ['LinkedIn', 5], ['Referred', 6], ['Others', 2]].map(([ch, k]) => ({ ch, name: LABEL[ch], color: 'var(--s' + k + ')', values: zero(), part: zero() })), byCh = new Map(s1.map(s => [s.ch, s]));   // part: sent by Claude
    for (const a of trend) { const s = byCh.get(a.channel), i = at.get(bucket(a.applied_on, g)); s.values[i]++; if (a.sent_by === 'Claude') s.part[i]++; }
    for (const x of dailyOn()) if (x.applied_on >= cs && x.applied_on <= d) byCh.get('Naukri').values[at.get(bucket(x.applied_on, g))] += x.count;
    for (let i = s1.length; i--;) if (!s1[i].values.some(Boolean)) s1.splice(i, 1);
    hint('c1', trendText + (cs >= trackedFrom || !dailyOn().length && !$('fit').value ? '' : $('fit').value ? 'Naukri applications before ' + day(trackedFrom) + ' are left out, because their job titles are not known.' : 'Naukri counts before ' + day(trackedFrom) + ' come from Naukri\'s daily emails and can be slightly low.') + (g === 'week' ? ' Weeks start on Monday.' : ''));
    const met = went.filter(r => r.held_on >= cs), firmSets = keys.map(() => new Set()); for (const r of met) firmSets[at.get(bucket(r.held_on, g))].add(r.co);   // by the date of the round
    const row = met.length ? { name: 'Companies interviewed', color: 'var(--deep)', values: firmSets.map(s => s.size) } : null;
    const byClaude = s1.some(s => s.part.some(Boolean));
    JobCharts.legend('c1-legend', [...s1, ...(byClaude ? [{ name: 'Sent by Claude', cls: 'stripes', color: '' }] : []), ...(row ? [row] : [])]); JobCharts.draw('c1', { type: 'bar', row, labels: s1.length ? keys.map(k => short(k, g)) : [], series: s1, fmt: num });

    // of the applications sent in each period, how many got a response so far: the same rule as the tiles
    const sentBack = { name: 'Total applied', color: 'var(--applied)', values: keys.map((_, i) => s1.reduce((t, s) => t + s.values[i], 0)) }, rejected = (a, x) => has(a, 'rejected', x);
    const res = $('res').value, [resF, resL] = { viewed: [viewed, VA], resume: [resume, apps.filter(isRes)], contacted: [contacted, apps], shortlisted: [shortlisted, TA], rejected: [rejected, apps] }[res];
    const s2 = CH.map(p => { const v = zero(), all = zero(); for (const a of resL) if (a.channel === p.ch && a.applied_on >= cs) { const i = at.get(bucket(a.applied_on, g)); all[i]++; if (resF(a, last)) v[i]++; } return { name: LABEL[p.ch], color: p.color, values: v, tips: v.map((x, i) => all[i] ? num(x) + ' (' + whole0(100 * x / all[i]) + ')' : '—') }; }).filter(s => s.values.some(Boolean));
    hint('c2', trendText + 'Of the applications you sent in each ' + g + ', how many got this result so far. The soft line is the number you sent, on its own scale.' + (TA.length && cs < trackedFrom ? ' Naukri results are known only for jobs sent from ' + day(trackedFrom) + ' on.' : ''));
    JobCharts.legend('c2-legend', [sentBack, ...s2]); JobCharts.draw('c2', { type: 'bar', back: sentBack, labels: s2.length ? keys.map(k => short(k, g)) : [], series: s2, fmt: num });

    // when recruiters were active, by the date it happened and whenever the application was sent
    const what = $('act').value, dated = f => CH.map(p => [LABEL[p.ch], p.color, (f === resume || f === viewed || f === shortlisted ? VA : apps).filter(a => a.channel === p.ch).map(a => Object.values(a.ev).sort().find(x => f(a, x)))]);
    const unit = { viewed: 'views', resume: 'resume views', contacted: 'contacts', shortlisted: 'shortlists', rounds: 'rounds', reached: 'messages and invites' }[what];
    const sets = what === 'rounds' ? CH.map(p => [LABEL[p.ch], p.color, went.filter(r => r.ch === p.ch).map(r => r.held_on)]) : what === 'reached' ? FROM.map(p => [p.full, p.color, msgs.filter(p.f).map(m => m.received_on)]) : dated({ viewed, resume, contacted, shortlisted }[what]);
    const s8 = sets.map(([name, color, on]) => { const v = zero(); for (const x of on) if (x && x >= cs && x <= d) v[at.get(bucket(x, g))]++; return { name, color, values: v }; }).filter(s => s.values.some(Boolean));
    const act = keys.map((_, i) => s8.reduce((t, s) => t + s.values[i], 0)), top = Math.max(0, ...act), best = act.flatMap((v, i) => top && v === top ? [short(keys[i], g)] : []);
    const did = { viewed: 'Viewed by recruiters', resume: 'Resume viewed', contacted: 'Contacted you', shortlisted: 'Shortlisted', rounds: 'Interview rounds', reached: 'Recruiters reached out' }[what], sum = l => num(l.reduce((t, v) => t + v, 0));
    $('c8-sum').textContent = did + ': ' + sum(act); $('c8-sent').textContent = 'Total applied: ' + sum(sentBack.values);
    $('c8-top').textContent = top ? 'Busiest: ' + best.slice(0, 2).join(', ') + (best.length > 2 ? ' and ' + (best.length - 2) + ' more' : '') + ' (' + num(top) + ')' : '';
    hint('c8', trendText + 'Number of ' + unit + ' by the ' + g + ' they happened, also for applications sent earlier.' + (what !== 'rounds' && what !== 'reached' && TA.length && cs < trackedFrom ? ' Naukri is known only for jobs sent from ' + day(trackedFrom) + ' on.' : ''));
    JobCharts.legend('c8-legend', [sentBack, ...s8]); JobCharts.draw('c8', { type: 'bar', back: sentBack, labels: s8.length ? keys.map(k => short(k, g)) : [], series: s8, fmt: num,
      tip: i => [did + ': ' + num(act[i]), ...s8.filter(s => s.values[i]).map(s => '   ' + s.name + ': ' + num(s.values[i])), 'Total applied that ' + g + ': ' + num(sentBack.values[i])].join('\n') });

    // recruiters who reached out, per day, week or month
    const tally = on => { const v = zero(); for (const x of on) if (x >= cs && x <= d) v[at.get(bucket(x, g))]++; return v; }, cnt = f => tally(msgs.filter(f).map(m => m.received_on));
    hint('c4', trendText + 'Others are emails and LinkedIn messages that did not come through Naukri or a referral.');
    const s4 = [{ name: 'Naukri invites', color: 'var(--s1)', values: cnt(m => m.kind === 'Naukri invite') }, { name: 'Naukri emails', color: 'var(--s4)', values: cnt(m => m.kind === 'Email' && m.source === 'Naukri') }, { name: 'Referrals', color: 'var(--s6)', values: cnt(m => msgChannel(m) === 'Referred') }, { name: 'Others', color: 'var(--s2)', values: cnt(m => msgChannel(m) === 'Others') }].filter(s => s.values.some(Boolean));
    JobCharts.legend('c4-legend', s4); JobCharts.draw('c4', { type: 'bar', labels: s4.length ? keys.map(k => short(k, g)) : [], series: s4, fmt: num });

    // interviews
    const im = v => tally(went.filter(v).map(r => r.held_on));
    const s6 = [['First round', 'var(--s1)', r => r.round_no === 1], ['Second round', 'var(--s2)', r => r.round_no === 2], ['Third round', 'var(--s3)', r => r.round_no >= 3], ['Intro or screening call', 'var(--s4)', r => !r.round_no]].map(([name, color, v]) => ({ name, color, values: im(v) })).filter(s => s.values.some(Boolean));
    hint('c6', trendText + 'From the invites in your Gmail. A round counts as attended unless it was moved or you wrote that you could not join.');
    JobCharts.legend('c6-legend', s6); JobCharts.draw('c6', { type: 'bar', labels: s6.length ? keys.map(k => short(k, g)) : [], series: s6, fmt: num });

    // comparison
    // an interview belongs to the date you applied, or to its first invite when that date is not known; one application counts once
    const led = ints.filter(i => i.went.length && inRange(i.applied_on || i.seen[0].invited_on)), rowOf = (l, list, n, got, sub) => ({ l, list, n, got, sub });
    const chan = Object.keys(LABEL).map(c => { const list = now.filter(a => a.channel === c); return rowOf(LABEL[c], c === 'Naukri' ? T : list, list.length + (c === 'Naukri' ? sent - now.length : 0), led.filter(i => i.channel === c).length, c); }).filter(r => r.n || r.got);
    // two separate splits of the same Naukri applications; each adds up to all of them
    const split = l => l.filter(x => x[1].length).map(([l, x]) => rowOf(l, x, x.length, 0));
    const found = split([['A recruiter invited you', T.filter(a => a.invited)], ['You found the job', T.filter(a => !a.invited && a.sent_by === 'You')], ['Claude found the job', T.filter(a => !a.invited && a.sent_by === 'Claude')]]), fitting = split([['Relevant', T.filter(a => a.relevant)], ['Not relevant', T.filter(a => !a.relevant)]]);
    hint('c5', 'Of the applications sent in these dates, how many were viewed, contacted and shortlisted. Interviewed counts applications that led to an interview you attended; several rounds count once. The Interview rounds tile counts every round by its own date.' + (T.length && from < trackedFrom ? ' Naukri views, contacts and shortlists are known from ' + day(trackedFrom) + ' on.' : '') + (found.some(r => r.l.startsWith('Claude')) ? ' Claude\'s applications started on 29 Dec 2026, so give them time before comparing.' : ''));
    const share = (r, f, ok) => { if (!ok || !r.list.length) return '—'; const e = withPct(num(count(r.list)(f)), rate(r.list, f)); e.title = pct(rate(r.list, f)) + ' of ' + num(r.list.length); return e; }, cells5 = r => [[r.l, 'w'], [num(r.n), 'n'], [share(r, viewed, !r.sub || ['Naukri', 'LinkedIn', 'Referred'].includes(r.sub)), 'n'], [share(r, contacted, true), 'n'], [share(r, (a, x) => has(a, 'shortlisted', x), !r.sub || r.sub === 'Naukri'), 'n'], [(e => { e.title = r.n ? pct(100 * r.got / r.n) + ' of ' + num(r.n) : ''; return e; })(withPct(num(r.got), r.n ? 100 * r.got / r.n : null)), 'n']], cells4 = r => cells5(r).slice(0, 5);
    table('c5', chan, cells5, 'No applications in these dates.');
    for (const [id, rows] of [['c5b', found], ['c5c', fitting]]) { $(id).closest('.scroll').hidden = rows.length < 2; table(id, rows, cells4, ''); }
  }

  // ---- page 2
  const cut = (id, rows, key, stepBy) => { $(id).hidden = rows.length <= S[key]; $(id).onclick = () => { S[key] += stepBy; details(); }; return rows.slice(0, S[key]); };

  const h = (t, cls, ...kids) => { const e = document.createElement(t); if (cls) e.className = cls; e.append(...kids.filter(k => k != null && k !== '')); return e; };
  const chips = (id, items, now, pick) => $(id).replaceChildren(...items.map(([v, name, n]) => { const b = h('button', '', name, h('b', '', num(n))); b.type = 'button'; b.setAttribute('aria-pressed', String(v === now)); b.onclick = () => pick(v); return b; }));
  const tone = st => ['Interviewed', 'Shortlisted', 'Contacted', 'Resume viewed', 'Viewed', 'Offer', 'Scheduled', 'Waiting for the result'].includes(st) ? 'good' : st.startsWith('Not selected') ? 'bad' : 'none';

  // company and role names are compared as whole words, without punctuation
  const plain = s => ' ' + String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
  // match holds other spellings, separated by commas. One that starts with a minus is a different company
  const words = t => { const m = (t.match || '').split(',').map(x => x.trim()), l = [t.name.replace(/\(.*?\)/g, ' '), ...m.filter(x => x[0] !== '-')].map(plain).filter(x => x.trim()); l.not = m.filter(x => x[0] === '-').map(plain); return l; };
  const hits = (text, terms) => { const p = plain(text); return terms.some(t => p.includes(t)) && !terms.not.some(t => p.includes(t)); };
  let undo = null, said = '';
  async function change(kind, row, del) {            // kind is target_companies or target_roles
    const { error } = del ? await db.from(kind).delete().eq('name', row.name) : await db.from(kind).insert(row);
    if (error) { said = 'This could not be saved: ' + error.message; undo = null; return details(); }
    data[kind] = data[kind].filter(t => t.name !== row.name); if (!del) data[kind].push({ added_on: iso(Date.now() + 19800000), ...row });
    said = row.name + (del ? ' removed.' : ' added.'); undo = del ? { kind, row } : null; details();
  }
  const addForm = (form, kind) => { $(form).onsubmit = e => {
    e.preventDefault(); const box = $(form).querySelector('input'), name = box.value.trim().replace(/\s+/g, ' '); if (!name) return;
    if (data[kind].some(t => words(t).includes(plain(name)))) { said = name + ' is already in the list.'; undo = null; return details(); }
    box.value = ''; change(kind, { name });
  }; };
  const removeButton = (kind, t) => { const b = h('button', 'x', '×'); b.type = 'button'; b.title = 'Remove ' + t.name; b.setAttribute('aria-label', b.title); b.onclick = () => { const { name, match, note, added_on } = t; change(kind, { name, match, note, added_on }, true); }; return b; };

  function targets() {
    const ints = data.ints.length ? interviews(true) : [], byApp = new Map(ints.filter(i => i.application_id).map(i => [i.application_id, i]));
    const C = data.target_companies.map(t => { const w = words(t), rows = data.apps.filter(a => hits(a.company, w)).map(a => { const i = byApp.get(a.id), [st, since] = i ? [i.st, i.end && i.end.held_on] : statusOf(a, last); return { a, on: a.applied_on, role: roleCell(a), budget: a.budget, m: a, ch: LABEL[a.channel], st: st === 'Sent, not tracked' ? 'No activity yet' : st, since, why: i && i.why }; });
      const known = new Set(rows.map(r => r.a.id)); for (const i of ints) if (hits(i.company, w) && !known.has(i.application_id)) rows.push({ on: i.applied_on || i.seen[0].invited_on, role: i.role || '—', ch: LABEL[i.channel], st: i.st, since: i.end && i.end.held_on, why: i.why });
      return { ...t, rows: rows.sort((p, q) => q.on.localeCompare(p.on)) }; }).sort((p, q) => (q.rows[0]?.on || '').localeCompare(p.rows[0]?.on || '') || p.name.localeCompare(q.name));
    const done = C.filter(c => c.rows.length), pickC = v => { S.target = v; details(); };
    chips('target-chips', [['', 'All', C.length], ['yes', 'Applied', done.length], ['no', 'Not applied yet', C.length - done.length]], S.target, pickC);
    const body = $('target-companies'); body.replaceChildren();
    for (const c of C.filter(c => !S.target || (S.target === 'yes') === !!c.rows.length)) {
      const shown = S.open.has(c.name) ? c.rows : c.rows.slice(0, 3), more = c.rows.length - 3, span = Math.max(1, shown.length + (more > 0 ? 1 : 0));
      const first1 = () => { const td = h('td', 'co', h('div', 'who', h('div', '', h('b', '', c.name), c.rows.length ? h('small', '', num(c.rows.length) + (c.rows.length === 1 ? ' application' : ' applications')) : null))); td.rowSpan = span; return td; };
      const last1 = () => { const td = h('td', 'rm', removeButton('target_companies', c)); td.rowSpan = span; return td; };
      if (!c.rows.length) { const st = h('td', '', tag('Not applied yet', 'none'), c.note ? h('small', 'under', c.note) : null); st.colSpan = 6; body.append(h('tr', 'top1', first1(), st, last1())); continue; }
      shown.forEach((r, n) => { const tr = h('tr', n ? '' : 'top1', n ? null : first1(), h('td', 'w', r.role), h('td', 'd', day(r.on)), h('td', '', r.ch), h('td', r.budget ? 'd' : 'd muted', r.budget || 'NA'), h('td', r.m.match == null ? 'n muted' : 'n', matchCell(r.m)), h('td', '', tag(r.st, tone(r.st)), r.since || r.why ? h('small', 'under', r.why || 'Since ' + day(r.since)) : null), n ? null : last1()); body.append(tr); });
      if (more > 0) { const td = h('td', '', button(S.open.has(c.name) ? 'Show less' : 'Show ' + num(more) + ' more', () => { S.open.has(c.name) ? S.open.delete(c.name) : S.open.add(c.name); details(); })); td.colSpan = 6; body.append(h('tr', '', td)); }
    }
    if (!body.children.length) { const td = h('td', 'muted', 'No companies here.'); td.colSpan = 8; body.append(h('tr', '', td)); }
    const sent = picked().filter(a => inRange(a.applied_on)), R = data.target_roles.map(t => { const w = words(t), l = sent.filter(a => hits(a.role, w)); return { ...t, l, on: l.map(a => a.applied_on).sort().pop() }; }).sort((p, q) => q.l.length - p.l.length || p.name.localeCompare(q.name));
    table('target-roles', R, r => [[r.name, 'w b'], [num(r.l.length), 'n'], [num(r.l.filter(a => viewed(a, last) || contacted(a, last)).length), 'n'], [num(r.l.filter(a => a.ev.interviewed).length), 'n'], [r.on ? day(r.on) : '—', 'd'], [removeButton('target_roles', r), 'rm']], 'Add the first role you want.');
    $('target-said').replaceChildren(said, ...(undo ? [' ', button('Undo', () => { const u = undo; undo = null; change(u.kind, u.row); })] : []));
  }

  function details() {
    const d = S.date; targets();
    table('todo', data.todo.filter(t => t.opened_on <= d && (!t.closed_on || t.closed_on > d)), t => [[t.kind, 'd'], [t.item, 'w'], [t.detail, 'w'], [day(t.opened_on), 'd']], 'Nothing was open on ' + day(d) + '.');

    const two = (a, b) => { const e = document.createElement('div'), s = document.createElement('small'); e.append(a); if (b) { s.textContent = b; e.append(document.createElement('br'), s); } return e; };
    const lastDate = i => (i.end || i.seen[i.seen.length - 1]).held_on, ints = interviews().filter(intInRange).sort((a, b) => lastDate(b).localeCompare(lastDate(a)));
    table('ints', ints, i => {
      const l = document.createElement('div');
      i.seen.forEach((r, n) => { if (n) l.append(document.createElement('br')); l.append((r.round_no ? r.round_no + '. ' : '') + r.label + ', ' + day(r.held_on) + (r.attended ? '' : ' (not attended)')); if (r.moved_from) { const s = document.createElement('small'); s.textContent = ' moved from ' + short(r.moved_from); l.append(s); } });
      return [[i.company, 'w'], [i.role, 'w'], [two(LABEL[i.channel], i.applied_on ? 'Applied ' + day(i.applied_on) : i.via), 'w'], [l, 'w'], [num(i.went.length), 'n'], [i.end ? day(i.end.held_on) : '—', 'd'], [two(tag(i.st, i.cls), i.why), 'w']];
    }, 'No interviews in these dates.');

    const open = s => s === 'Not replied', q = $('msg-search').value.trim().toLowerCase(), want = $('msg-status').value, kind = $('msg-kind').value;
    const base = data.messages.filter(m => inRange(m.received_on) && through(m)).map(m => ({ ...m, st: msgStatus(m, last) })).reverse(), openNow = base.filter(m => m.kind === 'Email' && open(m.st));
    const ms = base.filter(m => (!kind || m.kind === kind) && (!want || (want === 'Replied' ? ['Replied', 'Applied'] : want === 'Not relevant' ? ['Not relevant'] : ['Not replied', 'Not applied']).includes(m.st)) && (!q || [m.sender, m.company, m.subject, m.source].join(' ').toLowerCase().includes(q)));
    $('msg-note').textContent = num(openNow.length) + ' to answer';
    table('msgs', cut('msgs-more', ms, 'msgs', 100), m => {
      const from = document.createElement('div'), s = document.createElement('small'); from.append(m.sender || '—'); if (m.company && m.company !== m.sender) { s.textContent = m.company; from.append(document.createElement('br'), s); }
      const a = document.createElement('a'); a.textContent = 'Open'; a.target = '_blank'; a.rel = 'noopener'; a.href = 'https://mail.google.com/mail/#all/' + encodeURIComponent(m.id);
      const st = document.createElement('div'); st.append(tag(m.st, open(m.st) ? 'bad' : ['Replied', 'Applied'].includes(m.st) ? 'good' : 'none'));
      if (m.st === 'Replied' && m.followed_up_on && m.followed_up_on <= d) { const n = document.createElement('small'); n.textContent = 'They wrote again ' + day(m.followed_up_on); st.append(document.createElement('br'), n); }
      return [[day(m.received_on), 'd'], [from, 'w'], [m.subject, 'w'], [m.kind === 'Email' ? two(m.topic, m.source === 'Naukri' ? 'Naukri' : m.source === 'Referral' ? 'Referred' : m.source === 'Email' ? 'Others' : 'Others, ' + m.source) : m.kind, 'd'], [st, 'd'], [a, 'd']];
    }, 'No messages match.');

    // everything recruiters did in these dates, whenever the application was sent
    const DID = { viewed: ['Viewed', 'Viewed your application'], resume_viewed: ['Resume viewed', 'Viewed or downloaded your resume'], contact_viewed: ['Contacted', 'Opened your contact details'], emailed: ['Contacted', 'Emailed you'], shortlisted: ['Shortlisted', 'Shortlisted you'], interviewed: ['Interviewed', 'First interview'], rejected: ['Not selected', 'Did not select you'] }, wantDid = $('did-kind').value, did = [];
    for (const a of picked()) { const by = new Map(); for (const k in DID) { const x = a.ev[k]; if (x && inRange(x) && !(k === 'viewed' && a.channel === 'Referred' && wantDid !== 'Viewed')) by.set(x, [...(by.get(x) || []), k]); } const first1 = [a.ev.contact_viewed, a.ev.emailed, a.ev.interviewed].filter(Boolean).sort()[0]; for (const [x, ks] of by) if (!wantDid || (wantDid === 'Contacted' ? x === first1 : ks.some(k => DID[k][0] === wantDid))) did.push({ a, x, ks }); }
    did.sort((p, q) => q.x.localeCompare(p.x) || q.a.applied_on.localeCompare(p.a.applied_on));
    $('did-note').textContent = num(did.length) + (did.length === 1 ? ' update' : ' updates') + ' in these dates, also for jobs you applied to earlier.';
    table('did', cut('did-more', did, 'did', 100), ({ a, x, ks }) => [[day(x), 'd'], [ks.map(k => DID[k][1]).join(', '), 'w'], [a.company, 'w'], [roleCell(a), 'w'], [LABEL[a.channel], 'w'], [day(a.applied_on), 'd']], 'Nothing in these dates.');

    const latest = new Map(); for (const s of data.status) { const p = latest.get(s.application_id) || {}; latest.set(s.application_id, { applicants: s.applicants ?? p.applicants, opened: s.opened ?? p.opened }); }
    const aq = $('search').value.trim().toLowerCase(), as = $('app-status').value;
    // jobs applied to in these dates, plus older ones where a recruiter did something in these dates. A status means "got this far", so a contacted job is also a viewed one
    const step = { Viewed: viewed, 'Resume viewed': resume, Contacted: contacted, Shortlisted: shortlisted, Interviewed: (a, x) => has(a, 'interviewed', x), 'Not selected': (a, x) => has(a, 'rejected', x) }[as];
    const list = picked().map(a => { const on = Object.values(a.ev).sort(), sent = inRange(a.applied_on), acts = step ? [on.find(x => step(a, x))].filter(x => x && inRange(x)) : on.filter(inRange); if (!sent && !acts.length) return null;
      const [st, since] = statusOf(a, last); return { ...a, st, since, sent, key: [sent ? a.applied_on : '', ...acts].sort().pop(), ...latest.get(a.id) }; })
      .filter(a => a && (!as || (step ? step(a, last) : a.st === as)) && (!aq || [a.company, a.role, a.location].join(' ').toLowerCase().includes(aq))).sort((p, q) => q.key.localeCompare(p.key) || p.sent - q.sent);
    const hiddenDaily = sumDaily(S.from, d);
    $('apps-note').textContent = num(list.filter(a => a.sent).length) + ' applied in these dates' + (list.some(a => !a.sent) ? ', ' + num(list.filter(a => !a.sent).length) + ' applied earlier with news in these dates.' : '.') + (hiddenDaily ? ' Naukri no longer lists the ' + num(hiddenDaily) + ' jobs you applied to in these dates before ' + day(trackedFrom) + ', so only their daily counts are kept.' : '');
    table('apps', cut('apps-more', list, 'apps', 200), a => [[a.company, 'w'], [roleCell(a), 'w'], [a.location, 'w'], [a.budget || 'NA', a.budget ? 'd' : 'd muted'], [matchCell(a), a.match == null ? 'n muted' : 'n'], [a.sent ? day(a.applied_on) : two(day(a.applied_on), 'Applied earlier'), 'd'], [a.channel === 'Naukri' ? (a.invited ? 'Naukri Easy Apply, invited' : 'Naukri Easy Apply') : a.channel === 'Others' ? 'Others: ' + a.source.toLowerCase() : LABEL[a.channel], 'w'], [a.sent_by], [tag(a.st, ['Interviewed', 'Shortlisted', 'Contacted', 'Resume viewed', 'Viewed'].includes(a.st) ? 'good' : a.st === 'Not selected' ? 'bad' : 'none')], [a.since ? day(a.since) : '—', 'd'], [num(a.applicants), 'n'], [num(a.opened), 'n']], 'No applications match.');

    const D = new Map(), at = x => D.get(x) || D.set(x, { n: 0, nd: 0, l: 0, f: 0, x: 0, v: 0, c: 0, r: 0, m: 0 }).get(x), put = (x, k, n = 1) => { if (x && inRange(x)) at(x)[k] += n; };
    for (const a of picked()) { put(a.applied_on, { Others: 'x', 'Naukri Direct': 'nd', LinkedIn: 'l', Referred: 'f' }[a.channel] || 'n'); put(a.ev.viewed, 'v'); put([a.ev.contact_viewed, a.ev.emailed, a.ev.interviewed].filter(Boolean).sort()[0], 'c'); put(a.ev.rejected, 'r'); }
    for (const r of dailyOn()) put(r.applied_on, 'n', r.count); for (const m of data.messages) if (through(m)) put(m.received_on, 'm');
    table('days', cut('days-more', [...D.keys()].sort().reverse(), 'days', 60), x => { const r = D.get(x); return [[button(day(x), () => go(x)), 'd'], [num(r.n), 'n'], [num(r.nd), 'n'], [num(r.l), 'n'], [num(r.f), 'n'], [num(r.x), 'n'], [num(r.v), 'n'], [num(r.c), 'n'], [num(r.r), 'n'], [num(r.m), 'n']]; }, 'No activity in these dates.');
  }

  // ---- controls
  const show = (a, b) => { S.from = clamp(a); S.date = clamp(b); S.msgs = 50; S.apps = 100; S.days = 30; S.did = 50; render(); }, go = x => show(x, x);
  $('tab-summary').onclick = () => { S.page = 'summary'; render(); }; $('tab-details').onclick = () => { S.page = 'details'; render(); };
  $('prev').onclick = () => { const n = span(S.from, S.date), b = clamp(add(S.from, -1)); show(add(b, 1 - n), b); };
  $('next').onclick = () => { const n = span(S.from, S.date), b = clamp(add(S.date, n)); show(add(b, 1 - n), b); };
  $('from').onchange = e => { const x = e.target.value && clamp(e.target.value); x ? show(x, x > S.date ? x : S.date) : render(); };
  $('date').onchange = e => { const x = e.target.value && clamp(e.target.value); x ? show(x < S.from ? x : S.from, x) : render(); };
  $('channel').onchange = $('by').onchange = $('fit').onchange = $('act').onchange = $('res').onchange = render;
  $('grain').onclick = e => { if (e.target.dataset.g) { S.grain = e.target.dataset.g; render(); } };
  for (const id of ['msg-status', 'msg-kind', 'app-status', 'did-kind']) $(id).onchange = () => { S.msgs = 50; S.apps = 100; details(); };
  addForm('add-company', 'target_companies'); addForm('add-role', 'target_roles');
  for (const id of ['msg-search', 'search']) $(id).oninput = () => details();
  let rs; window.addEventListener('resize', () => { clearTimeout(rs); rs = setTimeout(() => { if (data && S.page === 'summary') summary(); }, 200); });
  $('signout').onclick = () => db.auth.signOut({ scope: 'local' });
  $('login-form').onsubmit = async e => {
    e.preventDefault(); $('login-error').textContent = '';
    const { error } = await db.auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value });
    $('password').value = ''; if (error) $('login-error').textContent = error.message;
  };
  db.auth.onAuthStateChange((_event, session) => {
    const id = session?.user.id || null; $('login').hidden = !!id; $('app').hidden = !id;
    if (id === userId) return;                   // token refreshes must not reload the page
    userId = id; if (id) setTimeout(load, 0);     // Supabase calls are not allowed inside this callback
    else { data = null; for (const p of ['bar', 'summary', 'details']) $(p).hidden = true; for (const t of document.querySelectorAll('tbody')) t.replaceChildren(); }
  });
})();
