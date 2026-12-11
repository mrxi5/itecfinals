/* WATT-CH: show errors and success messages ON the page instead of the browser pop-up.
   Load AFTER app.js and the other extras. app.js does not need to change:
   every alert('...') it makes now becomes a banner at the top of the page. */
(function () {
  'use strict';

  const SHOW_MS = 2500;              // a page change within this time keeps the banner (e.g. "saved" then reopen page)
  let box = null, shownAt = 0, hideTimer = null;

  const SUCCESS = /^(submitted|sos sent|your report has been submitted|changes saved|report updated|you are verified)/i;
  const INFO    = /(still under review|not set up yet)/i;
  const kindOf  = t => SUCCESS.test(t) ? 'success' : INFO.test(t) ? 'info' : 'error';
  const TITLES  = { success: 'Success', error: 'Something went wrong', info: 'Please note' };
  const ICONS   = { success: '✓', error: '!', info: 'i' };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function build(text, kind) {
    const el = document.createElement('div');
    el.className = 'screen-msg ' + kind;
    el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    el.innerHTML = `<span class="sm-ico" aria-hidden="true">${ICONS[kind]}</span>
      <div class="sm-txt"><b>${TITLES[kind]}</b>${esc(text)}</div>
      <button type="button" class="sm-x" aria-label="Dismiss">×</button>`;
    el.querySelector('.sm-x').onclick = () => clearMsg();
    return el;
  }

  function clearMsg() {
    clearTimeout(hideTimer);
    if (box) box.remove();
    box = null;
  }

  function place() {
    const modal = document.getElementById('modal');
    const inModal = modal && !modal.classList.contains('hidden');
    const host = inModal ? modal.querySelector('.modal-card') : document.getElementById('main');
    if (!host) return false;
    host.insertBefore(box, inModal ? document.getElementById('modalContent') : host.firstChild);
    return true;
  }

  window.showMsg = function (text, kind) {
    text = String(text == null ? '' : text);
    if (!text) return;
    kind = kind || kindOf(text);
    clearMsg();
    box = build(text, kind);
    shownAt = Date.now();
    if (!place()) { window.__nativeAlert && window.__nativeAlert(text); return; }
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if (kind === 'success') hideTimer = setTimeout(clearMsg, 9000);
  };

  window.__nativeAlert = window.alert.bind(window);
  window.alert = function (text) { window.showMsg(text); };

  // app.js often re-draws the page right after a message (e.g. "Saved" then reopen the list).
  // If that wipes the banner, put it back, but only for a moment after it was shown.
  document.addEventListener('DOMContentLoaded', () => {
    const main = document.getElementById('main');
    if (!main) return;
    new MutationObserver(() => {
      if (box && !box.isConnected && Date.now() - shownAt < SHOW_MS) {
        const modal = document.getElementById('modal');
        if (!modal || modal.classList.contains('hidden')) main.insertBefore(box, main.firstChild);
      }
    }).observe(main, { childList: true });
  });

  // moving to another page or logging out clears an old banner
  const origOpen = window.openApp;
  if (typeof origOpen === 'function') {
    window.openApp = function () {
      if (Date.now() - shownAt > SHOW_MS) clearMsg();
      return origOpen.apply(this, arguments);
    };
  }
})();