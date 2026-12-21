/**
 * Use the measured space above the tabs. Keep at least one name, a balance
 * and a tappable date even if a short landscape screen has to scroll.
 */
export function forecastMonthLayout(availableHeight: number, weeks: number, fontScale: number) {
  if (availableHeight <= 0 || weeks < 4 || weeks > 6 || fontScale > 1.2) return null;
  const scale = Math.max(1, fontScale);
  const weekdaysAndPadding = Math.ceil(18 * scale) + 15;
  const legend = Math.ceil(32 * scale) + 12;
  const rowsHeight = availableHeight - weekdaysAndPadding;
  const smallDate = Math.ceil(16 * scale);
  const balanceAndPadding = 4 + Math.ceil(13 * scale);
  const labelHeight = Math.ceil(12 * scale) + 3;
  const spaceForNames = rowsHeight / weeks - smallDate - balanceAndPadding;
  const labels = Math.max(1, Math.min(3, Math.floor(spaceForNames / labelHeight)));
  const content = balanceAndPadding + labels * labelHeight;
  // Let the key scroll below the month when reserving it would cost a name.
  const withLegend = rowsHeight >= weeks * (smallDate + content) + legend;
  const perWeek = Math.floor((rowsHeight - (withLegend ? legend : 0)) / weeks);
  const height = Math.max(smallDate + content, Math.min(118, perWeek));
  const dateHeight = Math.min(Math.ceil(19 * scale), height - content);
  const paddingTop = 1 + Math.floor((height - dateHeight - content) / 2);
  return { height, labels, dateHeight, paddingTop, withLegend };
}
