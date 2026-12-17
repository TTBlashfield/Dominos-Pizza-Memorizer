// Pay Tracker: the sums. No DOM here, so the unit tests can run it in Node.
//
// Dates are 'YYYY-MM-DD' strings and times 'HH:MM' (24h). Money is in pounds, rounded to pence
// only when shown or compared.

// ---------- dates ----------

const pad = (n) => String(n).padStart(2, '0');
const MS_DAY = 86400000;

export const toDays = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / MS_DAY);
};
export const fromDays = (n) => {
  const t = new Date(n * MS_DAY);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};
export const addDays = (iso, n) => fromDays(toDays(iso) + n);

export function isValidDate(y, m, d) {
  if (!(y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1)) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}
const iso = (y, m, d) => (isValidDate(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null);

export function addMonths(isoDate, n) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${pad(nm)}-${pad(Math.min(d, last))}`;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthIndex = (word) => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;

// ---------- reading pasted hours ----------

const DATE_PATTERNS = [
  // 2025-12-15
  { re: /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/, make: (m) => [+m[1], +m[2], +m[3]] },
  // 15/12/2025, 15.12.25, 15-12-2025 (UK order: day first)
  { re: /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/, make: (m) => [m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]] },
  // 15 Dec 2025, 15th December, Mon 15 Dec
  { re: /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?(?:\s+(\d{4}))?/i, make: (m, y) => [m[3] ? +m[3] : y, monthIndex(m[2]), +m[1], !m[3]] },
  // Dec 15 2025, December 15th
  { re: /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b,?(?:\s+(\d{4}))?/i, make: (m, y) => [m[3] ? +m[3] : y, monthIndex(m[1]), +m[2], !m[3]] },
  // 15/12 (no year)
  { re: /\b(\d{1,2})\/(\d{1,2})\b(?![/.:\d])/, make: (m, y) => [y, +m[2], +m[1], true] },
];

/**
 * Finds a date in a line. Returns { date, rest } (rest = the line without the date) or null.
 * A date written without a year gets `defaultYear`, or, when `today` is given, the year that
 * puts it no more than a month ahead of today (so December shifts pasted in January are last year's).
 */
export function findDate(line, defaultYear, today = null) {
  for (const { re, make } of DATE_PATTERNS) {
    const m = re.exec(line);
    if (!m) continue;
    const [y, mo, d, noYear] = make(m, today ? +today.slice(0, 4) : defaultYear);
    let date = iso(y, mo, d);
    if (date && noYear && today && date > addDays(today, 31)) date = iso(y - 1, mo, d);
    if (date) return { date, rest: line.slice(0, m.index) + ' ' + line.slice(m.index + m[0].length) };
  }
  return null;
}

/** Every clock time in a line, as minutes after midnight: 17:00, 5:30pm, 5pm, 17.30. */
export function findTimes(line) {
  const out = [];
  const re = /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\b/gi;
  for (const m of line.matchAll(re)) {
    const hasMinutes = m[2] !== undefined;
    const ampm = m[3] && m[3].toLowerCase();
    if (!hasMinutes && !ampm) continue; // a bare number isn't a time
    let h = +m[1];
    const min = hasMinutes ? +m[2] : 0;
    if (min > 59 || h > 23 || (ampm && (h < 1 || h > 12))) continue;
    if (ampm === 'pm' && h !== 12) h += 12;
    if (ampm === 'am' && h === 12) h = 0;
    // "6.50" right before "hrs"/"hours" is a number of hours, not a time.
    if (m[0].includes('.') && /^\s*h(?:ou)?rs?\b/i.test(line.slice(m.index + m[0].length))) continue;
    out.push({ min: h * 60 + min, index: m.index, text: m[0] });
  }
  return out;
}

const toHHMM = (min) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;
export const hhmmToMin = (t) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

/** Break minutes written in a line: "break 30", "30 min break", "Break: 0:30", "unpaid break 0.5h". */
function findBreak(line) {
  let m = /break[^\d]{0,12}(\d{1,2}):(\d{2})/i.exec(line);
  if (m) return +m[1] * 60 + +m[2];
  m = /break[^\d]{0,12}(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?)\b/i.exec(line);
  if (m) return Math.round(+m[1] * 60);
  m = /break[^\d]{0,12}(\d{1,3})\b/i.exec(line) || /(\d{1,3})\s*(?:m|mins?|minutes?)\s*(?:unpaid\s*)?break/i.exec(line);
  if (m) return +m[1];
  return 0;
}

/** A number of hours written in a line: "6.5", "6.50 hrs", "6h 30m", "Hours: 6:30". */
function findHours(line) {
  let m = /\b(\d{1,2})\s*h(?:rs?|ours?)?\s*(\d{1,2})\s*m/i.exec(line);
  if (m) return +m[1] + +m[2] / 60;
  m = /hours?[^\d]{0,6}(\d{1,2}):(\d{2})\b/i.exec(line);
  if (m) return +m[1] + +m[2] / 60;
  m = /\b(\d{1,2}(?:\.\d{1,2})?)\s*(?:h|hrs?|hours?)\b/i.exec(line) || /\b(\d{1,2}\.\d{1,2})\b/.exec(line);
  if (m && +m[1] > 0 && +m[1] <= 24) return +m[1];
  return null;
}

/**
 * Reads shifts out of text copied from a hours/timesheet page. It is forgiving on purpose:
 * one shift per line, or a date line followed by a times line. Lines it can't use are
 * returned in `skipped` so they can be shown.
 *
 * Returns { shifts: [{ date, start, end, breakMin, hours }], skipped: [line] }.
 * start/end are null when only a number of hours was given.
 */
export function parseTimesheet(text, { defaultYear = new Date().getFullYear(), today = null } = {}) {
  const shifts = [];
  const skipped = [];
  let pendingDate = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line) continue;
    const found = findDate(line, defaultYear, today);
    const rest = found ? found.rest : line;
    const date = found ? found.date : pendingDate;
    const shift = date && readShift(rest);
    if (shift) {
      shifts.push({ date, ...shift });
      pendingDate = null;
    } else if (found) {
      pendingDate = found.date; // the times may be on the next line
    } else if (/\d/.test(line)) {
      skipped.push(raw.trim());
    }
  }
  return { shifts, skipped };
}

function readShift(rest) {
  const breakMin = findBreak(rest);
  const times = findTimes(rest.replace(/break[^\d]{0,12}\d{1,2}:\d{2}/i, ' '));
  if (times.length >= 2) {
    const start = times[0].min;
    let end = times[1].min;
    if (end <= start) end += 24 * 60; // past midnight
    // If the line also shows an hours total (e.g. a "Hours 6.00" column), that is what you're
    // paid for, so it wins and any gap is taken as an unpaid break.
    const after = rest.slice(times[1].index + times[1].text.length).replace(/break[^\d]{0,12}\d+(?:[:.]\d+)?/i, ' ');
    const stated = /\b(\d{1,2}\.\d{1,2})\b/.exec(after) || /\b(\d{1,2})\s*h(?:rs?|ours?)?\b/i.exec(after);
    const span = end - start;
    if (stated && +stated[1] > 0 && +stated[1] * 60 <= span) {
      const hours = round2(+stated[1]);
      return { start: toHHMM(start), end: toHHMM(end), breakMin: Math.round(span - hours * 60), hours };
    }
    const hours = Math.max(0, (span - breakMin) / 60);
    return { start: toHHMM(start), end: toHHMM(end), breakMin, hours: round2(hours) };
  }
  const hours = findHours(rest.replace(/break.*$/i, ''));
  if (hours !== null) return { start: null, end: null, breakMin: 0, hours: round2(hours) };
  return null;
}

export const round2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;

/** Hours for a shift typed in by hand. */
export function shiftHours(start, end, breakMin = 0) {
  const s = hhmmToMin(start);
  let e = hhmmToMin(end);
  if (e <= s) e += 24 * 60;
  return round2(Math.max(0, (e - s - breakMin) / 60));
}

/** Key used to spot the same shift imported twice. */
export const shiftKey = (s) => `${s.date}|${s.start || ''}|${s.end || ''}|${s.start ? '' : s.hours}`;

/** Adds new shifts, skipping ones already there. Returns { shifts, added, duplicates }. */
export function mergeShifts(existing, incoming) {
  const seen = new Set(existing.map(shiftKey));
  const out = existing.slice();
  let added = 0;
  let duplicates = 0;
  for (const s of incoming) {
    const k = shiftKey(s);
    if (seen.has(k)) { duplicates++; continue; }
    seen.add(k);
    out.push(s);
    added++;
  }
  out.sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')));
  return { shifts: out, added, duplicates };
}

// ---------- rates ----------

/** The hourly rate that applies on a date. rates: [{ from: 'YYYY-MM-DD', rate }]. */
export function rateOn(rates, date) {
  let best = null;
  for (const r of rates) if (r.from <= date && (!best || r.from > best.from)) best = r;
  return best ? best.rate : null;
}

// ---------- pay periods ----------

export const FREQUENCIES = {
  weekly: 'Weekly',
  fortnightly: 'Every 2 weeks',
  fourweekly: 'Every 4 weeks',
  monthly: 'Monthly',
};

/** The pay period a date falls in, given one known period start (`anchor`). */
export function periodFor(date, frequency, anchor) {
  if (frequency === 'monthly') {
    // Count whole months from the anchor, then step to the period that holds the date.
    const [ay, am] = anchor.split('-').map(Number);
    const [dy, dm] = date.split('-').map(Number);
    let k = (dy - ay) * 12 + (dm - am);
    while (addMonths(anchor, k) > date) k--;
    while (addMonths(anchor, k + 1) <= date) k++;
    const start = addMonths(anchor, k);
    return { start, end: addDays(addMonths(anchor, k + 1), -1) };
  }
  const len = { weekly: 7, fortnightly: 14, fourweekly: 28 }[frequency];
  if (!len) throw new Error(`Unknown pay frequency: ${frequency}`);
  const offset = Math.floor((toDays(date) - toDays(anchor)) / len);
  const start = addDays(anchor, offset * len);
  return { start, end: addDays(start, len - 1) };
}

/**
 * Groups shifts into pay periods and works out what each should pay.
 * payslips: [{ periodStart, payDate?, hoursPaid?, grossPaid?, taxPaid?, niPaid? }].
 * Returns newest first: [{ start, end, shifts, hours, expected, missingRate, payslip, check }].
 */
export function payPeriods(person) {
  const { shifts = [], rates = [], frequency = 'weekly', anchor, payslips = [] } = person;
  if (!anchor) return [];
  const map = new Map();
  const get = (p) => {
    if (!map.has(p.start)) map.set(p.start, { ...p, shifts: [], hours: 0, expected: 0, missingRate: false });
    return map.get(p.start);
  };
  for (const s of shifts) {
    const p = get(periodFor(s.date, frequency, anchor));
    p.shifts.push(s);
    p.hours += s.hours;
    const rate = rateOn(rates, s.date);
    if (rate === null) p.missingRate = true;
    else p.expected += s.hours * rate;
  }
  for (const slip of payslips) get(periodFor(slip.periodStart, frequency, anchor));
  const out = [...map.values()].sort((a, b) => b.start.localeCompare(a.start));
  for (const p of out) {
    p.hours = round2(p.hours);
    p.expected = round2(p.expected);
    p.payslip = payslips.find((x) => x.periodStart === p.start) || null;
    p.check = checkPayslip(p);
  }
  return out;
}

/** How a payslip compares with the hours. Small rounding differences are let through. */
export function checkPayslip(p) {
  const slip = p.payslip;
  if (!slip) return { status: 'none' };
  const issues = [];
  let status = 'ok';
  if (isNum(slip.hoursPaid)) {
    const d = round2(slip.hoursPaid - p.hours);
    if (Math.abs(d) >= 0.1) {
      status = d < 0 ? 'under' : 'over';
      issues.push(`Paid for ${fmtHours(Math.abs(d))} ${d < 0 ? 'fewer' : 'more'} hours than you logged`);
    }
  }
  if (isNum(slip.grossPaid) && !p.missingRate) {
    const d = round2(slip.grossPaid - p.expected);
    if (Math.abs(d) >= 0.5) {
      if (status === 'ok') status = d < 0 ? 'under' : 'over';
      issues.push(`Gross pay is ${money(Math.abs(d))} ${d < 0 ? 'less' : 'more'} than expected`);
    }
  }
  if (!isNum(slip.hoursPaid) && !isNum(slip.grossPaid)) status = 'none';
  return { status, issues };
}

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);

// ---------- tax year ----------

/** UK tax year a date is in, named by its start year: 2026-04-06 to 2027-04-05 is 2026. */
export function taxYearOf(date) {
  const [y] = date.split('-').map(Number);
  return date >= `${y}-04-06` ? y : y - 1;
}
export const taxYearLabel = (y) => `${y}/${String((y + 1) % 100).padStart(2, '0')}`;
export const taxYearRange = (y) => ({ start: `${y}-04-06`, end: `${y + 1}-04-05` });

/**
 * Income tax rates for England, Wales and Northern Ireland. The allowance and bands have been
 * frozen since 2021/22 and stay frozen until April 2031 (Autumn Budget 2025).
 * Scotland has different bands and is not covered.
 */
export const TAX_RUK = {
  personalAllowance: 12570,
  taperFrom: 100000,
  bands: [
    { upTo: 37700, rate: 0.2, name: 'Basic rate 20%' },
    { upTo: 125140, rate: 0.4, name: 'Higher rate 40%' },
    { upTo: Infinity, rate: 0.45, name: 'Additional rate 45%' },
  ],
};

/** Income tax due on a year's taxable pay (employment income only, standard allowance). */
export function incomeTax(gross, t = TAX_RUK) {
  let allowance = t.personalAllowance;
  if (gross > t.taperFrom) allowance = Math.max(0, allowance - Math.floor((gross - t.taperFrom) / 2));
  const taxable = Math.max(0, gross - allowance);
  // Bands are on taxable income (after the allowance): 0-37,700 at 20%, to 125,140 at 40%, then 45%.
  let lower = 0;
  let tax = 0;
  const lines = [];
  for (const b of t.bands) {
    const inBand = Math.max(0, Math.min(taxable, b.upTo) - lower);
    if (inBand > 0) {
      tax += inBand * b.rate;
      lines.push({ name: b.name, amount: round2(inBand), tax: round2(inBand * b.rate) });
    }
    lower = b.upTo;
    if (taxable <= lower) break;
  }
  return { allowance, taxable: round2(taxable), tax: round2(tax), lines };
}

/**
 * The year-end picture for one tax year: pay (from payslips where entered, otherwise what the
 * hours should have paid), tax due on it and tax actually taken.
 */
export function taxYearSummary(person, year) {
  const { start, end } = taxYearRange(year);
  const periods = payPeriods(person);
  // A period's pay belongs to the tax year it's paid in: the pay date if known, else the period end.
  const inYear = periods.filter((p) => {
    const paid = (p.payslip && p.payslip.payDate) || p.end;
    return paid >= start && paid <= end;
  });
  let gross = 0;
  let taxPaid = 0;
  let niPaid = 0;
  let fromSlips = 0;
  let estimated = 0;
  let taxKnown = true;
  for (const p of inYear) {
    const slip = p.payslip;
    if (slip && isNum(slip.grossPaid)) { gross += slip.grossPaid; fromSlips++; } else { gross += p.expected; estimated++; }
    if (slip && isNum(slip.taxPaid)) taxPaid += slip.taxPaid; else taxKnown = false;
    if (slip && isNum(slip.niPaid)) niPaid += slip.niPaid;
  }
  gross = round2(gross);
  const due = incomeTax(gross);
  const finished = todayISO() > end;
  return {
    year,
    label: taxYearLabel(year),
    start,
    end,
    finished,
    periods: inYear.length,
    fromSlips,
    estimated,
    gross,
    underAllowance: gross <= TAX_RUK.personalAllowance,
    taxDue: due.tax,
    taxLines: due.lines,
    allowance: due.allowance,
    taxPaid: round2(taxPaid),
    taxKnown: taxKnown && inYear.length > 0,
    niPaid: round2(niPaid),
    // positive = you paid too much (refund), negative = you paid too little
    difference: round2(taxPaid - due.tax),
  };
}

export function todayISO(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// ---------- formatting ----------

export const money = (x) => (x < 0 ? '−' : '') + '£' + Math.abs(round2(x)).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function fmtHours(h) {
  const total = Math.round(h * 60);
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  return mm ? `${hh}h ${pad(mm)}m` : `${hh}h`;
}
export function fmtDate(isoDate, opts = { weekday: 'short', day: 'numeric', month: 'short' }) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' });
}
