(() => {
  const $ = id => document.getElementById(id);
  const cfg = window.JOB_STATUS_CONFIG;
  const db = supabase.createClient(cfg.url, cfg.key);
  const ZONE = 'Asia/Kolkata';
  const num = v => v == null ? '—' : v.toLocaleString('en-IN');
  const day = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const localDate = ts => new Date(ts).toLocaleDateString('en-CA', { timeZone: ZONE });
  const localTime = ts => new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: ZONE });
  const median = v => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
  const pct = v => v == null ? '—' : (Math.round(v * 10) / 10) + '%';
  let data = null, days = [], selected = null, userId = null;

  // Supabase returns at most 1,000 rows a request, so read in pages.
  async function all(table, order) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      let q = db.from(table).select('*');
      for (const c of order) q = q.order(c);
      const { data: page, error } = await q.range(from, from + 999);
      if (error) throw error;
      rows.push(...page);
      if (page.length < 1000) return rows;
    }
  }

  async function load() {
    $('message').textContent = 'Loading…';
    $('content').hidden = true;
    try {
      const [apps, status, checks, outcomes, rejections, todo] = await Promise.all([
        all('job_applications', ['id']), all('job_status_daily', ['status_date', 'application_id']),
        all('account_checks', ['checked_at']), all('recruiter_outcomes_daily', ['status_date', 'outcome']),
        all('job_rejections', ['rejected_on', 'company', 'role']), all('todo_items', ['opened_on', 'item'])]);
      data = { apps, status, checks: checks.map(c => ({ ...c, date: localDate(c.checked_at) })), outcomes, rejections, todo };
    } catch (e) { $('message').textContent = 'The data could not be loaded: ' + e.message; return; }
    days = [...new Set([...data.status.map(s => s.status_date), ...data.checks.map(c => c.date), ...data.apps.map(a => a.applied_on)])].sort();
    if (!days.length) { $('message').textContent = 'No data to show. Either nothing is saved yet, or this account is not on the viewer list.'; return; }
    $('message').textContent = ''; $('content').hidden = false;
    $('date').min = days[0]; $('date').max = days[days.length - 1];
    const wanted = location.hash.slice(1);
    pick(/^\d{4}-\d\d-\d\d$/.test(wanted) ? wanted : days[days.length - 1]);
  }

  function pick(d) {
    selected = d < days[0] ? days[0] : d > days[days.length - 1] ? days[days.length - 1] : d;
    history.replaceState(null, '', '#' + selected);
    render();
  }

  // The state as it stood at the end of date d.
  function asOf(d) {
    const latest = new Map();
    for (const s of data.status) {            // oldest first
      if (s.status_date > d) break;
      const p = latest.get(s.application_id);
      const counted = s.applicants != null;
      latest.set(s.application_id, {
        status: s.status, early: s.early ?? p?.early ?? null,
        applicants: counted ? s.applicants : p?.applicants ?? null,
        opened: counted ? s.opened : p?.opened ?? null,
        read: counted ? s.status_date : p?.read ?? null });
    }
    const apps = data.apps.filter(a => a.applied_on <= d).map(a => {
      const s = latest.get(a.id) || { status: 'Sent', early: null, applicants: null, opened: null, read: null };
      return { ...a, ...s, share: s.applicants ? 100 * s.opened / s.applicants : null };
    }).sort((a, b) => b.applied_on.localeCompare(a.applied_on) || (b.round || 0) - (a.round || 0) || a.company.localeCompare(b.company));
    const check = data.checks.filter(c => c.date <= d).pop() || null;
    const od = data.outcomes.filter(o => o.status_date <= d).pop()?.status_date;
    return { apps, check, od, outcomes: data.outcomes.filter(o => o.status_date === od),
      rejections: data.rejections.filter(r => r.rejected_on <= d).reverse(),
      todo: data.todo.filter(t => t.opened_on <= d && (!t.closed_on || t.closed_on > d)) };
  }

  function table(id, rows, cells, empty) {
    const body = $(id); body.replaceChildren();
    if (!rows.length) { const c = body.insertRow().insertCell(); c.colSpan = 10; c.textContent = empty; c.className = 'muted'; }
    for (const r of rows) { const tr = body.insertRow(); for (const [v, cls] of cells(r, tr)) { const c = tr.insertCell(); if (cls) c.className = cls; v instanceof Node ? c.append(v) : c.textContent = v ?? '—'; } }
  }

  function bars(id, rows, empty) {
    const el = $(id); el.replaceChildren();
    if (!rows.length) { el.textContent = empty; return; }
    const max = Math.max(...rows.map(r => r.v)) || 1;
    for (const r of rows) {
      const b = document.createElement('div'), l = document.createElement('div'), t = document.createElement('div'), f = document.createElement('i');
      for (const x of [r.l, r.t]) { const s = document.createElement('span'); s.textContent = x; l.append(s); }
      t.className = 'track'; f.style.width = 100 * r.v / max + '%'; t.append(f); b.append(l, t); el.append(b);
    }
  }

  function render() {
    const s = asOf(selected), k = s.apps.filter(a => a.applicants), sentToday = s.apps.filter(a => a.applied_on === selected).length;
    const i = days.filter(d => d < selected), j = days.filter(d => d > selected);
    $('date').value = selected; $('prev').disabled = !i.length; $('next').disabled = !j.length; $('latest').disabled = !j.length;
    $('checked').textContent = 'Status on ' + day(selected) + (s.check ? '. Naukri totals last read ' + day(s.check.date) + ', ' + localTime(s.check.checked_at) + '.' : '.');
    const before = data.checks.filter(c => c.date < (s.check?.date || '')).pop();
    const change = s.check && before ? s.check.total - before.total : null;
    $('k-total').textContent = num(s.check?.total); $('k-total-d').textContent = change == null ? 'On your Naukri account' : (change < 0 ? '−' : '+') + num(Math.abs(change)) + ' since ' + day(before.date);
    $('k-actions').textContent = num(s.check?.actions); $('k-rate').textContent = s.check?.total ? pct(100 * s.check.actions / s.check.total) + ' of applications' : '';
    $('k-sent').textContent = num(s.apps.length); $('k-sent-d').textContent = num(sentToday) + ' on this date';
    $('k-med').textContent = num(median(k.map(a => a.applicants))); $('k-share').textContent = pct(median(k.map(a => a.share)));

    table('days', [...days].reverse(), (d, tr) => {
      if (d === selected) tr.className = 'sel';
      const b = document.createElement('button'); b.type = 'button'; b.textContent = day(d); b.onclick = () => pick(d);
      const c = data.checks.filter(x => x.date === d).pop();
      return [[b, 'd'], [num(data.apps.filter(a => a.applied_on === d).length), 'n'], [num(c?.total), 'n'], [num(c?.actions), 'n']];
    }, '');
    table('todo', s.todo, t => [[t.kind, 'd'], [t.item, 'w'], [t.detail, 'w'], [day(t.opened_on), 'd']], 'Nothing was open on this date.');
    $('outcomes-note').textContent = s.od ? 'Latest 30 recruiter actions, read on ' + day(s.od) + '. Includes jobs you applied to yourself.' : '';
    bars('outcomes', s.outcomes.sort((a, b) => b.count - a.count).map(o => ({ l: o.outcome, v: o.count, t: num(o.count) })), 'Not read by this date.');
    bars('crowd', [...k].sort((a, b) => a.applicants - b.applicants).slice(0, 6).map(a => ({ l: a.company + ', ' + a.role, v: a.applicants, t: num(a.applicants) + ' applied, ' + num(a.opened) + ' opened' })), 'No applicant counts by this date.');
    table('rejections', s.rejections, r => [[r.company], [r.role, 'w'], [r.missed, 'w'], [num(r.applicants), 'n'], [num(r.opened), 'n'], [day(r.rejected_on), 'd']], 'None by this date.');
    renderApps(s.apps);
  }

  function renderApps(apps) {
    const q = $('search').value.trim().toLowerCase();
    const rows = apps.filter(a => ($('scope').value === 'all' || a.applied_on === selected) && (!q || [a.company, a.role, a.location].join(' ').toLowerCase().includes(q)));
    $('apps-note').textContent = rows.length + ' shown. A dash means Naukri had not been read for it by this date.';
    table('apps', rows, a => [[a.company, 'w'], [a.role, 'w'], [a.location, 'w'], [day(a.applied_on), 'd'], [num(a.applicants), 'n'], [num(a.opened), 'n'], [pct(a.share), 'n'],
      [a.early == null ? '—' : a.early ? 'Yes' : 'No'], [a.status, 'd'], [a.read ? day(a.read) : '—', 'd']], 'No applications match.');
  }

  $('prev').onclick = () => pick(days.filter(d => d < selected).pop());
  $('next').onclick = () => pick(days.find(d => d > selected));
  $('latest').onclick = () => pick(days[days.length - 1]);
  $('date').onchange = e => e.target.value ? pick(e.target.value) : ($('date').value = selected);
  $('scope').onchange = $('search').oninput = () => renderApps(asOf(selected).apps);
  $('signout').onclick = () => db.auth.signOut({ scope: 'local' });
  $('login-form').onsubmit = async e => {
    e.preventDefault(); $('login-error').textContent = '';
    const { error } = await db.auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value });
    $('password').value = '';
    if (error) $('login-error').textContent = error.message;
  };
  db.auth.onAuthStateChange((_event, session) => {
    const id = session?.user.id || null;
    $('login').hidden = !!id; $('app').hidden = !id;
    if (id === userId) return;               // token refreshes must not reload the page
    userId = id;
    if (id) setTimeout(load, 0);             // Supabase calls are not allowed inside this callback
    else { data = null; $('content').hidden = true; }
  });
})();
