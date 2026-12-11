/* WATT-CH: "Priority Recommendation" on View Analysis now covers BOTH water and electricity.
   Load AFTER app.js and the other extras. It reuses analysisPage() and only replaces that one box. */
(function () {
  'use strict';

  const CFG = {
    Water:       { icon: () => AI.water, label: 'Water',       tip: 'additional water tanks',     cls: 'water' },
    Electricity: { icon: () => AI.elec,  label: 'Electricity', tip: 'solar panel installation',   cls: 'elec' }
  };

  function recFor(cat) {
    const c = CFG[cat];
    const list = reports.filter(r => r.category === cat);
    if (!list.length) {
      return `<div class="rec rec2 ${c.cls}"><span class="rec-ico">${c.icon()}</span><div><span class="rec-tag">${c.label}</span>
        <h4>No ${c.label.toLowerCase()} reports yet</h4><p>A recommendation will appear once residents report ${c.label.toLowerCase()} outages.</p></div></div>`;
    }
    const counts = barangays.map(b => [b, list.filter(r => r.barangay === b).length]).sort((a, b) => b[1] - a[1]);
    const topN = counts[0][1];
    const tied = counts.filter(x => x[1] === topN).map(x => x[0]);
    const open = list.filter(r => r.status !== 'Restored' && r.barangay === tied[0]).length;
    const name = tied.slice(0, 2).join(' & ');
    return `<div class="rec rec2 ${c.cls}"><span class="rec-ico">${c.icon()}</span><div><span class="rec-tag">${c.label}</span>
      <h4>${e(name)}</h4>
      <p>Highest number of ${c.label.toLowerCase()} reports (${topN} of ${list.length})${tied.length > 2 ? `, tied with ${tied.length - 2} more` : ''}${open ? `, ${open} still open${tied.length > 1 ? ' in ' + e(tied[0]) : ''}` : ''}.<br>
      Recommended for inspection, and consider ${c.tip}.</p></div></div>`;
  }

  const orig = window.analysisPage;
  window.analysisPage = function () {
    orig.apply(this, arguments);
    try {
      const boxEl = [...document.querySelectorAll('#main .abox')].find(b => (b.querySelector('h3') || {}).textContent === 'Priority Recommendation');
      if (!boxEl) return;
      [...boxEl.children].forEach(ch => { if (!ch.classList.contains('abox-head')) ch.remove(); });
      boxEl.insertAdjacentHTML('beforeend', `<div class="rec-stack">${recFor('Water')}${recFor('Electricity')}</div>`);
    } catch (err) { console.error(err); }
  };
})();
