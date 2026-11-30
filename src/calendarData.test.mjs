import assert from 'node:assert/strict';
import { Solar } from 'lunar-javascript';

// Verify 2026-01-14 (reference 图1): next solar term 大寒 1.20, lunar month 11 day 26, Wednesday
const solar = Solar.fromYmd(2026, 1, 14);
const lunar = solar.getLunar();
const nextJq = lunar.getNextJieQi(true);
assert.equal(nextJq.getName(), '大寒', '2026-01-14 next solar term should be 大寒');
assert.equal(lunar.getDay(), 26, '2026-01-14 lunar day should be 26');
assert.equal(lunar.getTimes().length >= 12, true, 'Should provide 12 shichen times');
assert.ok(lunar.getDayPositionXiDesc().length > 0, 'Should have Xi direction');
assert.ok(lunar.getDayPositionCaiDesc().length > 0, 'Should have Cai direction');

console.log('calendarData v2 self-check passed.');
