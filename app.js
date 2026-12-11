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
  $('authSub').textContent = which === 'create' ? 'Create an account to access WATT-CH.' : 'Sign in to your WATT-CH account';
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

async function googleSignIn() {
  // Turn on after enabling Google in Supabase: Authentication > Providers > Google,
  // then add  window.WATTCH_GOOGLE_ENABLED = true;  to config.js
  if (!window.WATTCH_GOOGLE_ENABLED) return msg('Google sign-in is not set up yet. Use your email and password for now.', 'info');
  const { error } = await supabaseClient.auth.signInWithOAuth({
    provider: 'google', options: { redirectTo: location.href.split('#')[0] }
  });
  if (error) msg(error.message);
}

async function logout() {
  await supabaseClient.auth.signOut();
  clearInterval(refreshTimer);
  stopNotifs();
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
    $('app').classList.toggle('admin', current.role === 'admin');
    const name = current.full_name || user.email;
    $('who').textContent = isAdmin() ? 'Admin' : `Hello, ${name.split(' ')[0]}`;
    $('avatar').textContent = name[0].toUpperCase();
    $('app').classList.remove('collapsed');
    $('userChip').classList.toggle('hidden', isAdmin());   // no name chip on the admin page
    startNotifs();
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
  if (next === 'realtime') statIntro = true;
  clearInterval(refreshTimer);
  if (isAdmin() && next === 'realtime') refreshTimer = setInterval(() => refreshNow().catch(console.error), 20000);
  render();
}

function render() {
  if (!current) return;
  updateBell();
  killMap();
  $('app').dataset.page = page;
  const ico = n => `<img class="navico" src="${n}.png" alt="">`;
  const shield = '<svg class="navico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.500-7-10V6z"/><path d="m9 12 2 2 4-4"/></svg>';
  const logoutIco = '<svg class="navico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="M10 12h10M16 8l4 4-4 4"/></svg>';
  const nav = isAdmin()
    ? [...ADMIN_NAV]
    : [['dashboard',ico('home'),'Dashboard'],['report',ico('file'),'File a Report'],['status',ico('status'),'Report Status']];
  if (!isAdmin() && !current.verified) nav.splice(1, 0, ['verification', shield, 'Verification']);

  const brand = isAdmin()
    ? `<div class="brand brand-admin"><div class="drop"><img src="logo.png" alt="WATT-CH logo"></div><b>WATT-CH</b><small>Admin Panel</small></div>`
    : `<div class="brand brand-user"><div class="drop"><img src="logo.png" alt="WATT-CH logo"></div><b>WATT-CH</b><small>Utility Interruption<br>and Restoration System</small></div>`;
  const logoutBtn = isAdmin()
    ? `<hr class="side-rule"><button class="navbtn out" onclick="logout()"><span>${AI.logout}</span>Logout</button>`
    : `<hr class="side-rule"><button class="navbtn out" onclick="logout()"><span>${logoutIco}</span>Logout</button>`;
  $('sidebar').innerHTML = brand +
    nav.map(([id, ic, label]) => `<button class="navbtn ${page === id ? 'active' : ''}" onclick="openApp('${id}')"><span>${ic}</span>${label}</button>`).join('') +
    logoutBtn;

  const views = { dashboard: isAdmin() ? adminDashboard : userDashboard, verification: verificationPage, report: filePage,
    status: statusPage, active: activePage, verify: verifyAdminPage, manage: managePage, realtime: realtimePage, analysis: analysisPage };
  (views[page] || (isAdmin() ? adminDashboard : userDashboard))();
}

const header = (t, s, a = '') => `<div class="pagehead"><div><h1>${t}</h1><p>${s}</p></div>${a}</div>`;
const card = (t, b) => `<section class="card"><h3>${t}</h3>${b}</section>`;
const metric = (l, v, n, cls = '') => `<div class="card"><div class="metric-label">${l}</div><div class="metric ${cls}">${e(v)}</div><div class="kpi-note">${n}</div></div>`;
const mine = () => reports.filter(r => r.user_id === current.id);

const VI = {
  shield: '<svg viewBox="0 0 64 72" aria-hidden="true"><defs><linearGradient id="sg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7fc6d2"/><stop offset="1" stop-color="#3d93a8"/></linearGradient></defs><path d="M32 3 8 12v22c0 17 10 29 24 35 14-6 24-18 24-35V12z" fill="url(#sg)"/><path d="m21 36 8 8 15-17" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7z" fill="#3a4fd6"/><circle cx="12" cy="9" r="2.7" fill="#fff"/></svg>',
  cam: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6.5 9.4 4h5.2L16 6.5h3.5A2.5 2.5 0 0 1 22 9v9a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 2 18V9a2.5 2.5 0 0 1 2.5-2.5z" fill="#3a4fd6"/><circle cx="12" cy="13.2" r="4" fill="#fff"/><circle cx="12" cy="13.2" r="2" fill="#3a4fd6"/></svg>',
  id: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4.5" width="20" height="15" rx="3" fill="#3a4fd6"/><circle cx="8.5" cy="10.5" r="2.2" fill="#fff"/><path d="M4.8 16.6c.4-2 1.9-3 3.7-3s3.300 1 3.700 3z" fill="#fff"/><path d="M14 9.500h5M14 12.500h5M14 15.500h3" stroke="#fff" stroke-width="1.500" stroke-linecap="round"/></svg>',
  doc: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 2.500h8.500L19 7.500v13a1.500 1.500 0 0 1-1.500 1.500h-12A1.500 1.500 0 0 1 4 20.500v-16A1.500 1.500 0 0 1 5.500 2.500z" fill="#3a4fd6"/><path d="M14 2.500v5h5" fill="#8a9cf5"/><path d="M7.500 12h9M7.500 15h9M7.500 18h6" stroke="#fff" stroke-width="1.500" stroke-linecap="round"/></svg>',
  person: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4.500" fill="#b7c3f3"/><path d="M3.500 22v-1.500a7 7 0 0 1 7-7h3a7 7 0 0 1 7 7V22z" fill="#b7c3f3"/></svg>',
  card: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="3" fill="#b7c3f3"/><circle cx="8.500" cy="11" r="2.200" fill="#fff"/><path d="M14 10h5M14 13h5" stroke="#fff" stroke-width="1.500" stroke-linecap="round"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.500 2 4.500 13.500h6.500L10 22l9.500-12H13z" fill="#3a4fd6"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#3a4fd6"/><path d="m7.500 12.500 3 3 6-7" fill="none" stroke="#fff" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  shieldSm: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.500 4.500 5.500v6c0 5 3.200 8.500 7.500 10 4.300-1.500 7.500-5 7.500-10v-6z" fill="#3a4fd6"/><path d="m8.500 12 2.500 2.500 4.500-5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};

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
        <p class="footer-note">For immediate danger, call your local emergency hotline.</p>`)}
      ${card('Recent activity', m.length ? m.slice(0, 4).map(reportCard).join('') : '<div class="empty">You have not submitted a report yet.</div>')}
    </div>`;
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
const FI = {
  doc: VI.doc,
  water: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.500c3.500 4.200 6 7.300 6 10.700a6 6 0 0 1-12 0c0-3.400 2.500-6.500 6-10.700z" fill="currentColor"/></svg>',
  elec: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.500 2 4.500 13.500h6.500L10 22l9.500-12H13z" fill="currentColor"/></svg>',
  pin: VI.pin,
  building: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 21V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16zM14 21V10h5a1 1 0 0 1 1 1v10z" fill="#3a4fd6"/><path d="M7 8h4M7 11.500h4M7 15h4M16.500 13.500h1.500M16.500 17h1.500" stroke="#fff" stroke-width="1.500" stroke-linecap="round"/></svg>',
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#3a4fd6"/><path d="M12 6.500V12l3.800 2.200" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  plane: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.500 2.500 2.500 10l6.800 2.700L12 21.500z" fill="#fff"/><path d="m9.300 12.700 12.200-10.200" stroke="#27309e" stroke-width="1.200"/></svg>'
};
function selectCat(c, btn) {
  selectedCategory = c;
  document.querySelectorAll('.fr-card .choice').forEach(x => x.classList.toggle('selected', x === btn));
}
function filePage() {
  const cats = [['Water', FI.water, 'Water Outage'], ['Electricity', FI.elec, 'Electricity Outage']];
  $('main').innerHTML = current.verified ? `<div class="card fr-card">
      <div class="fr-head"><div class="fr-icon">${FI.doc}</div><div><h1>File a Report</h1><p class="muted small">Report a utility interruption in your area.</p></div></div>
      <div class="choice-row">${cats.map(([c, ic, l]) => `<button type="button" class="choice ${selectedCategory === c ? 'selected' : ''}" onclick="selectCat('${c}',this)"><b>${ic}</b>${l}</button>`).join('')}</div>
      <div class="formrow">
        <div class="field"><label><span class="lico">${FI.pin}</span> Location</label><select id="reportBarangay">${barangays.map(b => `<option>${e(b)}</option>`).join('')}</select></div>
        <div class="field"><label><span class="lico">${FI.building}</span> Landmark</label><select id="reportLandmark" onchange="landmarkChange(this.value)">${LANDMARKS.map(l => `<option>${l}</option>`).join('')}</select>
          <input id="reportLandmarkOther" class="hidden" placeholder="Type the street, purok or landmark"></div></div>
      <button type="button" id="pinBtn" class="secondary pin-btn" onclick="pinMyLocation()"><span class="ic ic-pin" aria-hidden="true"></span> Pin my exact location (optional)</button>
      <div class="dur"><div class="clock">${FI.clock}</div><div class="dur-body"><b>Current Outage Duration</b>
        <div class="formrow dur-inputs"><input id="reportDuration" type="number" min="0" step="0.5" value="2"><select id="reportUnit"><option>Hours</option><option>Days</option></select></div>
        <small class="muted">(e.g. 2 Hours, 1 Day, 3 Days)</small></div></div>
      <div class="field details-field"><label>Details (optional)</label><textarea id="reportDetails" rows="2" placeholder="Describe the interruption"></textarea></div>
      <button class="pillbtn primary submit-btn" onclick="submitReport()"><span class="plane">${FI.plane}</span> Submit Report</button></div>`
    : header('File a Report', 'Report a utility interruption in your area.') + `<div class="card"><h3>Verification required</h3><p class="muted small">Verify your account before filing a report.</p>
      <button class="primary" onclick="openApp('verification')">Verify my account</button></div>`;
}

/* ===== NOTIFICATIONS (bell) ===== */
let notifs = [], notifError = '', notifAll = false, notifTimer = null, notifChannel = null;
const NOTIF_PREVIEW = 4;
const NI = {
  bell: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a1.6 1.6 0 0 0-1.6 1.6v.6A6.5 6.5 0 0 0 5.5 10.5V15l-1.8 2.4a.9.9 0 0 0 .7 1.5h15.2a.9.9 0 0 0 .7-1.5L18.5 15v-4.5a6.5 6.5 0 0 0-4.9-6.3v-.6A1.6 1.6 0 0 0 12 2zM9.6 20a2.5 2.5 0 0 0 4.8 0z"/></svg>',
  warn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M10.3 3.6 1.9 18.2A2 2 0 0 0 3.6 21h16.8a2 2 0 0 0 1.7-2.8L13.7 3.6a2 2 0 0 0-3.4 0z"/><path d="M12 9v5" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="17.4" r="1.3" fill="#fff"/></svg>',
  tower: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3h4l4 19M10 3 6 22M3 8h18M5 13h14M10 3 8.500 8l7.500 5-8.500 9M14 3l1.500 5L8 13l8.500 9"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-5-8.100"/><path d="m8 11.500 3.500 3.500L21 5.500"/></svg>',
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.500 2"/></svg>',
  tick: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"><path d="m4 12.500 5 5L20 6.500"/></svg>'
};

function timeAgo(d) {
  const s = Math.max(0, (Date.now() - new Date(d)) / 1000);
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

async function loadNotifs() {
  if (!current || isAdmin()) return;
  const uid = current.id;
  const { data, error } = await supabaseClient.from('notifications').select('*')
    .eq('user_id', uid).order('created_at', { ascending: false }).limit(50);
  if (!current || current.id !== uid) return;          // signed out while loading
  if (error) { console.error(error); notifError = 'Could not load notifications. Please try again.'; }
  else { notifError = ''; notifs = data || []; }
  updateBell();
  if (!$('notifPanel').classList.contains('hidden')) drawNotifs();
}

function startNotifs() {
  stopNotifs();
  if (!current || isAdmin()) return;
  loadNotifs();
  notifTimer = setInterval(loadNotifs, 30000);          // backup if live updates are off
  notifChannel = supabaseClient.channel(`notifs-${current.id}-${Date.now()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${current.id}` }, () => loadNotifs())
    .subscribe();
}

function stopNotifs() {
  clearInterval(notifTimer); notifTimer = null;
  if (notifChannel) { supabaseClient.removeChannel(notifChannel); notifChannel = null; }
  notifs = []; notifError = ''; notifAll = false;
  closeNotifs();
}

function updateBell() {
  if (!current) return;
  const n = isAdmin() ? reports.filter(r => r.status === 'Received').length : notifs.filter(x => !x.read).length;
  $('bellDot').textContent = n > 99 ? '99+' : n;
  $('bellDot').classList.toggle('hidden', !n);
}

function closeNotifs() {
  $('notifPanel').classList.add('hidden');
  $('bellBtn').setAttribute('aria-expanded', 'false');
}

function showBell() {
  if (!current) return;
  if (isAdmin()) {
    const list = reports.filter(r => r.status === 'Received').slice(0, 5);
    $('modalContent').innerHTML = `<h3 style="margin-bottom:12px"><span class="ic ic-report" aria-hidden="true"></span> New reports</h3>` +
      (list.length ? list.map(reportCard).join('') : '<div class="empty">Nothing new right now.</div>');
    $('modal').classList.remove('hidden');
    return;
  }
  if (!$('notifPanel').classList.contains('hidden')) return closeNotifs();
  notifAll = false;
  drawNotifs();
  $('notifPanel').classList.remove('hidden');
  $('bellBtn').setAttribute('aria-expanded', 'true');
  loadNotifs();
}

function notifItem(n) {
  const kind = n.type === 'outage' ? ['alert', 'Alert', n.category === 'Electricity' ? NI.tower : NI.warn]
    : n.type === 'eta' ? ['eta', 'Update', NI.clock]
    : ['done', n.type === 'resolved' ? 'Resolved' : 'Restored', NI.check];
  return `<button type="button" class="nitem ${kind[0]} ${n.read ? '' : 'unread'}" onclick="openNotif('${e(n.id)}')">
    <span class="ndot"></span><span class="nico">${kind[2]}</span>
    <span class="nbody"><b>${e(n.title)}</b><span class="ntext">${e(n.body)}</span><span class="ntime">${NI.clock}${timeAgo(n.created_at)}</span></span>
    <span class="ntag">${kind[1]}</span></button>`;
}

function drawNotifs() {
  const list = notifAll ? notifs : notifs.slice(0, NOTIF_PREVIEW);
  const unread = notifs.some(n => !n.read);
  const old = $('notifPanel').querySelector('.nlist'), top = old ? old.scrollTop : 0;
  $('notifPanel').innerHTML = `<div class="nhead"><span class="nhead-ico">${NI.bell}</span><h3>Notifications</h3>
      ${unread ? `<button type="button" class="nmark" onclick="markAllRead()">${NI.tick}Mark all as read</button>` : ''}</div>` +
    (list.length ? `<div class="nlist">${list.map(notifItem).join('')}</div>`
      : `<div class="nempty">${e(notifError || 'There’s no notification.')}</div>`) +
    (notifs.length > NOTIF_PREVIEW ? `<button type="button" class="nall" onclick="toggleAllNotifs()">${notifAll ? 'Show less' : 'View all notifications ›'}</button>` : '');
  const now = $('notifPanel').querySelector('.nlist'); if (now) now.scrollTop = top;
}

function toggleAllNotifs() { notifAll = !notifAll; drawNotifs(); }

async function markRead(ids) {
  if (!ids.length) return;
  notifs.forEach(n => { if (ids.includes(n.id)) n.read = true; });
  updateBell(); drawNotifs();
  const { error } = await supabaseClient.from('notifications').update({ read: true }).in('id', ids);
  if (error) { console.error(error); await loadNotifs(); }
}

function markAllRead() { return markRead(notifs.filter(n => !n.read).map(n => n.id)); }

async function openNotif(id) {
  const n = notifs.find(x => x.id === id); if (!n) return;
  if (!n.read) await markRead([n.id]);
  try { await loadReports(); } catch (err) { console.error(err); }
  if (n.report_id && mine().some(r => r.id === n.report_id)) {
    closeNotifs(); selectedReportId = n.report_id; openApp('status');
  }
}

document.addEventListener('click', ev => { if (!ev.composedPath().includes($('bellWrap'))) closeNotifs(); });
document.addEventListener('keydown', ev => { if (ev.key === 'Escape') closeNotifs(); });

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
  const chart = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="12" width="4.500" height="9" rx="1" fill="#fff"/><rect x="9.800" y="7" width="4.500" height="14" rx="1" fill="#fff"/><rect x="16.500" y="3" width="4.500" height="18" rx="1" fill="#fff"/></svg>';
  const head = `<div class="fr-head rs-page-head"><div class="fr-icon">${chart}</div><div><h1>Report Status</h1><p class="muted small">Track the current status of your reports.</p></div></div>`;
  if (!r) { $('main').innerHTML = `<div class="card fr-card">${head}<div class="empty">No reports yet.<br><br><button class="primary" onclick="openApp('report')">File a Report</button></div></div>`; return; }
  const done = r.status === 'Restored';
  const idx = done ? 2 : r.status === 'In Progress' ? 1 : 0;
  const steps = [['Reported', ''], ['In Progress', r.eta_hours != null && !done ? `(Estimated: ${e(r.eta_hours)} hr)` : ''], ['Restoration', done ? '(Done)' : '(Pending)']];
  const icon = { Water: FI.water, Electricity: FI.elec }[r.category] || '<span class="ic ic-report" aria-hidden="true"></span>';
  const label = ['Water', 'Electricity'].includes(r.category) ? r.category + ' Outage' : r.category;
  const dt = new Date(r.created_at);
  const when = `${dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} • ${dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
  const info = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#3a4fd6"/><path d="M12 11v6" stroke="#fff" stroke-width="2.200" stroke-linecap="round"/><circle cx="12" cy="7.500" r="1.300" fill="#fff"/></svg>';
  $('main').innerHTML = `<div class="card fr-card rs-card">${head}
      <div class="rs-box">
        <div class="rs-head"><div class="rs-title"><span class="rs-ico">${icon}</span><div><b>Report #${e(r.report_code)}</b><span class="rs-cat">${e(label)}</span></div></div>
          <span class="rs-date">Submitted: ${e(when)}</span></div>
        <div class="stepper rs" style="--p:${idx * 50}%">${steps.map(([s, sub], i) => { const dn = i < idx || (done && i === 2); return `<div class="step ${dn ? 'done' : i === idx ? 'now' : ''}"><i>${dn ? '✓' : ''}</i><b>${s}</b><br><small>${sub}</small></div>`; }).join('')}</div>
        <div class="notice info rs-note"><span class="rs-info">${info}</span><span>${done ? 'Service has been restored.' : 'The restoration is currently in progress. Please check again for updates.'}</span></div>
      </div>
      <button class="secondary outline back-btn" onclick="openApp('dashboard')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/></svg> Back to Dashboard</button></div>`;
}

let manageFilter = 'All', selectedManage = null, manageView = 'list', manageSearch = '', manageDate = '', managePg = 1;
const PER_PAGE = 5;
const admSt = r => ({ Received: 'Pending', Queued: 'On Hold', 'In Progress': 'In Progress', Restored: doneWord(r) }[r.status] || r.status);
const stCls = r => r.status === 'Restored' ? 'green' : r.status === 'Received' ? 'amber' : r.status === 'Queued' ? '' : 'blue';
const prCls = p => ({ High: 'red', Medium: 'amber', Low: 'green' }[p] || '');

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
const taskDone = (() => { try { return JSON.parse(localStorage.getItem('wattch.taskDone') || '{}') || {}; } catch (_) { return {}; } })();
const saveTaskDone = () => { try { localStorage.setItem('wattch.taskDone', JSON.stringify(taskDone)); } catch (_) {} };
const doneWord = () => 'Restored';
const stText = r => r.status === 'Restored' ? doneWord(r) : r.status;
const hhmm = d => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const urg = p => ({ High: 1, Medium: 2, Low: 3 }[p] || 3);
const stLabel = s => ({ Received: 'In Queue', Queued: 'On Hold', 'In Progress': 'In Progress', Restored: 'Resolved' }[s] || s);
const catCls = c => c === 'Water' ? 'water' : c === 'Electricity' ? 'elec' : 'sos';
const catColor = c => c === 'Water' ? '#38d0f0' : c === 'Electricity' ? '#ffb43a' : '#ff5c6c';

function taskCard(r) {
  const d = taskDone[r.id] || {};
  return `<div class="task"><div class="task-top">
    <span class="cat ${catCls(r.category)}">${e(r.category.toUpperCase())}</span>
    <b>${e(r.report_code)} • ${e(r.barangay)}</b>
    <span class="muted">Reported by ${e(r.user_name)} • Urgency ${urg(r.priority)} • ${hhmm(r.created_at)}</span>
    <span class="pill ${r.status === 'Restored' ? 'green' : r.status === 'Queued' ? 'amber' : ''}" style="margin-left:auto">${stLabel(r.status)}</span></div>
    <div class="task-btns">
      ${TASKS.map(([k, l]) => `<button class="tpill ${d[k] ? 'done' : ''}" ${d[k] ? 'disabled' : ''} onclick="taskAct('${r.id}','${k}',this)">${d[k] ? '✓ ' : '· '}${l}</button>`).join('')}
      <button class="tpill ${d.hold ? 'done' : ''}" ${d.hold ? 'disabled' : ''} onclick="taskStatus('${r.id}','hold','Queued',this)">${d.hold ? '✓ ' : ''}Put On Hold</button>
      <button class="tpill ${d.resolve ? 'done' : ''}" ${d.resolve ? 'disabled' : ''} onclick="taskStatus('${r.id}','resolve','Restored',this)">${d.resolve ? '✓ ' : ''}Mark Resolved</button>
    </div></div>`;
}

// Priority Queue box (Story View): built from the live reports list
function waitText(t) {
  const m = Math.max(0, Math.floor((Date.now() - new Date(t).getTime()) / 60000));
  return m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d`;
}
function priorityQueue() {
  const open = reports.filter(r => r.status !== 'Restored');
  const count = u => open.filter(r => urg(r.priority) === u).length;
  const bars = [[1, 'High urgency', 'hi'], [2, 'Medium urgency', 'md'], [3, 'Low urgency', 'lo']].map(([u, label, c]) =>
    `<div class="pq-row"><div class="pq-top"><span>${label}</span><b class="${c}">${count(u)}</b></div>
      <div class="pq-bar"><i class="${c}" style="width:${open.length ? Math.round(count(u) / open.length * 100) : 0}%"></i></div></div>`).join('');
  // next case to handle: still waiting (In Queue / On Hold), most urgent first, then the one waiting longest
  const next = open.filter(r => r.status === 'Received' || r.status === 'Queued')
    .sort((a, b) => urg(a.priority) - urg(b.priority) || new Date(a.created_at) - new Date(b.created_at))[0];
  const reviewed = next && (taskDone[next.id] || {}).review;
  const nextBox = next ? `<div class="pq-next"><small>NEXT UP</small>
      <div class="pq-line"><span class="cat ${catCls(next.category)}">${e(next.category.toUpperCase())}</span><b>${e(next.report_code)} • ${e(next.barangay)}</b></div>
      <p>Reported by ${e(next.user_name)} • Urgency ${urg(next.priority)} • waiting ${waitText(next.created_at)}</p>
      <button class="pq-go ${reviewed ? 'done' : ''}" ${reviewed ? 'disabled' : ''} onclick="taskAct('${next.id}','review',this)">${reviewed ? '✓ Review started' : 'Start Review'}</button></div>`
    : '<div class="pq-next"><small>NEXT UP</small><p>No cases are waiting right now.</p></div>';
  const by = {};
  open.forEach(r => { by[r.barangay] = (by[r.barangay] || 0) + 1; });
  const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return `<p class="boxsub">Open cases from residents, sorted by urgency.</p>${bars}${nextBox}
    <h4 class="pq-h">Barangays with most open cases</h4>
    ${top.length ? top.map(([b, n]) => `<div class="pq-brgy"><span>${e(b)}</span><b>${n} case${n === 1 ? '' : 's'}</b></div>`).join('') : '<div class="empty">No open cases.</div>'}`;
}

let taskFilter = 'All';
function setTaskFilter(v) { taskFilter = v; realtimePage(); }
const shownTasks = () => reports.filter(r => r.status !== 'Restored' && (taskFilter === 'All' || r.status === taskFilter));

function terminalLines() {
  const t = d => new Date(d).toLocaleTimeString('en-GB');
  const now = t(Date.now());
  const line = (time, who, text) => `<div class="tl"><span class="tt">[${time}]</span><span class="tw ${who === 'USER' ? 'u' : ''}">[${who}]</span><span>${text}</span></div>`;
  const k = text => line(now, 'KERNEL', text);
  const out = [k('WATT-CH OS v1.0.0 <em>- System Online</em>'), k('Initializing utility monitoring services...')];
  reports.slice(0, 4).reverse().forEach(r => {
    const when = new Date(r.created_at).toDateString() === new Date().toDateString() ? t(r.created_at) : new Date(r.created_at).toLocaleDateString('en-US', { month: 'short', day: '2-digit' });
    out.push(line(when, 'USER', `Report submitted: ${e(r.report_code)} - ${e(catLabel(r.category))} (${e(r.barangay)})`),
      line(when, 'KERNEL', `Process ${e(r.report_code)}: ${e(stLabel(r.status))} (Priority: ${e(r.priority)})`));
  });
  UTIL.forEach(c => {
    const list = [...barangays].sort((a, b) => pctB(c, a) - pctB(c, b)).slice(0, 3);
    out.push('<div class="gap"></div>', k(`Checking ${c.toLowerCase()} status...`), k(list.map(b => `${e(b)}: <em>${pctB(c, b)}%</em>`).join(' &nbsp;|&nbsp; ')));
  });
  const n = s => reports.filter(r => s.includes(r.status)).length;
  const urgent = reports.filter(r => r.status !== 'Restored' && (r.sos || r.priority === 'High')).length;
  out.push('<div class="gap"></div>', k(urgent ? `<em>${urgent} critical report(s) open.</em>` : 'No critical reports.'),
    k(`Scheduler queue: ready <em>${n(['Received', 'Queued'])}</em> | running <em>${n(['In Progress'])}</em> | terminated <em>${n(['Restored'])}</em>`),
    k('Next check in 20 seconds.<span class="cursor">_</span>'));
  return out.join('');
}

function realtimePage() {
  if (!isAdmin()) return openApp('dashboard');
  const waiting = reports.filter(r => r.status === 'Received' || r.status === 'Queued');
  const today = new Date().toDateString();
  const doneToday = reports.filter(r => r.status === 'Restored' && new Date(lastTime(r)).toDateString() === today).length;
  const tabs = `<div class="vtabs wide"><button class="${!storyView ? 'on' : ''}" onclick="setView(false)">${AI.term} OS View</button>
    <button class="${storyView ? 'on' : ''}" onclick="setView(true)">${AI.book} Story View</button></div>`;
  // keep whatever the admin is typing when the page refreshes itself
  const keep = {}, focus = document.activeElement && document.activeElement.id, scroll = $('taskList') ? $('taskList').scrollTop : 0;
  ['cCat', 'cUrg', 'cSteps', 'cArea', 'cName', 'cTime'].forEach(id => { if ($(id)) keep[id] = $(id).value; });
  killMap();

  let body;
  if (!storyView) {
    body = `<div class="term"><div class="term-bar"><i></i><i></i><i></i><span><b class="sd g"></b>Live</span></div><div id="term" class="term-body">${terminalLines()}</div></div>
      <div class="grid os mt"><div class="mapwrap"><div id="osMap" class="mapbox big"></div>${legend}</div>
        <div class="grid">${box('Current Status', `<div class="grid two" id="osStatus">${supplyMini()}</div>`)}${box('Recent Events', `<div id="osEvents">${eventList(4)}</div>`)}</div></div>`;
  } else {
    const stat = (cls, ic, l, v) => `<div class="stat ${statIntro ? 'intro' : ''}"><span class="stat-ico ${cls}">${ic}</span><div><small>${l}</small><b ${statIntro ? `data-to="${v}"` : ''}>${v}</b></div></div>`;
    const shown = shownTasks();
    const filter = `<select class="tfilter" aria-label="Filter tasks" onchange="setTaskFilter(this.value)">${[['All', 'All Active'], ['Received', 'In Queue'], ['Queued', 'On Hold'], ['In Progress', 'In Progress']].map(([v, l]) => `<option value="${v}" ${v === taskFilter ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    body = `<div class="grid four rt-stats">${stat('', AI.water, 'Elapsed Shift Steps', sim.steps)}${stat('', AI.hour, 'Waiting in Repair Queue', waiting.length)}${stat('green', AI.ok, 'Resolved Today', doneToday)}${stat('', AI.crew, 'Crew Handovers', sim.handovers)}</div>
    <div class="story-grid mt">
      ${box('Priority Queue', priorityQueue(), AI.hour, '', 'glow')}
      ${box('Submitted Complaints &amp; Field Tasks', `<p class="boxsub">Click a task pill to mark it complete, or put a case on hold while waiting for parts or site checks.</p>
        <div class="tasks" id="taskList">${shown.length ? shown.map(taskCard).join('') : '<div class="empty">No complaints here.</div>'}</div>`, '', filter, 'glow')}
    </div>
    <div class="grid two mt">
      ${box('Recent Events', `<div class="atable table-wrap"><table><thead><tr><th>Time</th><th>Event</th><th>Details</th></tr></thead><tbody>
        ${reports.slice(0, 4).map(r => `<tr><td><i class="sd ${evDot(r)}"></i>${new Date(lastTime(r)).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td><td>${e(eventText(r))}</td><td>${e(r.barangay)}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">No events yet.</td></tr>'}
        </tbody></table></div>`, AI.clock, `<button class="linkbtn" onclick="openApp('manage')">View All →</button>`, 'glow')}
      ${box('Barangay Activity Log', `<p class="boxsub">Recent submissions, holds, handovers, and completions</p>
        ${reports.slice(0, 3).map(r => `<div class="logrow"><span>New ${e(r.category.toLowerCase())} complaint (${e(r.report_code)}) logged in ${e(r.barangay)}.</span><small>Step ${TASKS.filter(([k]) => (taskDone[r.id] || {})[k]).length}</small></div>`).join('') || '<div class="empty">No activity yet.</div>'}`, AI.doc, '', 'glow')}
    </div>`;
  }
  $('main').innerHTML = apanel('', ahead(AI.monitor, 'View Realtime Utility Status', 'Monitor the current status of water and electricity in all barangays.',
    `<button class="backbtn" onclick="refreshNow()">⟳ Refresh</button>`) + tabs + body);
  if (!storyView) { $('term').scrollTop = $('term').scrollHeight; drawStatusMap('osMap'); return; }
  if (statIntro) { statIntro = false; countUpStats(); }     // numbers count up only when the page is first opened
  Object.entries(keep).forEach(([id, v]) => { if ($(id)) $(id).value = v; });
  if (keep.cCat !== undefined && focus && $(focus)) $(focus).focus();
  $('taskList').scrollTop = scroll;
}
let statIntro = false;
function countUpStats() {
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.querySelectorAll('.rt-stats .stat b[data-to]').forEach(el => {
    const to = Number(el.dataset.to);
    if (!to) return;
    const t0 = performance.now(), dur = 900;
    const step = t => {
      const k = Math.min(1, (t - t0) / dur);
      el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3)));
      if (k < 1 && document.body.contains(el)) requestAnimationFrame(step); else el.textContent = to;
    };
    requestAnimationFrame(step);
  });
}
function setView(v) { storyView = v; statIntro = v; realtimePage(); }
async function refreshNow() {
  await loadReports();
  if (page !== 'realtime') return;
  updateBell();
  if (storyView || !$('term')) return realtimePage();
  // OS view: update in place so the map does not flash
  $('term').innerHTML = terminalLines(); $('term').scrollTop = $('term').scrollHeight;
  $('osStatus').innerHTML = supplyMini(); $('osEvents').innerHTML = eventList(4);
  drawPins(activeMap);
}

// every task button can be pressed only once: it turns green and stays locked
function lockTask(id, key, btn) {
  if ((taskDone[id] || {})[key]) return false;            // already pressed
  (taskDone[id] ||= {})[key] = true; saveTaskDone();
  if (btn) { btn.disabled = true; btn.classList.add('done'); btn.textContent = '✓ ' + btn.textContent.replace(/^[·✓]\s*/, ''); }
  return true;
}
function unlockTask(id, key) { if (taskDone[id]) { delete taskDone[id][key]; saveTaskDone(); } }
async function taskAct(id, key, btn) {
  if (!lockTask(id, key, btn)) return;
  sim.steps++;
  if (key === 'crew') sim.handovers++;
  if (key === 'update') {
    if (await setStatus(id, 'In Progress', true) === false) { unlockTask(id, key); realtimePage(); }
    return;
  }
  realtimePage();
}
async function taskStatus(id, key, status, btn) {          // Put On Hold / Mark Resolved
  if (!lockTask(id, key, btn)) return;
  if (await setStatus(id, status) === false) { unlockTask(id, key); realtimePage(); }
}
async function setStatus(id, status, counted) {
  if (!counted) sim.steps++;
  const { error } = await supabaseClient.from('reports').update({ status }).eq('id', id);
  if (error) { alert(error.message); return false; }
  await loadReports(); realtimePage();
  return true;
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
  ['cArea', 'cName'].forEach(id => { if ($(id)) $(id).value = ''; });
  await loadReports(); realtimePage();
}

function analysisPage() {
  if (!isAdmin()) return openApp('dashboard');
  const now = new Date(), months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const inMonth = reports.filter(r => { const c = new Date(r.created_at); return c.getMonth() === d.getMonth() && c.getFullYear() === d.getFullYear(); });
    months.push({ l: d.toLocaleString('en', { month: 'short' }), full: d.toLocaleString('en', { month: 'long' }), n: inMonth.length,
      v: UTIL.map(c => inMonth.filter(r => r.category === c).length) });
  }
  const max = Math.ceil(Math.max(3, ...months.flatMap(m => m.v)) / 3) * 3, W = 460, H = 220;
  const x = i => 42 + i * (W - 60) / 5, y = n => H - 28 - (n / max) * (H - 48);
  const colors = ['#1ea7ff', '#8b5cf6'];
  const chart = `<div class="legend">${UTIL.map((c, i) => `<span><i style="background:${colors[i]}"></i>${c}</span>`).join('')}</div>
    <svg class="lchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Water and electricity reports per month">
    ${[0, 1, 2, 3].map(k => `<line x1="34" x2="${W - 8}" y1="${y(max * k / 3)}" y2="${y(max * k / 3)}"/><text x="20" y="${y(max * k / 3) + 4}">${max * k / 3}</text>`).join('')}
    ${months.map((m, i) => `<text x="${x(i)}" y="${H - 6}">${m.l}</text>`).join('')}
    ${colors.map((col, s) => `<polyline points="${months.map((m, i) => `${x(i)},${y(m.v[s])}`).join(' ')}" fill="none" stroke="${col}" stroke-width="2.5"/>${months.map((m, i) => `<circle cx="${x(i)}" cy="${y(m.v[s])}" r="4.5" fill="${col}"><title>${UTIL[s]} ${m.l}: ${m.v[s]}</title></circle>`).join('')}`).join('')}</svg>`;
  const byB = barangays.map(b => [b, reports.filter(r => r.barangay === b).length]).sort((a, b) => b[1] - a[1]);
  const total = reports.length, top = byB[0];
  const count = (c, list = reports) => list.filter(r => r.category === c).length;
  const w = count('Water'), el = count('Electricity');
  const hi = Math.max(w, el), lo = Math.min(w, el);
  const compare = !hi ? 'No water or electricity reports yet.' : w === el ? 'Water and electricity outages are reported equally often.'
    : lo === 0 ? `Only ${w > el ? 'water' : 'electricity'} outages have been reported so far.`
    : `${w > el ? 'Water' : 'Electricity'} outages are ${Math.round((hi - lo) / lo * 100)}% more frequent than ${w > el ? 'electricity' : 'water'} outages.`;
  const peak = [...months].sort((a, b) => b.n - a.n)[0];
  const open = reports.filter(r => r.status !== 'Restored').length;
  const insights = total ? [compare, peak.n ? `${peak.full} had the most reports in the last 6 months (${peak.n}).` : 'No reports in the last 6 months.', `${open} report(s) still open, ${total - open} restored.`] : [];
  let rec = '<div class="empty">Not enough data yet.</div>';
  if (top && top[1]) {
    const here = reports.filter(r => r.barangay === top[0]), hw = count('Water', here), he = count('Electricity', here);
    const tip = hw > he ? 'additional water tanks' : he > hw ? 'solar panel installation' : 'solar panel installation and additional water tanks';
    rec = `<div class="rec"><span class="rec-ico">${AI.solar}</span><div><h4>${e(top[0])}</h4><p>Highest number of reports (${top[1]} of ${total}).<br>Recommended for inspection, and consider ${tip}.</p></div></div>`;
  }
  $('main').innerHTML = apanel('', ahead(AI.chart, 'View Analysis', 'Analyze historical data and get insights.') +
    `<div class="grid ana">
      ${box('Report Frequency (Last 6 Months)', chart, '', '', 'glow')}
      ${box('Barangays by Frequent Outages', top && top[1] ? byB.slice(0, 5).map(([b, n]) => `<div class="hbar"><span>${e(b)}</span><div><i style="width:${Math.round(n / top[1] * 100)}%"></i></div><b>${n}</b></div>`).join('') : '<div class="empty">No data yet.</div>', '', '', 'glow')}
    </div>
    <div class="grid ana mt">
      ${box('Priority Recommendation', rec, `<span class="gold">${AI.star}</span>`, '', 'glow')}
      ${box('Report Insights', insights.length ? insights.map(t => `<div class="insight"><span>${AI.ok}</span>${e(t)}</div>`).join('') : '<div class="empty">No reports yet.</div>', AI.bulb, '', 'glow')}
    </div>`);
}

/* ===== ADMIN UI ===== */
const svgi = (d, extra = '') => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor" ${extra}>${d}</svg>`;
const AI = {
  home: svgi('<path d="M12 2.5 2 11h3v10h5v-6h4v6h5V11h3z"/>'),
  active: svgi('<path d="M8 2a5 5 0 0 0-5 5c0 3.500 5 9 5 9s5-5.500 5-9a5 5 0 0 0-5-5zm0 3.200a1.800 1.800 0 1 1 0 3.600 1.800 1.800 0 0 1 0-3.600zM17 9a4 4 0 0 0-4 4c0 2.800 4 8 4 8s4-5.200 4-8a4 4 0 0 0-4-4zm0 2.600a1.400 1.400 0 1 1 0 2.800 1.400 1.400 0 0 1 0-2.800z"/>'),
  doc: svgi('<path d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm2 5v2h10V8zm0 4v2h10v-2zm0 4v2h6v-2z" fill-rule="evenodd"/>'),
  shield: svgi('<path d="M12 2 4 5v6c0 5 3.400 9 8 11 4.600-2 8-6 8-11V5zm-1.200 14L7 12.200l1.700-1.700 2.100 2.100 4.500-4.500L17 9.800z" fill-rule="evenodd"/>'),
  monitor: svgi('<path d="M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-6v2h3v2H7v-2h3v-2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm0 2v10h16V5z" fill-rule="evenodd"/><path d="M5 10h3l1.500-3 3 6 2-4 1 1h3.500" fill="none" stroke="currentColor" stroke-width="1.400"/>'),
  chart: svgi('<rect x="3" y="12" width="5" height="9" rx="1"/><rect x="9.500" y="7" width="5" height="14" rx="1"/><rect x="16" y="3" width="5" height="18" rx="1"/>'),
  logout: svgi('<path d="M10 4H5v16h5M10 12h11M17 8l4 4-4 4" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/>'),
  water: FI.water, elec: FI.elec,
  pin: svgi('<path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 4.500a2.500 2.500 0 1 1 0 5 2.500 2.500 0 0 1 0-5z" fill-rule="evenodd"/>'),
  term: svgi('<path d="m4 6 6 6-6 6M12 19h8" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linecap="round"/>'),
  book: svgi('<path d="M2 5c3-1.500 6.500-1.500 9 .5V20c-2.500-2-6-2-9-.5zm20 0c-3-1.500-6.500-1.500-9 .5V20c2.500-2 6-2 9-.5z"/>'),
  clock: svgi('<path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm-1 4v7l5 3 1-1.700-4-2.400V6z"/>'),
  hour: svgi('<path d="M6 2h12v2h-1c0 4-2 6-3.500 8 1.500 2 3.500 4 3.500 8h1v2H6v-2h1c0-4 2-6 3.500-8C9 10 7 8 7 4H6z"/>'),
  ok: svgi('<path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm-1.500 14.500 8-8-1.800-1.700-6.200 6.200-3-3-1.800 1.800z" fill-rule="evenodd"/>'),
  crew: svgi('<circle cx="12" cy="8" r="3.500"/><circle cx="4.800" cy="10" r="2.500"/><circle cx="19.200" cy="10" r="2.500"/><path d="M6 20c0-4 2.500-6.500 6-6.500s6 2.500 6 6.500zM1 19c0-3 1.500-5 4-5l1.500.4C5 16 4.500 17.500 4.500 19zm22 0c0-3-1.500-5-4-5l-1.500.4c1.500 1.600 2 3.100 2 4.600z"/>'),
  plane: svgi('<path d="M22 2 2 10l7 3 3 8zM9 13 22 2" />'),
  warn: svgi('<path d="M12 2 1 21h22zm-1 7h2v6h-2zm0 8h2v2h-2z" fill-rule="evenodd"/>'),
  search: svgi('<circle cx="10.500" cy="10.500" r="6.500" fill="none" stroke="currentColor" stroke-width="2.400"/><path d="m15.500 15.500 5 5" stroke="currentColor" stroke-width="2.400" stroke-linecap="round"/>'),
  cal: svgi('<path d="M7 2h2v2h6V2h2v2h4v18H3V4h4zM5 9v11h14V9zm2 2h3v3H7z" fill-rule="evenodd"/>'),
  save: svgi('<path d="M4 3h13l4 4v14H3V3zm3 2v5h9V5zm5 8a3.200 3.200 0 1 0 0 6.400 3.200 3.200 0 0 0 0-6.400z" fill-rule="evenodd"/>'),
  star: svgi('<path d="m12 2 3 6.500 7 .8-5.200 4.800 1.400 7-6.200-3.600-6.200 3.600 1.400-7L2 9.300l7-.8z"/>'),
  bulb: svgi('<path d="M12 2a7 7 0 0 0-4 12.700V17h8v-2.300A7 7 0 0 0 12 2zM9 19h6v1.500L13.500 22h-3L9 20.500z"/>'),
  solar: svgi('<path d="M5 9h14l2 9H3zm3.500 1.500-.8 2.500h3v-2.500zm4 0V13h3.200l-.8-2.500zM7 14.500 6.200 17h4.500v-2.500zm5.500 0V17h5l-.9-2.500zM11 18h2v3h3v1H8v-1h3zM12 2h1v4h-1zM6.500 3.500l.8-.6 2.2 3-.8.6zm11 0-.8-.6-2.200 3 .8.6z"/>')
};
// File a Report and Report Status use the picture icons (see icons.css)
const pic = n => `<span class="ic ic-${n}" aria-hidden="true"></span>`;
Object.assign(FI, { doc: pic('report'), water: pic('water'), elec: pic('electricity'), pin: pic('loc'), building: pic('landmark'), clock: pic('time_clock') });
const ADMIN_NAV = [['dashboard', AI.home, 'Dashboard'], ['active', AI.active, 'View Active Activity'], ['manage', AI.doc, 'Manage Reports'],
  ['verify', AI.shield, 'Verifications'], ['realtime', AI.monitor, 'View Realtime Status'], ['analysis', AI.chart, 'View Analysis']];
function toggleSide() { $('app').classList.toggle('collapsed'); setTimeout(() => activeMap && activeMap.invalidateSize(), 250); }

const ahead = (icon, t, s, extra = '') => `<div class="ahead"><span class="ahead-ico">${icon}</span><div class="ahead-text"><h1>${t}</h1><p>${s}</p></div>${extra}</div>`;
const apanel = (cls, body) => `<div class="apanel ${cls}">${body}</div>`;
const box = (title, body, icon = '', extra = '', cls = '') => `<section class="abox ${cls}"><div class="abox-head">${icon ? `<span class="abox-ico">${icon}</span>` : ''}<h3>${title}</h3>${extra}</div>${body}</section>`;

const UTIL = ['Water', 'Electricity'];
const openIn = (c, b) => reports.filter(r => r.category === c && r.barangay === b && r.status !== 'Restored').length;
const pctB = (c, b) => Math.max(0, 100 - openIn(c, b) * 25);               // estimate from open reports
const avgPct = c => (barangays.reduce((t, b) => t + pctB(c, b), 0) / barangays.length).toFixed(1);
const lvl = p => p >= 100 ? 'g' : p >= 75 ? 'a' : 'r';
const supplyState = p => p >= 90 ? ['g', 'Active'] : p >= 60 ? ['a', 'Partial'] : ['r', 'Outage'];
const catLabel = c => c === 'Water' ? 'Water Outage' : c;
const catIcon = c => `<span class="ci ${c === 'Water' ? 'w' : c === 'Electricity' ? 'el' : 's'}">${c === 'Water' ? AI.water : c === 'Electricity' ? AI.elec : AI.warn}</span>`;
const lastTime = r => (r.status === 'Restored' && Array.isArray(r.history) && r.history.length) ? r.history[r.history.length - 1].t : r.created_at;
const eventText = r => r.status === 'Restored' ? (r.category === 'Water' ? 'Water restored' : r.category === 'Electricity' ? 'Power restored' : 'Resolved')
  : (r.category === 'Water' ? 'Water outage' : r.category === 'Electricity' ? 'Power outage' : r.category) + (r.status === 'In Progress' ? ' being fixed' : ' reported');
const evDot = r => r.status === 'Restored' ? 'g' : r.status === 'In Progress' || r.status === 'Queued' ? 'a' : 'r';
const eventList = n => reports.slice(0, n).map(r => `<div class="ev"><i class="sd ${evDot(r)}"></i><div><b>${e(r.barangay)} – ${e(eventText(r))}</b><small>${timeAgo(lastTime(r))}</small></div></div>`).join('') || '<div class="empty">No events yet.</div>';
const supplyMini = () => UTIL.map(c => { const p = avgPct(c), s = supplyState(p); return `<div class="mini ${c === 'Water' ? 'w' : 'el'}"><span>${c === 'Water' ? AI.water : AI.elec}</span><b>${p}%</b><em class="tag ${s[0]}">${s[1]}</em></div>`; }).join('');

/* barangay status map: one pin per barangay, coloured by how many reports are open */
let pinLayer = null, pinRun = 0;
async function drawStatusMap(id) {
  const m = mountMap(id, TERNATE, 13); if (!m) return;
  pinLayer = L.layerGroup().addTo(m);
  await drawPins(m);
}
async function drawPins(m) {
  if (!m || !pinLayer) return;
  const run = ++pinRun, layer = pinLayer, pts = [];
  layer.clearLayers();
  const open = reports.filter(r => r.status !== 'Restored');
  const add = (c, level, html) => {
    L.marker(c, { icon: L.divIcon({ className: 'bpin ' + level, html: AI.pin, iconSize: [34, 34], iconAnchor: [17, 32], popupAnchor: [0, -30] }) }).addTo(layer).bindPopup(html);
    pts.push(c);
  };
  for (const r of open.filter(x => !barangays.includes(x.barangay) && x.lat != null))
    add([Number(r.lat), Number(r.lng)], 'r', `<b>${e(r.category)}</b><br>${e(r.report_code)}`);
  for (const b of barangays) {
    const here = open.filter(r => r.barangay === b), cached = !!geoCache[b];
    let c = await geoBarangay(b);
    if (run !== pinRun || activeMap !== m) return;
    if (c === TERNATE) { const p = here.find(r => r.lat != null); c = p ? [Number(p.lat), Number(p.lng)] : null; }
    if (c) add(c, here.length === 0 ? 'g' : here.length === 1 ? 'a' : 'r', `<b>${e(b)}</b><br>${here.length ? here.map(r => `${e(r.category)} · ${e(r.report_code)}`).join('<br>') : 'Normal'}`);
    if (!cached) await new Promise(ok => setTimeout(ok, 1100));          // be gentle with the free map lookup
    if (run !== pinRun || activeMap !== m) return;
  }
  if (pts.length > 1) m.fitBounds(pts, { padding: [35, 35], maxZoom: 15 });
}
const legend = '<div class="mlegend"><span><i class="sd g"></i>Normal</span><span><i class="sd a"></i>Partial Outage</span><span><i class="sd r"></i>Major Outage</span></div>';

function adminDashboard() {
  const n = s => reports.filter(r => s.includes(r.status)).length;
  const act = reports.filter(r => r.status !== 'Restored');
  const stat = (cls, ic, l, v) => `<div class="stat"><span class="stat-ico ${cls}">${ic}</span><div><small>${l}</small><b>${v}</b></div></div>`;
  $('main').innerHTML = apanel('', ahead(AI.home, 'Dashboard', 'Overview of all utility reports.') +
    `<div class="grid four">${stat('', AI.doc, 'Total Reports', reports.length)}${stat('amber', AI.hour, 'Pending / On Hold', n(['Received', 'Queued']))}
      ${stat('', AI.crew, 'In Progress', n(['In Progress']))}${stat('green', AI.ok, 'Restored', n(['Restored']))}</div>
    <div class="grid dash mt">
      ${box('Active Reports', `<div class="tasks">${act.length ? act.map(r => `<button class="arow" onclick="viewFromDash('${r.id}')">${catIcon(r.category)}<span><b>${e(r.barangay)}</b><small>${e(r.report_code)} · ${e(r.landmark)}</small></span><em class="pill ${stCls(r)}">${e(admSt(r))}</em></button>`).join('') : '<div class="empty">No active reports.</div>'}</div>`, AI.doc)}
      ${box('Recent Events', eventList(6), AI.clock)}
    </div>`);
}
function viewFromDash(id) { selectedManage = id; page = 'manage'; manageView = 'detail'; clearInterval(refreshTimer); render(); }

function activePage() {
  if (!isAdmin()) return openApp('dashboard');
  const supply = (c, l) => { const p = avgPct(c), s = supplyState(p); return `<div class="supply ${c === 'Water' ? 'w' : 'el'}"><span class="supply-ico">${c === 'Water' ? AI.water : AI.elec}</span>
    <div><h3>${l}<br>Overall Status</h3><div class="supply-val"><b data-to="${p}">${p}%</b><em class="tag ${s[0]}">${s[1]}</em></div></div></div>`; };
  $('main').innerHTML = apanel('', ahead(AI.home, 'View Active Water and Electricity Activity', 'Current situation across all barangays.') +
    `<div class="grid two">${supply('Water', 'Water Supply')}${supply('Electricity', 'Electricity Supply')}</div>
    <div class="grid act mt">
      <div><div class="sub-title"><span>${AI.pin}</span>Barangay Status</div>
        <div class="atable table-wrap"><table><thead><tr><th>Barangay</th><th>Water Status</th><th>Electricity Status</th></tr></thead><tbody>
        ${barangays.map(b => `<tr><td>${e(b)}</td>${UTIL.map(c => { const p = pctB(c, b); return `<td><i class="sd ${lvl(p)}"></i>${p}%</td>`; }).join('')}</tr>`).join('')}
        </tbody></table></div></div>
      <div class="mapwrap"><div id="statusMap" class="mapbox big"></div><span class="livechip"><i class="sd g"></i>Live Map</span>${legend}</div>
    </div><p class="footer-note">Percentages are estimates: each open report lowers that barangay's utility by 25%.</p>`);
  drawStatusMap('statusMap');
  countUp();
}

// numbers on the two supply cards count up from 0 when the page opens
function countUp() {
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.querySelectorAll('.supply-val b[data-to]').forEach(el => {
    const to = Number(el.dataset.to), t0 = performance.now(), dur = 1100;
    const step = t => {
      const k = Math.min(1, (t - t0) / dur);
      el.textContent = (to * (1 - Math.pow(1 - k, 3))).toFixed(1) + '%';
      if (k < 1 && document.body.contains(el)) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

function setManageFilter(f) { manageFilter = f; managePg = 1; managePage(); }
function setManageSearch(v) { manageSearch = v; managePg = 1; managePage(); const i = $('mSearch'); i.focus(); i.setSelectionRange(v.length, v.length); }
function setManageDate(v) { manageDate = v; managePg = 1; managePage(); }
function gotoPg(n) { managePg = n; managePage(); }
function selectManage(id) { selectedManage = id; manageView = 'detail'; managePage(); }
function backToList() { manageView = 'list'; managePage(); }

/* Priority, estimated restoration and status are set straight from the table.
   Unsaved picks are kept in rowDrafts so searching or changing page does not lose them. */
const rowDrafts = {};
const etaParts = h => h == null ? ['', 'Hours'] : (Number(h) >= 24 && Number(h) % 24 === 0) ? [Number(h) / 24, 'Days'] : [Number(h), 'Hours'];
const rowValues = r => { const [eta, unit] = etaParts(r.eta_hours); return { priority: r.priority, eta: String(eta), unit, status: r.status, ...rowDrafts[r.id] }; };

function rowEdit(id, key, value) {
  rowDrafts[id] = { ...rowDrafts[id], [key]: value };
  const b = $('save-' + id); if (b) b.disabled = false;
}

async function saveRow(id) {
  const r = reports.find(x => x.id === id); if (!r || !rowDrafts[id]) return;
  const v = rowValues(r), b = $('save-' + id);
  if (v.eta !== '' && !(Number(v.eta) >= 0)) return alert('The estimated restoration time must be 0 or more.');
  const labels = { Received: 'Pending', Queued: 'On Hold', 'In Progress': 'In Progress', Restored: doneWord(r) };
  const entry = { t: new Date().toISOString(), text: v.status !== r.status ? `Status updated to ${labels[v.status]} by Admin` : 'Report details updated by Admin' };
  if (b) b.disabled = true;
  const { error } = await supabaseClient.from('reports').update({
    status: v.status, priority: v.priority,
    eta_hours: v.eta === '' ? null : Number(v.eta) * (v.unit === 'Days' ? 24 : 1),
    history: [...(Array.isArray(r.history) ? r.history : []), entry]
  }).eq('id', id);
  if (error) { if (b) b.disabled = false; return alert(/history/.test(error.message) ? 'Please run the updated schema.sql in Supabase first (it adds the history column).' : error.message); }
  delete rowDrafts[id];
  await loadReports(); alert('Changes saved.'); managePage();
}

async function saveNotes(id) {
  const { error } = await supabaseClient.from('reports').update({ admin_notes: $('dNotes').value.trim() }).eq('id', id);
  if (error) return alert(/admin_notes/.test(error.message) ? 'Please run the updated schema.sql in Supabase first (it adds the notes column).' : error.message);
  await loadReports(); alert('Changes saved.'); manageDetail();
}

function manageRow(r) {
  const v = rowValues(r), id = r.id;
  const opt = (arr, val) => arr.map(([k, l]) => `<option value="${k}" ${val === k ? 'selected' : ''}>${l}</option>`).join('');
  const sel = (key, label, arr, cls) => `<select class="rsel ${cls}" aria-label="${label}" data-key="${key}" onchange="rowEdit('${id}','${key}',this.value)${key === 'priority' ? ";this.className='rsel p-'+this.value" : ''}">${opt(arr, v[key])}</select>`;
  return `<tr><td>#${e(r.report_code)}</td><td>${catIcon(r.category)}${e(catLabel(r.category))}</td>
    <td><b>${e(r.barangay)}</b><small class="rsub">${e(r.landmark)}</small></td>
    <td>${sel('priority', 'Priority', ['Unassigned', 'High', 'Medium', 'Low'].map(x => [x, x]), 'p-' + v.priority)}</td>
    <td><span class="reta"><input type="number" min="0" step="0.5" placeholder="Set" aria-label="Estimated restoration" value="${e(v.eta)}" oninput="rowEdit('${id}','eta',this.value)">${sel('unit', 'Unit', [['Hours', 'Hrs'], ['Days', 'Days']], '')}</span>
      <small class="rsub">Out for ${e(r.duration_hours)} hr(s) when reported</small></td>
    <td>${sel('status', 'Status', [['Received', 'Pending'], ['Queued', 'On Hold'], ['In Progress', 'In Progress'], ['Restored', doneWord(r)]], '')}</td>
    <td><span class="ract"><button class="rsave" id="save-${id}" ${rowDrafts[id] ? '' : 'disabled'} onclick="saveRow('${id}')">Save</button><button class="viewbtn" onclick="selectManage('${id}')">View</button></span></td></tr>`;
}

function managePage() {
  if (!isAdmin()) return openApp('dashboard');
  if (manageView === 'detail') return manageDetail();
  killMap();
  const tabs = [['All', AI.doc, 'All Reports'], ['High', AI.warn, 'High Priority'], ['Medium', AI.warn, 'Medium Priority'], ['Low', AI.ok, 'Low Priority']];
  const q = manageSearch.toLowerCase();
  const list = reports.filter(r => (manageFilter === 'All' || r.priority === manageFilter)
    && (!manageDate || new Date(r.created_at).toLocaleDateString('en-CA') === manageDate)
    && (!q || [r.report_code, r.category, r.barangay, r.landmark, r.user_name].join(' ').toLowerCase().includes(q)));
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  managePg = Math.min(managePg, pages);
  const rows = list.slice((managePg - 1) * PER_PAGE, managePg * PER_PAGE);
  const from = list.length ? (managePg - 1) * PER_PAGE + 1 : 0;
  const first = Math.max(1, Math.min(managePg - 2, pages - 4));
  const nums = Array.from({ length: Math.min(5, pages) }, (_, i) => first + i);
  $('main').innerHTML = apanel('', ahead(AI.doc, 'Manage Reports', 'Review and update utility reports from users.') +
    `<div class="mtools">${tabs.map(([k, ic, l]) => `<button class="ftab ${k.toLowerCase()} ${manageFilter === k ? 'on' : ''}" onclick="setManageFilter('${k}')"><span>${ic}</span>${l}</button>`).join('')}
      <label class="afield search"><span>${AI.search}</span><input type="text" id="mSearch" placeholder="Search reports..." value="${e(manageSearch)}" oninput="setManageSearch(this.value)"></label>
      <label class="afield date"><span>${AI.cal}</span><em>Filter by Date</em><input type="date" value="${e(manageDate)}" onchange="setManageDate(this.value)"></label></div>
    <div class="atable table-wrap"><table class="wide"><thead><tr><th>Report ID</th><th>Category</th><th>Location</th><th>Priority</th><th>Est. Restoration</th><th>Status</th><th>Actions</th></tr></thead><tbody>
      ${rows.map(manageRow).join('') || '<tr><td colspan="7" class="empty">No reports found.</td></tr>'}
    </tbody></table></div>
    <div class="pager"><span>Showing ${from}–${list.length ? from + rows.length - 1 : 0} of ${list.length} reports</span>
      <div class="actions"><button class="pg" ${managePg <= 1 ? 'disabled' : ''} onclick="gotoPg(${managePg - 1})">‹</button>
      ${nums.map(n => `<button class="pg ${n === managePg ? 'on' : ''}" onclick="gotoPg(${n})">${n}</button>`).join('')}
      <button class="pg" ${managePg >= pages ? 'disabled' : ''} onclick="gotoPg(${managePg + 1})">›</button></div></div>`);
}

function manageDetail() {
  const r = reports.find(x => x.id === selectedManage);
  if (!r) { manageView = 'list'; return managePage(); }
  const hist = [{ t: r.created_at, text: 'Report submitted by user' }, ...(Array.isArray(r.history) ? r.history : [])];
  const opt = (arr, val) => arr.map(([v, l]) => `<option value="${v}" ${val === v ? 'selected' : ''}>${l}</option>`).join('');
  const row = (k, v) => `<span>${k}</span><i>:</i><b>${v}</b>`;
  const dt = d => new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  $('main').innerHTML = apanel('', `<button class="backbtn" onclick="backToList()">← Back to Reports</button>
    <div class="detail">
      ${box('Report Details', `<div class="kv">
        ${row('Report ID', '#' + e(r.report_code))}${row('Category', catIcon(r.category) + e(catLabel(r.category)))}
        ${row('Location', e(r.landmark) + ', ' + e(r.barangay))}${row('Priority', `<span class="pill ${prCls(r.priority)}">${e(r.priority)}</span>`)}
        ${row('Duration', e(r.duration_hours) + ' hours')}${row('Submitted At', dt(r.created_at))}${row('Reporter', e(r.user_name))}
        ${row('Status', `<span class="pill ${stCls(r)}">${e(admSt(r))}</span>`)}${row('Est. Restoration', r.eta_hours == null ? 'Not set' : e(etaParts(r.eta_hours).join(' ').toLowerCase()))}${row('Description', e(r.details || 'No description'))}</div>`, catIcon(r.category), '', 'd-info')}
      ${box('Location Map', '<div id="detailMap" class="mapbox big"></div>', AI.pin, '', 'd-map')}
      ${box('Admin Notes', `<textarea id="dNotes" rows="5" aria-label="Admin notes" placeholder="Notes for the team...">${e(r.admin_notes || '')}</textarea>
        <button class="savebtn" onclick="saveNotes('${r.id}')">${AI.save} Save Note</button>`, AI.doc, '', 'd-update')}
      ${box('Report History', `<div class="timeline">${hist.map(h => `<div class="hist"><b>${dt(h.t)}</b> — ${e(h.text)}</div>`).join('')}</div>`, AI.clock, '', 'd-hist')}
    </div>`);
  coordsFor(r).then(c => { if (selectedManage !== r.id || manageView !== 'detail' || page !== 'manage') return; const mp = mountMap('detailMap', c, 16); if (!mp) return;
    L.marker(c, { icon: L.divIcon({ className: 'bpin b', html: AI.pin, iconSize: [40, 40], iconAnchor: [20, 38], popupAnchor: [0, -36] }) }).addTo(mp).bindPopup(`<b>${e(r.barangay)}</b><br>${e(r.landmark)}`).openPopup(); });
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
    $('main').innerHTML = `<div class="verify-head"><div class="shield"><span class="ic ic-time_clock" aria-hidden="true"></span></div><h1>Verification under review</h1>
      <p>An admin is checking your selfie and ID. You can file reports once you are approved.</p></div>
      <div style="text-align:center"><button class="primary" onclick="checkStatus()">Check status</button></div>`;
    killMap(); return;
  }
  files = { selfie: null, validId: null }; selfieDesc = null; verifyChecks = {};
  verifyCoords = (v.lat != null && v.lng != null) ? [v.lat, v.lng] : null;
  $('main').innerHTML = `<div class="vwrap">
    <div class="vhead"><div class="vshield">${VI.shield}</div><div><h1>Account Verification</h1>
      <p>To fully access the system, please complete your verification.</p></div></div>
    ${v.status === 'rejected' ? `<div class="notice error">Your last verification was rejected: ${e(v.review_note || 'please try again')}</div>` : ''}
    ${current.verified ? '<div class="notice ok">Your account is verified. You can submit reports.</div>' : ''}
    <div class="grid four verify-grid">
      <div class="card vcard"><span class="vico">${VI.pin}</span><h3>Location</h3>
        <div id="verifyMap" class="mapbox big"></div>
        <p id="locStatus" class="loc-ok hidden">✓ Location Detected</p>
        <input id="verifyLocation" readonly value="${e(v.location || '')}" placeholder="Detect, or tap the map">
        <button type="button" class="secondary" onclick="detectLocation()">Detect Location</button></div>
      <div class="card vcard"><span class="vico">${VI.cam}</span><h3>Selfie</h3>
        <div class="photo"><img id="selfiePrev" alt=""><span>${VI.person}</span></div>
        <p id="selfieResult" class="small muted">You will be asked to turn your head.</p>
        <button type="button" id="selfieBtn" class="secondary" onclick="openCamera('selfie')">Start Face Check</button></div>
      <div class="card vcard"><span class="vico">${VI.id}</span><h3>Valid ID</h3>
        <div class="photo"><img id="idPrev" alt=""><span>${VI.card}</span></div>
        <p id="idResult" class="small muted">Do the selfie first. Your ID photo must match your face.</p>
        <button type="button" id="idBtn" class="secondary" onclick="openCamera('id')">Scan ID</button></div>
      <div class="card vcard"><span class="vico">${VI.doc}</span><h3>Terms &amp; Conditions</h3>
        <label class="checkline terms-line"><input type="checkbox" id="termsCheck"><span>I agree to the <small>Terms and Conditions.</small></span></label>
        <button type="button" class="text-button" onclick="viewTerms()">View Terms</button></div>
    </div>
    <div class="vsubmit"><button id="verifyBtn" class="primary" onclick="submitVerification()">Submit Verification</button></div>
  </div>`;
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
  if ($('locStatus')) $('locStatus').classList.remove('hidden');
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
  $('modalContent').innerHTML = `<h3 style="margin-bottom:6px">${selfie ? 'Live face check' : 'Scan your valid ID'}</h3>
    <p id="camMsg" class="small" style="margin-bottom:10px;font-weight:700">${selfie ? 'Center your face in the oval…' : 'Hold your real, physical ID flat inside the frame. Uploaded photos or screenshots are not accepted.'}</p>
    <div class="cam"><video id="camVideo" autoplay playsinline muted class="${selfie ? 'mirror' : ''}"></video><div class="cam-guide ${selfie ? 'oval' : 'card-frame'}"></div></div>
    <div class="actions" style="margin-top:12px;justify-content:center">${selfie ? '' : `<button id="snapBtn" class="primary" onclick="snapId()">Capture ID</button>`}<button class="secondary" onclick="closeModal()">Cancel</button></div>`;
  const v = $('camVideo'); v.srcObject = camStream;
  if (selfie) { await v.play().catch(() => {}); runLiveness(v); }
}

async function runLiveness(v) {
  const opts = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: .5 });
  const turn = Math.random() < .5 ? 'left' : 'right';
  const steps = [['turn', `Slowly turn your head to your ${turn.toUpperCase()}`], ['center', 'Now look straight at the camera']];
    let i = 0, t0 = Date.now();
  msgCam(steps[0][1]);
  while (camStream && $('camVideo') === v) {
    await new Promise(r => setTimeout(r, 140));
    let det = null;
    try { det = await faceapi.detectSingleFace(v, opts).withFaceLandmarks(); } catch (_) {}
    if (!camStream || $('camVideo') !== v) return;
    if (Date.now() - t0 > 30000) { closeModal(); return alert('The face check timed out. Please try again in good light.'); }
    if (!det) { msgCam('No face found. Center your face in the oval.'); continue; }
    const p = det.landmarks.positions;
    const yaw = (p[30].x - p[0].x) / (p[16].x - p[0].x);
    const k = steps[i][0];
    let ok = false;
    if (k === 'turn') ok = turn === 'left' ? yaw > .64 : yaw < .36;
    else ok = yaw > .42 && yaw < .58;
    if (!ok) { msgCam(steps[i][1]); continue; }
    i++; t0 = Date.now();
    if (i < steps.length) { msgCam('✓ Good. ' + steps[i][1]); continue; }
    const c = shot(v);
    let full = null;
    try { full = await faceapi.detectSingleFace(c, new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: .5 })).withFaceLandmarks().withFaceDescriptor(); } catch (_) {}
    if (!full) { i = steps.length - 1; msgCam('Hold still and look straight at the camera.'); continue; }
    selfieDesc = full.descriptor;
    files.selfie = new File([await blobOf(c)], 'selfie.jpg', { type: 'image/jpeg' });
    verifyChecks.liveness = { passed: true, challenges: ['turn_' + turn], at: new Date().toISOString() };
    files.validId = null; delete verifyChecks.face_match;
    $('selfiePrev').src = URL.createObjectURL(files.selfie);
    $('selfieResult').textContent = '✓ Live person check passed.';
    $('selfieBtn').textContent = 'Retake';
    $('idPrev').removeAttribute('src'); $('idResult').textContent = 'Now scan your ID. Your face must match.';
    closeModal(); return;
  }
}

async function snapId() {
  const v = $('camVideo');
  if (!v || !v.videoWidth) return alert('The camera is still starting. Try again in a second.');
  const btn = $('snapBtn'); btn.disabled = true; btn.textContent = 'Checking…';
  const c = shot(v);
  const fail = t => { btn.disabled = false; btn.textContent = 'Capture ID'; msgCam(t); };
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
  $('idBtn').textContent = 'Scan Again';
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
      <p class="small muted" style="margin-top:10px"><span class="ic ic-loc" aria-hidden="true"></span> ${e(v.location || 'No location')}<br>Live check: ${ch.liveness && ch.liveness.passed ? '✓ passed' : '✗ none'} · Face match score: ${ch.face_match ? e(ch.face_match.distance) + ' (lower is closer)' : 'n/a'}<br>Submitted: ${v.submitted_at ? new Date(v.submitted_at).toLocaleString() : '—'}</p>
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
    else showAuth('login');
  });
  supabaseClient.auth.onAuthStateChange(ev => {
    if (ev === 'SIGNED_OUT') { stopNotifs(); current = null; reports = []; showAuth('login'); }
  });
}
document.addEventListener('DOMContentLoaded', bootSupabase);
