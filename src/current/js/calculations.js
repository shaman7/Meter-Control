// === calculations.js ===
const Calculations = (() => {
  function getTariffForDate(meterType, dateStr, meters, tariffHistory) {
    const matches = (tariffHistory || []).filter(
      (t) =>
        t.meterType === meterType &&
        t.startDate <= dateStr &&
        (!t.endDate || t.endDate >= dateStr)
    );
    if (matches.length > 0) {
      matches.sort((a, b) => (a.startDate < b.startDate ? 1 : -1));
      return Number(matches[0].tariff);
    }
    const hasHistory = (tariffHistory || []).some(t => t.meterType === meterType);
    if (hasHistory) return 0;
    return Number(meters[meterType]?.tariff || 0);
  }

  function getPreviousReading(meterType, dateStr, readings, meterConfig, excludeId = null) {
    const filtered = readings
      .filter((r) => r.meterType === meterType && r.id !== excludeId && r.date <= dateStr)
      .sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? 1 : -1;
        const ca = a.createdAt || '';
        const cb = b.createdAt || '';
        if (ca !== cb) return ca < cb ? 1 : -1;
        return 0;
      });
    if (filtered.length > 0) return Number(filtered[0].currentValue);
    return Number(meterConfig?.initialReading || 0);
  }

  function calculate(currentValue, prevValue, tariff, isReplaced = false) {
    const cur = Number(currentValue);
    const prev = Number(prevValue);
    const t = Number(tariff);
    const consumption = isReplaced ? cur : cur - prev;
    const cost = consumption * t;
    return {
      consumption,
      cost,
      costDisplay: cost.toFixed(2)
    };
  }

  function calculateCalendarMonth({ meterType, month, readings, meters, tariffHistory }) {
    if (!/^\d{4}-\d{2}$/.test(String(month || ''))) {
      return { available: false, consumption: null, cost: null, tariff: null, reason: 'Некорректный месяц' };
    }
    const parts = month.split('-').map(Number);
    const year = parts[0], monthNumber = parts[1];
    if (monthNumber < 1 || monthNumber > 12) {
      return { available: false, consumption: null, cost: null, tariff: null, reason: 'Некорректный месяц' };
    }
    const start = month + '-01';
    const endExclusive = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 10);
    const lastDay = new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10);
    const rows = (readings || []).filter(r => r.meterType === meterType).slice().sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      const ca = a.createdAt || '', cb = b.createdAt || '';
      return ca < cb ? -1 : ca > cb ? 1 : 0;
    });
    const configuredMeter = (meters || {})[meterType] || {};
    const actualFrom = rows.filter(r => r.date === start).slice(-1)[0];
    const from = actualFrom || (configuredMeter.initialDate === start && Number.isFinite(Number(configuredMeter.initialReading))
      ? { date: start, currentValue: Number(configuredMeter.initialReading), isMeterReplaced: false, isInitial: true }
      : null);
    const to = rows.filter(r => r.date === endExclusive).slice(-1)[0];
    if (!from || !to) {
      return { available: false, consumption: null, cost: null, tariff: null, reason: 'Нет показаний на границах месяца' };
    }
    if (rows.some(r => r.date > start && r.date <= lastDay && r.isMeterReplaced)) {
      return { available: false, consumption: null, cost: null, tariff: null, reason: 'В течение месяца была замена счётчика' };
    }
    const consumption = Number(to.currentValue) - Number(from.currentValue);
    if (!Number.isFinite(consumption) || consumption < 0) {
      return { available: false, consumption: null, cost: null, tariff: null, reason: 'Показания на границах некорректны' };
    }
    const tariffStart = getTariffForDate(meterType, start, meters || {}, tariffHistory || []);
    const tariffEnd = getTariffForDate(meterType, lastDay, meters || {}, tariffHistory || []);
    const changedInsideMonth = (tariffHistory || []).some(t =>
      t.meterType === meterType && t.startDate > start && t.startDate <= lastDay
    );
    if (changedInsideMonth || !Number.isFinite(tariffStart) || tariffStart <= 0 || tariffStart !== tariffEnd) {
      return { available: true, consumption, cost: null, tariff: null, reason: 'Тариф менялся или не задан' };
    }
    return { available: true, consumption, cost: consumption * tariffStart, tariff: tariffStart, reason: '' };
  }

  function findDuplicateForMonth(meterType, month, readings, editingId = null) {
    return readings.find(
      (r) => r.meterType === meterType && r.month === month && r.id !== editingId && !r.isMeterReplaced
    ) || null;
  }

  function runChecks({ meterType, month, dateStr, currentValue, prevValue, consumption, isReplaced, readings, meterConfig, duplicatePhoto, editingId = null }) {
    const warnings = [];
    const errors = [];
    if (!Number.isFinite(currentValue)) {
      errors.push('Введите корректное числовое показание.');
      return { warnings, errors };
    }
    if (currentValue < 0) {
      errors.push('Показание не может быть отрицательным.');
    }
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      errors.push('Укажите корректную дату показания.');
    }
    if (!month || !/^\d{4}-\d{2}$/.test(month)) {
      errors.push('Укажите расчётный месяц.');
    } else if (dateStr && dateStr.slice(0, 7) !== month) {
      warnings.push(`Дата (${dateStr}) не совпадает с выбранным расчётным месяцем (${month}).`);
    }
    if (!isReplaced && currentValue < prevValue) {
      errors.push(`Отрицательный расход: новое показание (${currentValue}) меньше предыдущего (${prevValue}). Отметьте «Замена счётчика», если прибор менялся.`);
    }
    if (!isReplaced && meterConfig?.avgMonthlyLimit && consumption > meterConfig.avgMonthlyLimit) {
      warnings.push(`Необычно высокий расход: ${consumption.toFixed(3)} ${meterConfig.unit} (порог: ${meterConfig.avgMonthlyLimit}).`);
    }
    if (duplicatePhoto) {
      warnings.push('Эта фотография уже загружалась ранее (совпадение хеша).');
    }
    return { warnings, errors };
  }

  return { getTariffForDate, getPreviousReading, calculate, calculateCalendarMonth, findDuplicateForMonth, runChecks };
})();
