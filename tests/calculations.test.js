const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('src/current/js/calculations.js', 'utf8') + '\n;globalThis.__calc = Calculations;';
const sandbox = {};
vm.runInNewContext(source, sandbox);
const calc = sandbox.__calc;

function reading(date, currentValue, extra = {}) {
  return { id: date + '-' + currentValue, meterType: 'electricity', date, currentValue, createdAt: date + 'T12:00:00.000Z', ...extra };
}

test('calendar month is calculated only from exact boundary readings', () => {
  const result = calc.calculateCalendarMonth({
    meterType: 'electricity',
    month: '2026-01',
    readings: [reading('2026-01-01', 100), reading('2026-02-01', 150)],
    meters: { electricity: { tariff: 3 } },
    tariffHistory: []
  });
  assert.equal(result.available, true);
  assert.equal(result.consumption, 50);
  assert.equal(result.cost, 150);
});

test('readings in the middle of months are not distributed into calendar months', () => {
  const result = calc.calculateCalendarMonth({
    meterType: 'electricity',
    month: '2026-01',
    readings: [reading('2026-01-15', 100), reading('2026-02-15', 150)],
    meters: { electricity: { tariff: 3 } },
    tariffHistory: []
  });
  assert.equal(result.available, false);
  assert.equal(result.cost, null);
});

test('a missing month boundary returns insufficient data', () => {
  const result = calc.calculateCalendarMonth({
    meterType: 'water',
    month: '2026-01',
    readings: [reading('2026-01-01', 10), { ...reading('2026-02-01', 15), meterType: 'electricity' }],
    meters: { water: { tariff: 20 } },
    tariffHistory: []
  });
  assert.equal(result.available, false);
});

test('a tariff change inside the month withholds cost but preserves factual consumption', () => {
  const result = calc.calculateCalendarMonth({
    meterType: 'electricity',
    month: '2026-01',
    readings: [reading('2026-01-01', 100), reading('2026-02-01', 150)],
    meters: { electricity: { tariff: 4 } },
    tariffHistory: [
      { meterType: 'electricity', startDate: '2026-01-01', tariff: 3 },
      { meterType: 'electricity', startDate: '2026-01-16', tariff: 4 }
    ]
  });
  assert.equal(result.available, true);
  assert.equal(result.consumption, 50);
  assert.equal(result.cost, null);
});

test('a tariff effective on the next month boundary does not affect the previous month', () => {
  const result = calc.calculateCalendarMonth({
    meterType: 'electricity',
    month: '2026-01',
    readings: [reading('2026-01-01', 100), reading('2026-02-01', 150)],
    meters: { electricity: { tariff: 5 } },
    tariffHistory: [
      { meterType: 'electricity', startDate: '2026-01-01', tariff: 3 },
      { meterType: 'electricity', startDate: '2026-02-01', tariff: 5 }
    ]
  });
  assert.equal(result.cost, 150);
});

test('current tariff is not applied to dates before a configured tariff history starts', () => {
  const result = calc.calculateCalendarMonth({
    meterType: 'electricity',
    month: '2026-01',
    readings: [reading('2026-01-01', 100), reading('2026-02-01', 150)],
    meters: { electricity: { tariff: 5 } },
    tariffHistory: [{ meterType: 'electricity', startDate: '2026-02-01', tariff: 5 }]
  });
  assert.equal(result.available, true);
  assert.equal(result.consumption, 50);
  assert.equal(result.cost, null);
});

test('replacement during a month prevents an exact monthly total', () => {
  const result = calc.calculateCalendarMonth({
    meterType: 'electricity',
    month: '2026-01',
    readings: [
      reading('2026-01-01', 100),
      reading('2026-01-15', 5, { isMeterReplaced: true }),
      reading('2026-02-01', 30)
    ],
    meters: { electricity: { tariff: 3 } },
    tariffHistory: []
  });
  assert.equal(result.available, false);
});

test('replacement on the first day can start a valid monthly interval', () => {
  const result = calc.calculateCalendarMonth({
    meterType: 'electricity',
    month: '2026-01',
    readings: [
      reading('2026-01-01', 20, { isMeterReplaced: true }),
      reading('2026-02-01', 30)
    ],
    meters: { electricity: { tariff: 3 } },
    tariffHistory: []
  });
  assert.equal(result.available, true);
  assert.equal(result.consumption, 10);
  assert.equal(result.cost, 30);
});

test('the latest correction on a boundary date is used', () => {
  const result = calc.calculateCalendarMonth({
    meterType: 'electricity',
    month: '2026-01',
    readings: [
      reading('2026-01-01', 100, { createdAt: '2026-01-01T10:00:00.000Z' }),
      reading('2026-01-01', 110, { createdAt: '2026-01-01T11:00:00.000Z' }),
      reading('2026-02-01', 160)
    ],
    meters: { electricity: { tariff: 2 } },
    tariffHistory: []
  });
  assert.equal(result.consumption, 50);
  assert.equal(result.cost, 100);
});

test('invalid month is rejected', () => {
  const result = calc.calculateCalendarMonth({
    meterType: 'electricity',
    month: '2026-13',
    readings: [],
    meters: {},
    tariffHistory: []
  });
  assert.equal(result.available, false);
});

test('a dated initial reading can serve as the exact first-day boundary', () => {
  const result = calc.calculateCalendarMonth({
    meterType: 'electricity',
    month: '2026-01',
    readings: [reading('2026-02-01', 150)],
    meters: { electricity: { initialReading: 100, initialDate: '2026-01-01', tariff: 3 } },
    tariffHistory: []
  });
  assert.equal(result.available, true);
  assert.equal(result.consumption, 50);
  assert.equal(result.cost, 150);
});

test('an undated initial reading is not treated as a calendar boundary', () => {
  const result = calc.calculateCalendarMonth({
    meterType: 'electricity',
    month: '2026-01',
    readings: [reading('2026-02-01', 150)],
    meters: { electricity: { initialReading: 100, tariff: 3 } },
    tariffHistory: []
  });
  assert.equal(result.available, false);
});
