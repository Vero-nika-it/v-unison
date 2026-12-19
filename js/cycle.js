/**
 * Модель цикла: сбор фактических менструаций, динамические средние,
 * прогноз фаз, овуляции и фертильного окна.
 *
 * Модуль не зависит от DOM/Firebase — его можно тестировать отдельно.
 */

import {
  addDays,
  clamp,
  compareISODate,
  daysWord,
  diffDays,
  isValidISODate,
  maxISODate,
  minISODate,
  roundTo,
  todayISO,
} from "./utils.js";

export const BLEEDING_OPTIONS = [
  { value: "none", label: "Нет", short: "Нет" },
  { value: "light", label: "Скудные", short: "Скудные" },
  { value: "medium", label: "Умеренные", short: "Умеренные" },
  { value: "heavy", label: "Обильные", short: "Обильные" },
];

export const INTIMACY_OPTIONS = [
  {
    key: "protected",
    label: "Защищённый секс",
    statsLabel: "защищ.",
  },
  {
    key: "unprotected",
    label: "Незащищённый секс",
    statsLabel: "незащищ.",
  },
  {
    key: "blowjob",
    label: "Минет",
    statsLabel: "минет",
  },
  {
    key: "cunnilingus",
    label: "Куни",
    statsLabel: "куни",
  },
];

export const INTIMACY_MAX = 50;

export function emptyIntimacy() {
  return {
    protected: 0,
    unprotected: 0,
    blowjob: 0,
    cunnilingus: 0,
  };
}

/** Нормализует количества отметок близости: целые числа от 0 до INTIMACY_MAX. */
export function normalizeIntimacy(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const result = emptyIntimacy();
  for (const option of INTIMACY_OPTIONS) {
    result[option.key] = clamp(
      Number.parseInt(source[option.key], 10) || 0,
      0,
      INTIMACY_MAX,
    );
  }
  return result;
}

export function intimacyTotal(intimacy) {
  if (!intimacy || typeof intimacy !== "object") return 0;
  return INTIMACY_OPTIONS.reduce(
    (sum, option) => sum + (Number(intimacy[option.key]) || 0),
    0,
  );
}

/** Текст для aria-label и подсказок: «Защищённый секс — 2, Минет — 1». */
export function intimacySummary(intimacy) {
  if (!intimacy || typeof intimacy !== "object") return "";
  return INTIMACY_OPTIONS.filter((option) => Number(intimacy[option.key]) > 0)
    .map((option) => `${option.label} — ${intimacy[option.key]}`)
    .join(", ");
}

export const PHASES = {
  menstrual: {
    key: "menstrual",
    title: "Менструация",
    subtitle: "спад и перезагрузка",
    shortTitle: "Менструация",
    color: "coral",
    state:
      "Чаще хочется замедлиться, отдохнуть и побыть в покое. Возможны усталость, сонливость, перепады настроения.",
    recommendations:
      "Снизьте темп, больше спите и давайте себе время на отдых. Выбирайте мягкое движение (растяжку, спокойную прогулку), тепло и продукты, богатые железом, витамином С и магнием, меньше алкоголя и избытка кофеина.",
    care: "Прогулка, тишина, тёплый чай, помощь по дому, отдых.",
  },
  follicular: {
    key: "follicular",
    title: "Фолликулярная фаза",
    subtitle: "подъём энергии",
    shortTitle: "Фолликулярная",
    color: "mint",
    state:
      "Эмоциональный фон обычно выравнивается, появляется больше энергии, оптимизма и желания действовать, пробовать новое.",
    recommendations:
      "Отличное время для сложных задач, обучения, новых проектов и активных тренировок. Поддерживайте рацион белком, сложными углеводами и продуктами с витаминами группы В.",
    care: "Свидание, кафе, романтический ужин дома, легкий завтрак в постель.",
  },
  ovulation: {
    key: "ovulation",
    title: "Овуляция",
    subtitle: "пик тонуса и общительности",
    shortTitle: "Овуляция",
    color: "peach",
    state:
      "У многих в эти дни пик бодрости, энергии, уверенности в себе, общительности и либидо. Сразу после овуляции из-за спада эстрогена у части женщин бывает короткая эмоциональная чувствительность.",
    recommendations:
      "Используйте высокий тонус для важных встреч, переговоров, выступлений и соцактивности. При этом не перегружайте график на всю оставшуюся неделю вперёд — впереди постепенный спад сил.",
    care: "Свидание, массаж.",
  },
  earlyLuteal: {
    key: "earlyLuteal",
    title: "Ранняя лютеиновая фаза",
    subtitle: "замедление",
    shortTitle: "Ранняя лютеиновая",
    color: "lavender",
    state:
      "Может быть сонливость и желание притормозить. У некоторых после овуляции возможны краткие колебания настроения из-за смены гормонального фона.",
    recommendations:
      "Переходите от рывков к планомерному завершению текущих дел в спокойном ритме, добавляйте больше спокойных практик (йога, прогулки) и следите за режимом сна.",
    care: "Прогулка, внимание на полноценный сон.",
  },
  lateLuteal: {
    key: "lateLuteal",
    title: "Поздняя лютеиновая фаза",
    subtitle: "время ПМС",
    shortTitle: "Поздняя лютеиновая",
    color: "plum",
    state:
      "Могут появляться раздражительность, тревожность, плаксивость, утомляемость, тяга к сладкому или повышенная чувствительность к шуму и нагрузкам.",
    recommendations:
      "Уменьшите лишнюю нагрузку, ешьте чаще и небольшими порциями, делайте ставку на сложные углеводы, овощи и достаточное количество сна. Ограничьте алкоголь, избыток соли и крепкий кофеин, они усиливают тревожность и отёки.",
    care: "Стабильность и предсказуемость, тишина, помощь по дому, отдых, побыть рядом, отложить серьёзные разговоры и дела.",
  },
};

export const PHASE_ORDER = [
  "menstrual",
  "follicular",
  "ovulation",
  "earlyLuteal",
  "lateLuteal",
];

export const DEFAULT_SETTINGS = {
  lastPeriodStart: "",
  cycleLength: 28,
  periodLength: 5,
};

const FORECAST_CYCLES = 72;

export function bleedingLabel(value) {
  return (
    BLEEDING_OPTIONS.find((item) => item.value === value)?.label || "Нет"
  );
}

export function phaseTitle(key) {
  return PHASES[key]?.title || "Фаза цикла";
}

/** Нормализует настройки, пришедшие из Firebase или формы. */
export function normalizeSettings(raw, today = todayISO()) {
  const source = raw && typeof raw === "object" ? raw : {};
  const cycleLength = clamp(
    Number.parseInt(source.cycleLength, 10) || DEFAULT_SETTINGS.cycleLength,
    15,
    60,
  );
  const periodLength = clamp(
    Number.parseInt(source.periodLength, 10) || DEFAULT_SETTINGS.periodLength,
    1,
    12,
  );
  let lastPeriodStart = isValidISODate(source.lastPeriodStart)
    ? source.lastPeriodStart
    : "";
  if (lastPeriodStart && lastPeriodStart > today) {
    lastPeriodStart = today;
  }
  return {
    ...source,
    lastPeriodStart,
    cycleLength,
    periodLength,
  };
}

/** Нормализует одну запись дня. */
export function normalizeLog(raw) {
  if (!raw || typeof raw !== "object") return null;

  const bleeding = BLEEDING_OPTIONS.some((item) => item.value === raw.bleeding)
    ? raw.bleeding
    : "none";
  let intimacy;
  if (
    raw.intimacy &&
    typeof raw.intimacy === "object" &&
    !Array.isArray(raw.intimacy)
  ) {
    intimacy = normalizeIntimacy(raw.intimacy);
  } else {
    // Совместимость со старой схемой: sex: true + protection.
    intimacy = emptyIntimacy();
    if (raw.sex === true) {
      if (raw.protection === "protected") {
        intimacy.protected = 1;
      } else {
        // Старая запись без уточнения защиты считается незащищённой.
        intimacy.unprotected = 1;
      }
    }
  }
  const note =
    typeof raw.note === "string" ? raw.note.slice(0, 500).trim() : "";
  const updatedAt = Number.isFinite(Number(raw.updatedAt))
    ? Number(raw.updatedAt)
    : 0;

  return { bleeding, intimacy, note, updatedAt };
}

export function hasLogData(log) {
  if (!log) return false;
  return (
    (log.bleeding && log.bleeding !== "none") ||
    intimacyTotal(log.intimacy) > 0 ||
    Boolean(String(log.note || "").trim())
  );
}

/** Оставляет только валидные даты и непустые записи. */
export function normalizeLogs(rawLogs) {
  const result = {};
  if (!rawLogs || typeof rawLogs !== "object") return result;
  for (const [date, raw] of Object.entries(rawLogs)) {
    if (!isValidISODate(date)) continue;
    const log = normalizeLog(raw);
    if (log && hasLogData(log)) result[date] = log;
  }
  return result;
}

/**
 * Собирает фактические менструации из дневника: последовательные дни
 * с любой интенсивностью кровотечения объединяются в один период.
 * Будущие даты в расчёте средних не участвуют.
 */
export function collectPeriods(logs, upTo = todayISO()) {
  const dates = Object.keys(logs || {})
    .filter(
      (date) =>
        date <= upTo &&
        logs[date] &&
        logs[date].bleeding &&
        logs[date].bleeding !== "none",
    )
    .sort(compareISODate);

  const periods = [];
  let current = null;

  for (const date of dates) {
    if (!current) {
      current = { start: date, end: date, length: 1 };
      continue;
    }
    if (diffDays(date, current.end) === 1) {
      current.end = date;
      current.length = diffDays(current.end, current.start) + 1;
    } else {
      periods.push(current);
      current = { start: date, end: date, length: 1 };
    }
  }
  if (current) periods.push(current);
  return periods;
}

function average(values) {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** День овуляции (1-based), с разумными границами для коротких/длинных циклов. */
export function ovulationDay(cycleLength) {
  return clamp(Number(cycleLength) - 14, 7, Number(cycleLength) - 7);
}

function buildSegments(
  periods,
  anchorStart,
  averageCycleLength,
  averagePeriodLength,
  basePeriodLength,
  today,
) {
  const actualStarts = new Set(periods.map((period) => period.start));
  const boundaries = new Set(actualStarts);
  boundaries.add(anchorStart);

  const earliestBoundary = minISODate(...actualStarts, anchorStart);
  const latestBoundary = maxISODate(...actualStarts, anchorStart);

  for (let index = 1; index <= FORECAST_CYCLES; index += 1) {
    boundaries.add(addDays(earliestBoundary, -index * averageCycleLength));
    boundaries.add(addDays(latestBoundary, index * averageCycleLength));
  }

  boundaries.add(addDays(latestBoundary, (FORECAST_CYCLES + 1) * averageCycleLength));
  boundaries.add(addDays(earliestBoundary, -(FORECAST_CYCLES + 1) * averageCycleLength));

  const starts = [...boundaries]
    .filter(isValidISODate)
    .sort(compareISODate);
  const periodMap = new Map(periods.map((period) => [period.start, period]));
  const segments = [];

  for (let index = 0; index < starts.length - 1; index += 1) {
    const start = starts[index];
    const nextStart = starts[index + 1];
    const length = diffDays(nextStart, start);
    if (length < 2) continue;

    const isActual = actualStarts.has(start);
    const actualPeriod = periodMap.get(start);
    let periodLength;
    if (isActual && actualPeriod) {
      // Если менструация ещё идёт сегодня, дорисовываем прогноз на оставшиеся
      // дни средней длительности, но не превращаем их в фактические отметки.
      const measuredLength =
        actualPeriod.end === today
          ? Math.max(actualPeriod.length, averagePeriodLength)
          : actualPeriod.length;
      periodLength = clamp(measuredLength, 1, Math.max(1, length - 2));
    } else if (start === anchorStart && !actualStarts.size) {
      periodLength = clamp(basePeriodLength, 1, Math.max(1, length - 2));
    } else {
      periodLength = clamp(averagePeriodLength, 1, Math.max(1, length - 2));
    }

    segments.push({
      start,
      nextStart,
      end: addDays(nextStart, -1),
      length,
      periodLength,
      isActualStart: isActual,
      isSettingsAnchor: start === anchorStart && !isActual,
    });
  }

  return segments;
}

/**
 * Строит полную модель цикла.
 * @param {object} rawSettings
 * @param {object} rawLogs
 */
export function buildCycleModel(rawSettings, rawLogs, today = todayISO()) {
  const settings = normalizeSettings(rawSettings, today);
  const logs = normalizeLogs(rawLogs);
  const periods = collectPeriods(logs, today);

  const cycleLengths = [];
  for (let index = 1; index < periods.length; index += 1) {
    const length = diffDays(periods[index].start, periods[index - 1].start);
    if (length >= 15 && length <= 60) cycleLengths.push(length);
  }

  const periodLengths = periods
    .map((period) => period.length)
    .filter((length) => length >= 1 && length <= 14);

  const experiencedCycleLength =
    cycleLengths.length > 0 ? Math.round(average(cycleLengths)) : null;
  const experiencedPeriodLength =
    periodLengths.length >= 2 ? Math.round(average(periodLengths)) : null;

  const averageCycleLength = clamp(
    experiencedCycleLength ?? settings.cycleLength,
    15,
    60,
  );
  const averagePeriodLength = clamp(
    experiencedPeriodLength ?? settings.periodLength,
    1,
    12,
  );

  const lastLoggedStart = periods.at(-1)?.start || "";
  const settingsStart = settings.lastPeriodStart;
  const anchorStart =
    maxISODate(lastLoggedStart, settingsStart) || today;

  const segments = buildSegments(
    periods,
    anchorStart,
    averageCycleLength,
    averagePeriodLength,
    settings.periodLength,
    today,
  );

  return {
    settings,
    logs,
    periods,
    cycleLengths,
    periodLengths,
    averageCycleLength,
    averagePeriodLength,
    experiencedCycleLength,
    experiencedPeriodLength,
    lastLoggedStart,
    anchorStart,
    segments,
    today,
  };
}

function fallbackSegment(date, model) {
  const cyclesAway = Math.floor(
    diffDays(date, model.anchorStart) / model.averageCycleLength,
  );
  const start = addDays(
    model.anchorStart,
    cyclesAway * model.averageCycleLength,
  );
  return {
    start,
    nextStart: addDays(start, model.averageCycleLength),
    end: addDays(start, model.averageCycleLength - 1),
    length: model.averageCycleLength,
    periodLength: model.averagePeriodLength,
    isActualStart: false,
    isSettingsAnchor: false,
  };
}

function findSegment(date, model) {
  const segments = model.segments;
  if (!segments.length) return fallbackSegment(date, model);
  if (date < segments[0].start || date > segments.at(-1).end) {
    return fallbackSegment(date, model);
  }

  let low = 0;
  let high = segments.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const segment = segments[middle];
    if (date < segment.start) {
      high = middle - 1;
    } else if (date > segment.end) {
      low = middle + 1;
    } else {
      return segment;
    }
  }
  return fallbackSegment(date, model);
}

/**
 * Подробная информация о дне: фаза, день цикла, прогноз, записи.
 */
export function getDayInfo(model, date) {
  const segment = findSegment(date, model);
  const cycleDay = clamp(
    diffDays(date, segment.start) + 1,
    1,
    segment.length,
  );
  const log = model.logs[date] || null;
  const today = model.today;

  const isActualPeriod = Boolean(
    date <= today &&
      log &&
      log.bleeding &&
      log.bleeding !== "none",
  );

  const ovDay = ovulationDay(segment.length);
  const lateLutealStart = Math.max(ovDay + 2, segment.length - 6);
  const fertileStartDay = Math.max(
    segment.periodLength + 1,
    ovDay - 5,
  );
  const fertileEndDay = Math.min(segment.length, ovDay + 1);

  const isMenstrual =
    isActualPeriod || cycleDay <= segment.periodLength;

  let phaseKey;
  if (isMenstrual) {
    phaseKey = "menstrual";
  } else if (cycleDay < ovDay) {
    phaseKey = "follicular";
  } else if (cycleDay === ovDay) {
    phaseKey = "ovulation";
  } else if (cycleDay >= lateLutealStart) {
    phaseKey = "lateLuteal";
  } else {
    phaseKey = "earlyLuteal";
  }

  const isFertile =
    !isMenstrual &&
    cycleDay >= fertileStartDay &&
    cycleDay <= fertileEndDay;
  const isOvulation = !isMenstrual && cycleDay === ovDay;
  const isPredictedPeriod = !isActualPeriod && isMenstrual;
  const intimacy = log ? normalizeIntimacy(log.intimacy) : emptyIntimacy();

  return {
    date,
    segment,
    cycleStart: segment.start,
    cycleLength: segment.length,
    cycleDay,
    periodLength: segment.periodLength,
    ovulationDay: ovDay,
    ovulationDate: addDays(segment.start, ovDay - 1),
    fertileStartDay,
    fertileEndDay,
    fertileStartDate: addDays(segment.start, fertileStartDay - 1),
    fertileEndDate: addDays(segment.start, fertileEndDay - 1),
    nextPeriodStart: segment.nextStart,
    daysUntilNextPeriod: diffDays(segment.nextStart, date),
    phaseKey,
    phase: PHASES[phaseKey],
    isActualPeriod,
    isPredictedPeriod,
    isFertile,
    isOvulation,
    log,
    intimacy,
    hasIntimacy: intimacyTotal(intimacy) > 0,
    note: log?.note || "",
  };
}

/** Завершённые фактические циклы между последовательными менструациями. */
export function getCompletedCycles(model) {
  const cycles = [];
  for (let index = 1; index < model.periods.length; index += 1) {
    const previous = model.periods[index - 1];
    const next = model.periods[index];
    const length = diffDays(next.start, previous.start);
    if (length < 15 || length > 60) continue;
    cycles.push({
      start: previous.start,
      end: addDays(next.start, -1),
      nextStart: next.start,
      length,
      periodLength: previous.length,
      periodStart: previous.start,
      periodEnd: previous.end,
    });
  }
  return cycles;
}

/**
 * Текст для сводки «До месячных / овуляции».
 */
export function describeNextEvents(info) {
  const daysToPeriod = Math.max(0, diffDays(info.nextPeriodStart, info.date));
  const daysToOvulation = diffDays(info.ovulationDate, info.date);
  return {
    daysToPeriod,
    daysToOvulation,
    periodLabel: `${daysToPeriod} ${daysWord(daysToPeriod)}`,
  };
}

export function averageCycleLabel(model) {
  return `${model.averageCycleLength} ${daysWord(model.averageCycleLength)}`;
}

export function phaseToneVariable(phaseKey) {
  const map = {
    menstrual: "var(--coral)",
    follicular: "var(--mint)",
    ovulation: "var(--peach)",
    earlyLuteal: "var(--lavender)",
    lateLuteal: "var(--plum)",
  };
  return map[phaseKey] || "var(--rose)";
}

export function averageSexPerCycle(total, cyclesCount) {
  if (!cyclesCount) return null;
  return roundTo(total / cyclesCount, 1);
}
