/* WATT-CH: the four admin dashboard cards are clickable and show each report's history
   inside the Active Reports panel, using the same look as the Active Reports rows.
   Load AFTER app.js and the other extras. */
(function () {
  'use strict';

  // same order and same filters as the four cards
  const GROUPS = [
    ['Total Reports', () => true],
    ['Pending / On Hold', r => r.status === 'Received' || r.status === 'Queued'],
    ['In Progress', r => r.status === 'In Progress'],
    ['Restored', r => r.status === 'Restored']
  ];
  const when = t => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const kind = r => r.category === 'Water' ? 'water' : r.category === 'Electricity' ? 'electricity' : 'report';
  const icon = n => `<span class="ic ic-${n}" aria-hidden="true"></span>`;

  let saved = null;      // the original Active Reports html, so we can put it back
  let activeIdx = -1;    // which card is open (-1 = none)

  const panel = () => document.querySelector('#main .grid.dash > .abox');

  // same row as Active Reports (icon, name, code, status pill) + a small arrow; opens to show the history
  function row(r) {
    const hist = [{ t: r.created_at, text: 'Report submitted by user' }, ...(Array.isArray(r.history) ? r.history : [])];
    return `<details class="ahi-item" data-kind="${kind(r)}">
      <summary class="arow">${catIcon(r.category)}<span><b>${e(r.barangay)}</b><small>${e(r.report_code)} · ${e(r.landmark)}</small></span><em class="pill ${stCls(r)}">${e(admSt(r))}</em><i class="ahi-arrow"></i></summary>
      <div class="ahi-body">
        <p>Reported by <b>${e(r.user_name || 'A resident')}</b></p>
        <ol>${hist.map(h => `<li><b>${e(h.text)}</b><small>${when(h.t)}</small></li>`).join('')}</ol>
        <button type="button" class="ahi-open" onclick="ahOpen('${e(r.id)}')">Open report</button>
      </div></details>`;
  }

  window.ahFilter = function (k, btn) {
    document.querySelectorAll('.ahi-tab').forEach(x => x.classList.toggle('on', x === btn));
    let shown = 0;
    document.querySelectorAll('.ahi-item').forEach(x => { x.hidden = k !== 'all' && x.dataset.kind !== k; if (!x.hidden) shown++; });
    document.querySelector('.ahi-none').hidden = shown > 0;
  };

  function markCard() {
    document.querySelectorAll('#main .grid.four > .stat').forEach((c, i) => c.classList.toggle('ah-on', i === activeIdx));
  }

  // put the original "Active Reports" back
  window.ahClose = function () {
    const box = panel();
    if (box && saved !== null) box.innerHTML = saved;
    saved = null; activeIdx = -1; markCard();
  };

  window.ahShow = function (i) {
    const box = panel(); if (!box) return;
    if (activeIdx === i) return window.ahClose();            // click the same card again = go back
    if (saved === null) saved = box.innerHTML;                // remember Active Reports once

    const [title, match] = GROUPS[i];
    const list = reports.filter(match);
    const count = k => list.filter(r => kind(r) === k).length;
    const tab = (k, label, n, ic) => `<button type="button" class="ahi-tab ${k === 'all' ? 'on' : ''}" onclick="ahFilter('${k}',this)">${ic ? icon(ic) : ''}${label}<span>${n}</span></button>`;

    // keep the panel's own header (same icon + style), change the title, add a back button
    const head = box.querySelector('.abox-head');
    head.querySelector('h3').textContent = title + ' (' + list.length + ')';
    if (!head.querySelector('.ahi-back')) head.insertAdjacentHTML('beforeend', '<button type="button" class="ahi-back" onclick="ahClose()">Back to Active Reports</button>');
    while (head.nextSibling) head.nextSibling.remove();

    box.insertAdjacentHTML('beforeend',
      `<div class="ahi-tabs">${tab('all', 'All', list.length)}${tab('water', 'Water', count('water'), 'water')}${tab('electricity', 'Power', count('electricity'), 'electricity')}</div>
       <div class="tasks ahi-list">${list.map(row).join('')}<p class="ahi-none" ${list.length ? 'hidden' : ''}>No reports here yet.</p></div>`);

    activeIdx = i; markCard();
  };

  window.ahOpen = id => { window.ahClose(); viewFromDash(id); };

  const orig = window.adminDashboard;
  window.adminDashboard = function () {
    saved = null; activeIdx = -1;                             // fresh render = Active Reports shown
    const out = orig.apply(this, arguments);
    document.querySelectorAll('#main .grid.four > .stat').forEach((card, i) => {
      card.classList.add('ah-card');
      card.setAttribute('role', 'button');
      card.tabIndex = 0;
      card.title = 'View report history';
      card.onclick = () => window.ahShow(i);
      card.onkeydown = ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); window.ahShow(i); } };
    });
    return out;
  };
})();
