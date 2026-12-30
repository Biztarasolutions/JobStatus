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
  const S = { from: null, date: null, page: 'summary', grain: 'month', msgs: 50, apps: 100, days: 30 };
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
      const [apps, status, events, daily, messages, todo, ints, rounds] = await Promise.all([
        all('job_applications', ['applied_on', 'id']), all('job_status_daily', ['status_date', 'application_id']), all('application_events', ['event_date', 'application_id', 'event']),
        all('naukri_daily_applies', ['applied_on']), all('recruiter_messages', ['received_on', 'id']), all('todo_items', ['opened_on', 'item']),
        all('interview_processes', ['id']), all('interview_rounds', ['held_on', 'process_id', 'label'])]);
      data = { apps, status, daily, messages, todo, ints: ints.map(i => ({ ...i, rounds: rounds.filter(r => r.process_id === i.id).sort((a, b) => a.held_on.localeCompare(b.held_on) || (a.round_no || 0) - (b.round_no || 0)) })) };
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
  function interviews() {
    const now = iso(Date.now() + 19800000), d = now > last ? now : last;      // today in India
    return $('fit').value === 'no' ? [] : data.ints.filter(i => (!$('channel').value || i.channel === $('channel').value) && (!$('by').value || i.sent_by === $('by').value)).map(i => {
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
  const roleCell = a => {
    if (a.id.startsWith('li-') && a.role.startsWith('Job title is')) { const l = document.createElement('a'); l.textContent = 'See job title in the email'; l.target = '_blank'; l.rel = 'noopener'; l.href = 'https://mail.google.com/mail/#all/' + encodeURIComponent(a.id.slice(3)); return l; }
    if (a.relevant) return a.role; const e = document.createElement('div'), s = document.createElement('small'); s.textContent = 'Not relevant'; e.append(a.role, document.createElement('br'), s); return e; };
  const button = (t, f) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.onclick = f; return b; };

  function render() {
    history.replaceState(null, '', '#' + S.page + '/' + S.from + '/' + S.date);
    $('from').value = S.from; $('date').value = S.date; $('prev').disabled = S.from <= first; $('next').disabled = S.date >= last;
    for (const p of ['summary', 'details']) { $(p).hidden = S.page !== p; S.page === p ? $('tab-' + p).setAttribute('aria-current', 'page') : $('tab-' + p).removeAttribute('aria-current'); }
    for (const b of $('grain').children) { b.setAttribute('aria-pressed', String(b.dataset.g === S.grain)); }
    S.page === 'summary' ? summary() : details();
  }

  function bars(id, rows, total) {
    $(id).replaceChildren(...rows.map(([l, n]) => {
      const b = document.createElement('div'), h = document.createElement('div'), t = document.createElement('div'), i = document.createElement('i');
      for (const x of [l, num(n) + ' (' + pct(100 * n / total) + ')']) { const s = document.createElement('span'); s.textContent = x; h.append(s); }
      t.className = 'track'; i.style.width = 100 * n / total + '%'; t.append(i); b.append(h, t); return b;
    }));
  }

  // ---- page 1
  function summary() {
    const d = S.date, from = S.from, len = span(from, d), apps = picked().filter(a => a.applied_on <= d);
    const now = apps.filter(a => a.applied_on >= from), allDays = span(first, d), appSpan = Math.max(len, span(firstApp, d)), whole = from <= first;
    $('kpi-title').textContent = rangeText();
    $('kpi-note').textContent = (whole ? '' : 'Compared with your average up to ' + day(d) + '. ') + (['Others', 'Naukri Direct', 'LinkedIn', 'Referred'].includes($('channel').value) ? 'These applications show only what LinkedIn and companies emailed you.' + ($('channel').value === 'Referred' ? ' A company\'s first email, interview or rejection counts as viewed.' : '') : 'Viewed covers Naukri and LinkedIn Easy Apply, and Referred once the company emails, interviews or rejects you. The other percentages cover Naukri Easy Apply. Naukri details are known from ' + day(trackedFrom) + ' on.') + (len <= 7 ? ' Recruiters often take days to look, so recent applications start low.' : '') + (whole ? '' : ' Actual is the share of the applications sent in these dates. The number beside it is everything that happened in these dates, including on older applications.' + (!$('channel').value || $('channel').value === 'Naukri' ? from < add(trackedFrom, 30) ? ' That number is too low here, because Naukri no longer shows jobs sent before ' + day(trackedFrom) + '.' : '' : ''));
    const T = now.filter(a => a.tracked), TA = apps.filter(a => a.tracked), rate = (l, f) => l.length ? 100 * l.filter(a => f(a, d)).length / l.length : null;
    const sent = now.length + sumDaily(from, d), sentAll = apps.length + sumDaily(first, d);
    const msgs = data.messages.filter(m => m.received_on <= d && through(m)), mNow = msgs.filter(m => m.received_on >= from), need = msgs.filter(m => m.kind === 'Email' && (m.relevant || $('fit').value)), needNow = need.filter(m => m.received_on >= from), done = m => msgStatus(m, d) === 'Replied';
    const rr = l => l.length ? 100 * l.filter(done).length / l.length : null, per = len === 1 ? ' a day' : ' per ' + len + ' days', box = $('tiles'); box.replaceChildren();
    const count = l => f => l.filter(a => f(a, d)).length;
    // Actual follows the applications sent in these dates. The second number counts what happened in these dates, also on older applications.
    const activity = (list, all, f, word) => { if (!list.length && !all.length) return null; const before = add(from, -1), n = all.filter(a => f(a, d) && !f(a, before)).length;
      return { label: word[0].toUpperCase() + word.slice(1) + 's', value: n, sub: num(n) + ' ' + word + (n === 1 ? '' : 's') + (whole ? ' in total' : ' in these dates, including older applications') }; };
    const tile = (color, name, value, avg, isPct, sub, lowerIsBetter, act) => {
      const c = document.createElement('div'); c.className = 'card t-' + color; const p = document.createElement('p'), b = document.createElement('b'), s = document.createElement('small'); p.textContent = name; b.textContent = isPct ? pct(value) : num(value); c.append(p);
      if (act) { const two = document.createElement('div'); two.className = 'two'; for (const [l, e] of [['Actual', b], [act.label, document.createElement('b')]]) { const x = document.createElement('div'), t = document.createElement('small'); t.textContent = l; if (e !== b) e.textContent = num(act.value); x.append(t, e); two.append(x); } c.append(two); } else c.append(b);
      if (!whole && avg != null) { const m = document.createElement('div'); m.className = 'cmp'; if (act) m.append('Actual '); const diff = value == null ? null : value - avg;
        if (diff != null) { const e = document.createElement('span'), flat = Math.abs(diff) < .05; e.className = flat ? '' : (diff > 0) !== !!lowerIsBetter ? 'up' : 'down'; e.textContent = flat ? 'Same as ' : (diff > 0 ? '▲ ' : '▼ ') + one(Math.abs(diff)) + (isPct ? ' pts ' : ' '); m.append(e); }
        m.append('Average ' + (isPct ? pct(avg) : one(avg) + per)); c.append(m); }
      s.textContent = act ? 'Actual: ' + sub : sub; c.append(s); if (act) { const t = document.createElement('small'); t.className = 'act'; t.textContent = act.sub; c.append(t); } box.append(c);
    };
    const direct = ['Others', 'Naukri Direct', 'LinkedIn', 'Referred'].includes($('channel').value), E = direct ? now : T, EA = direct ? apps : TA; // direct applications only show email replies
    const of = f => !T.length && !direct && sent ? 'Not known for jobs sent before ' + day(trackedFrom) : num(count(T)(f)) + ' of ' + num(T.length) + (direct ? ' tracked' : ' applications');
    // compact tiles: icon, big number, change, 12-month line, a bar split by channel and one row per channel
    const el = (t, cls, text) => { const e = document.createElement(t); e.className = cls; if (text != null) e.textContent = text; return e; };
    const mark = (x, text) => el('span', 'pill' + (x > 0 ? ' pos' : x < 0 ? ' neg' : ''), (x > 0 ? '▲ ' : x < 0 ? '▼ ' : '') + text), pts = x => mark(x, Math.abs(x) + ' pts'), whole0 = v => v > 0 && v < .5 ? '<1%' : Math.round(v) + '%';
    const svg = (cls, view, label, shapes) => { const NS = 'http://www.w3.org/2000/svg', g = document.createElementNS(NS, 'svg'); g.setAttribute('viewBox', view); g.setAttribute('class', cls); if (label) { g.setAttribute('role', 'img'); g.setAttribute('aria-label', label); const t = document.createElementNS(NS, 'title'); t.textContent = label; g.append(t); } else g.setAttribute('aria-hidden', 'true'); for (const [tag, at] of shapes) { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); g.append(e); } return g; };
    const ICON = { send: [['path', { d: 'M10 14 21 3M21 3l-6.5 18a.55.55 0 0 1-1 0L10 14l-7-3.500a.55.55 0 0 1 0-1Z' }]], eye: [['path', { d: 'M2.500 12C5 7.500 8.200 5.300 12 5.300s7 2.200 9.500 6.700c-2.500 4.500-5.700 6.700-9.500 6.700S5 16.500 2.500 12Z' }], ['circle', { cx: 12, cy: 12, r: 2.8 }]] };
    let m0 = bucket(d, 'month'); for (let i = 0; i < 11; i++) m0 = bucket(add(m0, -1), 'month'); if (m0 < first) m0 = bucket(first, 'month');
    const spark = (rows, what) => {   // rows: [date, count]
      const mk = keysFor(m0, d, 'month'), mv = mk.map(() => 0), mi = new Map(mk.map((k, i) => [k, i])); for (const [x, k] of rows) if (x >= m0 && x <= d) mv[mi.get(bucket(x, 'month'))] += k;
      const max = Math.max(...mv); if (mk.length < 2 || !max) return '';
      const P = mv.map((v, i) => [5 + i * 90 / (mk.length - 1), 33 - 27 * v / max]), e = P[P.length - 1]; let p = 'M' + P[0].join(' ');
      for (let i = 1; i < P.length; i++) { const m = (P[i - 1][0] + P[i][0]) / 2; p += 'C' + [m, P[i - 1][1], m, P[i][1], ...P[i]].join(' '); }
      return svg('spark', '0 0 100 38', what + ' per month: ' + mk.map((k, i) => short(k, 'month') + ' ' + num(mv[i])).join(', '), [['path', { d: p + 'L95 36L5 36Z', class: 'area' }], ['path', { d: p, class: 'line' }], ['circle', { cx: e[0], cy: e[1], r: 2.8 }]]);
    };
    const CH = [['Naukri', 'Naukri', 1], ['LinkedIn', 'LinkedIn', 5], ['Naukri Direct', 'N-Comp', 4], ['Referred', 'Ref', 6], ['Others', 'Others', 2]].map(([ch, name, k]) => ({ ch, name, color: 'var(--s' + k + ')' }));
    const compact = ({ color, name, icon, big, pill, tip, line, chip, chipTip, rows }) => {   // rows: {name, color, n, cells, tip}
      const c = el('div', 'card compact t-' + color), p = el('p', ''), i = el('span', 'icon'), top = el('div', 'top'); i.append(svg('', '0 0 24 24', '', ICON[icon])); p.append(i, name);
      if (chip) { const x = el('span', 'chip', chip); x.title = chipTip; p.append(x); }
      top.append(el('b', '', big), pill || '', line || ''); if (pill) pill.title = tip; c.append(p, top);
      if (rows.length > 1) {
        const bar = el('div', 'split'), list = el('div', 'shares' + (rows[0].cells.length > 2 ? ' three' : '') + (whole ? ' plain' : ''));
        for (const r of rows) { const e = el('div', 'row'), dot = el('i', ''); e.title = r.tip; dot.style.background = r.color; e.append(dot, el('span', 'l', r.name), ...r.cells); list.append(e); if (r.n) { const seg = el('i', ''); seg.style.cssText = 'flex:' + r.n + ' 1 0;background:' + r.color; seg.title = r.tip; bar.append(seg); } }
        if (bar.children.length) c.append(bar); c.append(list);
      }
      box.append(c);
    };
    {
      const n = (l, ch, a) => l.filter(x => x.channel === ch).length + (ch === 'Naukri' ? sumDaily(a, d) : 0), avg = sentAll * len / appSpan, g = Math.round(100 * (sent / avg - 1));
      compact({ color: 'blue', name: 'Applications sent', icon: 'send', big: num(sent), pill: whole ? null : mark(g, Math.abs(g) + '%'), tip: 'Average ' + one(avg) + per, line: spark([...apps.map(a => [a.applied_on, 1]), ...dailyOn().map(x => [x.applied_on, x.count])], 'Sent'),
        rows: sent ? CH.map(p => ({ ...p, n: n(now, p.ch, from), all: n(apps, p.ch, first) })).filter(p => p.all).map(p => { const b = p.all * len / appSpan, x = !p.n && b < .5 ? 0 : Math.round(100 * (p.n / b - 1));
          return { ...p, tip: LABEL[p.ch] + ': ' + num(p.n) + ', ' + pct(100 * p.n / sent) + ' of all' + (whole ? '' : '. Average ' + one(b) + per), cells: [el('span', 'v', num(p.n)), whole ? '' : mark(x, num(Math.abs(x)) + '%')] }; }) : [] });
    }
    // LinkedIn emails you when a company views the application. Its weekly email also listed resume downloads, until LI_RESUME_TO.
    const isLi = a => a.channel === 'LinkedIn', isRef = a => a.channel === 'Referred', withLi = a => a.tracked || isLi(a) || isRef(a), VT = now.filter(withLi), VA = apps.filter(withLi);
    const RL = now.filter(a => isLi(a) && a.applied_on <= LI_RESUME_TO), RT = [...T, ...RL], RA = apps.filter(a => a.tracked || RL.length && isLi(a) && a.applied_on <= LI_RESUME_TO), li = $('channel').value === 'LinkedIn';
    const split = (list, f, none) => [['Naukri', list.filter(a => a.tracked)], ['LinkedIn', list.filter(isLi)], ['Referred', list.filter(isRef)]].filter(x => x[1].length).map(([l, x]) => num(count(x)(f)) + ' of ' + num(x.length) + ' ' + l).join(', ') || none;
    {   // the rate covers applications sent in these dates, the counts are views that happened in these dates
      const on = a => Object.values(a.ev).sort().find(x => viewed(a, x)), seen = VA.map(a => [on(a), a]).filter(x => x[0] && x[0] <= d), inD = seen.filter(x => x[0] >= from), r = rate(VT, viewed), b = rate(VA, viewed);
      if (VA.length) compact({ color: 'sun', name: 'Viewed by recruiter', icon: 'eye', big: r == null ? '—' : whole0(r), pill: whole || r == null ? null : pts(Math.round(r - b)), tip: 'Actual ' + (r == null ? '—' : pct(r)) + ', average ' + pct(b), line: spark(seen.map(x => [x[0], 1]), 'Views'), chip: num(inD.length) + (inD.length === 1 ? ' view' : ' views'), chipTip: 'Views in these dates, also of older applications',
        rows: CH.map(p => ({ ...p, L: VT.filter(a => a.channel === p.ch), A: VA.filter(a => a.channel === p.ch), n: inD.filter(x => x[1].channel === p.ch).length })).filter(p => p.A.length).map(p => { const a = rate(p.L, viewed), z = rate(p.A, viewed);
          return { ...p, tip: LABEL[p.ch] + ': ' + num(p.n) + ' views in these dates. Of ' + num(p.L.length) + ' applications sent in these dates, ' + num(count(p.L)(viewed)) + ' viewed' + (a == null ? '' : ', ' + pct(a)) + (whole ? '' : '. Average ' + pct(z)), cells: [el('span', 'n', num(p.n)), el('span', 'v', a == null ? '—' : whole0(a)), whole ? '' : a == null ? el('span', '') : pts(Math.round(a - z))] }; }) });
      else tile('sun', 'Viewed by recruiter', null, null, true, of(viewed));
    }
    tile('sun', 'Resume viewed', rate(RT, resume), rate(RA, resume), true, split(RT, resume, $('channel').value === 'Referred' ? 'Not known for referred applications' : li ? 'LinkedIn stopped emailing this after ' + day(LI_RESUME_TO) : of(resume)) + (T.length && VT.some(isLi) && !RL.length ? '. LinkedIn stopped emailing this after ' + day(LI_RESUME_TO) : ''), false, activity(RT, VA, resume, 'resume view'));
    tile('green', 'Recruiter contacted', rate(E, contacted), rate(EA, contacted), true, !E.length ? of(contacted) : num(count(E)(contacted)) + ' of ' + num(E.length) + (direct ? ' applications. Emailed you after you applied' : ' applications. Emailed you or opened your contact details'), false, activity(E, EA, contacted, 'contact'));
    tile('green', 'Shortlisted', rate(T, (a, x) => has(a, 'shortlisted', x)), rate(TA, (a, x) => has(a, 'shortlisted', x)), true, of((a, x) => has(a, 'shortlisted', x)), false, activity(T, TA, (a, x) => has(a, 'shortlisted', x), 'shortlist'));
    tile('pink', 'Recruiters reached out', mNow.length, msgs.length * len / allDays, false, num(mNow.filter(m => m.kind === 'Email').length) + ' emails and messages, ' + num(mNow.filter(m => m.kind === 'Naukri invite').length) + ' Naukri invites, ' + num(mNow.filter(m => m.kind === 'Referral').length) + ' referrals');
    tile('pink', 'You replied', rr(needNow), rr(need), true, num(needNow.filter(done).length) + ' of ' + num(needNow.length) + ($('fit').value ? '' : ' relevant') + ' recruiter messages, from Gmail');
    const ints = interviews(), went = ints.flatMap(i => i.went.filter(r => r.held_on <= d).map(r => ({ ...r, co: i.company, ch: i.channel }))), wNow = went.filter(r => r.held_on >= from), firms = l => new Set(l.map(r => r.co)).size;
    tile('green', 'Interview rounds attended', wNow.length, went.length * len / allDays, false, (wNow.length ? 'With ' + num(firms(wNow)) + (firms(wNow) === 1 ? ' company' : ' companies') + '. Rounds: ' + Object.keys(LABEL).map(c => [c, wNow.filter(r => r.ch === c).length]).filter(x => x[1]).map(x => num(x[1]) + ' ' + LABEL[x[0]]).join(', ') : 'None in these dates'));
    tile('blue', 'Not selected', rate(E, (a, x) => has(a, 'rejected', x)), rate(EA, (a, x) => has(a, 'rejected', x)), true, E.length ? num(count(E)((a, x) => has(a, 'rejected', x))) + ' of ' + num(E.length) + ' applications' : of(viewed), true, activity(E, EA, (a, x) => has(a, 'rejected', x), 'rejection'));

    // good news first: the best true facts for these dates
    const wins = [[count(T)((a, x) => has(a, 'shortlisted', x)), n => n === 1 ? 'application shortlisted' : 'applications shortlisted'], [count(E)(contacted), n => (n === 1 ? 'application' : 'applications') + ' where a recruiter emailed you or opened your contact details'],
      [wNow.length, n => (n === 1 ? 'interview round' : 'interview rounds') + ' attended, with ' + num(firms(wNow)) + (firms(wNow) === 1 ? ' company' : ' companies')], [mNow.length, () => 'recruiter messages and invites'], [count(VT)(viewed), n => (n === 1 ? 'application' : 'applications') + ' opened by a recruiter'], [sent, () => 'applications sent. That takes persistence']].filter(w => w[0]).slice(0, 4);
    $('hero-title').textContent = mNow.length ? 'Recruiters reached out to you ' + (mNow.length === 1 ? 'once' : num(mNow.length) + ' times') + (len === 1 ? ' on this day' : '') : wins.length ? 'Every application is moving you forward' : 'Your progress will show up here';
    $('wins').replaceChildren(...wins.map(([n, l]) => { const e = document.createElement('div'), b = document.createElement('b'), t = document.createElement('span'); b.textContent = num(n); t.textContent = l(n); e.append(b, t); return e; }));

    // the charts always cover the 12 months that end on the To date, whatever the From date is
    let ys = bucket(d, 'month'); for (let i = 0; i < 11; i++) ys = bucket(add(ys, -1), 'month'); if (ys < first) ys = bucket(first, 'month');
    const year = apps.filter(a => a.applied_on >= ys), YT = year.filter(a => a.tracked), yearText = (span(ys, d) > 334 ? 'The 12 months to ' + day(d) : 'From ' + day(first) + ', when your data starts, to ' + day(d)) + '. ';
    $('c3').closest('.card').hidden = !YT.length;   // needs recruiter activity, known from trackedFrom
    // applications over time
    const g = S.grain, cs = g === 'day' ? [add(d, -29), first].sort()[1] : ys, trend = year.filter(a => a.applied_on >= cs), trendText = g === 'day' ? 'The ' + num(span(cs, d)) + ' days to ' + day(d) + '. ' : yearText;   // daily bars cover 30 days
    const keys = keysFor(cs, d, g), at = new Map(keys.map((k, i) => [k, i])), zero = () => keys.map(() => 0), nk = zero(), cl = zero(), dr = zero(), nd = zero(), lk = zero(), rf = zero();
    for (const a of trend) (a.channel === 'LinkedIn' ? lk : a.channel === 'Referred' ? rf : a.channel === 'Others' ? dr : a.channel === 'Naukri Direct' ? nd : a.sent_by === 'Claude' ? cl : nk)[at.get(bucket(a.applied_on, g))]++;
    for (const x of dailyOn()) if (x.applied_on >= cs && x.applied_on <= d) nk[at.get(bucket(x.applied_on, g))] += x.count;
    const s1 = [{ name: 'Naukri Easy Apply, sent by you', color: 'var(--s1)', values: nk }, { name: 'Naukri Easy Apply, sent by Claude', color: 'var(--s3)', values: cl }, { name: 'Naukri-Company', color: 'var(--s4)', values: nd }, { name: 'LinkedIn Easy Apply', color: 'var(--s5)', values: lk }, { name: 'Referred', color: 'var(--s6)', values: rf }, { name: 'Others', color: 'var(--s2)', values: dr }].filter(s => s.values.some(Boolean));
    $('c1-note').textContent = trendText + (cs >= trackedFrom || !dailyOn().length && !$('fit').value ? '' : $('fit').value ? 'Naukri applications before ' + day(trackedFrom) + ' are left out, because their job titles are not known.' : 'Naukri counts before ' + day(trackedFrom) + ' come from Naukri\'s daily emails and can be slightly low.') + (g === 'week' ? ' Weeks start on Monday.' : '');
    JobCharts.legend('c1-legend', s1); JobCharts.draw('c1', { type: 'bar', labels: s1.length ? keys.map(k => short(k, g)) : [], series: s1, fmt: num });

    // recruiter actions, counted on the date they happened, also on applications sent earlier
    const ch = $('channel').value, firstOn = (a, f) => Object.values(a.ev).sort().find(x => f(a, x)), knownFrom = bucket(trackedFrom, g);
    const by = (l, f) => { const v = zero(); for (const a of l) { const on = firstOn(a, f); if (on && on >= cs && on <= d) v[at.get(bucket(on, g))]++; } return v; }, YL = apps.filter(a => a.channel === 'LinkedIn');
    const s2 = [['Naukri: viewed', 'var(--s1)', TA, viewed], ['Naukri: resume viewed', 'var(--s2)', TA, (a, x) => has(a, 'resume_viewed', x)], ['Naukri: contacted', 'var(--s3)', TA, contacted], ['LinkedIn: viewed', 'var(--s5)', YL, viewed], ['LinkedIn: resume downloaded', 'var(--s6)', YL, resume], ['Referred: viewed', 'var(--s4)', apps.filter(isRef), viewed], ...(direct ? [[LABEL[ch] + ': contacted', 'var(--s3)', apps, contacted]] : [])]
      .map(([name, color, l, f]) => ({ name, color, values: l === TA ? by(l, f).map((v, i) => keys[i] < knownFrom ? null : v) : by(l, f) })).filter(s => s.values.some(Boolean));
    $('c2').closest('.card').hidden = !s2.length;
    $('c2-note').textContent = trendText + 'Number of applications, by the ' + g + ' the recruiter acted. The bars on top show how many jobs you applied to, on their own scale.' + (TA.length && cs < trackedFrom ? ' Naukri shows this only for jobs sent from ' + day(trackedFrom) + ' on.' : '');
    const sentBars = { name: 'Applied', color: 'var(--applied)', values: keys.map((_, i) => s1.reduce((t, s) => t + s.values[i], 0)) };
    JobCharts.legend('c2-legend', [sentBars, ...s2]); JobCharts.draw('c2', { type: 'line', strip: sentBars, labels: s2.length ? keys.map(k => short(k, g)) : [], series: s2, fmt: num });

    // funnel
    $('c3-note').textContent = yearText + 'Naukri Easy Apply applications' + (ys < trackedFrom ? ' sent from ' + day(trackedFrom) + ' on.' : '.');
    bars('c3', YT.length ? [['Sent', () => true], ['Viewed', viewed], ['Resume viewed', (a, x) => has(a, 'resume_viewed', x)], ['Contact details opened', (a, x) => has(a, 'contact_viewed', x)], ['Shortlisted', (a, x) => has(a, 'shortlisted', x)], ['Contacted by email', (a, x) => has(a, 'emailed', x)], ['Interviewed', (a, x) => has(a, 'interviewed', x)]].map(([l, fn]) => [l, count(YT)(fn)]) : [], YT.length);

    // recruiters per month
    const mk = keysFor(ys, d, 'month'), yM = msgs.filter(m => m.received_on >= ys), cnt = f => mk.map(k => yM.filter(m => f(m) && bucket(m.received_on, 'month') === k).length);
    $('c4-note').textContent = yearText + 'Others are emails and LinkedIn messages that did not come through Naukri or a referral.';
    const s4 = [{ name: 'Naukri invites', color: 'var(--s1)', values: cnt(m => m.kind === 'Naukri invite') }, { name: 'Naukri emails', color: 'var(--s4)', values: cnt(m => m.kind === 'Email' && m.source === 'Naukri') }, { name: 'Referrals', color: 'var(--s6)', values: cnt(m => msgChannel(m) === 'Referred') }, { name: 'Others', color: 'var(--s2)', values: cnt(m => msgChannel(m) === 'Others') }].filter(s => s.values.some(Boolean));
    JobCharts.legend('c4-legend', s4); JobCharts.draw('c4', { type: 'bar', labels: s4.length ? mk.map(k => short(k, 'month')) : [], series: s4, fmt: num });

    // interviews
    const im = v => mk.map(k => went.filter(r => v(r) && bucket(r.held_on, 'month') === k).length);
    const s6 = [['First round', 'var(--s1)', r => r.round_no === 1], ['Second round', 'var(--s2)', r => r.round_no === 2], ['Third round', 'var(--s3)', r => r.round_no >= 3], ['Intro or screening call', 'var(--s4)', r => !r.round_no]].map(([name, color, v]) => ({ name, color, values: im(v) })).filter(s => s.values.some(Boolean));
    $('c6-note').textContent = yearText + 'From the invites in your Gmail. A round counts as attended unless it was moved or you wrote that you could not join.';
    JobCharts.legend('c6-legend', s6); JobCharts.draw('c6', { type: 'bar', labels: s6.length ? mk.map(k => short(k, 'month')) : [], series: s6, fmt: num });
    const intNow = ints.filter(i => i.seen.some(r => (r.held_on || r.invited_on) >= ys && (r.held_on || r.invited_on) <= d)), ends = new Map(); for (const i of intNow) ends.set(i.st, (ends.get(i.st) || 0) + 1);
    const rank = l => l === 'Offer' ? 0 : l === 'Scheduled' ? 1 : l.startsWith('Waiting') ? 2 : l === 'On hold' ? 3 : l.startsWith('Not selected') ? 9 - (+l.slice(-1) || 0) : 10;
    $('c7-note').textContent = intNow.length ? yearText + num(intNow.length) + (intNow.length === 1 ? ' process' : ' processes') + ' with the latest result. With no next round or offer ' + WAIT + ' days after the last one, it counts as not selected.' : yearText + 'No interviews.';
    bars('c7', [...ends].sort((a, b) => rank(a[0]) - rank(b[0])), intNow.length);

    // comparison
    // an interview belongs to the date you applied, or to its first invite when that date is not known
    const led = ints.filter(i => i.went.length && inRange(i.applied_on || i.seen[0].invited_on)), rowOf = (l, list, n, got, sub) => ({ l, list, n, got, sub });
    const chan = Object.keys(LABEL).map(c => { const list = now.filter(a => a.channel === c); return rowOf(LABEL[c], c === 'Naukri' ? T : list, list.length + (c === 'Naukri' ? sent - now.length : 0), led.filter(i => i.channel === c).length, c); }).filter(r => r.n || r.got);
    const kinds = [['A recruiter invited you', T.filter(a => a.invited)], ['You found the job', T.filter(a => !a.invited && a.sent_by === 'You')], ['Claude found the job', T.filter(a => !a.invited && a.sent_by === 'Claude')], ['Relevant jobs', T.filter(a => a.relevant)], ['Not relevant jobs', T.filter(a => !a.relevant)]].filter(r => r[1].length).map(([l, x]) => rowOf(l, x, x.length, count(x)((a, y) => has(a, 'interviewed', y))));
    $('c5-note').textContent = 'Applications sent in these dates. Interviewed counts the applications that led to an interview you attended, whenever it took place.' + (T.length && from < trackedFrom ? ' Naukri views, contacts and shortlists are known from ' + day(trackedFrom) + ' on.' : '') + (kinds.some(r => r.l.startsWith('Claude')) ? ' Claude\'s applications started on 29 Dec 2026, so give them time before comparing.' : '');
    const share = (r, f, ok) => ok && r.list.length ? pct(rate(r.list, f)) : '—', cells5 = r => [[r.l, 'w'], [num(r.n), 'n'], [share(r, viewed, !r.sub || ['Naukri', 'LinkedIn', 'Referred'].includes(r.sub)), 'n'], [share(r, contacted, true), 'n'], [share(r, (a, x) => has(a, 'shortlisted', x), !r.sub || r.sub === 'Naukri'), 'n'], [r.got ? num(r.got) + (r.n ? ' (' + (100 * r.got / r.n < .1 ? 'under 0.1%' : pct(100 * r.got / r.n)) + ')' : '') : '0', 'n']];
    table('c5', chan, cells5, 'No applications in these dates.');
    $('c5b').closest('.scroll').hidden = !kinds.length; table('c5b', kinds, cells5, '');
  }

  // ---- page 2
  const cut = (id, rows, key, stepBy) => { $(id).hidden = rows.length <= S[key]; $(id).onclick = () => { S[key] += stepBy; details(); }; return rows.slice(0, S[key]); };
  function details() {
    const d = S.date;
    table('todo', data.todo.filter(t => t.opened_on <= d && (!t.closed_on || t.closed_on > d)), t => [[t.kind, 'd'], [t.item, 'w'], [t.detail, 'w'], [day(t.opened_on), 'd']], 'Nothing was open on ' + day(d) + '.');

    const two = (a, b) => { const e = document.createElement('div'), s = document.createElement('small'); e.append(a); if (b) { s.textContent = b; e.append(document.createElement('br'), s); } return e; };
    const lastDate = i => (i.end || i.seen[i.seen.length - 1]).held_on, ints = interviews().filter(intInRange).sort((a, b) => lastDate(b).localeCompare(lastDate(a)));
    const nr = ints.reduce((t, i) => t + i.went.filter(r => inRange(r.held_on)).length, 0);
    $('int-note').textContent = num(nr) + (nr === 1 ? ' round' : ' rounds') + ' attended in these dates, in ' + num(ints.length) + (ints.length === 1 ? ' process' : ' processes') + '. Each process shows all its rounds. A round counts as attended unless it was moved or you wrote that you could not join. The result is always the latest one. With no next round or offer ' + WAIT + ' days after the last one, it counts as not selected. Tests are not counted.';
    table('ints', ints, i => {
      const l = document.createElement('div');
      i.seen.forEach((r, n) => { if (n) l.append(document.createElement('br')); l.append((r.round_no ? r.round_no + '. ' : '') + r.label + ', ' + day(r.held_on) + (r.attended ? '' : ' (not attended)')); if (r.moved_from) { const s = document.createElement('small'); s.textContent = ' moved from ' + short(r.moved_from); l.append(s); } });
      return [[i.company, 'w'], [i.role, 'w'], [two(LABEL[i.channel], i.applied_on ? 'Applied ' + day(i.applied_on) : i.via), 'w'], [l, 'w'], [num(i.went.length), 'n'], [i.end ? day(i.end.held_on) : '—', 'd'], [two(tag(i.st, i.cls), i.why), 'w']];
    }, 'No interviews in these dates.');

    const open = s => s === 'Not replied', q = $('msg-search').value.trim().toLowerCase(), want = $('msg-status').value, kind = $('msg-kind').value;
    const base = data.messages.filter(m => inRange(m.received_on) && through(m)).map(m => ({ ...m, st: msgStatus(m, d) })).reverse(), openNow = base.filter(m => m.kind === 'Email' && open(m.st));
    const ms = base.filter(m => (!kind || m.kind === kind) && (!want || (want === 'Replied' ? ['Replied', 'Applied'] : want === 'Not relevant' ? ['Not relevant'] : ['Not replied', 'Not applied']).includes(m.st)) && (!q || [m.sender, m.company, m.subject, m.source].join(' ').toLowerCase().includes(q)));
    $('msg-note').textContent = num(openNow.length) + ' relevant emails and messages in these dates without your reply. Only a reply sent from Gmail counts as replied.';
    table('msgs', cut('msgs-more', ms, 'msgs', 100), m => {
      const from = document.createElement('div'), s = document.createElement('small'); from.append(m.sender || '—'); if (m.company && m.company !== m.sender) { s.textContent = m.company; from.append(document.createElement('br'), s); }
      const a = document.createElement('a'); a.textContent = 'Open'; a.target = '_blank'; a.rel = 'noopener'; a.href = 'https://mail.google.com/mail/#all/' + encodeURIComponent(m.id);
      const st = document.createElement('div'); st.append(tag(m.st, open(m.st) ? 'bad' : ['Replied', 'Applied'].includes(m.st) ? 'good' : 'none'));
      if (m.st === 'Replied' && m.followed_up_on && m.followed_up_on <= d) { const n = document.createElement('small'); n.textContent = 'They wrote again ' + day(m.followed_up_on); st.append(document.createElement('br'), n); }
      return [[day(m.received_on), 'd'], [from, 'w'], [m.subject, 'w'], [m.kind === 'Email' ? two(m.topic, m.source === 'Naukri' ? 'Naukri' : m.source === 'Referral' ? 'Referred' : m.source === 'Email' ? 'Others' : 'Others, ' + m.source) : m.kind, 'd'], [st, 'd'], [a, 'd']];
    }, 'No messages match.');

    const latest = new Map(); for (const s of data.status) { if (s.status_date > d) break; const p = latest.get(s.application_id) || {}; latest.set(s.application_id, { applicants: s.applicants ?? p.applicants, opened: s.opened ?? p.opened }); }
    const aq = $('search').value.trim().toLowerCase(), as = $('app-status').value;
    const list = picked().filter(a => inRange(a.applied_on)).map(a => { const [st, since] = statusOf(a, d); return { ...a, st, since, ...latest.get(a.id) }; })
      .filter(a => (!as || a.st === as) && (!aq || [a.company, a.role, a.location].join(' ').toLowerCase().includes(aq))).reverse();
    const hiddenDaily = sumDaily(S.from, d);
    $('apps-note').textContent = num(list.length) + ' in these dates.' + (hiddenDaily ? ' Naukri no longer lists the ' + num(hiddenDaily) + ' jobs you applied to in these dates before ' + day(trackedFrom) + ', so only their daily counts are kept.' : '') + ' Naukri-Company, LinkedIn, Referred and Others applications show a status only when an email arrives.';
    table('apps', cut('apps-more', list, 'apps', 200), a => [[a.company, 'w'], [roleCell(a), 'w'], [a.location, 'w'], [day(a.applied_on), 'd'], [a.channel === 'Naukri' ? (a.invited ? 'Naukri Easy Apply, invited' : 'Naukri Easy Apply') : a.channel === 'Others' ? 'Others: ' + a.source.toLowerCase() : LABEL[a.channel], 'w'], [a.sent_by], [tag(a.st, ['Interviewed', 'Shortlisted', 'Contacted', 'Resume viewed', 'Viewed'].includes(a.st) ? 'good' : a.st === 'Not selected' ? 'bad' : 'none')], [a.since ? day(a.since) : '—', 'd'], [num(a.applicants), 'n'], [num(a.opened), 'n']], 'No applications match.');

    const D = new Map(), at = x => D.get(x) || D.set(x, { n: 0, nd: 0, l: 0, f: 0, x: 0, v: 0, c: 0, r: 0, m: 0 }).get(x), put = (x, k, n = 1) => { if (x && inRange(x)) at(x)[k] += n; };
    for (const a of picked()) { put(a.applied_on, { Others: 'x', 'Naukri Direct': 'nd', LinkedIn: 'l', Referred: 'f' }[a.channel] || 'n'); put(a.ev.viewed, 'v'); put([a.ev.contact_viewed, a.ev.emailed, a.ev.interviewed].filter(Boolean).sort()[0], 'c'); put(a.ev.rejected, 'r'); }
    for (const r of dailyOn()) put(r.applied_on, 'n', r.count); for (const m of data.messages) if (through(m)) put(m.received_on, 'm');
    table('days', cut('days-more', [...D.keys()].sort().reverse(), 'days', 60), x => { const r = D.get(x); return [[button(day(x), () => go(x)), 'd'], [num(r.n), 'n'], [num(r.nd), 'n'], [num(r.l), 'n'], [num(r.f), 'n'], [num(r.x), 'n'], [num(r.v), 'n'], [num(r.c), 'n'], [num(r.r), 'n'], [num(r.m), 'n']]; }, 'No activity in these dates.');
  }

  // ---- controls
  const show = (a, b) => { S.from = clamp(a); S.date = clamp(b); S.msgs = 50; S.apps = 100; S.days = 30; render(); }, go = x => show(x, x);
  $('tab-summary').onclick = () => { S.page = 'summary'; render(); }; $('tab-details').onclick = () => { S.page = 'details'; render(); };
  $('prev').onclick = () => { const n = span(S.from, S.date), b = clamp(add(S.from, -1)); show(add(b, 1 - n), b); };
  $('next').onclick = () => { const n = span(S.from, S.date), b = clamp(add(S.date, n)); show(add(b, 1 - n), b); };
  $('from').onchange = e => { const x = e.target.value && clamp(e.target.value); x ? show(x, x > S.date ? x : S.date) : render(); };
  $('date').onchange = e => { const x = e.target.value && clamp(e.target.value); x ? show(x < S.from ? x : S.from, x) : render(); };
  $('channel').onchange = $('by').onchange = $('fit').onchange = render;
  $('grain').onclick = e => { if (e.target.dataset.g) { S.grain = e.target.dataset.g; render(); } };
  for (const id of ['msg-status', 'msg-kind', 'app-status']) $(id).onchange = () => { S.msgs = 50; S.apps = 100; details(); };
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
