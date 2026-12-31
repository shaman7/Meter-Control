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

  return { getTariffForDate, getPreviousReading, calculate, findDuplicateForMonth, runChecks };
})();
