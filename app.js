'use strict';

const supabaseClient = window.supabase.createClient(
  window.WATTCH_SUPABASE_URL,
  window.WATTCH_SUPABASE_ANON_KEY,
  { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }
);

const $ = id => document.getElementById(id);
let current = null;
let reports = [];
let page = 'dashboard';
let osView = false;
let selectedCategory = 'Water';
let verificationFiles = { selfie: null, validId: null };
let locationText = '';
let simulation = { tick: 0, running: false, queue: [], log: [] };

const barangays = [
  'Banay-Banay', 'Buhay na Tubig', 'Paliparan', 'Salawag',
  'Salitran', 'Sampaloc', 'San Agustin', 'Zone I', 'Zone II', 'Zone III'
];

function msg(message, type = 'error') {
  const el = $('authMessage');
  if (!el) return;
  el.innerHTML = `<div class="notice ${type}">${escapeHtml(message)}</div>`;
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

function showAuth(which = 'create') {
  $('auth').classList.remove('hidden');
  $('app').classList.add('hidden');
  $('createForm').classList.toggle('hidden', which !== 'create');
  $('loginForm').classList.toggle('hidden', which !== 'login');
  $('tabCreate').classList.toggle('active', which === 'create');
  $('tabLogin').classList.toggle('active', which === 'login');

  $('authTitle').textContent =
    which === 'create' ? 'Create your WATT-CH account' : 'Welcome back';

  $('authSub').textContent =
    which === 'create'
      ? 'Register first to get started.'
      : 'Sign in to continue to your account.';

  if ($('authMessage')) $('authMessage').innerHTML = '';
}

function setBusy(form, busy) {
  const button = form.querySelector('button[type="submit"]');

  if (button) {
    button.disabled = busy;
    button.dataset.original ||= button.textContent;
    button.textContent = busy ? 'Please wait…' : button.dataset.original;
  }
}

async function createAccount(event) {
  event.preventDefault();

  const form = event.currentTarget;
  setBusy(form, true);

  const fullName = $('regName').value.trim();
  const email = $('regEmail').value.trim().toLowerCase();
  const password = $('regPass').value;
  const confirm = $('regConfirm').value;

  if (password.length < 6 || password !== confirm) {
    msg(
      password !== confirm
        ? 'Passwords do not match.'
        : 'Password must contain at least 6 characters.'
    );

    setBusy(form, false);
    return;
  }

  try {
    const { data, error } = await supabaseClient.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName },
        emailRedirectTo: location.href.split('#')[0]
      }
    });

    if (error) throw error;

    if (data.session) {
      await loadUserAndOpen(data.user);
    } else {
      msg(
        'Account created. Check your email to confirm your account, then sign in.',
        'ok'
      );
      showAuth('login');
    }
  } catch (e) {
    msg(e.message || 'Could not create account.');
  } finally {
    setBusy(form, false);
  }
}

async function login(event) {
  event.preventDefault();

  const form = event.currentTarget;
  setBusy(form, true);

  try {
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email: $('loginEmail').value.trim().toLowerCase(),
      password: $('loginPass').value
    });

    if (error) throw error;

    await loadUserAndOpen(data.user);
  } catch (e) {
    msg(e.message || 'Sign in failed.');
  } finally {
    setBusy(form, false);
  }
}

async function forgotPassword() {
  const email = $('loginEmail').value.trim().toLowerCase();

  if (!email) return msg('Enter your email address first.');

  try {
    const { error } = await supabaseClient.auth.resetPasswordForEmail(
      email,
      { redirectTo: location.href.split('#')[0] }
    );

    if (error) throw error;

    msg(
      'Password reset instructions have been sent if the email is registered.',
      'ok'
    );
  } catch (e) {
    msg(e.message);
  }
}

async function logout() {
  await supabaseClient.auth.signOut();

  current = null;
  reports = [];

  $('app').classList.remove('admin');
  showAuth('create');
}

async function loadUserAndOpen(user) {
  if (!user) return;

  let {
    data: profile,
    error
  } = await supabaseClient
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  if (error) throw error;

  if (!profile) {
    const { data, error: insertError } = await supabaseClient
      .from('profiles')
      .insert({
        id: user.id,
        full_name: user.user_metadata?.full_name || '',
        role: 'user'
      })
      .select()
      .single();

    if (insertError) throw insertError;

    profile = data;
  }

  current = {
    ...profile,
    email: user.email,
    id: user.id
  };

  $('auth').classList.add('hidden');
  $('app').classList.remove('hidden');
  $('app').classList.toggle('admin', current.role === 'admin');

  $('who').textContent =
    `${current.full_name || user.email} · ${
      current.role === 'admin' ? 'Administrator' : 'Community user'
    }`;

  await loadReports();
  openApp('dashboard');
}

async function loadReports() {
  const { data, error } = await supabaseClient
    .from('reports')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw error;

  reports = data || [];
}

function openApp(next) {
  page = next;
  render();
}

function render() {
  if (!current) return;

  const admin = current.role === 'admin';

  const nav = [
    ['dashboard', '⌂', 'Dashboard'],
    ['report', '＋', 'File a Report'],
    ['myreports', '▤', 'My Reports'],
    ['verification', '✓', 'Account Verification'],
    ['realtime', '◉', 'Realtime View'],
    ['analysis', '▥', 'Analysis']
  ];

  if (admin) {
    nav.splice(1, 0, ['manage', '⚙', 'Manage Reports']);
  }

  $('sidebar').innerHTML =
    `<div class="brand">
      <div class="drop sm"><span>💧</span></div>
      <div>
        <b>WATT-<span>CH</span></b>
        <small>COMMUNITY RESPONSE</small>
      </div>
    </div>
    <div class="side-title">WORKSPACE</div>` +

    nav.map(([id, icon, label]) =>
      `<button class="navbtn ${page === id ? 'active' : ''}"
        onclick="openApp('${id}')">
        <span>${icon}</span>${label}
      </button>`
    ).join('') +

    `<button class="navbtn out" onclick="logout()">
      <span>↪</span>Log out
    </button>`;

  const views = {
    dashboard: userDashboard,
    verification: verificationPage,
    report: filePage,
    myreports: myReports,
    manage: managePage,
    realtime: realtimePage,
    analysis: analysisPage
  };

  (views[page] || userDashboard)();
}

function header(title, subtitle, action = '') {
  return `<div class="pagehead">
    <div>
      <h1>${title}</h1>
      <p>${subtitle}</p>
    </div>
    ${action}
  </div>`;
}

function card(title, body) {
  return `<section class="card">
    <h3>${title}</h3>
    ${body}
  </section>`;
}

function userDashboard() {
  const mine = reports.filter(r => r.user_id === current.id);

  const active = mine.filter(r => r.status !== 'Restored').length;

  $('main').innerHTML =
    header(
      'Community Dashboard',
      'A clear view of your utility and emergency reports.'
    ) +

    `<div class="grid four">
      ${metric('My Reports', mine.length, 'All submitted reports')}
      ${metric('Active Reports', active, 'Awaiting restoration')}
      ${metric(
        'Restored',
        mine.filter(r => r.status === 'Restored').length,
        'Completed reports'
      )}
      ${metric(
        'Account',
        current.verified ? 'Verified' : 'Pending',
        current.verified
          ? 'You can submit reports'
          : 'Verification required'
      )}
    </div>

    <div class="grid two" style="margin-top:16px">
      ${card(
        'Quick actions',
        `<div class="actions">
          <button class="primary" onclick="openApp('report')">
            ＋ File a report
          </button>
          <button class="secondary" onclick="openApp('verification')">
            Verify account
          </button>
          <button class="secondary" onclick="openApp('myreports')">
            Track my reports
          </button>
        </div>
        <p class="footer-note">For immediate danger, use SOS Emergency.</p>`
      )}

      ${card(
        'Recent activity',
        mine.length
          ? mine.slice(0, 4).map(reportCard).join('')
          : `<div class="empty">You have not submitted a report yet.</div>`
      )}
    </div>`;
}

function metric(label, value, note) {
  return `<div class="card">
    <div class="metric-label">${label}</div>
    <div class="metric">${escapeHtml(value)}</div>
    <div class="kpi-note">${note}</div>
  </div>`;
}

function verificationPage() {
  const v = current.verification || {};

  $('main').innerHTML =
    header(
      'Account Verification',
      'Submit your details for administrator review.'
    ) +

    `<div class="grid two">
      ${card(
        'Verification status',
        `<div class="statusline">
          <span class="dot"
            style="background:${
              current.verified ? 'var(--green)' : 'var(--amber)'
            }"></span>
          <b>${current.verified ? 'Verified' : 'Pending verification'}</b>
        </div>
        <p class="muted small">
          ${
            current.verified
              ? 'Your account is approved.'
              : 'Upload the required information and agree to the terms.'
          }
        </p>`
      )}

      ${card(
        'Privacy reminder',
        `<p class="small muted">
          Only submit identity documents if you understand how they will be
          stored and reviewed. Files are stored in a private Supabase bucket.
        </p>`
      )}
    </div>

    <div class="card" style="margin-top:16px">
      <h3>Submit verification</h3>

      <div class="field">
        <label>Current location / barangay</label>
        <input id="verifyLocation"
          value="${escapeHtml(v.location || '')}"
          placeholder="Your barangay and current location">
      </div>

      <div class="field">
        <label>Selfie photo</label>
        <input id="selfieFile" type="file"
          accept="image/jpeg,image/png,image/webp"
          onchange="setVerificationFile('selfie',this.files[0])">
      </div>

      <div class="field">
        <label>Photo of valid ID</label>
        <input id="idFile" type="file"
          accept="image/jpeg,image/png,image/webp"
          onchange="setVerificationFile('validId',this.files[0])">
      </div>

      <label class="checkline">
        <input type="checkbox" id="termsCheck">
        I agree to the terms and understand that my submission will be
        reviewed by an administrator.
      </label>

      <button class="primary" onclick="submitVerification()">
        Submit for review
      </button>
    </div>`;
}

function setVerificationFile(which, file) {
  verificationFiles[which] = file || null;
}

async function submitVerification() {
  if (!$('termsCheck').checked) {
    return alert('Please agree to the terms first.');
  }

  if (!verificationFiles.selfie || !verificationFiles.validId) {
    return alert('Please upload both a selfie and a valid ID photo.');
  }

  const files = verificationFiles;

  try {
    const uploaded = {};

    for (const key of ['selfie', 'validId']) {
      const file = files[key];

      if (
        !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
        file.size > 5 * 1024 * 1024
      ) {
        throw new Error('Use JPG, PNG, or WebP images up to 5 MB.');
      }

      const safeName =
        `${current.id}/${key}-${Date.now()}-${
          file.name.replace(/[^a-zA-Z0-9._-]/g, '_')
        }`;

      const { error } = await supabaseClient.storage
        .from('verification-files')
        .upload(safeName, file, {
          upsert: true,
          contentType: file.type
        });

      if (error) throw error;

      uploaded[key] = safeName;
    }

    const verification = {
      location: $('verifyLocation').value.trim(),
      ...uploaded,
      submitted_at: new Date().toISOString(),
      terms_accepted: true
    };

    const { error } = await supabaseClient
      .from('profiles')
      .update({ verification })
      .eq('id', current.id);

    if (error) throw error;

    current.verification = verification;

    alert(
      'Verification submitted. An administrator must review and approve it.'
    );

    openApp('verification');
  } catch (e) {
    alert(e.message || 'Verification upload failed.');
  }
}

function filePage() {
  $('main').innerHTML =
    header(
      'File a Report',
      'Tell your barangay team what happened.'
    ) +

    (
      current.verified
        ? `<div class="card">
            <h3>What do you need to report?</h3>

            <div class="choice-row">
              ${
                [['Water', '💧'], ['Electricity', '⚡'], ['Fire', '🔥']]
                  .map(([c, ic]) =>
                    `<button class="choice ${
                      selectedCategory === c ? 'selected' : ''
                    }"
                      onclick="selectedCategory='${c}';filePage()">
                      <b>${ic}</b>${c}
                    </button>`
                  ).join('')
              }
            </div>

            <div class="formrow">
              <div class="field">
                <label>Barangay</label>
                <select id="reportBarangay">
                  ${barangays.map(b => `<option>${b}</option>`).join('')}
                </select>
              </div>

              <div class="field">
                <label>Landmark / exact area</label>
                <input id="reportLandmark"
                  placeholder="Street, purok, nearby landmark">
              </div>
            </div>

            <div class="field">
              <label>Duration (hours, if known)</label>
              <input id="reportDuration" type="number"
                min="0" step="0.5" value="0">
            </div>

            <div class="field">
              <label>Details</label>
              <textarea id="reportDetails" rows="4"
                placeholder="Describe the interruption or emergency"></textarea>
            </div>

            <button class="primary" onclick="submitReport()">
              Submit report
            </button>
          </div>`

        : `<div class="card">
            <h3>Verification required</h3>
            <p class="muted">
              Your account must be verified before you can file a standard report.
            </p>
            <button class="primary" onclick="openApp('verification')">
              Verify my account
            </button>
          </div>`
    );
}

async function submitReport(isSOS = false) {
  if (!current) return;

  if (!isSOS && !current.verified) {
    return alert('Please verify your account first.');
  }

  const category = isSOS ? 'Emergency SOS' : selectedCategory;

  const payload = {
    report_code: `WCH-${Date.now().toString(36).toUpperCase()}`,
    user_id: current.id,
    user_name: current.full_name || current.email,
    user_email: current.email,
    category,
    barangay: isSOS
      ? (locationText || 'Location not provided')
      : $('reportBarangay').value,
    landmark: isSOS
      ? (locationText || 'Emergency SOS')
      : $('reportLandmark').value.trim(),
    duration_hours: isSOS
      ? 0
      : Number($('reportDuration').value || 0),
    details: isSOS
      ? 'Emergency SOS submitted by user.'
      : $('reportDetails').value.trim(),
    status: 'Received',
    priority: 'Unassigned',
    eta_hours: null,
    sos: !!isSOS
  };

  if (!isSOS && !payload.landmark) {
    return alert('Please enter a landmark or exact area.');
  }

  try {
    const { error } = await supabaseClient
      .from('reports')
      .insert(payload);

    if (error) throw error;

    await loadReports();

    alert(
      isSOS
        ? 'SOS sent to the reporting system.'
        : 'Your report has been submitted.'
    );

    openApp('myreports');
  } catch (e) {
    alert(e.message || 'Could not submit report.');
  }
}

function reportCard(r) {
  return `<div class="report-card">
    <div class="rc-head">
      <h4>${escapeHtml(r.category)} · ${escapeHtml(r.report_code)}</h4>
      <span class="pill ${
        r.status === 'Restored' ? 'green' : r.sos ? 'red' : 'amber'
      }">${escapeHtml(r.status)}</span>
    </div>

    <p>${escapeHtml(r.barangay)} · ${escapeHtml(r.landmark)}</p>
    <p>${new Date(r.created_at).toLocaleString()}</p>
    <p>${escapeHtml(r.details || 'No additional details')}</p>
  </div>`;
}

function myReports() {
  const mine = reports.filter(r => r.user_id === current.id);

  $('main').innerHTML =
    header(
      'My Reports',
      'Track the status of reports you have submitted.'
    ) +

    (
      mine.length
        ? mine.map(reportCard).join('')
        : `<div class="card empty">
            No reports yet.
            <button class="primary" onclick="openApp('report')">
              File your first report
            </button>
          </div>`
    );
}

function managePage() {
  if (current.role !== 'admin') {
    return openApp('dashboard');
  }

  $('main').innerHTML =
    header(
      'Manage Reports',
      'Administrator workspace. Admin access is assigned in Supabase.'
    ) +

    (
      reports.length
        ? `<div class="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Report</th>
                  <th>User</th>
                  <th>Category</th>
                  <th>Status</th>
                  <th>Priority</th>
                  <th>ETA hours</th>
                  <th>Save</th>
                </tr>
              </thead>

              <tbody>
                ${
                  reports.map(r =>
                    `<tr>
                      <td>${escapeHtml(r.report_code)}</td>
                      <td>${escapeHtml(r.user_name)}</td>
                      <td>${escapeHtml(r.category)}</td>

                      <td>
                        <select id="st-${r.id}">
                          ${
                            ['Received', 'Queued', 'In Progress', 'Restored']
                              .map(x =>
                                `<option ${
                                  r.status === x ? 'selected' : ''
                                }>${x}</option>`
                              ).join('')
                          }
                        </select>
                      </td>

                      <td>
                        <select id="pr-${r.id}">
                          ${
                            ['Unassigned', 'High', 'Medium', 'Low']
                              .map(x =>
                                `<option ${
                                  r.priority === x ? 'selected' : ''
                                }>${x}</option>`
                              ).join('')
                          }
                        </select>
                      </td>

                      <td>
                        <input class="inline-input"
                          id="eta-${r.id}" type="number"
                          min="0" value="${r.eta_hours ?? ''}">
                      </td>

                      <td>
                        <button class="primary"
                          onclick="saveReport('${r.id}')">
                          Save
                        </button>
                      </td>
                    </tr>`
                  ).join('')
                }
              </tbody>
            </table>
          </div>`

        : `<div class="card empty">No reports received.</div>`
    );
}

async function saveReport(id) {
  const etaValue = $(`eta-${id}`).value;

  const update = {
    status: $(`st-${id}`).value,
    priority: $(`pr-${id}`).value,
    eta_hours: etaValue === '' ? null : Number(etaValue)
  };

  const { error } = await supabaseClient
    .from('reports')
    .update(update)
    .eq('id', id);

  if (error) return alert(error.message);

  await loadReports();
  render();

  alert('Report updated.');
}

function realtimePage() {
  const active = reports.filter(r => r.status !== 'Restored');

  $('main').innerHTML =
    header(
      'Realtime Community View',
      'Follow reported interruptions and system activity.'
    ) +

    `<div class="vtabs">
      <button class="${!osView ? 'on' : ''}"
        onclick="toggleView(false)">Story View</button>
      <button class="${osView ? 'on' : ''}"
        onclick="toggleView(true)">OS View</button>
    </div>` +

    (
      !osView
        ? `<div class="grid two">
            ${card(
              'Current community reports',
              active.length
                ? active.map(reportCard).join('')
                : '<div class="empty">No active reports.</div>'
            )}

            ${card(
              'How it works',
              `<p class="small muted">
                Reports enter the queue, are prioritized by the response team,
                and move through the restoration process. Status changes are
                reflected when the page refreshes.
              </p>`
            )}
          </div>`

        : osDashboard()
    );
}

function toggleView(value) {
  osView = value;
  realtimePage();
}

function osDashboard() {
  const queue = reports.filter(r => r.status === 'Queued');
  const running = reports.filter(r => r.status === 'In Progress');
  const completed = reports.filter(r => r.status === 'Restored');

  return `<div class="grid three">
      ${metric('Ready queue', queue.length, 'Reports waiting')}
      ${metric('Running', running.length, 'Being handled')}
      ${metric('Terminated', completed.length, 'Restored / closed')}
    </div>

    <div class="card" style="margin-top:16px">
      <h3>Operating system activity log</h3>

      <div class="terminal">
        <span class="green">WATT-CH OS :: COMMUNITY RESPONSE KERNEL</span>
        [PROCESS] ${reports.length} report process(es) loaded
        [READY] ${queue.length} report(s) queued
        [RUNNING] ${running.length} report(s) in progress
        [BLOCKED] Reports awaiting external assistance are managed by the response team
        [TERMINATED] ${completed.length} report(s) restored
        [SECURITY] User and administrator access controlled by Supabase RLS
      </div>
    </div>`;
}

function analysisPage() {
  const total = reports.length;
  const categories = ['Water', 'Electricity', 'Fire', 'Emergency SOS'];

  const rows = categories.map(c => [
    c,
    reports.filter(r => r.category === c).length
  ]);

  $('main').innerHTML =
    header(
      'Reports Analysis',
      'Summary based on reports stored in your Supabase database.'
    ) +

    `<div class="grid four">
      ${metric('Total reports', total, 'All visible records')}
      ${metric('Water', rows[0][1], 'Reports')}
      ${metric('Electricity', rows[1][1], 'Reports')}
      ${metric('Fire / SOS', rows[2][1] + rows[3][1], 'Reports')}
    </div>

    <div class="grid two" style="margin-top:16px">
      ${card(
        'Reports by category',
        rows.map(([name, n]) =>
          `<div class="statusline">
            <b style="width:120px">${name}</b>
            <div class="bar" style="flex:1">
              <i style="width:${
                total ? Math.round(n / total * 100) : 0
              }%"></i>
            </div>
            <span>${n}</span>
          </div>`
        ).join('')
      )}

      ${card(
        'Report status',
        ['Received', 'Queued', 'In Progress', 'Restored']
          .map(s =>
            `<p class="statusline">
              <b>${s}</b>
              <span class="pill">
                ${reports.filter(r => r.status === s).length}
              </span>
            </p>`
          ).join('')
      )}
    </div>

    <p class="footer-note">
      These figures are calculated from the records your account is permitted
      to view. They are not live utility telemetry.
    </p>`;
}

async function sendSOS() {
  if (!current) return alert('Please sign in first.');

  if (!confirm(
    'Send an Emergency SOS report now? Use this only for an urgent emergency.'
  )) return;

  try {
    if (navigator.geolocation) {
      const position = await new Promise((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(
          resolve,
          reject,
          { timeout: 8000 }
        )
      );

      locationText =
        `${position.coords.latitude.toFixed(5)}, ${
          position.coords.longitude.toFixed(5)
        }`;
    }
  } catch (_) {
    locationText = 'Location permission not granted';
  }

  await submitReport(true);
}

function showModal(html) {
  $('modalContent').innerHTML = html;
  $('modal').classList.remove('hidden');
}

function closeModal() {
  $('modal').classList.add('hidden');
}

function bootSupabase() {
  if (
    !window.WATTCH_SUPABASE_URL ||
    !window.WATTCH_SUPABASE_ANON_KEY
  ) {
    msg('Supabase configuration is missing. Check config.js.');
    return;
  }

  $('createForm').addEventListener('submit', createAccount);
  $('loginForm').addEventListener('submit', login);

  supabaseClient.auth.getSession().then(({ data, error }) => {
    if (error) console.error(error);

    if (data?.session?.user) {
      loadUserAndOpen(data.session.user).catch(e => {
        console.error(e);
        showAuth('login');
        msg(e.message);
      });
    } else {
      showAuth('create');
    }
  });

  supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') {
      current = null;
      reports = [];
      $('app').classList.add('hidden');
      showAuth('create');
    }

    if (event === 'SIGNED_IN' && session?.user && !current) {
      loadUserAndOpen(session.user).catch(e => {
        console.error(e);
        msg(e.message);
      });
    }
  });
}

document.addEventListener('DOMContentLoaded', bootSupabase);
