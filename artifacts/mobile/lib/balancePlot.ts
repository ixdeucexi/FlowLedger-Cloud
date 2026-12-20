/** Display geometry only. The dashboard snapshot owns the actual daily balances. */
export type PlotDay = { date: string; balance: number; income: number };

export function availableRanges(days: readonly PlotDay[]) {
  const length = Math.min(days.length, 60);
  if (!length) return [];
  return [...new Set([7, 14, 30, length].filter((n) => n <= length))];
}

export function balancePlot(
  days: readonly PlotDay[],
  range: number,
  width: number,
  height: number,
) {
  const visible = days.slice(0, range);
  if (!visible.length || !visible.every((day) => Number.isFinite(day.balance)))
    return null;
  const values = visible.map((day) => day.balance);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const low = values.indexOf(min);
  const deposit = visible.findIndex((day, i) => i > 0 && day.income > 0.005);
  const minSpan = Math.max(1, Math.abs(max) * 0.02);
  const span = Math.max(max - min, minSpan);
  const scale = 10 ** Math.floor(Math.log10(span / 4));
  const step =
    ([1, 2, 2.5, 5, 10].find((n) => n * scale >= span / 4) ?? 10) * scale;
  const center = (max + min) / 2;
  const bottom = Math.floor((center - span / 2) / step) * step;
  const top = Math.ceil((center + span / 2) / step) * step;
  const y = (v: number) => ((top - v) / (top - bottom)) * height;
  const axis = Array.from(
    { length: Math.round((top - bottom) / step) + 1 },
    (_, i) => {
      const value = bottom + step * i;
      return { value: Number(value.toFixed(2)), y: y(value) };
    },
  );
  const points = visible.map((day, i) => ({
    ...day,
    x: visible.length > 1 ? (width * i) / (visible.length - 1) : width / 2,
    y: y(day.balance),
  }));
  // A horizontal tangent at each day keeps the curve within the two actual closes.
  let line = "M" + points[0].x + "," + points[0].y;
  for (let i = 1; i < points.length; i++) {
    const start = points[i - 1],
      end = points[i];
    const mid = (start.x + end.x) / 2;
    line +=
      " C" +
      mid +
      "," +
      start.y +
      " " +
      mid +
      "," +
      end.y +
      " " +
      end.x +
      "," +
      end.y;
  }
  return { points, low, line, axis, selected: deposit < 0 ? low : deposit };
}

export function nearestIndex(position: number, width: number, count: number) {
  if (!Number.isFinite(position) || count <= 1 || width <= 0) return 0;
  return Math.max(
    0,
    Math.min(count - 1, Math.round((position / width) * (count - 1))),
  );
}
