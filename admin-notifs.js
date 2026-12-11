/* WATT-CH: admin bell now opens the same drop-down notification panel as the user page
   (instead of the "New reports" pop-up). Load AFTER app.js and the other extras.
   New reports = reports still in "Received". "Read" is remembered in this browser. */
(function () {
  'use strict';

  const PREVIEW = 4;
  let showAll = false;

  const key = () => 'wattch_admin_seen_' + (current ? current.id : '');
  const seen = () => { try { return new Set(JSON.parse(localStorage.getItem(key()) || '[]')); } catch (_) { return new Set(); } };
  const saveSeen = s => { try { localStorage.setItem(key(), JSON.stringify([...s].slice(-300))); } catch (_) {} };
  const fresh = () => reports.filter(r => r.status === 'Received');

  function item(r, s) {
    const sos = r.sos || r.category === 'Emergency SOS';
    const ico = r.category === 'Electricity' ? NI.tower : NI.warn;
    const title = sos ? 'Emergency SOS Received'
      : r.category === 'Electricity' ? 'New Power Outage Report'
      : r.category === 'Water' ? 'New Water Outage Report' : 'New ' + r.category + ' Report';
    const unread = !s.has(r.id);
    return `<button type="button" class="nitem alert ${unread ? 'unread' : ''}" onclick="admOpenNotif('${e(r.id)}')">
      <span class="ndot"></span><span class="nico">${ico}</span>
      <span class="nbody"><b>${e(title)}</b>
        <span class="ntext">${e(r.user_name || 'A resident')} reported it in ${e(r.barangay)} · ${e(r.landmark)}. Report #${e(r.report_code)}</span>
        <span class="ntime">${NI.clock}${timeAgo(r.created_at)}</span></span>
      <span class="ntag">${sos ? 'SOS' : 'New'}</span></button>`;
  }

  function draw() {
    const panel = $('notifPanel'); if (!panel) return;
    const all = fresh(), s = seen(), list = showAll ? all : all.slice(0, PREVIEW);
    const anyUnread = all.some(r => !s.has(r.id));
    const old = panel.querySelector('.nlist'), top = old ? old.scrollTop : 0;
    panel.innerHTML = `<div class="nhead"><span class="nhead-ico">${NI.bell}</span><h3>Notifications</h3>
        ${anyUnread ? `<button type="button" class="nmark" onclick="admMarkAll()">${NI.tick}Mark all as read</button>` : ''}</div>` +
      (list.length ? `<div class="nlist">${list.map(r => item(r, s)).join('')}</div>`
        : '<div class="nempty">There’s no new report.</div>') +
      (all.length > PREVIEW ? `<button type="button" class="nall" onclick="admToggleAll()">${showAll ? 'Show less' : 'View all notifications ›'}</button>` : '');
    const now = panel.querySelector('.nlist'); if (now) now.scrollTop = top;
  }

  window.admToggleAll = () => { showAll = !showAll; draw(); };
  window.admMarkAll = () => { const s = seen(); fresh().forEach(r => s.add(r.id)); saveSeen(s); window.updateBell(); draw(); };
  window.admOpenNotif = id => {
    const s = seen(); s.add(id); saveSeen(s);
    closeNotifs(); window.updateBell();
    if (reports.some(r => r.id === id)) viewFromDash(id);
  };

  const origBell = window.showBell;
  window.showBell = function () {
    if (!current || !isAdmin()) return origBell.apply(this, arguments);
    if (!$('notifPanel').classList.contains('hidden')) return closeNotifs();
    showAll = false; draw();
    $('notifPanel').classList.remove('hidden');
    $('bellBtn').setAttribute('aria-expanded', 'true');
  };

  const origUpdate = window.updateBell;
  window.updateBell = function () {
    if (!current || !isAdmin()) return origUpdate.apply(this, arguments);
    const s = seen(), n = fresh().filter(r => !s.has(r.id)).length;
    $('bellDot').textContent = n > 99 ? '99+' : n;
    $('bellDot').classList.toggle('hidden', !n);
    if (!$('notifPanel').classList.contains('hidden')) draw();
  };
})();
