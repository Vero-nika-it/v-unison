import test from "node:test";
import assert from "node:assert/strict";

import {
  INTIMACY_OPTIONS,
  PHASES,
  buildCycleModel,
  collectPeriods,
  emptyIntimacy,
  getCompletedCycles,
  getDayInfo,
  intimacyTotal,
  normalizeLog,
  normalizeLogs,
  normalizeSettings,
} from "../js/cycle.js";
import { buildDemoData } from "../js/demo-data.js";
import { computeStats } from "../js/stats.js";
import {
  addDays,
  diffDays,
  formatDateRange,
  parseISODate,
  toISODate,
  validateLogin,
} from "../js/utils.js";

test("утилиты дат не зависят от часового пояса", () => {
  assert.equal(toISODate(parseISODate("2026-12-09")), "2026-12-09");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(diffDays("2026-03-01", "2026-02-28"), 1);
  assert.equal(formatDateRange("2026-09-04", "2026-09-30"), "4–30 сентября 2026");
});

test("валидация логина соответствует требованиям", () => {
  assert.equal(validateLogin("anna").ok, true);
  assert.equal(validateLogin("anna_2026").ok, true);
  assert.equal(validateLogin("анна").ok, false);
  assert.equal(validateLogin("ab").ok, false);
  assert.equal(validateLogin("a b").ok, false);
  assert.equal(validateLogin("a-b").ok, false);
});

test("нормализация настроек ограничивает значения", () => {
  const settings = normalizeSettings({
    lastPeriodStart: "2099-01-01",
    cycleLength: 5,
    periodLength: 40,
  }, "2026-12-09");
  assert.equal(settings.lastPeriodStart, "2026-12-09");
  assert.equal(settings.cycleLength, 15);
  assert.equal(settings.periodLength, 12);
});

test("несколько подряд идущих дней менструации собираются в период", () => {
  const logs = normalizeLogs({
    "2026-01-01": { bleeding: "heavy" },
    "2026-01-02": { bleeding: "medium" },
    "2026-01-03": { bleeding: "light" },
    "2026-01-05": { bleeding: "light" },
    "2026-01-06": { bleeding: "none", note: "заметка" },
  });
  const periods = collectPeriods(logs, "2026-12-09");
  assert.equal(periods.length, 2);
  assert.deepEqual(periods[0], {
    start: "2026-01-01",
    end: "2026-01-03",
    length: 3,
  });
  assert.equal(periods[1].length, 1);
});

test("фазы 28-дневного цикла рассчитываются по дням", () => {
  const model = buildCycleModel(
    { lastPeriodStart: "2026-01-01", cycleLength: 28, periodLength: 5 },
    {},
    "2026-01-01",
  );

  assert.equal(model.averageCycleLength, 28);
  assert.equal(model.averagePeriodLength, 5);

  assert.equal(getDayInfo(model, "2026-01-01").phaseKey, "menstrual");
  assert.equal(getDayInfo(model, "2026-01-05").phaseKey, "menstrual");
  assert.equal(getDayInfo(model, "2026-01-06").phaseKey, "follicular");
  assert.equal(getDayInfo(model, "2026-01-09").isFertile, true);
  assert.equal(getDayInfo(model, "2026-01-14").phaseKey, "ovulation");
  assert.equal(getDayInfo(model, "2026-01-14").isOvulation, true);
  assert.equal(getDayInfo(model, "2026-01-15").phaseKey, "earlyLuteal");
  assert.equal(getDayInfo(model, "2026-01-22").phaseKey, "lateLuteal");
  assert.equal(getDayInfo(model, "2026-01-28").phaseKey, "lateLuteal");
  assert.equal(getDayInfo(model, "2026-01-28").nextPeriodStart, "2026-01-29");
  assert.equal(PHASES.menstrual.title, "Менструация");
  assert.match(PHASES.lateLuteal.recommendations, /ПМС|нагрузку/);
  assert.match(PHASES.menstrual.recommendations, /кофеина/);
  assert.ok(PHASES.menstrual.care.includes("тёплый чай"));
  assert.ok(PHASES.follicular.care.includes("завтрак в постель"));
  assert.ok(PHASES.ovulation.care.includes("массаж"));
  assert.ok(PHASES.earlyLuteal.care.includes("сон"));
  assert.ok(PHASES.lateLuteal.care.includes("серьёзные разговоры"));
});

test("средние динамически пересчитываются по фактическим периодам", () => {
  const logs = normalizeLogs({
    "2026-01-01": { bleeding: "heavy" },
    "2026-01-02": { bleeding: "medium" },
    "2026-01-28": { bleeding: "heavy" },
    "2026-01-29": { bleeding: "medium" },
    "2026-01-30": { bleeding: "light" },
    "2026-02-26": { bleeding: "heavy" },
    "2026-02-27": { bleeding: "medium" },
    "2026-02-28": { bleeding: "light" },
    "2026-03-01": { bleeding: "light" },
  });

  const model = buildCycleModel(
    { lastPeriodStart: "2026-01-01", cycleLength: 30, periodLength: 4 },
    logs,
    "2026-03-10",
  );

  // 27 и 29 дней между началами; средняя длительность периода — 3 дня.
  assert.equal(model.averageCycleLength, 28);
  assert.equal(model.averagePeriodLength, 3);
  const cycles = getCompletedCycles(model);
  assert.equal(cycles.length, 2);
  assert.deepEqual(cycles.map((cycle) => cycle.length), [27, 29]);
});

test("незавершённая менструация прогнозируется до средней длины", () => {
  const model = buildCycleModel(
    { lastPeriodStart: "2026-12-09", cycleLength: 28, periodLength: 5 },
    { "2026-12-09": { bleeding: "heavy" } },
    "2026-12-09",
  );
  assert.equal(getDayInfo(model, "2026-12-09").isActualPeriod, true);
  assert.equal(getDayInfo(model, "2026-12-10").isPredictedPeriod, true);
  assert.equal(getDayInfo(model, "2026-12-10").phaseKey, "menstrual");
  assert.equal(getDayInfo(model, "2026-12-14").phaseKey, "follicular");
});

test("демо-набор создаёт три завершённых цикла и реалистичные записи", () => {
  const demo = buildDemoData("2026-12-09");
  const settings = normalizeSettings(demo.settings, "2026-12-09");
  const logs = normalizeLogs(demo.logs);
  const model = buildCycleModel(settings, logs, "2026-12-09");

  assert.deepEqual(demo.meta.cycles, [27, 29, 28]);
  assert.equal(settings.lastPeriodStart, "2026-11-27");
  assert.equal(model.periods.length, 4);
  assert.equal(model.averageCycleLength, 28);
  assert.equal(model.averagePeriodLength, 5);
  assert.equal(model.lastLoggedStart, "2026-11-27");

  const cycles = getCompletedCycles(model);
  assert.equal(cycles.length, 3);
  assert.deepEqual(cycles.map((cycle) => cycle.length), [27, 29, 28]);

  const todayInfo = getDayInfo(model, "2026-12-09");
  assert.equal(todayInfo.cycleDay, 13);
  assert.equal(todayInfo.phaseKey, "follicular");
  assert.equal(todayInfo.isFertile, true);
  assert.equal(todayInfo.ovulationDate, "2026-12-10");
  assert.equal(todayInfo.nextPeriodStart, "2026-12-25");

  const totals = emptyIntimacy();
  for (const log of Object.values(logs)) {
    for (const option of INTIMACY_OPTIONS) {
      totals[option.key] += log.intimacy[option.key];
    }
  }
  assert.equal(totals.protected, 5);
  assert.equal(totals.unprotected, 3);
  assert.equal(totals.blowjob, 3);
  assert.equal(totals.cunnilingus, 2);
  assert.equal(intimacyTotal(totals), 13);
  assert.ok(Object.values(logs).some((log) => log.note));
});

test("старая схема sex/protection переносится в количества", () => {
  const protectedLog = normalizeLog({
    bleeding: "none",
    sex: true,
    protection: "protected",
  });
  assert.deepEqual(protectedLog.intimacy, {
    protected: 1,
    unprotected: 0,
    blowjob: 0,
    cunnilingus: 0,
  });

  const unknownLog = normalizeLog({
    bleeding: "none",
    sex: true,
    protection: null,
  });
  assert.equal(unknownLog.intimacy.unprotected, 1);

  const modernLog = normalizeLog({
    bleeding: "none",
    intimacy: {
      protected: 2,
      unprotected: 99,
      blowjob: 1,
      cunnilingus: "3",
    },
  });
  assert.deepEqual(modernLog.intimacy, {
    protected: 2,
    unprotected: 50,
    blowjob: 1,
    cunnilingus: 3,
  });

  const model = buildCycleModel(
    { lastPeriodStart: "2026-12-09", cycleLength: 28, periodLength: 5 },
    {
      "2026-12-09": {
        bleeding: "none",
        sex: true,
        protection: "unprotected",
      },
    },
    "2026-12-09",
  );
  assert.equal(getDayInfo(model, "2026-12-09").intimacy.unprotected, 1);
  assert.equal(computeStats(model, "all", "2026-12-09").totalActs, 1);
});

test("статистика за период считает циклы, менструации и близость", () => {
  const demo = buildDemoData("2026-12-09");
  const model = buildCycleModel(
    normalizeSettings(demo.settings, "2026-12-09"),
    normalizeLogs(demo.logs),
    "2026-12-09",
  );

  const all = computeStats(model, "all", "2026-12-09");
  assert.equal(all.cyclesCount, 3);
  assert.equal(all.averageCycle, 28);
  assert.equal(all.averagePeriod, 4.5);
  assert.equal(all.totalActs, 13);
  assert.equal(all.protectedCount, 5);
  assert.equal(all.unprotectedCount, 3);
  assert.equal(all.blowjobCount, 3);
  assert.equal(all.cunnilingusCount, 2);
  assert.equal(all.perCycle, 4.3);

  const threeMonths = computeStats(model, "3m", "2026-12-09");
  assert.equal(threeMonths.cyclesCount, 2);
  assert.equal(threeMonths.cutoff, "2026-09-09");
});

test("прогноз работает за пределами сохранённого диапазона", () => {
  const model = buildCycleModel(
    { lastPeriodStart: "2026-01-01", cycleLength: 28, periodLength: 5 },
    {},
    "2026-01-01",
  );
  const farFuture = getDayInfo(model, "2035-06-01");
  assert.ok(farFuture.cycleDay >= 1);
  assert.ok(PHASES[farFuture.phaseKey]);
  const farPast = getDayInfo(model, "2010-01-01");
  assert.ok(PHASES[farPast.phaseKey]);
});
