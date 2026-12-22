import assert from "node:assert/strict";
import test from "node:test";
import { forecastMonthLayout } from "./forecastMonthLayout";

test("July 2028 leaves six rows, full dates, balances, three names and the color key above the tabs", () => {
  const space = 817 - 82 - 108 - 8;
  const layout = forecastMonthLayout(space, 6, 1)!;
  assert.equal(layout.labels, 3);
  assert.equal(layout.withLegend, true);
  assert.ok(33 + layout.height * 6 + 44 <= space);
});

test("four, five and six week grids fit their measured portrait space without clipping rows", () => {
  for (const weeks of [4, 5, 6]) {
    for (const scale of [1, 1.1, 1.2]) {
      const fixed = Math.ceil(18 * scale) + 15;
      const oneLabel = Math.ceil(12 * scale) + 3;
      const balance = Math.ceil(13 * scale);
      const shortest = 4 + Math.ceil(16 * scale) + balance + oneLabel;
      let previousLabels = 0;
      for (let space = weeks * shortest + fixed; space <= 960; space++) {
        const fit = forecastMonthLayout(space, weeks, scale)!;
        const key = fit.withLegend ? Math.ceil(32 * scale) + 12 : 0;
        assert.ok(fixed + key + weeks * fit.height <= space);
        assert.ok(fit.labels >= Math.max(1, previousLabels) && fit.labels <= 3);
        for (const layout of [fit, forecastMonthLayout(space, weeks, scale, true)!]) {
          const events = layout.stackGap + layout.labels * layout.chipHeight + (layout.labels - 1) * layout.labelGap;
          const header = layout.dateHeight + layout.balanceGap + balance;
          assert.ok(layout.height >= 3 + layout.paddingTop + header + events);
          assert.ok(layout.stackGap >= layout.labelGap && layout.labelGap >= 1);
          assert.ok(layout.chipHeight >= Math.ceil(12 * scale) + (layout === fit ? 1 : 2));
          assert.equal(layout.labels, fit.labels);
        }
        previousLabels = fit.labels;
      }
    }
  }
});

test("small screens keep a readable name before reserving space for the key", () => {
  const small = forecastMonthLayout(331, 6, 1)!;
  assert.equal(small.labels, 1);
  assert.equal(small.withLegend, false);
  assert.ok(small.height >= 48);
  assert.equal(forecastMonthLayout(378, 6, 1)?.withLegend, true);
});

test("allow scrolling with large text, expanded mode, or insufficient height", () => {
  assert.equal(forecastMonthLayout(800, 6, 1.4), null);
  assert.equal(forecastMonthLayout(0, 6, 1), null);
  assert.equal(forecastMonthLayout(200, 6, 1)?.height, 48);
});

test("spare space separates dates, balances and names without losing the third label", () => {
  const roomy = forecastMonthLayout(575, 5, 1)!;
  const dense = forecastMonthLayout(575, 6, 1)!;
  assert.equal(roomy.labels, 3);
  assert.equal(dense.labels, 3);
  assert.ok(roomy.balanceGap >= 2 && roomy.stackGap > roomy.labelGap);
  assert.ok(roomy.labelGap >= 3 && dense.labelGap >= 2);
  assert.ok(roomy.chipHeight > dense.chipHeight);
  assert.ok(roomy.withLegend && dense.withLegend);
});
