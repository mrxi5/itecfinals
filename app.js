'use strict';

const supabaseClient = window.supabase.createClient(
  window.WATTCH_SUPABASE_URL,
  window.WATTCH_SUPABASE_ANON_KEY,
  { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }
);

const $ = id => document.getElementById(id);
let current = null, reports = [], page = 'dashboard', storyView = true;
let selectedCategory = 'Water', selectedReportId = null, refreshTimer = null;
let files = { selfie: null, validId: null };
let opening = false;

const barangays = ['Poblacion I','Poblacion I-A','Poblacion II','Poblacion III','Bucana','San Jose','San Juan I','San Juan II','Sapang I','Sapang II'];
const e = (v = '') => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const isAdmin = () => current && current.role === 'admin';

function msg(text, type = 'error') {
  $('authMessage').innerHTML = text ? `<div class="notice ${type}">${e(text)}</div>` : '';
}
function togglePw(id) { const i = $(id); i.type = i.type === 'password' ? 'text' : 'password'; }

function showAuth(which = 'create') {
  $('auth').classList.remove('hidden');
  $('app').classList.add('hidden');
  $('createForm').classList.toggle('hidden', which !== 'create');
  $('loginForm').classList.toggle('hidden', which !== 'login');
  $('tabCreate').classList.toggle('active', which === 'create');
  $('tabLogin').classList.toggle('active', which === 'login');
  $('authTitle').textContent = which === 'create' ? 'Create Account' : 'Welcome Back!';
  $('authSub').textContent = which === 'create' ? 'Create an account to access WATT-CH.' : 'Sign in to your WATT-CH account.';
  msg('');
}

function setBusy(form, busy) {
  const b = form.querySelector('button[type="submit"]');
  b.dataset.original ||= b.textContent;
  b.disabled = busy;
  b.textContent = busy ? 'Please wait…' : b.dataset.original;
}

function friendly(err) {
  const m = (err && err.message) || 'Something went wrong.';
  if (/invalid login/i.test(m)) return 'Incorrect email or password. If you are new, create an account first.';
  if (/not confirmed/i.test(m)) return 'Email confirmation is still ON in Supabase. Turn off "Confirm email" (Authentication → Providers → Email), then try again.';
  if (/already registered/i.test(m)) return 'This email already has an account. Please sign in.';
  return m;
}

async function createAccount(ev) {
  ev.preventDefault();
  const form = ev.currentTarget;
  setBusy(form, true);
  const email = $('regEmail').value.trim().toLowerCase();
  const password = $('regPass').value;
  try {
    const { data, error } = await supabaseClient.auth.signUp({
      email, password, options: { data: { full_name: $('regName').value.trim() } }
    });
    if (error) throw error;
    let user = data.user;
    if (!data.session) {                       // no email-confirm step: sign in right away
      const r = await supabaseClient.auth.signInWithPassword({ email, password });
      if (r.error) throw r.error;
      user = r.data.user;
    }
    localStorage.setItem('wattch_remember', '1');
    await loadUserAndOpen(user);
  } catch (err) { msg(friendly(err)); }
  finally { setBusy(form, false); }
}

async function login(ev) {
  ev.preventDefault();
  const form = ev.currentTarget;
  setBusy(form, true);
  try {
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email: $('loginEmail').value.trim().toLowerCase(), password: $('loginPass').value
    });
    if (error) throw error;
    const remember = $('rememberMe').checked;
    localStorage.setItem('wattch_remember', remember ? '1' : '0');
    sessionStorage.setItem('wattch_active', '1');
    await loadUserAndOpen(data.user);
  } catch (err) { msg(friendly(err)); }
  finally { setBusy(form, false); }
}

async function forgotPassword() {
  const email = $('loginEmail').value.trim().toLowerCase();
  if (!email) return msg('Enter your email address first.');
  const { error } = await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo: location.href.split('#')[0] });
  error ? msg(error.message) : msg('If that email is registered, reset instructions were sent.', 'ok');
}

async function logout() {
  await supabaseClient.auth.signOut();
  clearInterval(refreshTimer);
  current = null; reports = [];
  showAuth('login');
}

async function loadUserAndOpen(user) {
  if (!user || opening) return;
  opening = true;
  try {
    let { data: profile, error } = await supabaseClient.from('profiles').select('*').eq('id', user.id).maybeSingle();
    if (error) throw error;
    if (!profile) {
      const r = await supabaseClient.from('profiles')
        .insert({ id: user.id, full_name: user.user_metadata?.full_name || '', role: 'user' }).select().single();
      if (r.error) throw r.error;
      profile = r.data;
    }
    current = { ...profile, email: user.email, id: user.id };
    $('auth').classList.add('hidden');
    $('app').classList.remove('hidden');
    $('app').classList.toggle('user', current.role !== 'admin');
    const name = current.full_name || user.email;
    $('who').textContent = isAdmin() ? 'Admin' : `Hello, ${name.split(' ')[0]}`;
    $('avatar').textContent = name[0].toUpperCase();
    $('sosBtn').classList.toggle('hidden', isAdmin());
    await loadReports();
    openApp(isAdmin() ? 'dashboard' : (current.verified ? 'dashboard' : 'verification'));
  } finally { opening = false; }
}

async function loadReports() {
  const { data, error } = await supabaseClient.from('reports').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  reports = data || [];
}

function openApp(next) {
  page = next;
  if (next === 'manage') manageView = 'list';
  clearInterval(refreshTimer);
  if (isAdmin() && next === 'realtime') refreshTimer = setInterval(async () => { await loadReports(); if (page === 'realtime') render(); }, 20000);
  render();
}

function render() {
  if (!current) return;
  updateBell();
  killMap();
  const nav = isAdmin()
    ? [['dashboard','🏠','Dashboard'],['active','⚙️','View Active Activity'],['manage','📋','Manage Reports'],['verify','🛡','Verifications'],['realtime','🖥','View Realtime Status'],['analysis','📊','View Analysis']]
    : [['dashboard','🏠','Dashboard'],['report','📄','File a Report'],['status','📊','Report Status']];
  if (!isAdmin() && !current.verified) nav.splice(1, 0, ['verification','✅','Verification']);

  $('sidebar').innerHTML =
    `<div class="brand"><div class="drop">💧</div><div><b>WATT-<span>CH</span></b><small>${isAdmin() ? 'Admin Panel' : 'UTILITY INTERRUPTION AND RESTORATION SYSTEM'}</small></div></div>` +
    nav.map(([id, ic, label]) => `<button class="navbtn ${page === id ? 'active' : ''}" onclick="openApp('${id}')"><span>${ic}</span>${label}</button>`).join('') +
    `<button class="navbtn out" onclick="logout()"><span>🚪</span>Logout</button>`;

  const views = { dashboard: isAdmin() ? adminDashboard : userDashboard, verification: verificationPage, report: filePage,
    status: statusPage, active: activePage, verify: verifyAdminPage, manage: managePage, realtime: realtimePage, analysis: analysisPage };
  (views[page] || (isAdmin() ? adminDashboard : userDashboard))();
}

const header = (t, s, a = '') => `<div class="pagehead"><div><h1>${t}</h1><p>${s}</p></div>${a}</div>`;
const card = (t, b) => `<section class="card"><h3>${t}</h3>${b}</section>`;
const metric = (l, v, n, cls = '') => `<div class="card"><div class="metric-label">${l}</div><div class="metric ${cls}">${e(v)}</div><div class="kpi-note">${n}</div></div>`;
const mine = () => reports.filter(r => r.user_id === current.id);

function userDashboard() {
  const m = mine();
  $('main').innerHTML = header('Dashboard', 'Your utility and emergency reports at a glance.') +
    `<div class="grid four">
      ${metric('My Reports', m.length, 'All submitted reports')}
      ${metric('Active', m.filter(r => r.status !== 'Restored').length, 'Awaiting restoration')}
      ${metric('Restored', m.filter(r => r.status === 'Restored').length, 'Completed')}
      ${metric('Account', current.verified ? 'Verified' : 'Pending', current.verified ? 'You can file reports' : 'Verification required')}
    </div>
    <div class="grid two mt">
      ${card('Quick actions', `<div class="actions">
        <button class="primary" onclick="openApp('report')">＋ File a Report</button>
        <button class="secondary" onclick="openApp('status')">Report Status</button>
        ${current.verified ? '' : `<button class="secondary" onclick="openApp('verification')">Verify account</button>`}</div>
        <p class="footer-note">For immediate danger, use SOS Emergency.</p>`)}
      ${card('Recent activity', m.length ? m.slice(0, 4).map(reportCard).join('') : '<div class="empty">You have not submitted a report yet.</div>')}
    </div>`;
}

function statusOf(cat, b) {
  return reports.some(r => r.category === cat && r.barangay === b && r.status !== 'Restored');
}
function adminDashboard() {
  const pctB = (c, b) => Math.max(0, 100 - reports.filter(r => r.category === c && r.barangay === b && r.status !== 'Restored').length * 25);
  const avg = c => (barangays.reduce((t, b) => t + pctB(c, b), 0) / barangays.length).toFixed(1);
  const lvl = p => p >= 90 ? 'green' : p >= 60 ? 'amber' : 'red';
  const gauge = (l, c) => `<div class="card gauge"><div class="metric-label">${l}</div><div class="metric big">${avg(c)}%</div>
    <div class="bar" style="margin-top:12px"><i style="width:${avg(c)}%"></i></div><span class="pill green" style="margin-top:12px">● Active</span></div>`;
  $('main').innerHTML = header('View Active Water and Electricity Activity', 'Current utility status across barangays.') +
    `<div class="grid two">${gauge('Water Supply Overall Status', 'Water')}${gauge('Electricity Supply Overall Status', 'Electricity')}</div>
    <div class="grid two mt">
      ${card('Barangay Status', `<div class="table-wrap"><table style="min-width:0"><thead><tr><th>Barangay</th><th>Water Status</th><th>Electricity Status</th></tr></thead><tbody>
        ${barangays.map(b => `<tr><td>${e(b)}</td>${['Water', 'Electricity'].map(c => { const p = pctB(c, b); return `<td><span class="pill ${lvl(p)}">${p}%</span></td>`; }).join('')}</tr>`).join('')}
        </tbody></table></div>`)}
      ${card('Live Map', `<div id="liveMap" class="mapbox big" style="height:330px"></div><p class="footer-note">Dots show active reports (blue = water, amber = electricity, red = fire). Click a dot for details.</p>`)}
    </div>`;
  drawLiveMap();
}
function viewTerms() {
  $('modalContent').innerHTML = `<h3 style="margin-bottom:12px">Terms &amp; Conditions</h3><p class="small muted">By submitting verification you confirm the information is accurate, that your selfie and ID belong to you, and that they will be stored in a private bucket and used only to verify your account. False reports may lead to account suspension.</p>`;
  $('modal').classList.remove('hidden');
}
async function submitVerification() {
  if (!$('verifyLocation').value.trim()) return alert('Please enter or detect your location.');
  if (!files.selfie || !files.validId) return alert('Please complete the live face check and scan your ID.');
  if (!verifyChecks.liveness || !verifyChecks.face_match) return alert('Both the live check and the ID face match must pass.');
  if (!$('termsCheck').checked) return alert('Please agree to the Terms & Conditions.');
  const btn = $('verifyBtn'); btn.disabled = true; btn.textContent = 'Uploading…';
  try {
    const up = {};
    for (const k of ['selfie', 'validId']) {
      const f = files[k];
      if (!['image/jpeg','image/png','image/webp'].includes(f.type) || f.size > 5 * 1024 * 1024) throw new Error('Use JPG, PNG or WebP images up to 5 MB.');
      const path = `${current.id}/${k}-${Date.now()}-${f.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const { error } = await supabaseClient.storage.from('verification-files').upload(path, f, { upsert: true, contentType: f.type });
      if (error) throw error;
      up[k] = path;
    }
    const verification = { location: $('verifyLocation').value.trim(), lat: verifyCoords ? verifyCoords[0] : null, lng: verifyCoords ? verifyCoords[1] : null, captured_via: 'camera', checks: verifyChecks, ...up, submitted_at: new Date().toISOString(), terms_accepted: true };
    const { error } = await supabaseClient.rpc('submit_verification', { v: verification });
    if (error) throw error;
    current.verification = { ...verification, status: 'pending' };
    files = { selfie: null, validId: null };
    alert('Submitted! An admin will review your selfie and ID. You can file reports once you are approved.');
    openApp('verification');
  } catch (err) { alert(err.message || 'Verification failed.'); btn.disabled = false; btn.textContent = 'Submit Verification'; }
}

const LANDMARKS = ['Near the School', 'Near the Church', 'Near the Barangay Hall', 'Near the Market', 'Near the Plaza', 'Near the Hospital', 'Other (type below)'];
function landmarkChange(v) { $('reportLandmarkOther').classList.toggle('hidden', !v.startsWith('Other')); }
function filePage() {
  $('main').innerHTML = current.verified ? `<div class="card fr-card">
      <div class="fr-head"><div class="fr-icon">📄</div><div><h1>File a Report</h1><p class="muted small">Report a utility interruption in your area.</p></div></div>
      <div class="choice-row">${[['Water', '💧', 'Water Outage'], ['Electricity', '⚡', 'Electricity Outage'], ['Fire', '🔥', 'Fire']]
        .map(([c, ic, l]) => `<button type="button" class="choice ${selectedCategory === c ? 'selected' : ''}" onclick="selectedCategory='${c}';filePage()"><b>${ic}</b>${l}</button>`).join('')}</div>
      <div class="formrow">
        <div class="field"><label>📍 Location</label><select id="reportBarangay">${barangays.map(b => `<option>${e(b)}</option>`).join('')}</select></div>
        <div class="field"><label>🏢 Landmark</label><select id="reportLandmark" onchange="landmarkChange(this.value)">${LANDMARKS.map(l => `<option>${l}</option>`).join('')}</select>
          <input id="reportLandmarkOther" class="hidden" placeholder="Type the street, purok or landmark"></div></div>
      <button type="button" id="pinBtn" class="secondary" style="margin-bottom:14px" onclick="pinMyLocation()">📍 Pin my exact location (optional)</button>
      <div class="dur"><div class="clock">🕒</div><div><b>Current Outage Duration</b>
        <div class="formrow" style="margin:10px 0 6px"><input id="reportDuration" type="number" min="0" step="0.5" value="2"><select id="reportUnit"><option>Hours</option><option>Days</option></select></div>
        <small class="muted">(e.g. 2 Hours, 1 Day, 3 Days)</small></div></div>
      <div class="field" style="max-width:430px"><label>Details (optional)</label><textarea id="reportDetails" rows="2" placeholder="Describe the interruption"></textarea></div>
      <div class="mega">📢</div>
      <button class="pillbtn primary" onclick="submitReport()">✈ Submit Report</button></div>`
    : header('File a Report', 'Report a utility interruption in your area.') + `<div class="card"><h3>Verification required</h3><p class="muted small">Verify your account before filing a report.</p>
      <button class="primary" onclick="openApp('verification')">Verify my account</button></div>`;
}

function updateBell() {
  const n = isAdmin() ? reports.filter(r => r.status === 'Received').length : 0;
  $('bellDot').textContent = n; $('bellDot').classList.toggle('hidden', !n);
}
function showBell() {
  const list = isAdmin() ? reports.filter(r => r.status === 'Received').slice(0, 5) : mine().filter(r => r.status !== 'Received').slice(0, 5);
  $('modalContent').innerHTML = `<h3 style="margin-bottom:12px">🔔 ${isAdmin() ? 'New reports' : 'Status updates'}</h3>` +
    (list.length ? list.map(reportCard).join('') : '<div class="empty">Nothing new right now.</div>');
  $('modal').classList.remove('hidden');
}

async function submitReport(isSOS = false, loc = '') {
  if (!current) return;
  if (!isSOS && !current.verified) return alert('Please verify your account first.');
  const p = {
    report_code: `WCH-${Date.now().toString(36).toUpperCase()}`,
    user_id: current.id, user_name: current.full_name || current.email, user_email: current.email,
    category: isSOS ? 'Emergency SOS' : selectedCategory,
    barangay: isSOS ? (loc || 'Location not provided') : $('reportBarangay').value,
    landmark: isSOS ? (loc || 'Emergency SOS') : (($('reportLandmark').value.startsWith('Other') ? $('reportLandmarkOther').value : $('reportLandmark').value).trim()),
    duration_hours: isSOS ? 0 : Number($('reportDuration').value || 0) * ($('reportUnit').value === 'Days' ? 24 : 1),
    details: isSOS ? 'Emergency SOS submitted by user.' : $('reportDetails').value.trim(),
    status: 'Received', priority: 'Unassigned', eta_hours: null, sos: !!isSOS
  };
  if (!isSOS && !p.landmark) return alert('Please enter a landmark.');
  const pin = isSOS ? sosCoords : reportCoords;
  if (pin) { p.lat = pin[0]; p.lng = pin[1]; }
  try {
    const { data, error } = await supabaseClient.from('reports').insert(p).select().single();
    if (error) throw error;
    await loadReports();
    selectedReportId = data.id; reportCoords = null; sosCoords = null;
    alert(isSOS ? 'SOS sent.' : 'Your report has been submitted.');
    openApp('status');
  } catch (err) { alert(err.message || 'Could not submit report.'); }
}

function reportCard(r) {
  return `<div class="report-card"><div class="rc-head"><h4>${e(r.category)} · ${e(r.report_code)}</h4>
    <span class="pill ${r.status === 'Restored' ? 'green' : r.sos ? 'red' : 'amber'}">${e(stText(r))}</span></div>
    <p>${e(r.barangay)} · ${e(r.landmark)}</p><p>${new Date(r.created_at).toLocaleString()}</p>
    <p>${e(r.details || 'No additional details')}</p></div>`;
}

function statusPage() {
  const m = mine();
  const r = m.find(x => x.id === selectedReportId) || m[0];
  const head = header('Report Status', 'Track the current status of your reports.');
  if (!r) { $('main').innerHTML = head + `<div class="card empty">No reports yet.<br><br><button class="primary" onclick="openApp('report')">File a Report</button></div>`; return; }
  const fire = r.category === 'Fire', done = r.status === 'Restored';
  const idx = done ? 2 : r.status === 'In Progress' ? 1 : 0;
  const steps = [['Reported', ''], ['In Progress', r.eta_hours != null && !done ? `(Estimated: ${e(r.eta_hours)} hr)` : ''], [fire ? 'Resolved' : 'Restoration', done ? '(Done)' : '(Pending)']];
  const icon = { Water: '💧', Electricity: '⚡', Fire: '🔥' }[r.category] || '⚠';
  const label = ['Water', 'Electricity'].includes(r.category) ? r.category + ' Outage' : r.category;
  $('main').innerHTML = head + `<div class="card" style="max-width:800px">
      <div class="rs-head"><div><b style="font-size:15px">${icon} Report #${e(r.report_code)}</b><br><span class="cat ${catCls(r.category)}">${e(label)}</span></div>
        <span class="small muted">Submitted: ${new Date(r.created_at).toLocaleString()}</span></div>
      <div class="stepper">${steps.map(([s, sub], i) => { const dn = i < idx || (done && i === 2); return `<div class="step ${dn ? 'done' : i === idx ? 'now' : ''}"><i>${dn ? '✓' : ''}</i><b>${s}</b><br><small>${sub}</small></div>`; }).join('')}</div>
      <div class="notice info" style="margin-top:16px">ℹ ${done ? (fire ? 'The fire has been resolved.' : 'Service has been restored.') : `The ${fire ? 'response' : 'restoration'} is currently in progress. Please check again for updates.`}</div>
      <button class="secondary outline" onclick="openApp('dashboard')">← Back to Dashboard</button></div>`;
}

let manageFilter = 'All', selectedManage = null, manageView = 'list', manageSearch = '', manageDate = '', managePg = 1;
const PER_PAGE = 5;
const admSt = r => ({ Received: 'Pending', Queued: 'On Hold', 'In Progress': 'In Progress', Restored: doneWord(r) }[r.status] || r.status);
const stCls = r => r.status === 'Restored' ? 'green' : r.status === 'Received' ? 'amber' : r.status === 'Queued' ? '' : 'blue';
const prCls = p => ({ High: 'red', Medium: 'amber', Low: 'green' }[p] || '');

function activePage() {
  if (!isAdmin()) return openApp('dashboard');
  const act = reports.filter(r => r.status !== 'Restored');
  $('main').innerHTML = header('View Active Activity', 'All reports that are still waiting for restoration.') +
    card('Active reports', act.length ? act.map(reportCard).join('') : '<div class="empty">No active reports.</div>');
}
function setManageFilter(f) { manageFilter = f; managePg = 1; managePage(); }
function setManageSearch(v) { manageSearch = v; managePg = 1; managePage(); const i = $('mSearch'); i.focus(); i.setSelectionRange(v.length, v.length); }
function setManageDate(v) { manageDate = v; managePg = 1; managePage(); }
function gotoPg(n) { managePg = n; managePage(); }
function selectManage(id) { selectedManage = id; manageView = 'detail'; managePage(); }
function backToList() { manageView = 'list'; managePage(); }

function managePage() {
  if (!isAdmin()) return openApp('dashboard');
  if (manageView === 'detail') return manageDetail();
  const tabs = [['All', '🔷 All Reports'], ['High', '🔺 High Priority'], ['Medium', '🔶 Medium Priority'], ['Low', '🟢 Low Priority']];
  const q = manageSearch.toLowerCase();
  const list = reports.filter(r => (manageFilter === 'All' || r.priority === manageFilter)
    && (!manageDate || new Date(r.created_at).toLocaleDateString('en-CA') === manageDate)
    && (!q || [r.report_code, r.category, r.barangay, r.landmark, r.user_name].join(' ').toLowerCase().includes(q)));
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  managePg = Math.min(managePg, pages);
  const rows = list.slice((managePg - 1) * PER_PAGE, managePg * PER_PAGE);
  const from = list.length ? (managePg - 1) * PER_PAGE + 1 : 0;
  $('main').innerHTML = header('Manage Reports', 'Review and update utility reports from users.') +
    `<div class="mtools"><div class="vtabs" style="margin:0">${tabs.map(([k, l]) => `<button class="${manageFilter === k ? 'on' : ''}" onclick="setManageFilter('${k}')">${l}</button>`).join('')}</div>
      <input type="text" id="mSearch" placeholder="🔍 Search reports..." value="${e(manageSearch)}" oninput="setManageSearch(this.value)">
      <input type="date" value="${e(manageDate)}" onchange="setManageDate(this.value)" title="Filter by date"></div>` +
    (rows.length ? `<div class="card table-wrap"><table><thead><tr><th>Report ID</th><th>Category</th><th>Location</th><th>Barangay</th><th>Priority</th><th>Duration</th><th>Status</th><th>Actions</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>#${e(r.report_code)}</td><td>${catIcon(r.category)} ${e(r.category)}</td><td>${e(r.landmark)}</td><td>${e(r.barangay)}</td>
        <td><span class="pill ${prCls(r.priority)}">${e(r.priority)}</span></td><td>${e(r.duration_hours)} hrs</td>
        <td><span class="pill ${stCls(r)}">${e(admSt(r))}</span></td>
        <td><button class="secondary" onclick="selectManage('${r.id}')">View</button></td></tr>`).join('')}
      </tbody></table>
      <div class="pager"><span>Showing ${from}–${from + rows.length - 1} of ${list.length} reports</span>
        <div class="actions"><button class="secondary" ${managePg <= 1 ? 'disabled' : ''} onclick="gotoPg(${managePg - 1})">‹</button>
        <span class="pill">${managePg} / ${pages}</span>
        <button class="secondary" ${managePg >= pages ? 'disabled' : ''} onclick="gotoPg(${managePg + 1})">›</button></div></div></div>`
      : '<div class="card empty">No reports found.</div>');
}

const catIcon = c => ({ Water: '💧', Electricity: '⚡', Fire: '🔥' }[c] || '🚨');
let mapScale = 1;
function mapZoom(d) { mapScale = Math.min(2.2, Math.max(.6, mapScale + d)); $('mapInner').style.transform = `scale(${mapScale})`; }
function manageDetail() {
  const r = reports.find(x => x.id === selectedManage);
  if (!r) { manageView = 'list'; return managePage(); }
  mapScale = 1;
  const hist = [{ t: r.created_at, text: 'Report submitted by user' }, ...(Array.isArray(r.history) ? r.history : [])];
  const opt = (arr, val) => arr.map(([v, l]) => `<option value="${v}" ${val === v ? 'selected' : ''}>${l}</option>`).join('');
  const word = r.category === 'Fire' ? 'Resolution' : 'Restoration';
  const row = (ic, k, v) => `<span>${ic} ${k}</span><b>${v}</b>`;
  $('main').innerHTML = `<button class="secondary" onclick="backToList()">← Back to Reports</button>
    <div class="mdetail mt">
      ${card(`${catIcon(r.category)} Report Details`, `<div class="kv">
        ${row('🆔', 'Report ID', '#' + e(r.report_code))}${row('📂', 'Category', catIcon(r.category) + ' ' + e(r.category))}
        ${row('📍', 'Location', e(r.landmark) + ', ' + e(r.barangay))}${row('⚑', 'Priority', `<span class="pill ${prCls(r.priority)}">${e(r.priority)}</span>`)}
        ${row('⏱', 'Duration', e(r.duration_hours) + ' hrs')}${row('📅', 'Submitted At', new Date(r.created_at).toLocaleString())}
        ${row('◉', 'Status', `<span class="pill ${stCls(r)}">${e(admSt(r))}</span>`)}${row('📝', 'Description', e(r.details || 'No description'))}</div>`)}
      ${card('📍 Location Map', `<div id="detailMap" class="mapbox big"></div>`)}
      ${card('🕒 Update Report Status', `<div class="field"><label>Estimated ${word}</label><div class="formrow"><input id="dEta" type="number" min="0" step="0.5" value="${r.eta_hours ?? ''}"><select id="dUnit"><option>Hours</option><option>Days</option></select></div></div>
        <div class="field"><label>Priority</label><select id="dPri">${opt(['Unassigned', 'High', 'Medium', 'Low'].map(x => [x, x]), r.priority)}</select></div>
        <div class="field"><label>Current Status</label><select id="dStatus">${opt([['Received', 'Pending'], ['Queued', 'On Hold'], ['In Progress', 'In Progress'], ['Restored', doneWord(r)]], r.status)}</select></div>
        <div class="field"><label>Admin Notes</label><textarea id="dNotes" rows="3" placeholder="Notes for the team...">${e(r.admin_notes || '')}</textarea></div>
        <button class="primary" style="width:100%;padding:13px" onclick="saveDetail('${r.id}')">💾 Save Changes</button>
        <div class="note" style="margin-top:12px">ℹ This report will be updated automatically once the ${word.toLowerCase()} is completed.</div>`)}
    </div>
    <div class="mt">${card('🕘 Report History', hist.map(h => `<div class="hist">● ${new Date(h.t).toLocaleString()} — ${e(h.text)}</div>`).join(''))}</div>`;
  coordsFor(r).then(c => { const mp = mountMap('detailMap', c, 16); if (!mp) return; L.marker(c).addTo(mp).bindPopup(`<b>${e(r.report_code)}</b><br>${e(r.barangay)} · ${e(r.landmark)}`).openPopup(); });
}

async function saveDetail(id) {
  const r = reports.find(x => x.id === id), n = $('dEta').value, status = $('dStatus').value;
  const labels = { Received: 'Pending', Queued: 'On Hold', 'In Progress': 'In Progress', Restored: doneWord(r) };
  const entry = { t: new Date().toISOString(), text: status !== r.status ? `Status updated to ${labels[status]} by Admin` : 'Report details updated by Admin' };
  const { error } = await supabaseClient.from('reports').update({
    status, priority: $('dPri').value,
    eta_hours: n === '' ? null : Number(n) * ($('dUnit').value === 'Days' ? 24 : 1),
    admin_notes: $('dNotes').value.trim(),
    history: [...(Array.isArray(r.history) ? r.history : []), entry]
  }).eq('id', id);
  if (error) return alert(/admin_notes|history/.test(error.message) ? 'Please run the updated schema.sql in Supabase first (it adds the notes and history columns).' : error.message);
  await loadReports(); alert('Changes saved.'); managePage();
}

function viewReport(id) {
  const r = reports.find(x => x.id === id); if (!r) return;
  $('modalContent').innerHTML = `<h3 style="margin-bottom:12px">Report Details</h3>` + reportCard(r) +
    `<p class="small muted">Reporter: ${e(r.user_name)} (${e(r.user_email)})<br>Duration: ${e(r.duration_hours)} hr(s) · Priority: ${e(r.priority)}</p>`;
  $('modal').classList.remove('hidden');
}
function closeModal() { stopCam(); $('modal').classList.add('hidden'); }
async function saveReport(id) {
  const eta = $(`eta-${id}`).value;
  const { error } = await supabaseClient.from('reports')
    .update({ status: $(`st-${id}`).value, priority: $(`pr-${id}`).value, eta_hours: eta === '' ? null : Number(eta) }).eq('id', id);
  if (error) return alert(error.message);
  await loadReports(); render(); alert('Report updated.');
}

const TASKS = [['review','Review Report'],['check','Check Location'],['crew','Assign Crew'],['update','Update Status']];
const sim = { steps: 0, handovers: 0 };
const taskDone = {};
const doneWord = r => r.category === 'Fire' ? 'Resolved' : 'Restored';
const stText = r => r.status === 'Restored' ? doneWord(r) : r.status;
const hhmm = d => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const urg = p => ({ High: 1, Medium: 2, Low: 3 }[p] || 3);
const stLabel = s => ({ Received: 'In Queue', Queued: 'On Hold', 'In Progress': 'In Progress', Restored: 'Resolved' }[s] || s);
const catCls = c => c === 'Water' ? 'water' : c === 'Electricity' ? 'elec' : 'fire';
const catColor = c => c === 'Water' ? '#38d0f0' : c === 'Electricity' ? '#ffb43a' : '#ff5c6c';

function taskCard(r) {
  const d = taskDone[r.id] || {};
  return `<div class="task"><div class="task-top">
    <span class="cat ${catCls(r.category)}">${e(r.category.toUpperCase())}</span>
    <b>${e(r.report_code)} • ${e(r.barangay)}</b>
    <span class="muted">Reported by ${e(r.user_name)} • Urgency ${urg(r.priority)} • ${hhmm(r.created_at)}</span>
    <span class="pill ${r.status === 'Restored' ? 'green' : r.status === 'Queued' ? 'amber' : ''}" style="margin-left:auto">${stLabel(r.status)}</span></div>
    <div class="task-btns">
      ${TASKS.map(([k, l]) => `<button class="tpill ${d[k] ? 'done' : ''}" onclick="taskAct('${r.id}','${k}')">${d[k] ? '✓ ' : '· '}${l}</button>`).join('')}
      <button class="tpill" onclick="setStatus('${r.id}','Queued')">Put On Hold</button>
      <button class="tpill" onclick="setStatus('${r.id}','Restored')">Mark Resolved</button>
    </div></div>`;
}

function realtimePage() {
  if (!isAdmin()) return openApp('dashboard');
  const waiting = reports.filter(r => r.status === 'Received' || r.status === 'Queued');
  const run = reports.filter(r => r.status === 'In Progress');
  const done = reports.filter(r => r.status === 'Restored');
  const today = new Date().toDateString();
  const doneToday = done.filter(r => new Date(r.created_at).toDateString() === today).length;
  const act = reports.filter(r => r.status !== 'Restored');

  const tabs = `<div class="vtabs wide"><button class="${!storyView ? 'on' : ''}" onclick="setView(false)">🖥 OS View</button>
    <button class="${storyView ? 'on' : ''}" onclick="setView(true)">📖 Story View</button></div>`;

  let body;
  if (!storyView) {
    const log = [`<span class="green">WATT-CH OS :: UTILITY RESPONSE KERNEL — ONLINE</span>`,
      `[PROCESS] ${reports.length} report process(es) loaded`, `[READY] ${waiting.length} report(s) queued`,
      `[RUNNING] ${run.length} report(s) in progress`, `[TERMINATED] ${done.length} report(s) restored`,
      ...act.slice(0, 8).map(r => `[${e(stText(r).toUpperCase())}] ${e(r.report_code)} · ${e(r.category)} · ${e(r.barangay)} · ${e(r.priority)}`)];
    body = `<div class="grid three">${metric('Ready queue', waiting.length, 'Waiting')}${metric('Running', run.length, 'Being handled')}${metric('Terminated', done.length, 'Restored')}</div>
      <div class="mt">${card('System log', `<div class="terminal">${log.join('\n')}</div>`)}</div>`;
  } else {
    body = `<div class="grid four">
      ${metric('Elapsed Shift Steps', sim.steps, '')}${metric('Waiting in Repair Queue', waiting.length, '')}
      ${metric('Resolved Today', doneToday, '')}${metric('Crew Handovers', sim.handovers, '')}</div>
    <div class="story-grid mt">
      ${card('File a Utility Complaint', `<p class="muted small" style="margin:-8px 0 12px">Log a Water, Electricity, or Fire issue for barangay handling</p>
        <div class="formrow">
          <div class="field"><label>Utility Category</label><select id="cCat"><option value="Water">💧 Water Interruption</option><option value="Electricity">⚡ Electricity Interruption</option><option value="Fire">🔥 Fire</option></select></div>
          <div class="field"><label>Urgency (1 = Highest)</label><input id="cUrg" type="number" min="1" max="3" value="2"></div>
          <div class="field"><label>Estimated Work (Steps)</label><input id="cSteps" type="number" min="1" value="3"></div>
          <div class="field"><label>Area / Purok</label><input id="cArea" list="brgyList" placeholder="e.g., Salawag Purok 3"><datalist id="brgyList">${barangays.map(b => `<option value="${e(b)}">`).join('')}</datalist></div>
        </div>
        <div class="formrow"><div class="field"><label>Resident / Caller Name</label><input id="cName" placeholder="e.g., Elena Ramos"></div>
          <div class="field"><label>Time of Complaint</label><input id="cTime" type="time" value="${new Date().toTimeString().slice(0, 5)}"></div></div>
        <button class="primary" style="width:100%" onclick="addComplaint()">+ Submit Complaint</button>
        <h3 style="margin:16px 0 8px">Dispatch Note</h3>
        <div class="note">Complaints are queued. Use the task buttons to review, assign a crew, update, hold or resolve each case.</div>`)}
      ${card('Submitted Complaints &amp; Field Tasks', `<p class="muted small" style="margin:-8px 0 10px">Click a task pill to mark it complete, or put a case on hold while waiting for parts or site checks</p>
        <div class="tasks">${act.length ? act.map(taskCard).join('') : '<div class="empty">No active complaints.</div>'}</div>`)}
    </div>
    <div class="grid two mt">
      ${card('Recent Events', `<div class="table-wrap"><table style="min-width:0"><thead><tr><th>Time</th><th>Event</th><th>Details</th></tr></thead><tbody>
        ${reports.slice(0, 4).map(r => `<tr><td><span class="dot" style="background:${catColor(r.category)}"></span> ${new Date(r.created_at).toLocaleString()}</td>
        <td>${e(r.category)} ${r.status === 'Restored' ? doneWord(r).toLowerCase() : 'reported'}</td><td>${e(r.barangay)}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">No events yet.</td></tr>'}
        </tbody></table></div>`)}
      ${card('Barangay Activity Log', `<p class="muted small" style="margin:-8px 0 10px">Recent submissions, holds, handovers, and completions</p>
        ${reports.slice(0, 4).map(r => `<div class="logrow"><span>New ${e(r.category.toLowerCase())} complaint (${e(r.report_code)}) logged in ${e(r.barangay)}.</span>
        <small>Step ${Object.values(taskDone[r.id] || {}).filter(Boolean).length}</small></div>`).join('') || '<div class="empty">No activity yet.</div>'}`)}
    </div>`;
  }
  $('main').innerHTML = header('View Realtime Utility Status', 'Monitor the current status of water and electricity in all barangays.',
    `<button class="secondary" onclick="refreshNow()">⟳ Refresh</button>`) + tabs + body;
}
function setView(v) { storyView = v; realtimePage(); }
async function refreshNow() { await loadReports(); realtimePage(); }

async function taskAct(id, key) {
  (taskDone[id] ||= {})[key] = true;
  sim.steps++;
  if (key === 'crew') sim.handovers++;
  if (key === 'update') return setStatus(id, 'In Progress', true);
  realtimePage();
}
async function setStatus(id, status, counted) {
  if (!counted) sim.steps++;
  const { error } = await supabaseClient.from('reports').update({ status }).eq('id', id);
  if (error) return alert(error.message);
  await loadReports(); realtimePage();
}
async function addComplaint() {
  const area = $('cArea').value.trim();
  if (!area) return alert('Please enter the area / purok.');
  const [hh, mm] = ($('cTime').value || '00:00').split(':').map(Number);
  const when = new Date(); when.setHours(hh, mm, 0, 0);
  if (when > new Date()) when.setDate(when.getDate() - 1);
  const u = Math.min(3, Math.max(1, Number($('cUrg').value) || 2));
  const p = {
    report_code: `WR-${Date.now().toString(36).toUpperCase()}`, user_id: current.id,
    user_name: $('cName').value.trim() || 'Walk-in caller', user_email: current.email,
    category: $('cCat').value, barangay: area, landmark: area, duration_hours: 0,
    created_at: when.toISOString(),
    details: `Logged by admin at ${hhmm(when)}. Estimated work: ${Number($('cSteps').value) || 1} step(s).`,
    status: 'Received', priority: 'Unassigned', eta_hours: null, sos: false
  };
  const { data, error } = await supabaseClient.from('reports').insert(p).select().single();
  if (error) return alert(error.message);
  await supabaseClient.from('reports').update({ priority: ['High', 'Medium', 'Low'][u - 1] }).eq('id', data.id);
  sim.steps++;
  await loadReports(); realtimePage();
}

function analysisPage() {
  if (!isAdmin()) return openApp('dashboard');
  const now = new Date(), months = [];
  for (let i = 5; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({ l: d.toLocaleString('en', { month: 'short' }), n: reports.filter(r => { const c = new Date(r.created_at); return c.getMonth() === d.getMonth() && c.getFullYear() === d.getFullYear(); }).length }); }
  const max = Math.max(1, ...months.map(m => m.n)), W = 380, H = 170;
  const pts = months.map((m, i) => [24 + i * (W - 48) / 5, H - 30 - (m.n / max) * (H - 60)]);
  const line = `<svg viewBox="0 0 ${W} ${H}" style="width:100%"><polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="#38d0f0" stroke-width="3"/>
    ${pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="#5b7bff"/><text x="${p[0]}" y="${H - 8}" fill="#9aa9d6" font-size="10" text-anchor="middle">${months[i].l}</text><text x="${p[0]}" y="${p[1] - 9}" fill="#e8eeff" font-size="10" text-anchor="middle">${months[i].n}</text>`).join('')}</svg>`;
  const byB = barangays.map(b => [b, reports.filter(r => r.barangay === b).length]).sort((a, b) => b[1] - a[1]);
  const total = reports.length, top = byB[0];
  const cats = ['Water', 'Electricity', 'Fire', 'Emergency SOS'].map(c => [c, reports.filter(r => r.category === c).length]).sort((a, b) => b[1] - a[1]);
  const open = reports.filter(r => r.status !== 'Restored').length;
  $('main').innerHTML = header('View Analysis', 'Analyze data and get insights.') +
    `<div class="grid two">
      ${card('Report Frequency (Last 6 Months)', line)}
      ${card('Barangays by Frequent Outages', byB.slice(0, 5).map(([b, n]) => `<div class="statusline"><b style="width:120px">${e(b)}</b><div class="bar" style="flex:1"><i style="width:${total ? Math.round(n / total * 100) : 0}%"></i></div><span>${n}</span></div>`).join('') || '<div class="empty">No data yet.</div>')}
    </div>
    <div class="grid two mt">
      ${card('Priority Recommendation', top && top[1] ? `<p class="small"><b>${e(top[0])}</b> has the most reports (${top[1]} of ${total}). Prioritize inspection and restoration here.</p>` : '<div class="empty">Not enough data yet.</div>')}
      ${card('Report Insights', total ? `<ul class="small" style="padding-left:18px;line-height:1.9"><li>${e(cats[0][0])} is the most reported category (${cats[0][1]}).</li><li>${open} report(s) are still open; ${total - open} restored.</li><li>${total} report(s) in total.</li></ul>` : '<div class="empty">No reports yet.</div>')}
    </div>`;
}
async function sendSOS() {
  if (!current) return alert('Please sign in first.');
  if (!confirm('Send an Emergency SOS now? Use only for urgent emergencies.')) return;
  let loc = '';
  try {
    const p = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { timeout: 8000 }));
    loc = `${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)}`; sosCoords = [p.coords.latitude, p.coords.longitude];
  } catch (_) { loc = 'Location permission not granted'; }
  await submitReport(true, loc);
}

/* ===== REAL MAPS (Leaflet + OpenStreetMap) ===== */
const TERNATE = [14.2861, 120.7186];
let activeMap = null, verifyMarker = null, verifyCoords = null, reportCoords = null, sosCoords = null, camStream = null;
let geoCache = {};
try { geoCache = JSON.parse(localStorage.getItem('wattch_geo') || '{}'); } catch (_) {}

function killMap() { if (activeMap) { try { activeMap.remove(); } catch (_) {} activeMap = null; } verifyMarker = null; }
function mountMap(id, center = TERNATE, zoom = 14) {
  killMap();
  if (!window.L || !$(id)) return null;
  const m = L.map(id, { attributionControl: false }).setView(center, zoom);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(m);
  L.control.attribution({ prefix: false, position: 'bottomright' }).addTo(m);
  activeMap = m;
  setTimeout(() => m.invalidateSize(), 200);
  return m;
}
async function geoBarangay(b) {
  if (geoCache[b]) return geoCache[b];
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=ph&q=${encodeURIComponent(b + ', Ternate, Cavite')}`);
    const j = await res.json();
    if (j[0]) {
      const c = [Number(j[0].lat), Number(j[0].lon)];
      if (c[0] > 14.2 && c[0] < 14.37 && c[1] > 120.62 && c[1] < 120.8) {   // must be inside Ternate
        geoCache[b] = c; localStorage.setItem('wattch_geo', JSON.stringify(geoCache)); return c;
      }
    }
  } catch (_) {}
  return TERNATE;
}
async function coordsFor(r) { return (r.lat != null && r.lng != null) ? [Number(r.lat), Number(r.lng)] : geoBarangay(r.barangay); }

async function drawLiveMap() {
  const m = mountMap('liveMap', TERNATE, 13); if (!m) return;
  const pts = [];
  for (const r of reports.filter(x => x.status !== 'Restored')) {
    let c = await coordsFor(r); if (activeMap !== m) return;
    if (r.lat == null) c = [c[0] + ((r.id.charCodeAt(0) % 7) - 3) * 0.0004, c[1] + ((r.id.charCodeAt(1) % 7) - 3) * 0.0004];
    L.circleMarker(c, { radius: 10, color: catColor(r.category), fillColor: catColor(r.category), fillOpacity: .7 }).addTo(m)
      .bindPopup(`<b>${e(r.category)}</b><br>${e(r.report_code)}<br>${e(r.barangay)} · ${e(r.landmark)}`);
    pts.push(c);
  }
  if (pts.length > 1) m.fitBounds(pts, { padding: [30, 30], maxZoom: 16 }); else if (pts.length === 1) m.setView(pts[0], 15);
}

function pinMyLocation() {
  if (!navigator.geolocation) return alert('Location is not supported on this device.');
  navigator.geolocation.getCurrentPosition(p => {
    reportCoords = [p.coords.latitude, p.coords.longitude];
    $('pinBtn').textContent = '✓ Location pinned';
  }, () => alert('Could not get your location. Allow location access and try again.'), { timeout: 10000 });
}

/* ===== VERIFICATION: real map + camera only ===== */
function verificationPage() {
  const v = current.verification || {};
  if (!current.verified && v.status === 'pending') {
    $('main').innerHTML = `<div class="verify-head"><div class="shield">⏳</div><h1>Verification under review</h1>
      <p>An admin is checking your selfie and ID. You can file reports once you are approved.</p></div>
      <div style="text-align:center"><button class="primary" onclick="checkStatus()">Check status</button></div>`;
    killMap(); return;
  }
  files = { selfie: null, validId: null }; selfieDesc = null; verifyChecks = {};
  verifyCoords = (v.lat != null && v.lng != null) ? [v.lat, v.lng] : null;
  $('main').innerHTML = `<div class="verify-head"><div class="shield">🛡</div><h1>Account Verification</h1>
    <p>To fully access the system, please complete your verification.</p></div>
    ${v.status === 'rejected' ? `<div class="notice error" style="text-align:center">Your last verification was rejected: ${e(v.review_note || 'please try again')}</div>` : ''}
    ${current.verified ? '<div class="notice ok" style="text-align:center">Your account is verified. You can submit reports.</div>' : ''}
    <div class="grid four verify-grid">
      <div class="card vcard"><h3>Location</h3><div id="verifyMap" class="mapbox big" style="height:150px"></div>
        <input id="verifyLocation" value="${e(v.location || '')}" placeholder="Detect, or tap the map">
        <button type="button" class="secondary" onclick="detectLocation()">📍 Detect Location</button></div>
      <div class="card vcard"><h3>Selfie (live check)</h3><div class="photo"><img id="selfiePrev" alt=""><span>🙂</span></div>
        <p id="selfieResult" class="small muted">You will be asked to blink and turn your head.</p>
        <button type="button" id="selfieBtn" class="secondary" onclick="openCamera('selfie')">📷 Start Face Check</button></div>
      <div class="card vcard"><h3>Valid ID</h3><div class="photo"><img id="idPrev" alt=""><span>🪪</span></div>
        <p id="idResult" class="small muted">Do the selfie first. Your ID photo must match your face.</p>
        <button type="button" id="idBtn" class="secondary" onclick="openCamera('id')">📷 Scan ID</button></div>
      <div class="card vcard"><h3>Terms &amp; Conditions</h3><p class="muted small">Please read and accept before submitting.</p>
        <label class="checkline"><input type="checkbox" id="termsCheck"> I agree to the Terms and Conditions</label>
        <button type="button" class="text-button" onclick="viewTerms()">View Terms</button></div>
    </div>
    <div style="text-align:center;margin-top:20px"><button id="verifyBtn" class="primary" style="padding:14px 60px" onclick="submitVerification()">Submit for Review</button></div>`;
  const m = mountMap('verifyMap', verifyCoords || TERNATE, verifyCoords ? 16 : 13);
  if (m) { if (verifyCoords) setVerifyPoint(verifyCoords); m.on('click', ev => setVerifyPoint([ev.latlng.lat, ev.latlng.lng])); }
}
async function checkStatus() {
  const { data } = await supabaseClient.from('profiles').select('*').eq('id', current.id).single();
  if (data) current = { ...current, ...data };
  current.verified ? (alert('You are verified!'), openApp('dashboard')) : (alert(current.verification?.status === 'rejected' ? 'Your verification was rejected.' : 'Still under review.'), openApp('verification'));
}
function setVerifyPoint(c) {
  verifyCoords = c;
  if (!activeMap) return;
  if (verifyMarker) verifyMarker.setLatLng(c);
  else {
    verifyMarker = L.marker(c, { draggable: true }).addTo(activeMap);
    verifyMarker.on('dragend', () => setVerifyPoint([verifyMarker.getLatLng().lat, verifyMarker.getLatLng().lng]));
  }
  $('verifyLocation').value = `${c[0].toFixed(5)}, ${c[1].toFixed(5)}`;
}
function detectLocation() {
  if (!navigator.geolocation) return alert('Location is not supported on this device.');
  navigator.geolocation.getCurrentPosition(p => {
    const c = [p.coords.latitude, p.coords.longitude];
    setVerifyPoint(c); if (activeMap) activeMap.setView(c, 17);
  }, () => alert('Could not detect location. Tap the map to place the pin instead.'), { timeout: 10000 });
}

/* ===== STRICT FACE + ID CHECKS (face-api.js, runs in the browser) ===== */
const FACE_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.12/model/';
const MATCH_MAX = 0.55;
let faceReady = null, selfieDesc = null, verifyChecks = {};
function loadFace() {
  if (!window.faceapi) return Promise.reject(new Error('The face-check library could not load. Check your internet connection and refresh.'));
  if (!faceReady) {
    faceReady = Promise.all([faceapi.nets.tinyFaceDetector.loadFromUri(FACE_URL), faceapi.nets.faceLandmark68Net.loadFromUri(FACE_URL), faceapi.nets.faceRecognitionNet.loadFromUri(FACE_URL)]);
    faceReady.catch(() => { faceReady = null; });
  }
  return faceReady;
}
function sharpness(src) {
  const w = 320, h = Math.round(src.height * w / src.width), c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.drawImage(src, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2];
  let s = 0, s2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let k = 1; k < w - 1; k++) { const i = y * w + k, l = g[i - 1] + g[i + 1] + g[i - w] + g[i + w] - 4 * g[i]; s += l; s2 += l * l; n++; }
  const m = s / n; return s2 / n - m * m;
}
const msgCam = t => { const el = $('camMsg'); if (el) el.textContent = t; };
const shot = v => { const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0); return c; };
const blobOf = c => new Promise(r => c.toBlob(r, 'image/jpeg', .92));

function stopCam() { if (camStream) { camStream.getTracks().forEach(t => t.stop()); camStream = null; } }
async function openCamera(kind) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return alert('Camera is not available. Open the site over HTTPS in a browser that supports the camera.');
  if (kind === 'id' && !selfieDesc) return alert('Please complete the selfie face check first, so your ID can be matched to your face.');
  $('modalContent').innerHTML = '<div class="empty">Loading face check…</div>';
  $('modal').classList.remove('hidden');
  try { await loadFace(); } catch (err) { closeModal(); return alert(err.message); }
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: kind === 'selfie' ? 'user' : 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  } catch (_) { closeModal(); return alert('Camera access was blocked. Allow the camera in your browser settings, then try again.'); }
  const selfie = kind === 'selfie';
  $('modalContent').innerHTML = `<h3 style="margin-bottom:6px">${selfie ? '🙂 Live face check' : '🪪 Scan your valid ID'}</h3>
    <p id="camMsg" class="small" style="margin-bottom:10px;font-weight:700">${selfie ? 'Center your face in the oval…' : 'Hold your real, physical ID flat inside the frame. Uploaded photos or screenshots are not accepted.'}</p>
    <div class="cam"><video id="camVideo" autoplay playsinline muted class="${selfie ? 'mirror' : ''}"></video><div class="cam-guide ${selfie ? 'oval' : 'card-frame'}"></div></div>
    <div class="actions" style="margin-top:12px;justify-content:center">${selfie ? '' : `<button id="snapBtn" class="primary" onclick="snapId()">📷 Capture ID</button>`}<button class="secondary" onclick="closeModal()">Cancel</button></div>`;
  const v = $('camVideo'); v.srcObject = camStream;
  if (selfie) { await v.play().catch(() => {}); runLiveness(v); }
}

async function runLiveness(v) {
  const opts = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: .5 });
  const turn = Math.random() < .5 ? 'left' : 'right';
  const steps = [['blink', '👁 Blink your eyes'], ['turn', `↩ Slowly turn your head to your ${turn.toUpperCase()}`], ['center', '🙂 Now look straight at the camera']];
  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  let i = 0, closed = false, t0 = Date.now();
  msgCam(steps[0][1]);
  while (camStream && $('camVideo') === v) {
    await new Promise(r => setTimeout(r, 140));
    let det = null;
    try { det = await faceapi.detectSingleFace(v, opts).withFaceLandmarks(); } catch (_) {}
    if (!camStream || $('camVideo') !== v) return;
    if (Date.now() - t0 > 30000) { closeModal(); return alert('The face check timed out. Please try again in good light.'); }
    if (!det) { msgCam('No face found. Center your face in the oval.'); continue; }
    const p = det.landmarks.positions;
    const ear = ((d(p[37], p[41]) + d(p[38], p[40])) / (2 * d(p[36], p[39])) + (d(p[43], p[47]) + d(p[44], p[46])) / (2 * d(p[42], p[45]))) / 2;
    const yaw = (p[30].x - p[0].x) / (p[16].x - p[0].x);
    const k = steps[i][0];
    let ok = false;
    if (k === 'blink') { if (ear < .21) closed = true; else if (closed && ear > .25) ok = true; }
    else if (k === 'turn') ok = turn === 'left' ? yaw > .64 : yaw < .36;
    else ok = yaw > .45 && yaw < .55 && ear > .25;
    if (!ok) { msgCam(steps[i][1]); continue; }
    i++; t0 = Date.now();
    if (i < steps.length) { msgCam('✓ Good. ' + steps[i][1]); continue; }
    const c = shot(v);
    let full = null;
    try { full = await faceapi.detectSingleFace(c, new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: .5 })).withFaceLandmarks().withFaceDescriptor(); } catch (_) {}
    if (!full) { i = steps.length - 1; msgCam('Hold still and look straight at the camera.'); continue; }
    selfieDesc = full.descriptor;
    files.selfie = new File([await blobOf(c)], 'selfie.jpg', { type: 'image/jpeg' });
    verifyChecks.liveness = { passed: true, challenges: ['blink', 'turn_' + turn], at: new Date().toISOString() };
    files.validId = null; delete verifyChecks.face_match;
    $('selfiePrev').src = URL.createObjectURL(files.selfie);
    $('selfieResult').textContent = '✓ Live person check passed.';
    $('selfieBtn').textContent = '📷 Retake';
    $('idPrev').removeAttribute('src'); $('idResult').textContent = 'Now scan your ID. Your face must match.';
    closeModal(); return;
  }
}

async function snapId() {
  const v = $('camVideo');
  if (!v || !v.videoWidth) return alert('The camera is still starting. Try again in a second.');
  const btn = $('snapBtn'); btn.disabled = true; btn.textContent = 'Checking…';
  const c = shot(v);
  const fail = t => { btn.disabled = false; btn.textContent = '📷 Capture ID'; msgCam('❌ ' + t); };
  if (sharpness(c) < 20) return fail('The image is too blurry or dark. Hold the ID steady in good light.');
  let det = null;
  try { det = await faceapi.detectSingleFace(c, new faceapi.TinyFaceDetectorOptions({ inputSize: 608, scoreThreshold: .3 })).withFaceLandmarks().withFaceDescriptor(); } catch (_) {}
  if (!det) return fail('No face photo was found on the ID. Hold it flat, closer, with no glare.');
  const dist = faceapi.euclideanDistance(selfieDesc, det.descriptor);
  if (dist > MATCH_MAX) return fail(`The face on the ID does not match your selfie (score ${dist.toFixed(2)}). Use your own ID.`);
  files.validId = new File([await blobOf(c)], 'id.jpg', { type: 'image/jpeg' });
  verifyChecks.face_match = { passed: true, distance: Number(dist.toFixed(3)), at: new Date().toISOString() };
  $('idPrev').src = URL.createObjectURL(files.validId);
  $('idResult').textContent = `✓ Face on the ID matches your selfie (score ${dist.toFixed(2)}).`;
  $('idBtn').textContent = '📷 Retake';
  closeModal();
}

/* ===== ADMIN: review verifications ===== */
async function verifyAdminPage() {
  if (!isAdmin()) return openApp('dashboard');
  $('main').innerHTML = header('Verifications', 'Review selfies and IDs submitted by users.') + '<div class="card empty">Loading…</div>';
  const { data, error } = await supabaseClient.from('profiles').select('id,full_name,verification').eq('verification->>status', 'pending');
  if (error) { $('main').innerHTML = header('Verifications', 'Review selfies and IDs submitted by users.') + card('Could not load', e(error.message)); return; }
  const url = async p => p ? ((await supabaseClient.storage.from('verification-files').createSignedUrl(p, 900)).data || {}).signedUrl || '' : '';
  const cards = [];
  for (const u of data) {
    const v = u.verification || {};
    const [a, b] = await Promise.all([url(v.selfie), url(v.validId)]);
    const ch = v.checks || {};
    cards.push(card(`${e(u.full_name || 'User')} <span class="pill amber">Pending</span>`, `
      <div class="grid two"><a href="${e(a)}" target="_blank"><img class="vimg" src="${e(a)}" alt="Selfie"></a><a href="${e(b)}" target="_blank"><img class="vimg" src="${e(b)}" alt="ID"></a></div>
      <p class="small muted" style="margin-top:10px">📍 ${e(v.location || 'No location')}<br>Live check: ${ch.liveness && ch.liveness.passed ? '✓ passed' : '✗ none'} · Face match score: ${ch.face_match ? e(ch.face_match.distance) + ' (lower is closer)' : 'n/a'}<br>Submitted: ${v.submitted_at ? new Date(v.submitted_at).toLocaleString() : '—'}</p>
      <div class="actions" style="margin-top:12px"><button class="primary" onclick="reviewVerification('${u.id}',true)">✓ Approve</button><button class="secondary" onclick="reviewVerification('${u.id}',false)">✗ Reject</button></div>`));
  }
  $('main').innerHTML = header('Verifications', 'Review selfies and IDs submitted by users.') + (cards.length ? `<div class="grid two">${cards.join('')}</div>` : '<div class="card empty">No pending verifications.</div>');
}
async function reviewVerification(id, ok) {
  let note = '';
  if (!ok) { note = prompt('Reason for rejection (shown to the user):', 'Photo unclear or the face does not match.'); if (note === null) return; }
  const { error } = await supabaseClient.rpc('review_verification', { target: id, approve: ok, note });
  if (error) return alert(error.message);
  verifyAdminPage();
}

function bootSupabase() {
  if (!window.WATTCH_SUPABASE_URL || !window.WATTCH_SUPABASE_ANON_KEY) { msg('Supabase configuration is missing. Check config.js.'); return; }
  $('createForm').addEventListener('submit', createAccount);
  $('loginForm').addEventListener('submit', login);
  supabaseClient.auth.getSession().then(async ({ data }) => {
    const user = data?.session?.user;
    if (user && localStorage.getItem('wattch_remember') === '0' && !sessionStorage.getItem('wattch_active')) {
      await supabaseClient.auth.signOut(); return showAuth('login');
    }
    if (user) loadUserAndOpen(user).catch(err => { console.error(err); showAuth('login'); msg(err.message); });
    else showAuth('create');
  });
  supabaseClient.auth.onAuthStateChange(ev => {
    if (ev === 'SIGNED_OUT') { current = null; reports = []; showAuth('login'); }
  });
}
document.addEventListener('DOMContentLoaded', bootSupabase);
