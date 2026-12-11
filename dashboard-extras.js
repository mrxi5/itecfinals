/* WATT-CH: richer user dashboard.
   Load AFTER app.js (and panels-fx.js). It replaces userDashboard() from app.js. */
(function () {
  'use strict';

  const TIPS = [
    ['water', 'Water outage?', 'Keep a few clean containers of water stored so you are never caught empty.'],
    ['electricity', 'Power outage?', 'Unplug sensitive appliances so a surge when power returns does not damage them.'],
    ['', 'Be ready', 'Keep a flashlight and a charged power bank where you can find them in the dark.'],
    ['', 'Stay safe', 'Never leave candles burning unattended during a blackout. Use flashlights instead.'],
    ['pin', 'Faster fixes', 'Pin your exact location when filing a report so crews can find the problem sooner.']
  ];
  let tipTimer = null;

  window.quickFile = function (cat) { selectedCategory = cat; openApp('report'); };

  function miniTracker(r) {
    const idx = r.status === 'Restored' ? 2 : r.status === 'In Progress' ? 1 : 0;
    const names = ['Reported', 'In Progress', 'Restored'];
    return `<div class="qa-track" style="--p:${idx * 50}%">${names.map((n, i) =>
      `<div class="qa-step ${i < idx || (idx === 2 && i === 2) ? 'done' : i === idx ? 'now' : ''}"><i></i><span>${n}</span></div>`).join('')}</div>`;
  }

  window.userDashboard = function () {
    const m = mine();
    const last = m[0];
    const alerts = (typeof notifs !== 'undefined' ? notifs : []).filter(n => n.type === 'outage').slice(0, 2);

    const latest = last
      ? `<div class="qa-block"><div class="qa-title">Latest report <small>${e(last.report_code)} · ${e(last.category)}</small></div>
          ${miniTracker(last)}
          <p class="qa-sub">${e(last.barangay)} · ${last.eta_hours != null && last.status !== 'Restored' ? 'Estimated fix: ' + e(last.eta_hours) + ' hr' : stText(last)}</p></div>`
      : `<div class="qa-block"><div class="qa-title">Latest report</div><p class="qa-sub">No reports yet. File one with the buttons above.</p></div>`;

    const alertBox = `<div class="qa-block"><div class="qa-title">Community alerts</div>${alerts.length
      ? alerts.map(a => `<div class="qa-alert"><span class="qa-pulse"></span><div><b>${e(a.title)}</b><small>${e(a.body)}</small></div></div>`).join('')
      : '<p class="qa-sub">All clear. No outages reported by other residents right now. <span class="ic ic-done" aria-hidden="true"></span></p>'}</div>`;

    $('main').innerHTML = header('Dashboard', 'Your utility and emergency reports at a glance.') +
      `<div class="grid four">
        ${metric('My Reports', m.length, 'All submitted reports')}
        ${metric('Active', m.filter(r => r.status !== 'Restored').length, 'Awaiting restoration')}
        ${metric('Restored', m.filter(r => r.status === 'Restored').length, 'Completed')}
        ${metric('Account', current.verified ? 'Verified' : 'Pending', current.verified ? 'You can file reports' : 'Verification required')}
      </div>
      <div class="grid two mt">
        ${card('Quick actions', `
          <div class="qa-tiles">
            <button class="qa-tile water" onclick="quickFile('Water')"><span class="qa-ico"><span class="ic ic-water" aria-hidden="true"></span></span><b>Report Water Outage</b><small>No water or low pressure</small></button>
            <button class="qa-tile elec" onclick="quickFile('Electricity')"><span class="qa-ico"><span class="ic ic-electricity" aria-hidden="true"></span></span><b>Report Power Outage</b><small>Blackout or flickering</small></button>
          </div>
          <div class="actions" style="margin-top:12px">
            <button class="secondary" onclick="openApp('status')">Report Status</button>
            ${current.verified ? '' : `<button class="secondary" onclick="openApp('verification')">Verify account</button>`}
          </div>
          ${latest}${alertBox}
          <div class="qa-tip"><span id="tipIco" class="qa-tip-ico"></span><div><b id="tipHead"></b><p id="tipText"></p></div></div>
          <a class="qa-sos" href="tel:911"><span><span class="ic ic-telephone" aria-hidden="true"></span></span><div><b>Emergency hotline: 911</b><small>For immediate danger, call right away.</small></div></a>`)}
        ${card('Recent activity', m.length ? m.slice(0, 4).map(reportCard).join('') : '<div class="empty">You have not submitted a report yet.</div>')}
      </div>`;

    let t = 0;
    const showTip = () => {
      const h = document.getElementById('tipHead');
      if (!h) { clearInterval(tipTimer); return; }
      const [ic, head, txt] = TIPS[t++ % TIPS.length];
      const box = h.closest('.qa-tip'); box.classList.remove('swap'); void box.offsetWidth; box.classList.add('swap');
      document.getElementById('tipIco').innerHTML = ic ? `<span class="ic ic-${ic}"></span>` : ''; h.textContent = head; document.getElementById('tipText').textContent = txt;
    };
    clearInterval(tipTimer); showTip(); tipTimer = setInterval(showTip, 6000);
  };
})();
