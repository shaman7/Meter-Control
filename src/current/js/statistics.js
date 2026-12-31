// === statistics.js ===
const Statistics = (() => {
  function drawBarChart(canvas, labels, values, unit, color) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cssW = canvas.clientWidth || 600;
    const cssH = 260;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const w = cssW;
    const h = cssH;

    if (!values || values.length === 0) {
      ctx.fillStyle = '#8b949e';
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Недостаточно данных для графика', w / 2, h / 2);
      return;
    }

    const pad = { top: 28, right: 14, bottom: 36, left: 16 };
    const maxVal = Math.max(...values.map((v) => Math.max(0, Number(v) || 0)), 1);
    const chartW = w - pad.left - pad.right;
    const chartH = h - pad.top - pad.bottom;
    const gap = chartW / values.length;
    const barW = Math.max(3, Math.min(42, gap * 0.62));

    ctx.font = '11px sans-serif';
    const minLabelGap = 34;
    const step = Math.max(1, Math.ceil(minLabelGap / gap));
    const showAxisLabel = (i) => (values.length - 1 - i) % step === 0;

    ctx.strokeStyle = '#30363d';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.left, pad.top);
    ctx.lineTo(pad.left, h - pad.bottom);
    ctx.lineTo(w - pad.right, h - pad.bottom);
    ctx.stroke();

    values.forEach((raw, i) => {
      if (raw === null || raw === undefined) return;
      const v = Number(raw);
      if (!Number.isFinite(v)) return;
      const barH = (Math.max(0, v) / maxVal) * chartH;
      const x = pad.left + i * gap + (gap - barW) / 2;
      const y = h - pad.bottom - barH;

      ctx.fillStyle = color;
      ctx.fillRect(x, y, barW, barH);

      ctx.textAlign = 'center';
      if (v !== 0 && showAxisLabel(i)) {
        ctx.fillStyle = v < 0 ? '#f85149' : '#f0f6fc';
        const label = Math.abs(v) >= 1000 ? v.toFixed(0) : v.toFixed(1);
        ctx.fillText(v < 0 ? `${label}!` : label, x + barW / 2, Math.max(12, y - 6));
      }

      if (showAxisLabel(i)) {
        ctx.fillStyle = '#8b949e';
        ctx.fillText(String(labels[i] || '').slice(2), x + barW / 2, h - pad.bottom + 18);
      }
    });

    ctx.fillStyle = '#8b949e';
    ctx.textAlign = 'left';
    ctx.fillText(unit, pad.left, 18);
  }

  function shiftMonth(monthStr, delta) {
    const parts = String(monthStr).split('-').map(Number);
    const d = new Date(parts[0], (parts[1] || 1) - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  // Возвращает только те месяцы, по которым есть реальные данные (без фиктивных нулей)
  function buildMonthlySeries(readings, meterKey, monthsCount) {
    const map = {};
    let latest = null;

    readings.forEach((r) => {
      if (meterKey !== 'cost' && r.meterType !== meterKey) return;
      const month = String(r.month || '');
      if (!/^\d{4}-\d{2}$/.test(month)) return;
      const val = meterKey === 'cost' ? Number(r.cost) : Number(r.consumption);
      if (!Number.isFinite(val)) return;
      map[month] = (map[month] || 0) + val;
      if (!latest || month > latest) latest = month;
    });

    if (!latest) return { labels: [], values: [] };

    const count = Math.max(1, Number(monthsCount) || 12);
    const minMonth = shiftMonth(latest, -(count - 1));
    const labels = Object.keys(map).filter((m) => m >= minMonth && m <= latest).sort();
    const values = labels.map((m) => map[m]);
    return { labels, values };
  }

  return { drawBarChart, buildMonthlySeries, shiftMonth };
})();
