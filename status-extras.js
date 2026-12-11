/* WATT-CH: animated "Report Status" page for users.
   Load AFTER app.js, report-extras.js (it re-uses the themed background from File a Report). */
(function () {
  'use strict';

  const TAGS = /^\[Scope: ([^\]]*)\](?: \[Needs: ([^\]]*)\])?\n?([\s\S]*)$/;
  const RING = 2 * Math.PI * 52;
  let tick = null, poll = null;
  const celebrated = new Set();

  const fmt = s => {
    s = Math.max(0, Math.floor(s));
    const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
    return d ? `${d}d ${h}h ${m}m` : h ? `${h}h ${String(m).padStart(2, '0')}m ${String(sec).padStart(2, '0')}s` : `${m}m ${String(sec).padStart(2, '0')}s`;
  };
  const clock = ms => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const hasEta = r => r.eta_hours != null && Number(r.eta_hours) > 0 && r.status !== 'Restored';

  // the estimate runs from the last admin update (that is when the admin set it)
  function etaWindow(r) {
    const hist = Array.isArray(r.history) ? r.history : [];
    const start = hist.length ? new Date(hist[hist.length - 1].t).getTime() : new Date(r.created_at).getTime();
    const total = Number(r.eta_hours) * 3600000;
    return { start, end: start + total, total };
  }

  const STAGES = {
    Received:      ['<span class="ic ic-time_clock" aria-hidden="true"></span>', 'wait',  'We received your report. A team will review it soon.'],
    Queued:        ['<span class="ic ic-time_clock" aria-hidden="true"></span>', 'hold',  'Your report is on hold while the team waits for parts or a site check.'],
    'In Progress': ['<span class="ic ic-in_progress" aria-hidden="true"></span>', 'work',  'A crew is working on it right now. We will update you here.'],
    Restored:      ['<span class="ic ic-done" aria-hidden="true"></span>', 'done',  'Service has been restored. Thank you for helping our community!']
  };

  window.stPick = id => { selectedReportId = id; window.statusPage(); };
  window.stCopy = (code, btn) => {
    try { navigator.clipboard.writeText(code); btn.textContent = '✓ Copied'; setTimeout(() => { btn.textContent = 'Copy report code'; }, 1600); } catch (_) {}
  };

  function updateEta(r) {
    const txt = $('stCount'); if (!txt) return false;
    const w = etaWindow(r), now = Date.now(), left = w.end - now;
    const ring = $('stRing'), sub = $('stEnd'), box = $('stEta');
    const pct = Math.min(1, Math.max(0, (now - w.start) / w.total));
    ring.style.strokeDashoffset = (RING * (1 - pct)).toFixed(1);
    if (left > 0) { txt.textContent = fmt(left / 1000); sub.textContent = `around ${clock(w.end)}${new Date(w.end).toDateString() === new Date().toDateString() ? ' today' : ' on ' + new Date(w.end).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`; box.classList.remove('late'); }
    else { txt.textContent = 'Almost there'; sub.textContent = 'The crew is wrapping up. It is taking a little longer than estimated.'; box.classList.add('late'); }
    return true;
  }

  function confetti(card, kind) {
    if (!card || window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const box = document.createElement('div'); box.className = 'st-confetti';
    const pieces = kind === 'elec' ? ['<span class="ic ic-electricity" aria-hidden="true"></span>'] : ['<span class="ic ic-water" aria-hidden="true"></span>'];
    box.innerHTML = Array.from({ length: 28 }, (_, i) => `<span style="left:${(i * 13 + 5) % 100}%;--d:${(i % 7) * .12}s;--x:${(i % 2 ? 1 : -1) * (20 + i % 5 * 14)}px;--r:${i * 47}deg">${pieces[0]}</span>`).join('');
    card.appendChild(box); setTimeout(() => box.remove(), 3200);
  }

  window.statusPage = function () {
    clearInterval(tick); clearInterval(poll);
    const m = mine();
    const r = m.find(x => x.id === selectedReportId) || m[0];
    const chart = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="12" width="4.500" height="9" rx="1" fill="#fff"/><rect x="9.800" y="7" width="4.500" height="14" rx="1" fill="#fff"/><rect x="16.500" y="3" width="4.500" height="18" rx="1" fill="#fff"/></svg>';
    const head = `<div class="fr-head rs-page-head"><div class="fr-icon">${chart}</div><div><h1>Report Status</h1><p class="muted small">Track the current status of your reports.</p></div></div>`;
    if (!r) { $('main').innerHTML = `<div class="card fr-card">${head}<div class="empty">No reports yet.<br><br><button class="primary" onclick="openApp('report')">File a Report</button></div></div>`; return; }

    const done = r.status === 'Restored', idx = done ? 2 : r.status === 'In Progress' ? 1 : 0;
    const theme = r.category === 'Electricity' ? 'elec' : 'water';
    const icon = { Water: FI.water, Electricity: FI.elec }[r.category] || '<span class="ic ic-report" aria-hidden="true"></span>';
    const label = ['Water', 'Electricity'].includes(r.category) ? r.category + ' Outage' : r.category;
    const dt = new Date(r.created_at);
    const when = `${dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} • ${dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
    const [bIco, bCls, bMsg] = STAGES[r.status] || STAGES.Received;

    const bubbles = Array.from({ length: 10 }, (_, i) => `<span style="left:${(i * 37 + 8) % 92}%;--d:${(i * 1.1).toFixed(1)}s;--s:${6 + (i % 4) * 4}px"></span>`).join('');
    const sparks = Array.from({ length: 12 }, (_, i) => `<span style="left:${(i * 29 + 6) % 94}%;--d:${(i * .9).toFixed(1)}s;--s:${3 + (i % 3) * 2}px"></span>`).join('');
    const wave = '<svg viewBox="0 0 1200 120" preserveAspectRatio="none"><path d="M0 60 C150 20 450 100 600 60 C750 20 1050 100 1200 60 V120 H0Z"/></svg>';
    const bolt = '<svg viewBox="0 0 24 24"><path d="M13.5 2 4.5 13.5h6.5L10 22l9.500-12H13z"/></svg>';

    // report history: a list beside the report box (all reports, newest first)
    const history = `<aside class="rs-box st-box st-history"><h4>My Reports <span>${m.length}</span></h4><ul>${m.map(x => `<li><button type="button" class="st-item ${x.id === r.id ? 'on' : ''}" onclick="stPick('${x.id}')">
      <span class="st-item-ico"><span class="ic ic-${x.category === 'Water' ? 'water' : x.category === 'Electricity' ? 'electricity' : 'report'}" aria-hidden="true"></span></span>
      <span class="st-item-txt"><b>#${e(x.report_code)}</b><small>${e(x.barangay)} · ${new Date(x.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</small></span>
      <span class="st-item-status ${x.status === 'Restored' ? 'g' : x.status === 'In Progress' ? 'b' : 'a'}">${e(stText(x))}</span></button></li>`).join('')}</ul></aside>`;

    const stepNames = [['Reported', '<span class="ic ic-reported" aria-hidden="true"></span>', ''], ['In Progress', '<span class="ic ic-in_progress" aria-hidden="true"></span>', hasEta(r) ? `(Estimated: ${e(r.eta_hours)} hr)` : ''], ['Restoration', '<span class="ic ic-done" aria-hidden="true"></span>', done ? '(Done)' : '(Pending)']];
    const steps = `<div class="st-steps" style="--p:${idx * 50}%"><div class="st-line"><i></i></div>${stepNames.map(([n, ic, sub], i) => {
      const dn = i < idx || (done && i === 2);
      return `<div class="st-step ${dn ? 'done' : i === idx ? 'now' : ''}" style="--i:${i}"><span class="st-node">${dn ? '✓' : `<em>${ic}</em>`}</span><b>${n}</b><small>${sub}</small></div>`;
    }).join('')}</div>`;

    const eta = hasEta(r) ? `<div id="stEta" class="st-eta"><svg class="st-ring" viewBox="0 0 120 120"><circle class="bg" cx="60" cy="60" r="52"/><circle id="stRing" class="fg" cx="60" cy="60" r="52" stroke-dasharray="${RING.toFixed(1)}" stroke-dashoffset="${RING.toFixed(1)}"/></svg>
      <div class="st-eta-mid">${r.category === 'Electricity' ? '<span class="ic ic-electricity" aria-hidden="true"></span>' : '<span class="ic ic-water" aria-hidden="true"></span>'}</div>
      <div class="st-eta-txt"><small>Estimated time left</small><b id="stCount">--</b><span id="stEnd"></span></div></div>` : '';

    const p = TAGS.exec(r.details || '');
    const userText = p ? p[3] : (r.details || '');
    const tags = p ? `<div class="st-tags"><span class="st-tag"><span class="ic ic-loc" aria-hidden="true"></span> ${e(p[1])}</span>${p[2] ? p[2].split(', ').map(n => `<span class="st-tag warn"><span class="ic ic-report" aria-hidden="true"></span> ${e(n)}</span>`).join('') : ''}</div>` : '';
    const facts = [['<span class="ic ic-loc" aria-hidden="true"></span>', 'Location', r.barangay], ['<span class="ic ic-landmark" aria-hidden="true"></span>', 'Landmark', r.landmark], ['<span class="ic ic-time_clock" aria-hidden="true"></span>', 'Outage lasted', `${r.duration_hours} hr(s) when reported`], ['<span class="ic ic-priority" aria-hidden="true"></span>', 'Priority', r.priority === 'Unassigned' ? 'Not set yet' : r.priority], ['<span class="ic ic-time_clock" aria-hidden="true"></span>', 'Reported', timeAgo(r.created_at)]]
      .map(([ic, k, v], i) => `<div class="st-fact" style="--i:${i}"><span>${ic}</span><div><small>${k}</small><b>${e(v)}</b></div></div>`).join('');

    const hist = [{ t: r.created_at, text: 'Report submitted' }, ...(Array.isArray(r.history) ? r.history : [])];
    const tl = hist.map((h, i) => `<div class="st-ev ${i === hist.length - 1 ? 'last' : ''}" style="--i:${i}"><i></i><div><b>${e(h.text)}</b><small>${new Date(h.t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small></div></div>`).join('');

    const oldList = document.querySelector('.st-history ul'), listTop = oldList ? oldList.scrollTop : 0;
    $('main').innerHTML = `<div class="card fr-card rs-card st-card ${theme}">
      <div class="fr-bg">
        <div class="fr-layer water"><div class="wave w1">${wave}</div><div class="wave w2">${wave}</div><div class="bubbles">${bubbles}</div></div>
        <div class="fr-layer elec"><div class="glow"></div><div class="bigbolt">${bolt}</div><div class="sparks">${sparks}</div></div>
      </div>
      <div class="fr-body">${head}<div class="st-layout"><div class="st-main">
        <div class="rs-box st-box">
          <div class="rs-head"><div class="rs-title"><span class="rs-ico">${icon}</span><div><b>Report #${e(r.report_code)}</b><span class="rs-cat">${e(label)}</span></div></div>
            <span class="rs-date">Submitted: ${e(when)}</span></div>
          <div class="st-banner ${bCls}"><span class="st-bico">${bIco}</span><div><b>${e(stText(r))}</b><p>${e(bMsg)}</p></div></div>
          ${steps}${eta}
          <div class="st-facts">${facts}</div>
          ${tags}${userText ? `<p class="st-note">“${e(userText)}”</p>` : ''}
        </div>
        <div class="rs-box st-box st-tl"><h4>Updates</h4>${tl}</div>
        <div class="st-actions">
          <button class="secondary outline back-btn" onclick="openApp('dashboard')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/></svg> Back to Dashboard</button>
          <button type="button" class="secondary outline st-copy" onclick="stCopy('${e(r.report_code)}',this)">Copy report code</button>
        </div>
        </div>${history}</div>
      </div></div>`;

    document.querySelector('.st-history ul').scrollTop = listTop;

    // animations: fill the progress line, count down, celebrate
    setTimeout(() => { const s = document.querySelector('.st-steps'); if (s) s.classList.add('go'); }, 80);
    if (hasEta(r)) { updateEta(r); tick = setInterval(() => { if (!updateEta(r)) clearInterval(tick); }, 1000); }
    if (done && !celebrated.has(r.id)) { celebrated.add(r.id); setTimeout(() => confetti(document.querySelector('.st-card'), theme), 600); }

    // refresh by itself when the admin changes something
    const sig = x => [x.status, x.eta_hours, x.priority, (x.history || []).length].join('|');
    const before = sig(r), id = r.id;
    poll = setInterval(async () => {
      if (page !== 'status') return clearInterval(poll);
      try { await loadReports(); } catch (_) { return; }
      const now = reports.find(x => x.id === id);
      if (page === 'status' && now && sig(now) !== before) window.statusPage();
    }, 20000);
  };
})();
