/**
 * Общие утилиты дат, форматирования и валидации.
 * Все даты в приложении хранятся строками YYYY-MM-DD в локальном часовом поясе.
 */

export const MONTHS_NOMINATIVE = [
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
  "Июль",
  "Август",
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
];

export const MONTHS_GENITIVE = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];

export const MONTHS_SHORT = [
  "янв.",
  "февр.",
  "мар.",
  "апр.",
  "мая",
  "июн.",
  "июл.",
  "авг.",
  "сент.",
  "окт.",
  "нояб.",
  "дек.",
];

export const WEEKDAYS_SHORT = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
export const WEEKDAYS_FULL = [
  "понедельник",
  "вторник",
  "среда",
  "четверг",
  "пятница",
  "суббота",
  "воскресенье",
];

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function pad2(value) {
  return String(value).padStart(2, "0");
}

/** Безопасно создаёт локальную дату из YYYY-MM-DD. */
export function parseISODate(iso) {
  if (typeof iso !== "string") return null;
  const match = ISO_RE.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

export function isValidISODate(iso) {
  return Boolean(parseISODate(iso));
}

/** Форматирует локальную дату в YYYY-MM-DD. */
export function toISODate(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function todayISO() {
  return toISODate(new Date());
}

/** Прибавляет дни к ISO-дате и возвращает ISO-дату. */
export function addDays(iso, amount) {
  const date = typeof iso === "string" ? parseISODate(iso) : iso;
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
  date.setDate(date.getDate() + Number(amount));
  return toISODate(date);
}

/**
 * Разница между датами в календарных днях (a - b).
 * Считаем через UTC, чтобы переход на летнее время не давал дробные сутки.
 */
export function diffDays(a, b) {
  const da = typeof a === "string" ? parseISODate(a) : a;
  const db = typeof b === "string" ? parseISODate(b) : b;
  if (!da || !db) return 0;
  const ua = Date.UTC(da.getFullYear(), da.getMonth(), da.getDate());
  const ub = Date.UTC(db.getFullYear(), db.getMonth(), db.getDate());
  return Math.round((ua - ub) / 86400000);
}

export function compareISODate(a, b) {
  return String(a).localeCompare(String(b));
}

export function maxISODate(...dates) {
  const valid = dates.filter((d) => isValidISODate(d));
  return valid.sort(compareISODate).at(-1) || "";
}

export function minISODate(...dates) {
  const valid = dates.filter((d) => isValidISODate(d));
  return valid.sort(compareISODate)[0] || "";
}

/** Количество дней в месяце (month — 0..11). */
export function daysInMonth(year, month) {
  return new Date(year, month + 1, 0).getDate();
}

/** Прибавляет месяцы, аккуратно подрезая день до конца месяца. */
export function addMonths(date, amount) {
  const source = new Date(date.getTime());
  const targetDay = source.getDate();
  source.setDate(1);
  source.setMonth(source.getMonth() + Number(amount));
  source.setDate(Math.min(targetDay, daysInMonth(source.getFullYear(), source.getMonth())));
  return source;
}

export function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function formatMonthYear(year, month) {
  return `${MONTHS_NOMINATIVE[month]} ${year}`;
}

/** «9 декабря» или «9 декабря 2026». */
export function formatDayMonth(iso, withYear = false) {
  const date = parseISODate(iso);
  if (!date) return "";
  const base = `${date.getDate()} ${MONTHS_GENITIVE[date.getMonth()]}`;
  return withYear ? `${base} ${date.getFullYear()}` : base;
}

export function formatFullDate(iso) {
  return formatDayMonth(iso, true);
}

/** «9 дек.» — для компактных подписей. */
export function formatShortDate(iso, withYear = false) {
  const date = parseISODate(iso);
  if (!date) return "";
  const base = `${date.getDate()} ${MONTHS_SHORT[date.getMonth()]}`;
  return withYear ? `${base} ${date.getFullYear()}` : base;
}

export function formatWeekday(iso) {
  const date = parseISODate(iso);
  if (!date) return "";
  const index = (date.getDay() + 6) % 7;
  return WEEKDAYS_FULL[index];
}

/** Диапазон дат: «4 сентября — 30 сентября 2026». */
export function formatDateRange(startIso, endIso) {
  const start = parseISODate(startIso);
  const end = parseISODate(endIso);
  if (!start || !end) return "";
  if (startIso === endIso) return formatDayMonth(startIso, true);
  if (start.getFullYear() === end.getFullYear()) {
    if (start.getMonth() === end.getMonth()) {
      return `${start.getDate()}–${end.getDate()} ${MONTHS_GENITIVE[end.getMonth()]} ${end.getFullYear()}`;
    }
    return `${start.getDate()} ${MONTHS_GENITIVE[start.getMonth()]} — ${end.getDate()} ${MONTHS_GENITIVE[end.getMonth()]} ${end.getFullYear()}`;
  }
  return `${formatDayMonth(startIso, true)} — ${formatDayMonth(endIso, true)}`;
}

export function pluralRu(number, one, few, many) {
  const n = Math.abs(Math.round(Number(number) || 0));
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

export function daysWord(number) {
  return pluralRu(number, "день", "дня", "дней");
}

export function cyclesWord(number) {
  return pluralRu(number, "цикл", "цикла", "циклов");
}

export function actsWord(number) {
  return pluralRu(number, "раз", "раза", "раз");
}

export function clamp(number, min, max) {
  return Math.min(max, Math.max(min, Number(number)));
}

export function roundTo(number, digits = 0) {
  const factor = 10 ** digits;
  return Math.round(Number(number) * factor) / factor;
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

/** Приводит логин к виду без @, пробелов и в нижнем регистре. */
export function normalizeLogin(value) {
  return String(value ?? "")
    .trim()
    .replace(/^@+/, "")
    .toLowerCase();
}

/** Валидация логина. Возвращает { ok, message }. */
export function validateLogin(value) {
  const login = normalizeLogin(value);
  if (!login) {
    return { ok: false, message: "Введите логин." };
  }
  if (login.length < 3) {
    return {
      ok: false,
      message: "Логин должен содержать минимум 3 символа.",
    };
  }
  if (login.length > 24) {
    return {
      ok: false,
      message: "Логин должен содержать не больше 24 символов.",
    };
  }
  if (!/^[a-z0-9_]+$/i.test(login)) {
    return {
      ok: false,
      message:
        "Логин может содержать только латинские буквы, цифры и нижнее подчёркивание.",
    };
  }
  return { ok: true, message: "", login };
}

export function validatePassword(value) {
  if (!value) return { ok: false, message: "Введите пароль." };
  if (String(value).length < 6) {
    return {
      ok: false,
      message: "Пароль должен быть не менее 6 символов.",
    };
  }
  return { ok: true, message: "" };
}

export function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function debounce(fn, delay = 200) {
  let timer = 0;
  return (...args) => {
    clearTimeout(timer);
    timer = window.setTimeout(() => fn(...args), delay);
  };
}

export function greetingForHour(hour = new Date().getHours()) {
  if (hour >= 5 && hour < 12) return "Доброе утро";
  if (hour >= 12 && hour < 18) return "Добрый день";
  if (hour >= 18 && hour < 23) return "Добрый вечер";
  return "Доброй ночи";
}

/** Экранирует переводы строк для безопасного вставления в HTML. */
export function textToHtml(text) {
  return escapeHtml(text).replaceAll("\n", "<br>");
}
