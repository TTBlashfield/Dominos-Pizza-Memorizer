// Pay Tracker sums: reading pasted hours, pay periods, payslip checks and year-end tax.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTimesheet, findDate, findTimes, shiftHours, mergeShifts, rateOn, periodFor, payPeriods,
  checkPayslip, taxYearOf, incomeTax, taxYearSummary, fmtHours, money,
} from '../../docs/pay/js/pay.js';

test('findDate reads UK and ISO dates, and fills in the year', () => {
  assert.equal(findDate('Mon 15/12/2025', 2024).date, '2025-12-15');
  assert.equal(findDate('15.12.25', 2024).date, '2025-12-15');
  assert.equal(findDate('2025-12-15 shift', 2024).date, '2025-12-15');
  assert.equal(findDate('Monday 15th December', 2025).date, '2025-12-15');
  assert.equal(findDate('Dec 15, 2025', 2024).date, '2025-12-15');
  assert.equal(findDate('15/12 17:00', 2025).date, '2025-12-15');
  assert.equal(findDate('31/02/2025', 2025), null);
  assert.equal(findDate('17:00 - 23:00', 2025), null);
});

test('a date with no year pasted in January is last December, not next', () => {
  assert.equal(findDate('Mon 29 Dec', 0, '2026-01-05').date, '2025-12-29');
  assert.equal(findDate('29/12', 0, '2026-01-05').date, '2025-12-29');
  assert.equal(findDate('Mon 5 Jan', 0, '2026-01-05').date, '2026-01-05');
  assert.equal(findDate('29/12/2026', 0, '2026-01-05').date, '2026-12-29');
});

test('findTimes reads 24h, am/pm and dotted times, but not plain numbers or hour totals', () => {
  assert.deepEqual(findTimes('17:00 - 23:30').map((t) => t.min), [1020, 1410]);
  assert.deepEqual(findTimes('5pm to 11.30pm').map((t) => t.min), [1020, 1410]);
  assert.deepEqual(findTimes('12am 12pm').map((t) => t.min), [0, 720]);
  assert.deepEqual(findTimes('6 deliveries, 6.50 hrs').map((t) => t.min), []);
});

test('parseTimesheet: one shift per line, in several layouts', () => {
  const text = [
    'Date        Start  End    Break  Hours',
    'Mon 15/12/2025  17:00  23:30  30  6.00',
    'Tue 16/12/2025  5pm - 1am',
    '2025-12-18 6.5 hrs',
    'Sat 20 Dec 2025 11:00-15:15 break 0:15',
    'Total 22.50',
  ].join('\n');
  const { shifts, skipped } = parseTimesheet(text, { defaultYear: 2025 });
  assert.deepEqual(shifts, [
    { date: '2025-12-15', start: '17:00', end: '23:30', breakMin: 30, hours: 6 },
    { date: '2025-12-16', start: '17:00', end: '01:00', breakMin: 0, hours: 8 },
    { date: '2025-12-18', start: null, end: null, breakMin: 0, hours: 6.5 },
    { date: '2025-12-20', start: '11:00', end: '15:15', breakMin: 15, hours: 4 },
  ]);
  assert.deepEqual(skipped, ['Total 22.50']);
});

test('parseTimesheet: a date line followed by a times line', () => {
  const { shifts } = parseTimesheet('Friday 19 December\n17:00 – 22:00\n\nSaturday 20 December\nDay off', { defaultYear: 2025 });
  assert.deepEqual(shifts, [{ date: '2025-12-19', start: '17:00', end: '22:00', breakMin: 0, hours: 5 }]);
});

test('parseTimesheet: break written as minutes', () => {
  const { shifts } = parseTimesheet('15/12/2025 16:00 23:00 30 min break', { defaultYear: 2025 });
  assert.equal(shifts[0].hours, 6.5);
  assert.equal(shifts[0].breakMin, 30);
});

test('shiftHours handles breaks and past midnight', () => {
  assert.equal(shiftHours('17:00', '23:30'), 6.5);
  assert.equal(shiftHours('18:00', '02:00', 30), 7.5);
});

test('mergeShifts skips duplicates and keeps date order', () => {
  const a = [{ date: '2025-12-16', start: '17:00', end: '23:00', breakMin: 0, hours: 6 }];
  const b = [
    { date: '2025-12-15', start: '17:00', end: '22:00', breakMin: 0, hours: 5 },
    { date: '2025-12-16', start: '17:00', end: '23:00', breakMin: 0, hours: 6 },
  ];
  const r = mergeShifts(a, b);
  assert.equal(r.added, 1);
  assert.equal(r.duplicates, 1);
  assert.deepEqual(r.shifts.map((s) => s.date), ['2025-12-15', '2025-12-16']);
});

test('rateOn picks the latest rate that has started', () => {
  const rates = [{ from: '2025-04-01', rate: 12.21 }, { from: '2026-04-01', rate: 12.71 }];
  assert.equal(rateOn(rates, '2025-03-31'), null);
  assert.equal(rateOn(rates, '2025-12-01'), 12.21);
  assert.equal(rateOn(rates, '2026-04-01'), 12.71);
});

test('periodFor: weekly, fortnightly, 4-weekly and monthly, before and after the anchor', () => {
  assert.deepEqual(periodFor('2025-12-17', 'weekly', '2025-12-15'), { start: '2025-12-15', end: '2025-12-21' });
  assert.deepEqual(periodFor('2025-12-14', 'weekly', '2025-12-15'), { start: '2025-12-08', end: '2025-12-14' });
  assert.deepEqual(periodFor('2025-12-30', 'fortnightly', '2025-12-15'), { start: '2025-12-29', end: '2026-01-11' });
  assert.deepEqual(periodFor('2026-01-12', 'fourweekly', '2025-12-15'), { start: '2026-01-12', end: '2026-02-08' });
  assert.deepEqual(periodFor('2026-02-10', 'monthly', '2025-12-01'), { start: '2026-02-01', end: '2026-02-28' });
  assert.deepEqual(periodFor('2025-11-30', 'monthly', '2025-12-01'), { start: '2025-11-01', end: '2025-11-30' });
  assert.deepEqual(periodFor('2026-01-20', 'monthly', '2025-12-21'), { start: '2025-12-21', end: '2026-01-20' });
});

const person = () => ({
  rates: [{ from: '2025-04-01', rate: 12 }],
  frequency: 'weekly',
  anchor: '2025-12-15',
  shifts: [
    { date: '2025-12-15', start: '17:00', end: '23:00', breakMin: 0, hours: 6 },
    { date: '2025-12-17', start: '17:00', end: '21:00', breakMin: 0, hours: 4 },
    { date: '2025-12-22', start: '17:00', end: '22:00', breakMin: 0, hours: 5 },
  ],
  payslips: [{ periodStart: '2025-12-15', hoursPaid: 9, grossPaid: 108 }],
});

test('payPeriods totals hours and expected pay, newest first', () => {
  const ps = payPeriods(person());
  assert.deepEqual(ps.map((p) => [p.start, p.hours, p.expected]), [['2025-12-22', 5, 60], ['2025-12-15', 10, 120]]);
  assert.equal(ps[1].check.status, 'under');
  assert.deepEqual(ps[1].check.issues, ['Paid for 1h fewer hours than you logged', 'Gross pay is £12.00 less than expected']);
  assert.equal(ps[0].check.status, 'none');
});

test('checkPayslip lets pennies of rounding through', () => {
  const r = checkPayslip({ hours: 10, expected: 120, missingRate: false, payslip: { hoursPaid: 10, grossPaid: 119.8 } });
  assert.deepEqual(r, { status: 'ok', issues: [] });
});

test('taxYearOf uses 6 April', () => {
  assert.equal(taxYearOf('2026-04-05'), 2025);
  assert.equal(taxYearOf('2026-04-06'), 2026);
});

test('incomeTax: nothing under the allowance, then 20%, 40%, and the taper over £100k', () => {
  assert.equal(incomeTax(12000).tax, 0);
  assert.equal(incomeTax(12570).tax, 0);
  assert.equal(incomeTax(20000).tax, 1486);
  assert.equal(incomeTax(50270).tax, 7540);
  assert.equal(incomeTax(60000).tax, 11432);
  assert.equal(incomeTax(110000).allowance, 7570);
  assert.equal(incomeTax(130000).tax, 7540 + (125140 - 37700) * 0.4 + (130000 - 125140) * 0.45);
});

test('taxYearSummary: refund when tax was taken on pay under the allowance', () => {
  const p = person();
  p.payslips = [
    { periodStart: '2025-12-15', payDate: '2025-12-26', grossPaid: 120, taxPaid: 24 },
    { periodStart: '2025-12-22', payDate: '2026-01-02', grossPaid: 60, taxPaid: 12 },
  ];
  const s = taxYearSummary(p, 2025);
  assert.equal(s.gross, 180);
  assert.equal(s.underAllowance, true);
  assert.equal(s.taxDue, 0);
  assert.equal(s.taxPaid, 36);
  assert.equal(s.difference, 36);
  assert.equal(s.fromSlips, 2);
  assert.equal(s.taxKnown, true);
});

test('taxYearSummary: a period ending after 5 April goes in the next year', () => {
  const p = { ...person(), anchor: '2026-03-30', shifts: [{ date: '2026-04-08', hours: 5, start: null, end: null, breakMin: 0 }], payslips: [] };
  assert.equal(taxYearSummary(p, 2025).periods, 0);
  assert.equal(taxYearSummary(p, 2026).periods, 1);
  assert.equal(taxYearSummary(p, 2026).taxKnown, false);
  // a shift on 1 April is in the week ending 5 April, so the earlier year
  p.shifts[0].date = '2026-04-01';
  assert.equal(taxYearSummary(p, 2025).periods, 1);
});

test('formatting', () => {
  assert.equal(fmtHours(6.5), '6h 30m');
  assert.equal(fmtHours(8), '8h');
  assert.equal(money(1234.5), '£1,234.50');
  assert.equal(money(-3), '−£3.00');
});
