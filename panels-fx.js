/* WATT-CH animated panels: count-up numbers + 3D tilt / spotlight.
   Works by watching #main, so app.js does not need to change. */
(function () {
  'use strict';
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function countUp(el) {
    const txt = el.textContent.trim();
    if (!/^\d+$/.test(txt)) return;               // skip "Verified", "Pending", "99%"
    const to = Number(txt);
    el.dataset.fx = '1';
    if (reduce || to === 0) return;
    const t0 = performance.now(), dur = 1100;
    const step = t => {
      const k = Math.min(1, (t - t0) / dur);
      el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3)));
      if (k < 1 && document.body.contains(el)) requestAnimationFrame(step);
      else el.textContent = to;
    };
    el.textContent = 0;
    requestAnimationFrame(step);
  }

  function tilt(card, strength) {
    if (reduce || card.dataset.tilt) return;
    card.dataset.tilt = '1';
    card.addEventListener('pointermove', ev => {
      const r = card.getBoundingClientRect();
      const px = (ev.clientX - r.left) / r.width, py = (ev.clientY - r.top) / r.height;
      card.style.setProperty('--ry', ((px - .5) * strength).toFixed(2) + 'deg');
      card.style.setProperty('--rx', ((.5 - py) * strength).toFixed(2) + 'deg');
      card.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
      card.style.setProperty('--my', (py * 100).toFixed(1) + '%');
    });
    card.addEventListener('pointerleave', () => {
      ['--rx', '--ry'].forEach(p => card.style.setProperty(p, '0deg'));
      card.style.setProperty('--mx', '50%'); card.style.setProperty('--my', '50%');
    });
  }

  function apply() {
    // admin dashboard stat cards (Realtime page keeps its own counter)
    document.querySelectorAll('.app.admin .grid.four:not(.rt-stats) > .stat').forEach(card => {
      tilt(card, 10);
      const b = card.querySelector('b');
      if (b && !b.dataset.fx) countUp(b);
    });
    // realtime stats: tilt only
    document.querySelectorAll('.app.admin .rt-stats .stat').forEach(c => tilt(c, 8));
    // user dashboard metric cards
    document.querySelectorAll('.app.user .grid.four:not(.verify-grid) > .card').forEach(card => {
      tilt(card, 9);
      const m = card.querySelector('.metric');
      if (m && !m.dataset.fx) countUp(m);
    });
  }

  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; apply(); });
  }

  document.addEventListener('DOMContentLoaded', () => {
    const main = document.getElementById('main');
    if (!main) return;
    new MutationObserver(schedule).observe(main, { childList: true, subtree: true });
    schedule();
  });
})();
