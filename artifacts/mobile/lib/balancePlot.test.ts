import assert from "node:assert/strict";
import test from "node:test";
import { availableRanges, balancePlot, nearestIndex } from "./balancePlot";

const sample = (values: number[]) =>
  values.map((balance, i) => ({
    date: new Date(Date.UTC(2027, 0, 31 + i)).toISOString().slice(0, 10),
    balance,
    income: i === 2 ? 85 : 0,
  }));

test("forecast chart plots the prepared closes across a month boundary including negative lows", () => {
  const input = sample([15.28, -49.73, 35.27, -100]);
  const result = balancePlot(input, 3, 270, 150)!;
  assert.deepEqual(
    result.points.map((p) => p.balance),
    [15.28, -49.73, 35.27],
  );
  assert.equal(result.points[result.low].date, "2027-02-01");
  assert.equal(result.points[result.selected].date, "2027-02-02");
  assert.deepEqual(
    result.points.map((p) => p.x),
    [0, 135, 270],
  );
  assert.ok(result.points.every((p) => p.y >= 0 && p.y <= 150));
  assert.equal(input.length, 4);
});

test("short and missing projections never claim a longer window or manufacture money", () => {
  assert.deepEqual(availableRanges([]), []);
  for (const [size, expected] of [
    [1, [1]],
    [14, [7, 14]],
    [19, [7, 14, 19]],
    [37, [7, 14, 30, 37]],
    [90, [7, 14, 30, 60]],
  ] as const) {
    assert.deepEqual(availableRanges(sample(Array(size).fill(0))), expected);
  }
  assert.equal(balancePlot([], 30, 240, 150), null);
  assert.equal(balancePlot(sample([NaN]), 1, 240, 150), null);
  for (const data of [[0], [-100, -100], [29800.22, 29800.21], [0, 0, 0]]) {
    const plot = balancePlot(sample(data), 7, 240, 150)!;
    assert.doesNotMatch(plot.line, /Infinity|NaN/);
    assert.ok(plot.axis.length > 1 && plot.axis.length <= 7);
    assert.equal(plot.points[plot.low].balance, Math.min(...data));
  }
});

test("touch positions map to the nearest available day and clamp at the edges", () => {
  assert.equal(nearestIndex(Number.NaN, 300, 7), 0);
  assert.equal(nearestIndex(-300, 300, 7), 0);
  assert.equal(nearestIndex(148, 300, 7), 3);
  assert.equal(nearestIndex(490, 300, 7), 6);
  assert.equal(nearestIndex(270, 300, 1), 0);
});
