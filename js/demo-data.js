/**
 * Реалистичный демонстрационный набор за последние ~3 месяца.
 * Три завершённых цикла длиной 27, 29 и 28 дней, менструации 4–5 дней,
 * несколько отметок близости разных видов с количеством раз, заметки.
 */

import { addDays, todayISO } from "./utils.js";
import { emptyIntimacy, normalizeLog } from "./cycle.js";

const PERIOD_PATTERNS = [
  ["heavy", "medium", "medium", "light", "light"],
  ["heavy", "medium", "light", "light"],
  ["heavy", "heavy", "medium", "light", "light"],
  ["heavy", "medium", "light", "light"],
];

export function buildDemoData(today = todayISO()) {
  const currentStart = addDays(today, -12);
  const starts = [
    addDays(currentStart, -(28 + 29 + 27)),
    addDays(currentStart, -(28 + 29)),
    addDays(currentStart, -28),
    currentStart,
  ];
  const periodLengths = [5, 4, 5, 4];
  const logs = {};
  const stamp = Date.now();

  const ensure = (date) => {
    if (!logs[date]) {
      logs[date] = {
        bleeding: "none",
        intimacy: emptyIntimacy(),
        note: "",
        updatedAt: stamp,
      };
    }
    return logs[date];
  };

  starts.forEach((start, index) => {
    const pattern = PERIOD_PATTERNS[index];
    const length = periodLengths[index];
    for (let day = 0; day < length; day += 1) {
      const date = addDays(start, day);
      const entry = ensure(date);
      entry.bleeding = pattern[day] || "light";
      entry.updatedAt = stamp - (12 - day);
    }
  });

  const intimacyEntries = [
    { date: addDays(starts[0], 11), counts: { unprotected: 1 } },
    { date: addDays(starts[0], 13), counts: { protected: 1 } },
    {
      date: addDays(starts[1], 18),
      counts: { protected: 1, cunnilingus: 1 },
    },
    { date: addDays(starts[2], 7), counts: { protected: 2 } },
    {
      date: addDays(starts[2], 16),
      counts: { unprotected: 1, blowjob: 1 },
    },
    { date: addDays(starts[3], 8), counts: { protected: 1 } },
    {
      date: addDays(starts[3], 11),
      counts: { unprotected: 1, blowjob: 2, cunnilingus: 1 },
    },
  ];

  for (const entry of intimacyEntries) {
    if (entry.date > today) continue;
    const log = ensure(entry.date);
    for (const [key, count] of Object.entries(entry.counts)) {
      log.intimacy[key] = (log.intimacy[key] || 0) + count;
    }
    log.updatedAt = stamp;
  }

  const notes = [
    {
      date: addDays(starts[0], 8),
      text: "Неделя лёгкая: много энергии, успела всё запланированное.",
    },
    {
      date: addDays(starts[1], 23),
      text: "ПМС: хочется сладкого и тишины. Вечер без экранов помог.",
    },
    {
      date: addDays(starts[2], 2),
      text: "Второй день — больше отдыха и тепла.",
    },
    {
      date: addDays(starts[3], 1),
      text: "Первый день прошёл спокойно, больше отдыхала.",
    },
  ];

  for (const note of notes) {
    if (note.date > today) continue;
    const log = ensure(note.date);
    log.note = note.text;
    log.updatedAt = stamp;
  }

  const normalizedLogs = {};
  for (const [date, log] of Object.entries(logs)) {
    if (date > today) continue;
    const normalized = normalizeLog(log);
    if (normalized) normalizedLogs[date] = normalized;
  }

  return {
    settings: {
      lastPeriodStart: currentStart,
      cycleLength: 28,
      periodLength: 5,
      updatedAt: stamp,
      createdAt: stamp,
    },
    logs: normalizedLogs,
    meta: {
      cycles: [27, 29, 28],
      currentStart,
      periodStarts: starts,
    },
  };
}
