/**
 * Excel-экспорт и импорт через SheetJS (глобальный XLSX с CDN).
 * Формат выгрузки: «Дата | Фаза цикла | Менструация/Интенсивность |
 * Защищённый секс | Незащищённый секс | Минет | Куни | Заметки».
 */

import {
  clamp,
  addDays,
  formatDateRange,
  formatFullDate,
  isValidISODate,
  minISODate,
  todayISO,
  toISODate,
} from "./utils.js";
import {
  INTIMACY_MAX,
  INTIMACY_OPTIONS,
  PHASES,
  bleedingLabel,
  emptyIntimacy,
  getCompletedCycles,
  getDayInfo,
  hasLogData,
  intimacyTotal,
  normalizeLog,
  normalizeIntimacy,
} from "./cycle.js";

const HEADERS = [
  "Дата",
  "Фаза цикла",
  "Менструация/Интенсивность",
  "Защищённый секс",
  "Незащищённый секс",
  "Минет",
  "Куни",
  "Заметки",
];

function getXlsx() {
  if (!window.XLSX) {
    throw new Error(
      "Библиотека Excel не загрузилась. Проверьте интернет и обновите страницу.",
    );
  }
  return window.XLSX;
}

/**
 * Выгружает всю историю по сегодняшний день. Даже пустые дни включаются,
 * чтобы в таблице была видна фаза каждого дня.
 */
export function exportDiaryToExcel(model, login = "") {
  const XLSX = getXlsx();
  const today = model.today || todayISO();
  const logDates = Object.keys(model.logs);
  const periodStart = model.periods[0]?.start || "";
  const settingsStart = model.settings.lastPeriodStart || "";
  let start = minISODate(...logDates, periodStart, settingsStart) || today;
  if (start > today) start = today;

  const rows = [HEADERS];
  let cursor = start;
  let guard = 0;
  while (cursor <= today && guard < 20000) {
    const info = getDayInfo(model, cursor);
    const log = model.logs[cursor] || null;
    const intimacy = log?.intimacy || emptyIntimacy();
    rows.push([
      cursor,
      PHASES[info.phaseKey]?.title || "—",
      bleedingLabel(log?.bleeding),
      intimacy.protected || 0,
      intimacy.unprotected || 0,
      intimacy.blowjob || 0,
      intimacy.cunnilingus || 0,
      log?.note || "",
    ]);
    cursor = addDays(cursor, 1);
    guard += 1;
  }

  const workbook = XLSX.utils.book_new();
  const diarySheet = XLSX.utils.aoa_to_sheet(rows);
  diarySheet["!cols"] = [
    { wch: 12 },
    { wch: 25 },
    { wch: 26 },
    { wch: 17 },
    { wch: 18 },
    { wch: 9 },
    { wch: 8 },
    { wch: 58 },
  ];
  diarySheet["!autofilter"] = { ref: `A1:H${rows.length}` };
  XLSX.utils.book_append_sheet(workbook, diarySheet, "Дневник");

  const cycles = getCompletedCycles(model);
  const totals = emptyIntimacy();
  for (const log of Object.values(model.logs)) {
    const counts = normalizeIntimacy(log.intimacy);
    for (const option of INTIMACY_OPTIONS) {
      totals[option.key] += counts[option.key];
    }
  }
  const sexCount = intimacyTotal(totals);
  const summary = [
    ["Параметр", "Значение"],
    ["Приложение", "В унисон"],
    ["Пользователь", login ? `@${login}` : "—"],
    ["Дата выгрузки", formatFullDate(today)],
    ["Период дневника", formatDateRange(start, today)],
    ["Средняя длина цикла", `${model.averageCycleLength} дн.`],
    ["Средняя длительность менструации", `${model.averagePeriodLength} дн.`],
    ["Завершённых циклов", cycles.length],
    ["Отмечено половых актов", sexCount],
    ["Защищённый секс", totals.protected],
    ["Незащищённый секс", totals.unprotected],
    ["Минет", totals.blowjob],
    ["Куни", totals.cunnilingus],
    ["Всего дней с записями", Object.keys(model.logs).length],
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(summary);
  summarySheet["!cols"] = [{ wch: 38 }, { wch: 30 }];
  XLSX.utils.book_append_sheet(workbook, summarySheet, "Сводка");

  const filename = `V_unison_export_${today}.xlsx`;
  XLSX.writeFile(workbook, filename, { compression: true });
  return { filename, rows: rows.length - 1, start, end: today };
}

function normalizeHeader(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/\s+/g, " ");
}

function pickValue(row, matcher) {
  for (const [key, value] of Object.entries(row)) {
    if (matcher(normalizeHeader(key))) return value;
  }
  return undefined;
}

function parseDateCell(value, XLSX) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return toISODate(value);
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    try {
      const parsed = XLSX.SSF.parse_date_code(value);
      if (!parsed) return null;
      const iso = `${parsed.y}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}`;
      return isValidISODate(iso) ? iso : null;
    } catch {
      return null;
    }
  }

  const text = String(value ?? "").trim();
  if (!text) return null;

  let match = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
  if (match) {
    const iso = `${match[1]}-${match[2]}-${match[3]}`;
    return isValidISODate(iso) ? iso : null;
  }

  match = text.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  if (match) {
    let day = Number(match[1]);
    let month = Number(match[2]);
    // Если первое число не может быть днём, трактуем как mm/dd/yyyy.
    if (day > 12 && month > 12) return null;
    if (month > 12 && day <= 12) {
      [day, month] = [month, day];
    }
    const iso = `${match[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return isValidISODate(iso) ? iso : null;
  }

  match = text.match(/^(\d{4})[./](\d{1,2})[./](\d{1,2})$/);
  if (match) {
    const iso = `${match[1]}-${String(match[2]).padStart(2, "0")}-${String(match[3]).padStart(2, "0")}`;
    return isValidISODate(iso) ? iso : null;
  }

  return null;
}

function normalizeBleeding(value) {
  const text = String(value ?? "")
    .trim()
    .toLowerCase()
    .replaceAll("ё", "е");
  if (!text || text === "нет" || text === "no" || text === "none" || text === "0") {
    return "none";
  }
  if (/скуд|маз|light|spot/.test(text)) return "light";
  if (/умер|medium|норм/.test(text)) return "medium";
  if (/обил|heavy|сильн/.test(text)) return "heavy";
  return "none";
}

function normalizeSex(value) {
  const text = String(value ?? "")
    .trim()
    .toLowerCase()
    .replaceAll("ё", "е");
  if (!text) return false;
  if (["да", "yes", "true", "1", "был", "была"].includes(text)) return true;
  if (["нет", "no", "false", "0", "не был", "не была"].includes(text)) {
    return false;
  }
  return false;
}

function normalizeProtection(value) {
  const text = String(value ?? "")
    .trim()
    .toLowerCase()
    .replaceAll("ё", "е");
  if (!text || text === "—" || text === "-" || text === "нет") return null;
  if (/незащищ|unprotected|без/.test(text)) return "unprotected";
  if (/защищ|protected|презерв|condom/.test(text)) return "protected";
  return null;
}

function normalizeCount(value) {
  const text = String(value ?? "").trim();
  if (!text || text === "—" || text === "-") return 0;
  const number = Number.parseInt(text.replace(",", "."), 10);
  return Number.isFinite(number) ? clamp(number, 0, INTIMACY_MAX) : 0;
}

/**
 * Парсит .xlsx/.xls и возвращает подготовленные записи дневника.
 * @param {File} file
 */
export async function parseDiaryExcel(file) {
  const XLSX = getXlsx();
  if (!file) throw new Error("Файл не выбран.");
  const buffer = await file.arrayBuffer();
  let workbook;
  try {
    // Даты оставляем серийными числами Excel: так они не «съезжают» на день
    // из-за часового пояса при разборе в браузере.
    workbook = XLSX.read(new Uint8Array(buffer), {
      type: "array",
      cellDates: false,
    });
  } catch {
    throw new Error("Не удалось прочитать файл. Убедитесь, что это Excel-таблица.");
  }

  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error("В файле нет листов.");
  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: true });
  if (!rows.length) throw new Error("В таблице нет данных.");

  const firstRow = rows[0];
  const headerKeys = Object.keys(firstRow).map(normalizeHeader);
  const dateHeader = Object.keys(firstRow).find((key) => {
    const normalized = normalizeHeader(key);
    return normalized === "дата" || normalized.startsWith("дата ");
  });
  if (!dateHeader) {
    throw new Error(
      "Не найден столбец «Дата». Используйте файл, созданный кнопкой «Экспорт в Excel».",
    );
  }

  const hasIntimacyColumns =
    headerKeys.some(
      (key) => key.includes("защищ") && key.includes("секс"),
    ) ||
    headerKeys.some(
      (key) => key.includes("незащищ") && key.includes("секс"),
    ) ||
    headerKeys.some((key) => key.includes("минет")) ||
    headerKeys.some((key) => key.includes("куни"));

  const logs = {};
  let validRows = 0;
  let invalidDates = 0;
  let emptyRows = 0;

  for (const row of rows) {
    const rawDate = pickValue(
      row,
      (key) => key === "дата" || key.startsWith("дата "),
    );
    if (!rawDate) {
      emptyRows += 1;
      continue;
    }
    const date = parseDateCell(rawDate, XLSX);
    if (!date) {
      invalidDates += 1;
      continue;
    }

    const bleeding = normalizeBleeding(
      pickValue(
        row,
        (key) =>
          key.includes("менструац") ||
          key.includes("интенсив") ||
          key.includes("кровотеч"),
      ),
    );
    const intimacy = emptyIntimacy();
    if (hasIntimacyColumns) {
      intimacy.protected = normalizeCount(
        pickValue(
          row,
          (key) =>
            key.includes("защищ") &&
            !key.includes("незащищ") &&
            key.includes("секс"),
        ),
      );
      intimacy.unprotected = normalizeCount(
        pickValue(
          row,
          (key) => key.includes("незащищ") && key.includes("секс"),
        ),
      );
      intimacy.blowjob = normalizeCount(
        pickValue(row, (key) => key.includes("минет")),
      );
      intimacy.cunnilingus = normalizeCount(
        pickValue(row, (key) => key.includes("куни")),
      );
    }
    const sex = hasIntimacyColumns
      ? false
      : normalizeSex(
          pickValue(row, (key) => key === "секс" || key.includes("полов")),
        );
    const protection = hasIntimacyColumns
      ? null
      : normalizeProtection(
          pickValue(row, (key) => key === "защита" || key.includes("защит")),
        );
    const noteValue = pickValue(
      row,
      (key) => key.includes("замет") || key.includes("коммент"),
    );
    const note = String(noteValue ?? "").slice(0, 500).trim();

    const log = normalizeLog({
      bleeding,
      intimacy: hasIntimacyColumns ? intimacy : undefined,
      sex,
      protection: sex ? protection : null,
      note,
      updatedAt: Date.now(),
    });

    validRows += 1;
    if (log && hasLogData(log)) logs[date] = log;
  }

  return {
    logs,
    validRows,
    invalidDates,
    emptyRows,
    fileCount: Object.keys(logs).length,
    sheetName,
  };
}

export { HEADERS };
