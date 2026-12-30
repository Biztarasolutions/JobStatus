(() => {
  const $ = id => document.getElementById(id);
  const cfg = window.JOB_STATUS_CONFIG, db = supabase.createClient(cfg.url, cfg.key), DAY = 864e5;
  const num = v => v == null ? '—' : v.toLocaleString('en-IN');
  const one = v => v == null ? '—' : (Math.round(v * 10) / 10).toLocaleString('en-IN');
  const pct = v => v == null ? '—' : one(v) + '%';
  const utc = d => new Date(d + 'T00:00:00Z'), iso = t => new Date(t).toISOString().slice(0, 10), add = (d, n) => iso(utc(d).getTime() + n * DAY);
  const day = d => utc(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const short = (d, g) => utc(d).toLocaleDateString('en-GB', g === 'month' ? { month: 'short', year: '2-digit', timeZone: 'UTC' } : { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const bucket = (d, g) => g === 'month' ? d.slice(0, 7) + '-01' : add(d, -((utc(d).getUTCDay() + 6) % 7));
  const S = { date: null, page: 'summary', period: 30, grain: 'month', msgs: 50, apps: 100, days: 30 };
  let data = null, firstApp = null, first = null, last = null, userId = null, trackedFrom = null;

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
    } catch (e) { $('message').textContent = 'The data could not be loaded: ' + e.message; return; }
    const dates = [...data.apps.map(a => a.applied_on), ...data.daily.map(d => d.applied_on), ...data.status.map(s => s.status_date), ...data.messages.map(m => m.received_on)].sort();
    if (!dates.length) { $('message').textContent = 'No data to show. Either nothing is saved yet, or this account is not on the viewer list.'; return; }
    first = dates[0]; last = dates[dates.length - 1]; firstApp = [...data.apps.map(a => a.applied_on), ...data.daily.map(r => r.applied_on)].sort()[0] || first; trackedFrom = data.apps.filter(a => a.tracked).map(a => a.applied_on).sort()[0] || last;
    $('message').textContent = ''; $('bar').hidden = false; $('date').min = first; $('date').max = last;
    const [p, d] = location.hash.slice(1).split('/');
    S.page = p === 'details' ? 'details' : 'summary'; S.date = /^\d{4}-\d\d-\d\d$/.test(d || '') && d >= first && d <= last ? d : last;
    render();
  }

  // ---- figures as they stood at the end of date d
  const has = (a, e, d) => a.ev[e] && a.ev[e] <= d;
  const viewed = (a, d) => ['viewed', 'resume_viewed', 'contact_viewed', 'shortlisted'].some(e => has(a, e, d));
  const contacted = (a, d) => has(a, 'contact_viewed', d) || has(a, 'emailed', d);
  const fits = x => !$('fit').value || x.relevant === ($('fit').value === 'yes');
  const through = m => fits(m) && (!$('channel').value || (m.source === 'Naukri' ? 'Naukri' : 'Others') === $('channel').value);
  const picked = () => data.apps.filter(a => fits(a) && (!$('channel').value || a.channel === $('channel').value) && (!$('by').value || a.sent_by === $('by').value));
  const dailyOn = () => ['', 'Naukri'].includes($('channel').value) && $('by').value !== 'Claude' && !$('fit').value ? data.daily : [];
  const inside = (x, a, b) => x >= a && x <= b;
  const sumDaily = (a, b) => dailyOn().reduce((t, r) => t + (inside(r.applied_on, a, b) ? r.count : 0), 0);
  function statusOf(a, d) {
    for (const [e, l] of [['rejected', 'Not selected'], ['shortlisted', 'Shortlisted']]) if (has(a, e, d)) return [l, a.ev[e]];
    if (contacted(a, d)) return ['Contacted', [a.ev.contact_viewed, a.ev.emailed].filter(x => x && x <= d).sort()[0]];
    if (has(a, 'resume_viewed', d)) return ['Resume viewed', a.ev.resume_viewed];
    if (has(a, 'viewed', d)) return ['Viewed', a.ev.viewed];
    return [a.tracked ? 'No activity yet' : 'Sent, not tracked', null];
  }
  function msgStatus(m, d) {
    if (m.kind !== 'Email') return m.replied_on && m.replied_on <= d ? 'Applied' : m.relevant ? 'Not applied' : 'Not relevant';
    return m.replied_on && m.replied_on <= d ? 'Replied' : m.relevant ? 'Not replied' : 'Not relevant';      // only a reply sent from Gmail counts
  }

  // Interviews: a round that was not moved counts as attended. No offer 30 days after the last round counts as a no.
  const WAIT = 30, roundName = r => r.round_no ? 'round ' + r.round_no : r.label.toLowerCase();
  function interviewsOn(d) {
    return $('fit').value === 'no' ? [] : data.ints.map(i => {
      const seen = i.rounds.filter(r => r.invited_on <= d), went = seen.filter(r => r.attended && r.held_on <= d), next = seen.find(r => r.attended && r.held_on > d), end = went[went.length - 1];
      let st, cls, why = i.note;
      if (i.offered_on && i.offered_on <= d) [st, cls, why] = ['Offer', 'good', day(i.offered_on)];
      else if (next) [st, cls, why] = ['Scheduled', 'good', next.label + ' on ' + day(next.held_on)];
      else if (!end) [st, cls] = ['Did not take place', 'none'];
      else if (i.rejected_on && i.rejected_on <= d) [st, cls, why] = ['Not selected after ' + roundName(end), 'bad', 'They emailed you on ' + day(i.rejected_on)];
      else if (i.on_hold_on && i.on_hold_on <= d) [st, cls] = ['On hold', 'none'];
      else if (add(end.held_on, WAIT) < d) [st, cls, why] = ['Not selected after ' + roundName(end), 'bad', 'No offer came'];
      else [st, cls, why] = ['Waiting for the result', 'good', 'Finished ' + roundName(end)];
      return { ...i, seen, went, end, st, cls, why: why || '' };
    }).filter(i => i.seen.length);
  }

  function table(id, rows, cells, empty) {
    const body = $(id); body.replaceChildren();
    if (!rows.length) { const c = body.insertRow().insertCell(); c.colSpan = 12; c.textContent = empty; c.className = 'muted'; }
    for (const r of rows) { const tr = body.insertRow(); for (const [v, cls] of cells(r, tr)) { const c = tr.insertCell(); if (cls) c.className = cls; v instanceof Node ? c.append(v) : c.textContent = v || v === 0 ? v : '—'; } }
  }
  const tag = (t, c) => { const s = document.createElement('span'); s.className = 'tag ' + c; s.textContent = t; return s; };
  const roleCell = a => { if (a.relevant) return a.role; const e = document.createElement('div'), s = document.createElement('small'); s.textContent = 'Not relevant'; e.append(a.role, document.createElement('br'), s); return e; };
  const button = (t, f) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.onclick = f; return b; };

  function render() {
    history.replaceState(null, '', '#' + S.page + '/' + S.date);
    $('date').value = S.date; $('prev').disabled = S.date <= first; $('next').disabled = $('latest').disabled = S.date >= last;
    for (const p of ['summary', 'details']) { $(p).hidden = S.page !== p; S.page === p ? $('tab-' + p).setAttribute('aria-current', 'page') : $('tab-' + p).removeAttribute('aria-current'); }
    for (const b of $('period').children) b.setAttribute('aria-pressed', String(+b.dataset.p === S.period));
    for (const b of $('grain').children) b.setAttribute('aria-pressed', String(b.dataset.g === S.grain));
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
    const d = S.date, from = S.period ? [add(d, 1 - S.period), first].sort()[1] : first, len = Math.round((utc(d) - utc(from)) / DAY) + 1, apps = picked().filter(a => a.applied_on <= d);
    const now = apps.filter(a => a.applied_on >= from), span = Math.round((utc(d) - utc(first)) / DAY) + 1, appSpan = Math.max(len, Math.round((utc(d) - utc(firstApp)) / DAY) + 1), whole = !S.period;
    $('kpi-title').textContent = whole ? 'Everything up to ' + day(d) : S.period === 1 ? day(d) : day(from) + ' to ' + day(d);
    $('kpi-note').textContent = (whole ? '' : 'Compared with your average up to this date. ') + (['Others', 'Naukri Direct'].includes($('channel').value) ? 'Applications on company sites show only what companies emailed you.' : 'Percentages cover the Naukri applications sent in this period, from ' + day(trackedFrom) + ' on.') + (!whole && S.period <= 7 ? ' Recruiters often take days to look, so recent applications start low.' : '');
    const T = now.filter(a => a.tracked), TA = apps.filter(a => a.tracked), rate = (l, f) => l.length ? 100 * l.filter(a => f(a, d)).length / l.length : null;
    const sent = now.length + sumDaily(from, d), sentAll = apps.length + sumDaily(first, d);
    const msgs = data.messages.filter(m => m.received_on <= d && through(m)), mNow = msgs.filter(m => m.received_on >= from), need = msgs.filter(m => m.kind === 'Email' && (m.relevant || $('fit').value)), needNow = need.filter(m => m.received_on >= from), done = m => msgStatus(m, d) === 'Replied';
    const rr = l => l.length ? 100 * l.filter(done).length / l.length : null, per = S.period === 1 ? ' a day' : ' per ' + len + ' days', box = $('tiles'); box.replaceChildren();
    const count = l => f => l.filter(a => f(a, d)).length;
    const tile = (color, name, value, avg, isPct, sub, lowerIsBetter) => {
      const c = document.createElement('div'); c.className = 'card t-' + color; const p = document.createElement('p'), b = document.createElement('b'), s = document.createElement('small'); p.textContent = name; b.textContent = isPct ? pct(value) : num(value); c.append(p, b);
      if (!whole && avg != null) { const m = document.createElement('div'); m.className = 'cmp'; const diff = value == null ? null : value - avg;
        if (diff != null) { const e = document.createElement('span'), flat = Math.abs(diff) < .05; e.className = flat ? '' : (diff > 0) !== !!lowerIsBetter ? 'up' : 'down'; e.textContent = flat ? 'Same as ' : (diff > 0 ? '▲ ' : '▼ ') + one(Math.abs(diff)) + (isPct ? ' pts ' : ' '); m.append(e); }
        m.append('Average ' + (isPct ? pct(avg) : one(avg) + per)); c.append(m); }
      s.textContent = sub; c.append(s); box.append(c);
    };
    const direct = ['Others', 'Naukri Direct'].includes($('channel').value), E = direct ? now : T, EA = direct ? apps : TA; // direct applications only show email replies
    const of = f => num(count(T)(f)) + ' of ' + num(T.length) + (direct ? ' tracked' : ' applications');
    tile('blue', 'Applications sent', sent, sentAll * len / appSpan, false, num(sent - now.filter(a => a.channel !== 'Naukri').length) + ' Naukri, ' + num(now.filter(a => a.channel === 'Naukri Direct').length) + ' Naukri Direct, ' + num(now.filter(a => a.channel === 'Others').length) + ' Others');
    tile('sun', 'Viewed by recruiter', rate(T, viewed), rate(TA, viewed), true, of(viewed));
    tile('sun', 'Resume viewed', rate(T, (a, x) => has(a, 'resume_viewed', x)), rate(TA, (a, x) => has(a, 'resume_viewed', x)), true, of((a, x) => has(a, 'resume_viewed', x)));
    tile('green', 'Recruiter contacted', rate(E, contacted), rate(EA, contacted), true, num(count(E)(contacted)) + ' of ' + num(E.length) + (direct ? ' applications. Replied to your email' : ' applications. Emailed you or opened your contact details'));
    tile('green', 'Shortlisted', rate(T, (a, x) => has(a, 'shortlisted', x)), rate(TA, (a, x) => has(a, 'shortlisted', x)), true, of((a, x) => has(a, 'shortlisted', x)));
    tile('pink', 'Recruiters reached out', mNow.length, msgs.length * len / span, false, num(mNow.filter(m => m.kind === 'Email').length) + ' emails and messages, ' + num(mNow.filter(m => m.kind !== 'Email').length) + ' Naukri invites');
    tile('pink', 'You replied', rr(needNow), rr(need), true, num(needNow.filter(done).length) + ' of ' + num(needNow.length) + ($('fit').value ? '' : ' relevant') + ' recruiter messages, from Gmail');
    const ints = interviewsOn(d), went = ints.flatMap(i => i.went.map(r => ({ ...r, co: i.company }))), wNow = went.filter(r => r.held_on >= from), firms = l => new Set(l.map(r => r.co)).size;
    tile('green', 'Interview rounds attended', wNow.length, went.length * len / span, false, (wNow.length ? 'With ' + num(firms(wNow)) + (firms(wNow) === 1 ? ' company' : ' companies') : 'None in this period') + ($('channel').value || $('by').value ? '. Interviews are not split by this filter' : ''));
    tile('blue', 'Not selected', rate(E, (a, x) => has(a, 'rejected', x)), rate(EA, (a, x) => has(a, 'rejected', x)), true, num(count(E)((a, x) => has(a, 'rejected', x))) + ' of ' + num(E.length) + ' applications', true);

    // good news first: the best true facts for everything up to this date
    const wins = [[count(TA)((a, x) => has(a, 'shortlisted', x)), n => n === 1 ? 'application shortlisted' : 'applications shortlisted'], [count(EA)(contacted), () => 'applications where a recruiter emailed you or opened your contact details'],
      [went.length, () => 'interview rounds attended, with ' + num(firms(went)) + ' companies'], [msgs.length, () => 'recruiter messages and invites in total'], [count(TA)(viewed), () => 'applications opened by a recruiter'], [sentAll, () => 'applications sent. That takes persistence']].filter(w => w[0]).slice(0, 4);
    $('hero-title').textContent = mNow.length && !whole ? 'Recruiters reached out to you ' + (mNow.length === 1 ? 'once ' : num(mNow.length) + ' times ') + (S.period === 1 ? 'on this day' : 'in these ' + len + ' days') : wins.length ? 'Every application is moving you forward' : 'Your progress will show up here';
    $('wins').replaceChildren(...wins.map(([n, l]) => { const e = document.createElement('div'), b = document.createElement('b'), t = document.createElement('span'); b.textContent = num(n); t.textContent = l(n); e.append(b, t); return e; }));

    // applications over time
    const g = S.grain, start = g === 'month' ? firstApp : [add(d, -7 * 25), first].sort()[1], keys = []; for (let k = bucket(start, g); k <= d; k = g === 'month' ? bucket(add(k, 32), g) : add(k, 7)) keys.push(k);
    const at = new Map(keys.map((k, i) => [k, i])), zero = () => keys.map(() => 0), nk = zero(), cl = zero(), dr = zero(), nd = zero();
    for (const a of apps) { const i = at.get(bucket(a.applied_on, g)); if (i != null) (a.channel === 'Others' ? dr : a.channel === 'Naukri Direct' ? nd : a.sent_by === 'Claude' ? cl : nk)[i]++; }
    for (const r of dailyOn()) if (r.applied_on <= d) { const i = at.get(bucket(r.applied_on, g)); if (i != null) nk[i] += r.count; }
    const s1 = [{ name: 'Naukri, sent by you', color: 'var(--s1)', values: nk }, { name: 'Naukri, sent by Claude', color: 'var(--s3)', values: cl }, { name: 'Naukri Direct', color: 'var(--s4)', values: nd }, { name: 'Others', color: 'var(--s2)', values: dr }].filter(s => s.values.some(Boolean));
    $('c1-note').textContent = ($('fit').value ? 'Naukri applications before ' + day(trackedFrom) + ' are left out, because their job titles are not known.' : 'Naukri counts before ' + day(trackedFrom) + ' come from Naukri\'s daily emails and can be slightly low.') + (g === 'week' ? ' Showing the last 26 weeks.' : '');
    JobCharts.legend('c1-legend', s1); JobCharts.draw('c1', { type: 'bar', labels: keys.map(k => short(k, g)), series: s1, fmt: num, selected: at.get(bucket(d, g)) ?? -1 });

    // response rate by week sent
    const wk = []; for (let k = bucket(trackedFrom, 'week'); k <= d; k = add(k, 7)) wk.push(k);
    const cohort = wk.map(k => TA.filter(a => bucket(a.applied_on, 'week') === k)), line = f => cohort.map(c => c.length >= 5 ? rate(c, f) : null);
    const s2 = [{ name: 'Viewed', color: 'var(--s1)', values: line(viewed) }, { name: 'Resume viewed', color: 'var(--s2)', values: line((a, x) => has(a, 'resume_viewed', x)) }, { name: 'Contacted', color: 'var(--s3)', values: line(contacted) }];
    $('c2-note').textContent = 'Share of Naukri applications, by the week you sent them. Weeks with fewer than 5 are left out.';
    JobCharts.legend('c2-legend', TA.length ? s2 : []); JobCharts.draw('c2', { type: 'line', labels: TA.length ? wk.map(k => short(k)) : [], series: s2, fmt: pct });

    // funnel
    $('c3-note').textContent = 'Naukri applications sent ' + (TA.length ? day(trackedFrom) + ' to ' + day(d) + '.' : 'up to this date are not tracked.');
    bars('c3', TA.length ? [['Sent', () => true], ['Viewed', viewed], ['Resume viewed', (a, x) => has(a, 'resume_viewed', x)], ['Contact details opened', (a, x) => has(a, 'contact_viewed', x)], ['Shortlisted', (a, x) => has(a, 'shortlisted', x)], ['Contacted by email', (a, x) => has(a, 'emailed', x)]].map(([l, fn]) => [l, count(TA)(fn)]) : [], TA.length);

    // recruiters per month
    const mk = []; for (let k = bucket(first, 'month'); k <= d; k = bucket(add(k, 32), 'month')) mk.push(k);
    const cnt = f => mk.map(k => msgs.filter(m => f(m) && bucket(m.received_on, 'month') === k).length);
    const s4 = [{ name: 'Naukri invites', color: 'var(--s1)', values: cnt(m => m.kind !== 'Email') }, { name: 'Naukri emails', color: 'var(--s4)', values: cnt(m => m.kind === 'Email' && m.source === 'Naukri') }, { name: 'Others', color: 'var(--s2)', values: cnt(m => m.source !== 'Naukri') }].filter(s => s.values.some(Boolean));
    JobCharts.legend('c4-legend', s4); JobCharts.draw('c4', { type: 'bar', labels: mk.map(k => short(k, 'month')), series: s4, fmt: num, selected: mk.length - 1 });

    // interviews
    const im = v => mk.map(k => went.filter(r => v(r) && bucket(r.held_on, 'month') === k).length);
    const s6 = [['First round', 'var(--s1)', r => r.round_no === 1], ['Second round', 'var(--s2)', r => r.round_no === 2], ['Third round', 'var(--s3)', r => r.round_no >= 3], ['Intro or screening call', 'var(--s4)', r => !r.round_no]].map(([name, color, v]) => ({ name, color, values: im(v) })).filter(s => s.values.some(Boolean));
    $('c6-note').textContent = 'From the invites in your Gmail. A round counts as attended unless it was moved or you wrote that you could not join.';
    JobCharts.legend('c6-legend', s6); JobCharts.draw('c6', { type: 'bar', labels: s6.length ? mk.map(k => short(k, 'month')) : [], series: s6, fmt: num, selected: mk.length - 1 });
    const ends = new Map(); for (const i of ints) ends.set(i.st, (ends.get(i.st) || 0) + 1);
    const rank = l => l === 'Offer' ? 0 : l === 'Scheduled' ? 1 : l.startsWith('Waiting') ? 2 : l === 'On hold' ? 3 : l.startsWith('Not selected') ? 9 - (+l.slice(-1) || 0) : 10;
    $('c7-note').textContent = ints.length ? num(ints.length) + ' interview processes up to ' + day(d) + '. With no offer ' + WAIT + ' days after the last round, it counts as not selected.' : 'No interviews for this selection.';
    bars('c7', [...ends].sort((a, b) => rank(a[0]) - rank(b[0])), ints.length);

    // comparison
    const rows = [['A recruiter invited you', TA.filter(a => a.invited)], ['You found the job', TA.filter(a => !a.invited && a.sent_by === 'You')], ['Claude found the job', TA.filter(a => !a.invited && a.sent_by === 'Claude')], ['Relevant jobs', TA.filter(a => a.relevant)], ['Not relevant jobs', TA.filter(a => !a.relevant)]].filter(r => r[1].length);
    $('c5-note').textContent = 'Up to ' + day(d) + '. Claude\'s applications started on 29 Dec 2026, so give them time before comparing.';
    table('c5', rows, ([l, r]) => [[l, 'w'], [num(r.length), 'n'], [pct(rate(r, viewed)), 'n'], [pct(rate(r, contacted)), 'n'], [pct(rate(r, (a, x) => has(a, 'shortlisted', x))), 'n']], 'No tracked applications by this date.');
  }

  // ---- page 2
  const cut = (id, rows, key, stepBy) => { $(id).hidden = rows.length <= S[key]; $(id).onclick = () => { S[key] += stepBy; details(); }; return rows.slice(0, S[key]); };
  function details() {
    const d = S.date;
    table('todo', data.todo.filter(t => t.opened_on <= d && (!t.closed_on || t.closed_on > d)), t => [[t.kind, 'd'], [t.item, 'w'], [t.detail, 'w'], [day(t.opened_on), 'd']], 'Nothing was open on this date.');

    const two = (a, b) => { const e = document.createElement('div'), s = document.createElement('small'); e.append(a); if (b) { s.textContent = b; e.append(document.createElement('br'), s); } return e; };
    const lastDate = i => (i.end || i.seen[i.seen.length - 1]).held_on, ints = interviewsOn(d).sort((a, b) => lastDate(b).localeCompare(lastDate(a)));
    $('int-note').textContent = num(ints.reduce((t, i) => t + i.went.length, 0)) + ' rounds attended in ' + num(ints.length) + ' processes. A round counts as attended unless it was moved or you wrote that you could not join. With no offer ' + WAIT + ' days after the last round, it counts as not selected. Tests are not counted.';
    table('ints', ints, i => {
      const l = document.createElement('div');
      i.seen.forEach((r, n) => { if (n) l.append(document.createElement('br')); l.append((r.round_no ? r.round_no + '. ' : '') + r.label + ', ' + day(r.held_on) + (r.attended ? '' : ' (not attended)')); if (r.moved_from) { const s = document.createElement('small'); s.textContent = ' moved from ' + short(r.moved_from); l.append(s); } });
      return [[i.company, 'w'], [i.role, 'w'], [l, 'w'], [num(i.went.length), 'n'], [i.end ? day(i.end.held_on) : '—', 'd'], [two(tag(i.st, i.cls), i.why), 'w']];
    }, 'No interviews by this date.');

    const open = s => s === 'Not replied', q = $('msg-search').value.trim().toLowerCase(), want = $('msg-status').value, kind = $('msg-kind').value;
    const base = data.messages.filter(m => m.received_on <= d && through(m)).map(m => ({ ...m, st: msgStatus(m, d) })).reverse(), openNow = base.filter(m => m.kind === 'Email' && open(m.st));
    const ms = base.filter(m => (!kind || m.kind === kind) && (!want || (want === 'Replied' ? ['Replied', 'Applied'] : want === 'Not relevant' ? ['Not relevant'] : ['Not replied', 'Not applied']).includes(m.st)) && (!q || [m.sender, m.company, m.subject, m.source].join(' ').toLowerCase().includes(q)));
    $('msg-note').textContent = num(openNow.length) + ' relevant emails and messages without your reply, ' + num(openNow.filter(m => m.received_on > add(d, -30)).length) + ' of them from the last 30 days. Only a reply sent from Gmail counts as replied.';
    table('msgs', cut('msgs-more', ms, 'msgs', 100), m => {
      const from = document.createElement('div'), s = document.createElement('small'); from.append(m.sender || '—'); if (m.company && m.company !== m.sender) { s.textContent = m.company; from.append(document.createElement('br'), s); }
      const a = document.createElement('a'); a.textContent = 'Open'; a.target = '_blank'; a.rel = 'noopener'; a.href = 'https://mail.google.com/mail/#all/' + encodeURIComponent(m.id);
      const st = document.createElement('div'); st.append(tag(m.st, open(m.st) ? 'bad' : ['Replied', 'Applied'].includes(m.st) ? 'good' : 'none'));
      if (m.st === 'Replied' && m.followed_up_on && m.followed_up_on <= d) { const n = document.createElement('small'); n.textContent = 'They wrote again ' + day(m.followed_up_on); st.append(document.createElement('br'), n); }
      return [[day(m.received_on), 'd'], [from, 'w'], [m.subject, 'w'], [m.kind === 'Email' ? two(m.topic, m.source === 'Naukri' ? 'Naukri' : m.source === 'Email' ? 'Others' : 'Others, ' + m.source) : 'Naukri invite', 'd'], [st, 'd'], [a, 'd']];
    }, 'No messages match.');

    const latest = new Map(); for (const s of data.status) { if (s.status_date > d) break; const p = latest.get(s.application_id) || {}; latest.set(s.application_id, { applicants: s.applicants ?? p.applicants, opened: s.opened ?? p.opened }); }
    const aq = $('search').value.trim().toLowerCase(), as = $('app-status').value;
    const list = picked().filter(a => a.applied_on <= d && ($('scope').value === 'all' || a.applied_on === d)).map(a => { const [st, since] = statusOf(a, d); return { ...a, st, since, ...latest.get(a.id) }; })
      .filter(a => (!as || a.st === as) && (!aq || [a.company, a.role, a.location].join(' ').toLowerCase().includes(aq))).reverse();
    const hiddenDaily = sumDaily(first, d);
    $('apps-note').textContent = num(list.length) + ' match.' + (hiddenDaily ? ' Naukri no longer lists the ' + num(Math.min(hiddenDaily, sumDaily(first, d))) + ' jobs you applied to before ' + day(trackedFrom) + ', so only their daily counts are kept.' : '') + ' Naukri Direct and Others applications show a status only when the company emails you.';
    table('apps', cut('apps-more', list, 'apps', 200), a => [[a.company, 'w'], [roleCell(a), 'w'], [a.location, 'w'], [day(a.applied_on), 'd'], [a.channel === 'Naukri' ? (a.invited ? 'Naukri invite' : 'Naukri') : a.channel === 'Others' ? 'Others: ' + a.source.toLowerCase() : a.channel, 'w'], [a.sent_by], [tag(a.st, ['Shortlisted', 'Contacted', 'Resume viewed', 'Viewed'].includes(a.st) ? 'good' : a.st === 'Not selected' ? 'bad' : 'none')], [a.since ? day(a.since) : '—', 'd'], [num(a.applicants), 'n'], [num(a.opened), 'n']], 'No applications match.');

    const D = new Map(), at = x => D.get(x) || D.set(x, { n: 0, nd: 0, x: 0, v: 0, c: 0, r: 0, m: 0 }).get(x), put = (x, k, n = 1) => { if (x && x <= d) at(x)[k] += n; };
    for (const a of picked()) { put(a.applied_on, { Others: 'x', 'Naukri Direct': 'nd' }[a.channel] || 'n'); put(a.ev.viewed, 'v'); put([a.ev.contact_viewed, a.ev.emailed].filter(Boolean).sort()[0], 'c'); put(a.ev.rejected, 'r'); }
    for (const r of dailyOn()) put(r.applied_on, 'n', r.count); for (const m of data.messages) if (through(m)) put(m.received_on, 'm');
    table('days', cut('days-more', [...D.keys()].sort().reverse(), 'days', 60), (x, tr) => { if (x === d) tr.className = 'sel'; const r = D.get(x); return [[button(day(x), () => go(x)), 'd'], [num(r.n), 'n'], [num(r.nd), 'n'], [num(r.x), 'n'], [num(r.v), 'n'], [num(r.c), 'n'], [num(r.r), 'n'], [num(r.m), 'n']]; }, 'No activity by this date.');
  }

  // ---- controls
  const go = x => { S.date = x < first ? first : x > last ? last : x; render(); };
  $('tab-summary').onclick = () => { S.page = 'summary'; render(); }; $('tab-details').onclick = () => { S.page = 'details'; render(); };
  $('prev').onclick = () => go(add(S.date, -1)); $('next').onclick = () => go(add(S.date, 1)); $('latest').onclick = () => go(last);
  $('date').onchange = e => e.target.value ? go(e.target.value) : ($('date').value = S.date);
  $('channel').onchange = $('by').onchange = $('fit').onchange = render;
  $('period').onclick = e => { if (e.target.dataset.p) { S.period = +e.target.dataset.p; render(); } }; $('grain').onclick = e => { if (e.target.dataset.g) { S.grain = e.target.dataset.g; render(); } };
  for (const id of ['msg-status', 'msg-kind', 'scope', 'app-status']) $(id).onchange = () => { S.msgs = 50; S.apps = 100; details(); };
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
