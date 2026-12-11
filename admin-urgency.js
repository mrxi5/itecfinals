/* WATT-CH: urgency alerts for the admin when a report still has NO RESPONSE.
   "No response" = status is still Pending (Received) and the admin has not saved any update yet.
   Load AFTER app.js, report-extras.js and admin-history.js.

   What it adds:
   - a banner on the Dashboard (blue > amber > red > pulsing red as the waiting time grows)
   - a waiting-time badge on every no-response report (Dashboard, card history list, Manage Reports, report detail)
   - no-response reports are moved to the top of Active Reports, with a "Show only these" button
   - a count on the "Pending / On Hold" card and in the browser tab title
   - the Dashboard refreshes itself every 30 seconds, so new reports and waiting times stay current */
(function () {
  'use strict';

  /* ---- change these numbers (in minutes) to make the alerts faster or slower ---- */
  const LIMITS = {
    normal: { warn: 60, urgent: 180, critical: 480 },   // 1 hr = amber, 3 hrs = red, 8 hrs = OVERDUE
    fast:   { warn: 15, urgent: 30,  critical: 60  }    // SOS, High priority, medical need, or whole barangay
  };
  const REFRESH_MS = 30000;

  const RANK = { new: 1, warn: 2, urgent: 3, critical: 4 };
  const TAGS = /^\[Scope: ([^\]]*)\](?: \[Needs: ([^\]]*)\])?\n?([\s\S]*)$/;
  const baseTitle = document.title;
  let filterOn = false;

  const noResponse = r => r.status === 'Received' && !(Array.isArray(r.history) && r.history.length);

  function isFast(r) {
    if (r.sos || r.priority === 'High') return true;
    const m = TAGS.exec(r.details || '');
    return !!m && (/Whole barangay/.test(m[1]) || /Medical/.test(m[2] || ''));
  }

  function dur(ms) {
    const m = Math.floor(ms / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + 'm';
    const h = Math.floor(m / 60);
    return h < 24 ? h + 'h ' + String(m % 60).padStart(2, '0') + 'm' : Math.floor(h / 24) + 'd ' + (h % 24) + 'h';
  }

  // null = this report was already answered
  function level(r) {
    if (!r || !noResponse(r)) return null;
    const ms = Math.max(0, Date.now() - new Date(r.created_at).getTime());
    const min = ms / 60000, L = isFast(r) ? LIMITS.fast : LIMITS.normal;
    const key = min >= L.critical ? 'critical' : min >= L.urgent ? 'urgent' : min >= L.warn ? 'warn' : 'new';
    const d = dur(ms);
    const text = { new: 'Waiting ' + d, warn: 'No response · ' + d, urgent: 'Needs attention · ' + d, critical: 'OVERDUE · ' + d }[key];
    return { key, ms, text };
  }

  const badge = l => `<span class="urg-badge ${l.key}">${l.text}</span>`;
  const idFrom = (el, re) => (re.exec(el.getAttribute('onclick') || '') || [])[1];
  const waiting = () => reports.filter(noResponse).map(r => ({ r, l: level(r) })).sort((a, b) => b.l.ms - a.l.ms);

  /* ---------------- DASHBOARD ---------------- */
  function banner(list) {
    if (!list.length) return '';
    const worst = list.reduce((m, x) => RANK[x.l.key] > RANK[m] ? x.l.key : m, 'new');
    const n = list.length, late = list.filter(x => RANK[x.l.key] >= RANK.urgent).length, o = list[0];
    const title = {
      critical: `${n} report${n > 1 ? 's' : ''} still ${n > 1 ? 'have' : 'has'} no response, ${late} overdue`,
      urgent:   `${n} report${n > 1 ? 's' : ''} need${n > 1 ? '' : 's'} a response now`,
      warn:     `${n} report${n > 1 ? 's are' : ' is'} waiting for a response`,
      new:      `${n} new report${n > 1 ? 's' : ''} waiting for a response`
    }[worst];
    return `<div class="urg-banner ${worst}" id="urgBanner" role="alert">
      <span class="urg-bico">!</span>
      <div class="urg-btxt"><b>${title}</b>
        <p>Oldest: ${e(o.r.barangay)} · ${e(catLabel(o.r.category))}, waiting ${e(dur(o.l.ms))}. Open it and set a status or priority to respond.</p></div>
      <div class="urg-bbtns"><button type="button" class="urg-btn" onclick="urgOpenOldest()">Open oldest</button>
        <button type="button" class="urg-btn ghost" id="urgFilterBtn" onclick="urgToggle()">Show only these</button></div></div>`;
  }

  function applyFilter() {
    document.querySelectorAll('#main .grid.dash > .abox .tasks > .arow').forEach(b => b.classList.toggle('urg-hide', filterOn && !b.classList.contains('urg-row')));
    const btn = document.getElementById('urgFilterBtn'); if (btn) btn.textContent = filterOn ? 'Show all active' : 'Show only these';
  }

  window.urgToggle = function () {
    filterOn = !filterOn;
    if (document.querySelector('.ahi-list') && window.ahClose) window.ahClose();   // leave the card history first
    applyFilter();
  };
  window.urgOpenOldest = function () { const w = waiting(); if (w.length) viewFromDash(w[0].r.id); };

  function decorateDash() {
    const list = waiting();
    const grid = document.querySelector('#main .grid.four');
    if (grid) grid.insertAdjacentHTML('beforebegin', banner(list));

    // count on the "Pending / On Hold" card
    const card = document.querySelectorAll('#main .grid.four > .stat')[1];
    if (card && list.length) { card.classList.add('urg-has'); card.insertAdjacentHTML('beforeend', `<span class="urg-chip">${list.length} waiting</span>`); }

    // Active Reports: badge + red edge, no-response ones first (oldest first)
    const tasks = document.querySelector('#main .grid.dash > .abox .tasks');
    if (tasks) {
      const rows = [...tasks.querySelectorAll(':scope > .arow')].map((b, i) => ({ b, i, l: level(reports.find(x => x.id === idFrom(b, /viewFromDash\('([^']+)'\)/))) }));
      rows.forEach(({ b, l }) => {
        if (!l) return;
        b.classList.add('urg-row', 'urg-' + l.key);
        const sm = b.querySelector('small'); if (sm) sm.insertAdjacentHTML('afterend', badge(l));
      });
      rows.sort((a, b) => (b.l ? RANK[b.l.key] : 0) - (a.l ? RANK[a.l.key] : 0) || (b.l ? b.l.ms : 0) - (a.l ? a.l.ms : 0) || a.i - b.i)
          .forEach(x => tasks.appendChild(x.b));
    }
    applyFilter();
    updateTitle();
  }

  const origDash = window.adminDashboard;
  window.adminDashboard = function () {
    filterOn = false;
    const out = origDash.apply(this, arguments);
    try { decorateDash(); } catch (err) { console.error(err); }
    return out;
  };

  /* ---------------- card history list (admin-history.js) ---------------- */
  if (window.ahShow) {
    const origShow = window.ahShow;
    window.ahShow = function () {
      const out = origShow.apply(this, arguments);
      try {
        document.querySelectorAll('.ahi-item').forEach(it => {
          const btn = it.querySelector('.ahi-open'), l = btn && level(reports.find(x => x.id === idFrom(btn, /ahOpen\('([^']+)'\)/)));
          if (!l) return;
          const sm = it.querySelector('summary small'); if (sm) sm.insertAdjacentHTML('afterend', badge(l));
          it.querySelector('summary').classList.add('urg-row', 'urg-' + l.key);
        });
      } catch (err) { console.error(err); }
      return out;
    };
  }

  /* ---------------- MANAGE REPORTS ---------------- */
  const origManage = window.managePage;
  window.managePage = function () {
    const out = origManage.apply(this, arguments);
    try {
      document.querySelectorAll('.atable tbody tr').forEach(tr => {
        const btn = tr.querySelector('.viewbtn'); if (!btn) return;
        const l = level(reports.find(x => x.id === idFrom(btn, /selectManage\('([^']+)'\)/)));
        if (!l) return;
        tr.classList.add('urg-tr', 'urg-' + l.key);
        tr.children[0].insertAdjacentHTML('beforeend', badge(l));
      });
    } catch (err) { console.error(err); }
    return out;
  };

  /* ---------------- REPORT DETAIL ---------------- */
  const origDetail = window.manageDetail;
  window.manageDetail = function () {
    const out = origDetail.apply(this, arguments);
    try {
      const r = reports.find(x => x.id === selectedManage), l = level(r), box = document.querySelector('.d-info');
      if (l && box) box.insertAdjacentHTML('afterbegin', `<div class="urg-detail ${l.key}"><b>No response yet · waiting ${e(dur(l.ms))}</b>
        <span>Set a priority and status below, then save, to let the resident know the report is being handled.</span></div>`);
    } catch (err) { console.error(err); }
    return out;
  };

  /* ---------------- browser tab title + self-refresh ---------------- */
  function updateTitle() {
    const n = waiting().filter(x => RANK[x.l.key] >= RANK.warn).length;
    document.title = (n ? '(' + n + ') ' : '') + baseTitle;
  }

  setInterval(async () => {
    try {
      if (typeof current === 'undefined' || !current || !isAdmin()) { document.title = baseTitle; return; }
      if (page !== 'dashboard') return updateTitle();
      if (document.querySelector('.ahi-list') || !document.querySelector('#modal.hidden')) return;   // do not interrupt an open list or pop-up
      await loadReports();
      if (page !== 'dashboard' || document.querySelector('.ahi-list')) return;
      const y = window.scrollY;
      window.adminDashboard();
      window.scrollTo(0, y);
    } catch (err) { console.error(err); }
  }, REFRESH_MS);
})();
