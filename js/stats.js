/**
 * Статистика за выбранный период: длительность цикла и менструации,
 * половые акты и история завершённых циклов.
 */

import {
  addMonths,
  parseISODate,
  roundTo,
  todayISO,
  toISODate,
} from "./utils.js";
import { getCompletedCycles } from "./cycle.js";

export const STATS_RANGES = [
  { value: "3m", label: "3 месяца", months: 3 },
  { value: "6m", label: "6 месяцев", months: 6 },
  { value: "12m", label: "Год", months: 12 },
  { value: "all", label: "Всё время", months: null },
];

export function rangeCutoff(range, today = todayISO()) {
  const config = STATS_RANGES.find((item) => item.value === range);
  if (!config || !config.months) return "";
  const date = parseISODate(today);
  if (!date) return "";
  return toISODate(addMonths(date, -config.months));
}

export function rangeLabel(range) {
  switch (range) {
    case "3m":
      return "за последние 3 месяца";
    case "6m":
      return "за последние 6 месяцев";
    case "12m":
      return "за последние 12 месяцев";
    default:
      return "за всё время";
  }
}

function mean(values) {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * @param {ReturnType<import('./cycle.js').buildCycleModel>} model
 * @param {string} range
 */
export function computeStats(model, range = "3m", today = model.today || todayISO()) {
  const cutoff = rangeCutoff(range, today);
  const inRange = (date) => !cutoff || date >= cutoff;

  const periods = model.periods.filter((period) => inRange(period.start));
  const allCycles = getCompletedCycles(model);
  const cycles = allCycles
    .filter((cycle) => inRange(cycle.start))
    .sort((a, b) => b.start.localeCompare(a.start));

  const cycleLengths = cycles.map((cycle) => cycle.length);
  const periodLengths = periods.map((period) => period.length);

  const measuredCycle = cycleLengths.length ? Math.round(mean(cycleLengths)) : null;
  const measuredPeriod =
    periodLengths.length > 0 ? roundTo(mean(periodLengths), 1) : null;

  const sexEntries = Object.entries(model.logs)
    .filter(([date, log]) => inRange(date) && date <= today && log.sex)
    .map(([date, log]) => ({ date, ...log }));

  const protectedCount = sexEntries.filter(
    (entry) => entry.protection === "protected",
  ).length;
  const unprotectedCount = sexEntries.filter(
    (entry) => entry.protection === "unprotected",
  ).length;
  const unspecifiedCount = sexEntries.length - protectedCount - unprotectedCount;

  const perCycle = cycles.length
    ? roundTo(sexEntries.length / cycles.length, 1)
    : null;

  const noteCount = Object.entries(model.logs).filter(
    ([date, log]) => inRange(date) && date <= today && log.note,
  ).length;

  return {
    range,
    cutoff,
    label: rangeLabel(range),
    periods,
    cycles,
    cycleLengths,
    periodLengths,
    averageCycle: measuredCycle ?? model.averageCycleLength,
    averagePeriod: measuredPeriod ?? model.averagePeriodLength,
    measuredCycle,
    measuredPeriod,
    estimatedCycle: measuredCycle === null,
    estimatedPeriod: measuredPeriod === null,
    cyclesCount: cycles.length,
    totalActs: sexEntries.length,
    protectedCount,
    unprotectedCount,
    unspecifiedCount,
    perCycle,
    noteCount,
    hasAnyData: sexEntries.length > 0 || cycles.length > 0 || periods.length > 0,
  };
}
