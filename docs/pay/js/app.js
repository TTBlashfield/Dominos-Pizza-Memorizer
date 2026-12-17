// Pay Tracker: screens. Data lives in this browser's localStorage only.
import {
  parseTimesheet, mergeShifts, shiftHours, rateOn, periodFor, payPeriods, taxYearOf, taxYearSummary,
  taxYearLabel, todayISO, money, fmtHours, fmtDate, FREQUENCIES, round2, TAX_RUK,
} from './pay.js';

const KEY = 'paytracker-v1';
const VERSION = '1.0.0';

// ---------- data ----------

const newId = () => Math.random().toString(36).slice(2, 10);
const newPerson = (name) => ({ id: newId(), name, rates: [], frequency: 'weekly', anchor: '', shifts: [], payslips: [] });

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && Array.isArray(d.people) && d.people.length) return d;
  } catch { /* fall through */ }
  const p = newPerson('Me');
  return { version: 1, people: [p], currentId: p.id };
}
let data = load();
const save = () => localStorage.setItem(KEY, JSON.stringify(data));
const me = () => data.people.find((p) => p.id === data.currentId) || data.people[0];

// ---------- view state ----------

const state = {
  tab: 'hours',
  preview: null, // { shifts, skipped } from a paste
  editingSlip: null, // periodStart being edited
  taxYear: taxYearOf(todayISO()),
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const numOrNull = (v) => (v === '' || v == null || !Number.isFinite(+v) ? null : +v);
const $ = (sel) => document.querySelector(sel);

function toast(msg) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div');
  t.className = 'toast';
  t.setAttribute('role', 'status');
  t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), 2600);
}

// ---------- frame ----------

const TABS = [
  ['hours', '🕒', 'Hours'],
  ['pay', '💷', 'Payslips'],
  ['tax', '🧾', 'Tax year'],
  ['settings', '⚙️', 'Settings'],
];

function render() {
  const p = me();
  const scrollTop = $('.scroll')?.scrollTop ?? 0;
  const sameTab = render.lastTab === state.tab;
  render.lastTab = state.tab;
  $('#app').innerHTML = `
    <header class="bar"><div class="bar-in">
      <div class="bar-title">Pay Tracker</div>
      <label class="visually-hidden" for="who">Whose pay</label>
      <select id="who" data-change="switch-person" aria-label="Whose pay">
        ${data.people.map((x) => `<option value="${x.id}" ${x.id === p.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}
      </select>
    </div></header>
    <main class="scroll"><div class="page">${VIEWS[state.tab](p)}</div></main>
    <nav class="tabs">${TABS.map(([id, ic, label]) => `
      <button class="tab" data-action="tab" data-tab="${id}" ${state.tab === id ? 'aria-current="page"' : ''}><span class="ic" aria-hidden="true">${ic}</span>${label}</button>`).join('')}
    </nav>`;
  if (sameTab) $('.scroll').scrollTop = scrollTop;
}

function setupNeeded(p) {
  const missing = [];
  if (!p.rates.length) missing.push('your hourly rate');
  if (!p.anchor) missing.push('when a pay period starts');
  if (!missing.length) return '';
  return `<div class="card warn"><b>Set up first:</b> add ${missing.join(' and ')} in
    <button class="btn-quiet btn" data-action="tab" data-tab="settings">Settings</button></div>`;
}

// ---------- Hours ----------

function viewHours(p) {
  const today = todayISO();
  let current = '';
  if (p.anchor) {
    const per = periodFor(today, p.frequency, p.anchor);
    const found = payPeriods(p).find((x) => x.start === per.start);
    current = `<div class="card"><h2>This pay period</h2>
      <p class="muted small">${fmtDate(per.start)} – ${fmtDate(per.end)}</p>
      <div class="stats">
        <div class="stat"><b>${fmtHours(found ? found.hours : 0)}</b><span>Hours</span></div>
        <div class="stat"><b>${money(found ? found.expected : 0)}</b><span>Should be paid (before tax)</span></div>
      </div></div>`;
  }

  const preview = state.preview ? `
    <div class="card ${state.preview.shifts.length ? '' : 'bad'}">
      <h2>Found ${state.preview.shifts.length} shift${state.preview.shifts.length === 1 ? '' : 's'}</h2>
      ${state.preview.shifts.length ? `<ul class="list">${state.preview.shifts.map((s) => shiftRow(s, p, false)).join('')}</ul>
        <p class="small muted">Check these match the website before adding. Shifts you already have are skipped.</p>` :
        '<p>No dates with times or hours were found. Try copying the table again, or add shifts by hand below.</p>'}
      ${state.preview.skipped.length ? `<details><summary class="small">${state.preview.skipped.length} line${state.preview.skipped.length === 1 ? '' : 's'} not used</summary>
        <ul class="small muted">${state.preview.skipped.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></details>` : ''}
      <div class="row">
        ${state.preview.shifts.length ? '<button class="btn btn-primary" data-action="import-add">Add these shifts</button>' : ''}
        <button class="btn" data-action="import-cancel">Cancel</button>
      </div>
    </div>` : '';

  const byPeriod = p.anchor ? payPeriods(p).filter((x) => x.shifts.length) : [{ shifts: p.shifts, start: null }];
  const list = p.shifts.length ? byPeriod.map((per) => `
    <div class="card">
      ${per.start ? `<div class="row"><h2 class="grow">${fmtDate(per.start)} – ${fmtDate(per.end)}</h2><span class="num"><b>${fmtHours(per.hours)}</b></span></div>` : '<h2>Shifts</h2>'}
      <ul class="list">${per.shifts.slice().reverse().map((s) => shiftRow(s, p, true)).join('')}</ul>
    </div>`).join('') : '<p class="muted">No shifts yet.</p>';

  return `${setupNeeded(p)}${current}
    <div class="card">
      <h2>Paste your hours</h2>
      <p class="small muted">Open the Domino's hours page, select the table of shifts and copy it, then paste it here.
        Pay Tracker can't sign in to the Domino's site for you, so copy and paste is how the hours get in.</p>
      <textarea id="paste" placeholder="e.g.&#10;Mon 15/12/2025  17:00  23:30  6.00&#10;Tue 16/12/2025  5pm - 11pm"></textarea>
      <div class="row"><button class="btn btn-primary" data-action="import-read">Read hours</button></div>
    </div>
    ${preview}
    <details class="card"><summary>Add a shift by hand</summary>
      <div class="form">
        <label>Date<input type="date" id="s-date" value="${today}"></label>
        <label>Start<input type="time" id="s-start"></label>
        <label>Finish<input type="time" id="s-end"></label>
        <label>Unpaid break (min)<input type="number" inputmode="numeric" id="s-break" min="0" value="0"></label>
        <label>…or just hours<input type="number" inputmode="decimal" step="0.01" id="s-hours" placeholder="e.g. 6.5"></label>
      </div>
      <div class="row"><button class="btn btn-primary" data-action="shift-add">Add shift</button></div>
    </details>
    ${list}`;
}

function shiftRow(s, p, deletable) {
  const rate = rateOn(p.rates, s.date);
  const times = s.start ? `${s.start}–${s.end}${s.breakMin ? ` · ${s.breakMin}m break` : ''}` : 'hours only';
  return `<li>
    <div class="grow"><b>${fmtDate(s.date)}</b><div class="small muted">${times}</div></div>
    <div class="num">${fmtHours(s.hours)}<div class="small muted">${rate === null ? 'no rate' : money(s.hours * rate)}</div></div>
    ${deletable ? `<button class="btn btn-quiet" data-action="shift-del" data-key="${esc(s.date + '|' + (s.start || '') + '|' + s.hours)}" aria-label="Delete shift">✕</button>` : ''}
  </li>`;
}

// ---------- Payslips ----------

function viewPay(p) {
  if (!p.anchor || !p.rates.length) return setupNeeded(p);
  const periods = payPeriods(p);
  if (!periods.length) return '<p class="muted">Add some hours first. Each pay period then shows here, with what you should be paid.</p>';
  const flagged = periods.filter((x) => x.check.status === 'under').length;
  return `${flagged ? `<div class="card bad"><b>${flagged} payslip${flagged === 1 ? '' : 's'} paid less than your hours.</b> Show your manager the shifts for that period.</div>` : ''}
    <p class="small muted">Enter what your payslip says for each period. Pay Tracker flags anything that doesn't match your hours.</p>
    ${periods.map((x) => periodCard(x, p)).join('')}`;
}

const STATUS = { ok: ['ok', 'Matches'], under: ['under', 'Underpaid'], over: ['over', 'Overpaid'], none: ['', 'No payslip'] };

function periodCard(x, p) {
  const [cls, label] = STATUS[x.check.status];
  const slip = x.payslip || {};
  const editing = state.editingSlip === x.start;
  const v = (n) => (slip[n] ?? '');
  return `<div class="card" id="per-${x.start}">
    <div class="row"><h2 class="grow">${fmtDate(x.start)} – ${fmtDate(x.end)}</h2><span class="badge ${cls}">${label}</span></div>
    <table class="sum">
      <tr><td>Hours logged</td><td>${fmtHours(x.hours)}</td></tr>
      <tr><td>Should be paid (before tax)</td><td>${x.missingRate ? 'add a rate for these dates' : money(x.expected)}</td></tr>
      ${x.payslip && slip.hoursPaid != null ? `<tr><td>Payslip hours</td><td>${fmtHours(slip.hoursPaid)}</td></tr>` : ''}
      ${x.payslip && slip.grossPaid != null ? `<tr><td>Payslip gross</td><td>${money(slip.grossPaid)}</td></tr>` : ''}
      ${x.payslip && slip.taxPaid != null ? `<tr><td>Tax taken</td><td>${money(slip.taxPaid)}</td></tr>` : ''}
    </table>
    ${x.check.issues?.length ? `<ul class="issues">${x.check.issues.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}
    ${editing ? `<div class="form">
        <label>Pay date<input type="date" id="p-date" value="${esc(v('payDate'))}"></label>
        <label>Hours paid<input type="number" inputmode="decimal" step="0.01" id="p-hours" value="${esc(v('hoursPaid'))}"></label>
        <label>Gross pay £<input type="number" inputmode="decimal" step="0.01" id="p-gross" value="${esc(v('grossPaid'))}"></label>
        <label>Tax (PAYE) £<input type="number" inputmode="decimal" step="0.01" id="p-tax" value="${esc(v('taxPaid'))}"></label>
        <label>National Insurance £<input type="number" inputmode="decimal" step="0.01" id="p-ni" value="${esc(v('niPaid'))}"></label>
      </div>
      <div class="row">
        <button class="btn btn-primary" data-action="slip-save" data-start="${x.start}">Save payslip</button>
        <button class="btn" data-action="slip-cancel">Cancel</button>
        ${x.payslip ? `<button class="btn btn-danger" data-action="slip-del" data-start="${x.start}">Remove</button>` : ''}
      </div>` :
      `<div class="row"><button class="btn" data-action="slip-edit" data-start="${x.start}">${x.payslip ? 'Edit payslip' : 'Enter payslip'}</button></div>`}
  </div>`;
}

// ---------- Tax year ----------

function viewTax(p) {
  if (!p.anchor || !p.rates.length) return setupNeeded(p);
  const years = new Set([taxYearOf(todayISO())]);
  for (const s of p.shifts) years.add(taxYearOf(s.date));
  for (const s of p.payslips) if (s.payDate) years.add(taxYearOf(s.payDate));
  const sorted = [...years].sort((a, b) => b - a);
  if (!years.has(state.taxYear)) state.taxYear = sorted[0];
  const t = taxYearSummary(p, state.taxYear);

  let verdict;
  if (!t.periods) {
    verdict = '<div class="card"><p>No pay in this tax year yet.</p></div>';
  } else if (!t.taxKnown) {
    verdict = `<div class="card warn"><b>Enter the tax from each payslip</b> (Payslips tab) to see whether you're due money back.
      So far: ${money(t.taxPaid)} tax entered${t.underAllowance ? `, and your pay is under the ${money(TAX_RUK.personalAllowance)} tax-free allowance, so no tax should be due for the year` : ''}.</div>`;
  } else if (t.difference > 0.5) {
    verdict = `<div class="card good"><h2>You may be owed ${money(t.difference)}</h2>
      <p>${t.underAllowance ? `You earned under the ${money(TAX_RUK.personalAllowance)} tax-free allowance, so you shouldn't pay income tax for the year` : 'More tax was taken than is due on your pay'}.</p>
      <p class="small">${t.finished ? 'HMRC usually sends a P800 letter by the end of November and repays it. You can also check and claim in your HMRC online account or the HMRC app (search "claim a tax refund" on gov.uk). If you\'ve left the job and haven\'t started another, you can claim with form P50 without waiting.' : `This is the picture so far. The final figure is at the end of the tax year on ${fmtDate(t.end, { day: 'numeric', month: 'long', year: 'numeric' })}. PAYE often evens itself out during the year, so a refund now may shrink.`}</p></div>`;
  } else if (t.difference < -0.5) {
    verdict = `<div class="card bad"><h2>You may have paid ${money(-t.difference)} too little</h2>
      <p class="small">Usually caused by a wrong tax code or a second job. HMRC normally collects it through next year's tax code. Check your tax code in the HMRC app.</p></div>`;
  } else {
    verdict = `<div class="card good"><h2>Your tax looks right</h2><p class="small">${t.underAllowance && !t.taxDue ? `You're under the ${money(TAX_RUK.personalAllowance)} allowance and no tax was taken, so there's nothing to claim.` : 'The tax taken matches what is due on your pay.'}</p></div>`;
  }

  return `<div class="row"><label class="field grow">Tax year (6 April – 5 April)
      <select data-change="tax-year">${sorted.map((y) => `<option value="${y}" ${y === state.taxYear ? 'selected' : ''}>${taxYearLabel(y)}${y === taxYearOf(todayISO()) ? ' (this year)' : ''}</option>`).join('')}</select>
    </label></div>
    ${verdict}
    <div class="card"><h2>${t.label}${t.finished ? '' : ' so far'}</h2>
      <table class="sum">
        <tr><td>Pay periods</td><td>${t.periods}</td></tr>
        <tr><td>Total pay before tax</td><td>${money(t.gross)}</td></tr>
        <tr><td>Tax-free allowance</td><td>${money(t.allowance)}</td></tr>
        ${t.taxLines.map((l) => `<tr><td>${esc(l.name)} on ${money(l.amount)}</td><td>${money(l.tax)}</td></tr>`).join('')}
        <tr class="total"><td>Income tax due</td><td>${money(t.taxDue)}</td></tr>
        <tr><td>Income tax taken (payslips)</td><td>${money(t.taxPaid)}</td></tr>
        ${t.niPaid ? `<tr><td>National Insurance taken</td><td>${money(t.niPaid)}</td></tr>` : ''}
      </table>
      ${t.estimated ? `<p class="small muted">${t.estimated} period${t.estimated === 1 ? ' has' : 's have'} no payslip gross, so the hours × rate figure is used.</p>` : ''}
    </div>
    <div class="card hint small">
      <b>What this assumes.</b> England, Wales or Northern Ireland rates (Scotland's are different), this is your only job,
      a standard tax code (1257L) and no other income or student loan. It's an estimate, not tax advice.
      National Insurance is worked out per pay period, not for the year, so it isn't refunded at year end.
    </div>`;
}

// ---------- Settings ----------

function viewSettings(p) {
  const rates = p.rates.slice().sort((a, b) => b.from.localeCompare(a.from));
  return `<div class="card"><h2>Person</h2>
      <p class="small muted">Each person has their own hours, rate and payslips. Switch at the top.</p>
      <div class="form">
        <label class="full">Name<input id="name" value="${esc(p.name)}" data-change="rename"></label>
      </div>
      <div class="row">
        <button class="btn" data-action="person-add">Add a person</button>
        ${data.people.length > 1 ? `<button class="btn btn-danger" data-action="person-del">Delete ${esc(p.name)}</button>` : ''}
      </div>
    </div>
    <div class="card"><h2>Hourly rate</h2>
      <p class="small muted">Add a new line when your rate goes up (usually 1 April), so older shifts keep the old rate.</p>
      ${rates.length ? `<ul class="list">${rates.map((r) => `<li><div class="grow">From ${fmtDate(r.from, { day: 'numeric', month: 'short', year: 'numeric' })}</div>
        <div class="num"><b>${money(r.rate)}</b>/h</div>
        <button class="btn btn-quiet" data-action="rate-del" data-from="${r.from}" aria-label="Delete rate">✕</button></li>`).join('')}</ul>` : ''}
      <div class="form">
        <label>From<input type="date" id="r-from" value="${rates.length ? todayISO() : '2000-01-01'}"></label>
        <label>£ per hour<input type="number" inputmode="decimal" step="0.01" id="r-rate"></label>
      </div>
      <div class="row"><button class="btn btn-primary" data-action="rate-add">Add rate</button></div>
    </div>
    <div class="card"><h2>Pay periods</h2>
      <p class="small muted">How often you're paid, and the first day of any one pay period (look at the dates on a payslip).</p>
      <div class="form">
        <label>Paid<select id="freq" data-change="freq">${Object.entries(FREQUENCIES).map(([k, v]) => `<option value="${k}" ${p.frequency === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>A period starts on<input type="date" id="anchor" value="${esc(p.anchor)}" data-change="anchor"></label>
      </div>
    </div>
    <div class="card"><h2>Backup</h2>
      <p class="small muted">Everything is saved in this browser on this device only. Nothing is sent anywhere.
        Save a backup now and then, and to move to a new phone.</p>
      <div class="row">
        <button class="btn" data-action="export">Save backup file</button>
        <label class="btn">Restore backup<input type="file" accept=".json,application/json" data-change="import" hidden></label>
      </div>
    </div>
    <div class="card"><h2>Delete</h2>
      <div class="row">
        <button class="btn btn-danger" data-action="clear-shifts">Delete ${esc(p.name)}'s shifts and payslips</button>
      </div>
    </div>
    <p class="small muted">Pay Tracker ${VERSION}</p>`;
}

const VIEWS = { hours: viewHours, pay: viewPay, tax: viewTax, settings: viewSettings };

// ---------- actions ----------

const val = (id) => document.getElementById(id)?.value ?? '';

const ACTIONS = {
  tab: (el) => { state.tab = el.dataset.tab; state.editingSlip = null; },
  'import-read': () => {
    const text = val('paste');
    if (!text.trim()) return toast('Paste your hours first');
    state.preview = parseTimesheet(text, { today: todayISO() });
  },
  'import-add': () => {
    const p = me();
    const r = mergeShifts(p.shifts, state.preview.shifts);
    p.shifts = r.shifts;
    save();
    state.preview = null;
    toast(`Added ${r.added} shift${r.added === 1 ? '' : 's'}${r.duplicates ? `, skipped ${r.duplicates} already there` : ''}`);
  },
  'import-cancel': () => { state.preview = null; },
  'shift-add': () => {
    const date = val('s-date');
    const start = val('s-start');
    const end = val('s-end');
    const breakMin = Math.max(0, +val('s-break') || 0);
    const just = numOrNull(val('s-hours'));
    if (!date) return toast('Pick a date');
    let shift;
    if (start && end) shift = { date, start, end, breakMin, hours: shiftHours(start, end, breakMin) };
    else if (just && just > 0 && just <= 24) shift = { date, start: null, end: null, breakMin: 0, hours: round2(just) };
    else return toast('Enter a start and finish time, or the hours');
    const p = me();
    const r = mergeShifts(p.shifts, [shift]);
    if (!r.added) return toast('That shift is already there');
    p.shifts = r.shifts;
    save();
    toast(`Added ${fmtHours(shift.hours)} on ${fmtDate(date)}`);
  },
  'shift-del': (el) => {
    const p = me();
    const i = p.shifts.findIndex((s) => `${s.date}|${s.start || ''}|${s.hours}` === el.dataset.key);
    if (i >= 0 && confirm(`Delete the shift on ${fmtDate(p.shifts[i].date)}?`)) { p.shifts.splice(i, 1); save(); }
  },
  'slip-edit': (el) => { state.editingSlip = el.dataset.start; },
  'slip-cancel': () => { state.editingSlip = null; },
  'slip-save': (el) => {
    const p = me();
    const slip = {
      periodStart: el.dataset.start,
      payDate: val('p-date') || null,
      hoursPaid: numOrNull(val('p-hours')),
      grossPaid: numOrNull(val('p-gross')),
      taxPaid: numOrNull(val('p-tax')),
      niPaid: numOrNull(val('p-ni')),
    };
    p.payslips = p.payslips.filter((s) => s.periodStart !== slip.periodStart).concat(slip);
    save();
    state.editingSlip = null;
    toast('Payslip saved');
  },
  'slip-del': (el) => {
    const p = me();
    p.payslips = p.payslips.filter((s) => s.periodStart !== el.dataset.start);
    save();
    state.editingSlip = null;
  },
  'rate-add': () => {
    const from = val('r-from');
    const rate = numOrNull(val('r-rate'));
    if (!from || !rate || rate <= 0) return toast('Enter a date and a rate');
    const p = me();
    p.rates = p.rates.filter((r) => r.from !== from).concat({ from, rate: round2(rate) });
    save();
    toast(`Rate ${money(rate)}/h from ${fmtDate(from)}`);
  },
  'rate-del': (el) => {
    const p = me();
    p.rates = p.rates.filter((r) => r.from !== el.dataset.from);
    save();
  },
  'person-add': () => {
    const name = prompt('Name');
    if (!name || !name.trim()) return;
    const p = newPerson(name.trim());
    // A new person usually has the same pay pattern; copy it to save typing.
    p.frequency = me().frequency;
    p.anchor = me().anchor;
    data.people.push(p);
    data.currentId = p.id;
    save();
  },
  'person-del': () => {
    const p = me();
    if (!confirm(`Delete ${p.name} and all their hours and payslips?`)) return;
    data.people = data.people.filter((x) => x.id !== p.id);
    data.currentId = data.people[0].id;
    save();
  },
  'clear-shifts': () => {
    const p = me();
    if (!confirm(`Delete all of ${p.name}'s shifts and payslips? Rates and settings stay.`)) return;
    p.shifts = [];
    p.payslips = [];
    save();
  },
  export: () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `pay-tracker-backup-${todayISO()}.json`;
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  },
};

const CHANGES = {
  'switch-person': (el) => { data.currentId = el.value; save(); state.preview = null; state.editingSlip = null; },
  rename: (el) => { if (el.value.trim()) { me().name = el.value.trim(); save(); } },
  freq: (el) => { me().frequency = el.value; save(); },
  anchor: (el) => { me().anchor = el.value; save(); },
  'tax-year': (el) => { state.taxYear = +el.value; },
  import: async (el) => {
    const file = el.files[0];
    if (!file) return;
    try {
      const d = JSON.parse(await file.text());
      if (!Array.isArray(d.people) || !d.people.length) throw new Error('not a Pay Tracker backup');
      if (!confirm('Replace everything here with this backup?')) return;
      data = d;
      if (!data.people.some((p) => p.id === data.currentId)) data.currentId = data.people[0].id;
      save();
      toast('Backup restored');
    } catch (e) {
      toast(`Couldn't restore: ${e.message}`);
    }
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  ACTIONS[el.dataset.action](el);
  render();
});
document.addEventListener('change', async (e) => {
  const el = e.target.closest('[data-change]');
  if (!el) return;
  await CHANGES[el.dataset.change](el);
  render();
});

render();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {});
}
