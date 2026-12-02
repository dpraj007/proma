import { test } from 'node:test';
import assert from 'node:assert/strict';
import { today, isValidDate, daysBetween, addDays, monthOf } from '../../cli/lib/clock.mjs';

test('today honours PROMA_TODAY', () => {
  assert.equal(today({ PROMA_TODAY: '2026-12-02' }), '2026-12-02');
});

test('today ignores an invalid PROMA_TODAY and falls back to the local date', () => {
  const t = today({ PROMA_TODAY: 'tomorrow' });
  assert.match(t, /^\d{4}-\d{2}-\d{2}$/);
  assert.notEqual(t, 'tomorrow');
});

test('today defaults to the local calendar date', () => {
  const now = new Date();
  const p = (n) => String(n).padStart(2, '0');
  assert.equal(today({}), `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`);
});

test('today with no argument reads process.env', () => {
  const prev = process.env.PROMA_TODAY;
  process.env.PROMA_TODAY = '2027-01-15';
  try {
    assert.equal(today(), '2027-01-15');
  } finally {
    if (prev === undefined) delete process.env.PROMA_TODAY; else process.env.PROMA_TODAY = prev;
  }
});

test('isValidDate checks the calendar', () => {
  assert.equal(isValidDate('2026-12-02'), true);
  assert.equal(isValidDate('2024-02-29'), true);
  assert.equal(isValidDate('2026-02-29'), false);
  assert.equal(isValidDate('2026-11-31'), false);
  assert.equal(isValidDate('2026-13-01'), false);
  assert.equal(isValidDate('2026-1-1'), false);
  assert.equal(isValidDate(''), false);
  assert.equal(isValidDate(undefined), false);
});

test('daysBetween and addDays', () => {
  assert.equal(daysBetween('2026-11-23', '2026-12-02'), 9);
  assert.equal(daysBetween('2026-12-02', '2026-11-23'), -9);
  assert.equal(daysBetween('2026-12-02', '2026-12-02'), 0);
  assert.equal(addDays('2026-12-02', -7), '2026-11-25');
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(daysBetween('x', '2026-12-02'), NaN);
  assert.equal(addDays('x', 1), null);
});

test('monthOf', () => {
  assert.equal(monthOf('2026-11-26'), '2026-11');
  assert.equal(monthOf('bad'), null);
});
