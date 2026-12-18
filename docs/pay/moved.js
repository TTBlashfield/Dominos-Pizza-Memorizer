// "Pay Tracker has moved". Tidies up after the old app that used to live here:
// - removes its offline copy and service worker (sw.js does the same when the old app is opened;
//   this covers a phone where this page loaded without it). Never Makeline's.
// - lets people save or delete the hours and payslips it kept in this browser.
'use strict';

(() => {
  const OLD_KEY = 'paytracker-v1';
  const here = new URL('./', location.href).href;

  if ('serviceWorker' in navigator) {
    // Only the worker registered for this folder. Makeline's own worker covers the folder above.
    navigator.serviceWorker.getRegistrations()
      .then((regs) => Promise.all(regs.filter((r) => r.scope === here).map((r) => r.unregister())))
      .catch(() => {});
  }
  if ('caches' in self) {
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('paytracker-')).map((k) => caches.delete(k))))
      .catch(() => {});
  }

  let saved = null;
  try { saved = localStorage.getItem(OLD_KEY); } catch { /* storage blocked */ }
  if (!saved || !worthKeeping(saved)) return;

  const section = document.getElementById('old-data');
  const status = document.getElementById('status');
  section.hidden = false;

  document.getElementById('save').addEventListener('click', () => {
    let text = saved;
    try { text = JSON.stringify(JSON.parse(saved), null, 2); } catch { /* keep it as it was */ }
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `pay-tracker-backup-${localDate(new Date())}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    status.textContent = 'Saved. Look in Downloads (on iPhone, the Files app).';
  });

  document.getElementById('delete').addEventListener('click', () => {
    if (!confirm('Delete the old Pay Tracker hours and payslips from this phone? This can’t be undone.')) return;
    try { localStorage.removeItem(OLD_KEY); } catch { /* storage blocked */ }
    section.hidden = true;
    status.textContent = 'Deleted from this phone.';
  });

  // The old app saved an empty "Me" as soon as it was opened. Only offer what someone typed in.
  function worthKeeping(text) {
    try {
      const d = JSON.parse(text);
      const people = Array.isArray(d && d.people) ? d.people : [];
      return people.some((p) => p && ['shifts', 'payslips', 'rates'].some((k) => Array.isArray(p[k]) && p[k].length));
    } catch {
      return true; // can't read it, so offer it anyway
    }
  }

  function localDate(d) {
    const two = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  }
})();
