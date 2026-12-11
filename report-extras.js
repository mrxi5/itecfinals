/* WATT-CH: upgraded "File a Report" page + admin-side connection.
   Load AFTER app.js, panels-fx.js and dashboard-extras.js.
   No database change needed: the extra info is saved inside the report's "details" text. */
(function () {
  'use strict';

  const SCOPES = [['My home only', '<span class="ic ic-home" aria-hidden="true"></span>'], ['My street / purok', ''], ['Whole barangay', '<span class="ic ic-loc" aria-hidden="true"></span>']];
  const NEEDS  = [['Elderly at home', ''], ['Infant or child', ''], ['Medical equipment', ''], ['Business / clinic', '']];
  const DURS   = [['1 hr', 1, 'Hours'], ['2 hrs', 2, 'Hours'], ['6 hrs', 6, 'Hours'], ['12 hrs', 12, 'Hours'], ['1 day', 1, 'Days'], ['3 days', 3, 'Days']];
  const fr = { scope: '', needs: new Set(), tried: false };

  // how urgent a report probably is (shown to the user as a hint, and to the admin as a suggestion)
  function suggest(scope, needs) {
    if (needs.some(n => /Medical/.test(n)) || /Whole barangay/.test(scope)) return 'High';
    if (needs.length || /street/i.test(scope)) return 'Medium';
    return 'Low';
  }
  const theme = () => selectedCategory === 'Electricity' ? 'elec' : 'water';

  /* ---------------- USER: File a Report page ---------------- */
  window.selectCat = function (c, btn) {
    selectedCategory = c;
    document.querySelectorAll('.fr-card .choice').forEach(x => x.classList.toggle('selected', x === btn));
    const card = $('frCard');
    if (card) {
      card.classList.toggle('water', c === 'Water');
      card.classList.toggle('elec', c === 'Electricity');
      card.classList.remove('swap'); void card.offsetWidth; card.classList.add('swap');   // flash effect
    }
    const sub = $('frSub'); if (sub) sub.textContent = c === 'Electricity' ? 'Report a power interruption in your area.' : 'Report a water interruption in your area.';
    window.frUpdate();
  };
  window.frScope = i => { fr.scope = SCOPES[i][0]; window.frUpdate(); };
  window.frNeed = i => { const n = NEEDS[i][0]; fr.needs.has(n) ? fr.needs.delete(n) : fr.needs.add(n); window.frUpdate(); };
  window.frDur = i => { $('reportDuration').value = DURS[i][1]; $('reportUnit').value = DURS[i][2]; window.frUpdate(); };

  window.filePage = function () {
    fr.scope = ''; fr.needs = new Set(); fr.tried = false;
    if (!current.verified) {
      $('main').innerHTML = header('File a Report', 'Report a utility interruption in your area.') +
        `<div class="card"><h3>Verification required</h3><p class="muted small">Verify your account before filing a report.</p>
         <button class="primary" onclick="openApp('verification')">Verify my account</button></div>`;
      return;
    }
    const cats = [['Water', FI.water, 'Water Outage'], ['Electricity', FI.elec, 'Electricity Outage']];
    const bubbles = Array.from({ length: 10 }, (_, i) => `<span style="left:${(i * 37 + 8) % 92}%;--d:${(i * 1.1).toFixed(1)}s;--s:${6 + (i % 4) * 4}px"></span>`).join('');
    const sparks = Array.from({ length: 12 }, (_, i) => `<span style="left:${(i * 29 + 6) % 94}%;--d:${(i * .9).toFixed(1)}s;--s:${3 + (i % 3) * 2}px"></span>`).join('');
    const wave = '<svg viewBox="0 0 1200 120" preserveAspectRatio="none"><path d="M0 60 C150 20 450 100 600 60 C750 20 1050 100 1200 60 V120 H0Z"/></svg>';
    const bolt = '<svg viewBox="0 0 24 24"><path d="M13.5 2 4.5 13.5h6.5L10 22l9.500-12H13z"/></svg>';

    $('main').innerHTML = `<div id="frCard" class="card fr-card ${theme()}">
      <div class="fr-bg">
        <div class="fr-layer water"><div class="wave w1">${wave}</div><div class="wave w2">${wave}</div><div class="bubbles">${bubbles}</div></div>
        <div class="fr-layer elec"><div class="glow"></div><div class="bigbolt">${bolt}</div><div class="sparks">${sparks}</div></div>
      </div>
      <div class="fr-body">
        <div class="fr-head"><div class="fr-icon">${FI.doc}</div><div><h1>File a Report</h1>
          <p id="frSub" class="muted small">${selectedCategory === 'Electricity' ? 'Report a power interruption in your area.' : 'Report a water interruption in your area.'}</p></div></div>

        <div class="choice-row">${cats.map(([c, ic, l]) => `<button type="button" class="choice ${selectedCategory === c ? 'selected' : ''}" onclick="selectCat('${c}',this)"><b>${ic}</b>${l}</button>`).join('')}</div>

        <div class="formrow">
          <div class="field"><label><span class="lico">${FI.pin}</span> Location</label>
            <select id="reportBarangay" onchange="frUpdate()"><option value="">Select location</option>${barangays.map(b => `<option>${e(b)}</option>`).join('')}</select></div>
          <div class="field"><label><span class="lico">${FI.building}</span> Landmark</label>
            <select id="reportLandmark" onchange="landmarkChange(this.value);frUpdate()"><option value="">Select landmark</option>${LANDMARKS.map(l => `<option>${l}</option>`).join('')}</select>
            <input id="reportLandmarkOther" class="hidden" oninput="frUpdate()" placeholder="Type the street, purok or landmark"></div>
        </div>
        <button type="button" id="pinBtn" class="secondary pin-btn" onclick="pinMyLocation()"><span class="ic ic-pin" aria-hidden="true"></span> Pin my exact location (optional)</button>

        <div id="frWarn"></div>

        <div class="fr-sec"><h4>How far does it reach?</h4>
          <div class="fr-chips">${SCOPES.map(([l, ic], i) => `<button type="button" class="fr-chip" data-scope="${e(l)}" onclick="frScope(${i})"><span>${ic}</span>${l}</button>`).join('')}</div></div>

        <div class="fr-sec"><h4>Anyone who needs it urgently? <small>(optional, pick any)</small></h4>
          <div class="fr-chips">${NEEDS.map(([l, ic], i) => `<button type="button" class="fr-chip" data-need="${e(l)}" onclick="frNeed(${i})"><span>${ic}</span>${l}</button>`).join('')}</div></div>

        <div class="dur"><div class="clock">${FI.clock}</div><div class="dur-body"><b>Current Outage Duration</b>
          <div class="formrow dur-inputs"><input id="reportDuration" type="number" min="0" step="0.5" value="" placeholder="e.g. 2" oninput="frUpdate()"><select id="reportUnit" onchange="frUpdate()"><option>Hours</option><option>Days</option></select></div>
          <div class="fr-chips small">${DURS.map(([l], i) => `<button type="button" class="fr-chip" data-dv="${DURS[i][1]}" data-du="${DURS[i][2]}" onclick="frDur(${i})">${l}</button>`).join('')}</div></div></div>

        <div class="field details-field"><label>Details (optional) <small id="frCount" class="fr-count">0 / 300</small></label>
          <textarea id="reportDetails" rows="2" maxlength="300" oninput="frUpdate()" placeholder="Describe the interruption (what happened, since when, who is affected)"></textarea></div>

        <div id="frSum" class="fr-sum"></div>

        <button class="pillbtn primary submit-btn" onclick="submitReport()"><span class="plane">${FI.plane}</span> Submit Report</button>
      </div></div>`;
    window.frUpdate();
  };

  window.frUpdate = function () {
    const sum = $('frSum'); if (!sum) return;
    const cat = selectedCategory, b = $('reportBarangay').value;
    const lmSel = $('reportLandmark').value;
    const lm = lmSel.startsWith('Other') ? ($('reportLandmarkOther').value.trim() || 'your area') : (lmSel || 'landmark not chosen');
    const dur = $('reportDuration').value, unit = $('reportUnit').value;
    const needs = [...fr.needs], pri = suggest(fr.scope, needs);
    const label = cat === 'Electricity' ? 'Power outage' : 'Water outage';

    sum.innerHTML = `<div class="fr-sum-ico">${cat === 'Electricity' ? '<span class="ic ic-electricity" aria-hidden="true"></span>' : '<span class="ic ic-water" aria-hidden="true"></span>'}</div>
      <div class="fr-sum-txt"><b>${label} · ${e(b || 'location not chosen')}</b><small>${e(lm)} · ${dur ? 'about ' + e(dur) + ' ' + e(unit.toLowerCase()) : 'duration not set'} · ${e(fr.scope || 'reach not chosen')}${needs.length ? ' · ' + e(needs.join(', ')) : ''}</small></div>
      <span class="fr-pri ${pri.toLowerCase()}">Likely ${pri} urgency</span>`;

    document.querySelectorAll('.fr-chip[data-scope]').forEach(x => x.classList.toggle('on', x.dataset.scope === fr.scope));
    document.querySelectorAll('.fr-chip[data-need]').forEach(x => x.classList.toggle('on', fr.needs.has(x.dataset.need)));
    document.querySelectorAll('.fr-chip[data-dv]').forEach(x => x.classList.toggle('on', Number(x.dataset.dv) === Number(dur) && x.dataset.du === unit));
    const t = $('reportDetails'); if (t && $('frCount')) $('frCount').textContent = t.value.length + ' / 300';

    if (fr.tried) markMissing();

    // duplicate check: your own open report, or one already announced by someone else
    let warn = '';
    const own = mine().find(r => r.status !== 'Restored' && r.category === cat && r.barangay === b);
    if (own) warn = `You already have an open ${cat.toLowerCase()} report in ${e(b)} (#${e(own.report_code)}). Check Report Status before filing another.`;
    else {
      let list = []; try { list = notifs; } catch (_) {}
      if (list.some(n => n.type === 'outage' && n.category === cat && (n.title || '').includes(b)))
        warn = `Someone already reported a ${cat.toLowerCase()} outage in ${e(b)}. If it is the same problem, you can skip filing.`;
    }
    $('frWarn').innerHTML = warn ? `<div class="fr-warn"><span><span class="ic ic-report" aria-hidden="true"></span></span>${warn}</div>` : '';
  };

  // what is still missing on the form (the optional "needs" chips are not required)
  function missing() {
    const list = [];
    const lmSel = $('reportLandmark').value;
    if (!$('reportBarangay').value) list.push(['location', $('reportBarangay')]);
    if (!lmSel) list.push(['landmark', $('reportLandmark')]);
    else if (lmSel.startsWith('Other') && !$('reportLandmarkOther').value.trim()) list.push(['landmark', $('reportLandmarkOther')]);
    if (!fr.scope) list.push(['how far the outage reaches', document.querySelector('.fr-chip[data-scope]').closest('.fr-sec')]);
    const d = $('reportDuration').value;
    if (d === '' || !(Number(d) > 0)) list.push(['how long the outage has lasted', $('reportDuration').closest('.dur')]);
    return list;
  }
  function markMissing() {
    document.querySelectorAll('.fr-bad').forEach(x => x.classList.remove('fr-bad'));
    const list = missing();
    list.forEach(([, el]) => el.classList.add('fr-bad'));
    return list;
  }

  // add the extra info to the report text when it is submitted
  const origSubmit = window.submitReport;
  window.submitReport = async function (isSOS = false, loc = '') {
    const ta = $('reportDetails');
    if (isSOS || !ta) return origSubmit(isSOS, loc);
    fr.tried = true;
    const lack = markMissing();
    if (lack.length) {
      const names = lack.map(x => x[0]).filter((n, i, a) => a.indexOf(n) === i);
      alert('Please fill in the missing details before submitting: ' + names.join(', ') + '.');
      return;
    }
    const original = ta.value, tags = [`[Scope: ${fr.scope}]`];
    if (fr.needs.size) tags.push(`[Needs: ${[...fr.needs].join(', ')}]`);
    ta.value = tags.join(' ') + (original.trim() ? '\n' + original.trim() : '');
    try { return await origSubmit(isSOS, loc); }
    finally { if (document.body.contains(ta)) ta.value = original; }
  };

  /* ---------------- ADMIN: read the extra info ---------------- */
  const parse = d => { const m = /^\[Scope: ([^\]]*)\](?: \[Needs: ([^\]]*)\])?\n?([\s\S]*)$/.exec(d || ''); return m ? { scope: m[1], needs: m[2] ? m[2].split(', ') : [], rest: m[3] } : null; };

  const origDetail = window.manageDetail;
  window.manageDetail = function () {
    origDetail();
    try {
      const r = reports.find(x => x.id === selectedManage); if (!r) return;
      const p = parse(r.details); if (!p) return;

      // Description row: only what the user typed
      const bs = document.querySelectorAll('.d-info .kv b'), desc = bs[bs.length - 1];
      if (desc) desc.textContent = p.rest || 'No description';

      // Reporter's Notes box (built from the buttons the user pressed)
      const box = document.querySelector('.d-info');
      if (box) box.insertAdjacentHTML('beforeend',
        `<div class="adm-note"><b><span class="ic ic-report" aria-hidden="true"></span> Reporter's Notes</b>
          <p>Affected area: <strong>${e(p.scope)}</strong></p>
          <p>Needs urgent help: <strong>${p.needs.length ? e(p.needs.join(', ')) : 'None selected'}</strong></p></div>`);

      // suggested priority
      const sug = suggest(p.scope, p.needs), sel = $('dPri'), line = sel && sel.closest('.uline');
      if (line) line.insertAdjacentHTML('afterend', `<div class="adm-sug"><span>Suggested priority: <b>${sug}</b></span>${sel.value === sug ? '<em>already set</em>' : `<button type="button" onclick="document.getElementById('dPri').value='${sug}'">Apply</button>`}</div>`);
    } catch (err) { console.error(err); }
  };

  const origManage = window.managePage;
  window.managePage = function () {
    origManage();
    try {
      document.querySelectorAll('.atable tbody tr').forEach(tr => {
        const btn = tr.querySelector('.viewbtn'); if (!btn) return;
        const id = (/selectManage\('([^']+)'\)/.exec(btn.getAttribute('onclick')) || [])[1];
        const r = reports.find(x => x.id === id), p = r && parse(r.details);
        if (!p || suggest(p.scope, p.needs) !== 'High') return;
        const cell = tr.children[3];
        if (cell && !cell.querySelector('.adm-flag')) cell.insertAdjacentHTML('beforeend', '<span class="adm-flag" title="Reporter flagged urgent needs or a wide area">!</span>');
      });
    } catch (err) { console.error(err); }
  };
})();
