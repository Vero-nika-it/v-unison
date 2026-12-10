/**
 * В УНИСОН — точка входа приложения.
 * Здесь собраны состояние, авторизация, синхронизация и рендеринг интерфейса.
 */

import {
  addDays,
  addMonths,
  clamp,
  daysWord,
  debounce,
  escapeHtml,
  formatDateRange,
  formatDayMonth,
  formatFullDate,
  formatMonthYear,
  formatShortDate,
  formatWeekday,
  greetingForHour,
  isValidISODate,
  parseISODate,
  pluralRu,
  todayISO,
  toISODate,
  validateLogin,
  validatePassword,
} from "./utils.js";
import {
  PHASES,
  bleedingLabel,
  buildCycleModel,
  getDayInfo,
  hasLogData,
  normalizeLog,
  normalizeLogs,
  normalizeSettings,
  ovulationDay,
  phaseToneVariable,
} from "./cycle.js";
import { computeStats, rangeLabel } from "./stats.js";
import { buildDemoData } from "./demo-data.js";
import {
  authErrorMessage,
  changePassword,
  clearUserData,
  getLogin,
  initFirebase,
  mergeImportedLogs,
  onAuthStateChanged,
  registerWithLogin,
  replaceImportedLogs,
  saveDay,
  saveDemoData,
  saveInitialSetup,
  saveSettings,
  signInWithLogin,
  signOutUser,
  subscribeConnection,
  subscribeLogs,
  subscribeSettings,
} from "./firebase-service.js";
import { firebaseConfig, isFirebaseConfigured } from "./firebase-config.js";
import { exportDiaryToExcel, parseDiaryExcel } from "./excel.js";
import {
  getInstallState,
  installInstructions,
  promptInstall,
  registerServiceWorker,
  subscribeInstallState,
} from "./install.js";
import {
  closeModal,
  confirmDialog,
  initUI,
  isModalOpen,
  openModal,
  setButtonLoading,
  toast,
} from "./ui.js";

const $ = (id) => document.getElementById(id);

const state = {
  user: null,
  login: "",
  settings: null,
  logs: {},
  model: null,
  settingsLoaded: false,
  logsLoaded: false,
  dataError: false,
  dataErrorShown: false,
  connected: null,
  activeView: "calendar",
  statsRange: "3m",
  viewDate: new Date(),
  dayModalDate: null,
  authMode: "login",
  authSubmitting: false,
  settingsFormDirty: false,
  onboardingBusy: false,
  install: getInstallState(),
  pendingImport: null,
  unsubs: [],
  cacheKey: "",
};

const CACHE_PREFIX = "vunison:cache:";

const saveCacheDebounced = debounce(() => {
  if (!state.user) return;
  try {
    const key = `${CACHE_PREFIX}${state.user.uid}`;
    localStorage.setItem(
      key,
      JSON.stringify({
        settings: state.settings,
        logs: state.logs,
        cachedAt: Date.now(),
      }),
    );
  } catch {
    /* localStorage может быть недоступен или переполнен — это не критично. */
  }
}, 280);

/* ========================================================================== */
/*  ЗАПУСК                                                                    */
/* ========================================================================== */

function boot() {
  initUI();
  bindAuthEvents();
  bindAppEvents();
  bindCalendarEvents();
  bindDayEvents();
  bindSettingsEvents();
  bindImportEvents();
  bindInstallEvents();
  bindGlobalEvents();

  const today = todayISO();
  for (const id of [
    "onboardingLastPeriod",
    "settingsLastPeriod",
  ]) {
    const input = $(id);
    if (input) input.max = today;
  }
  resetOnboardingDefaults();
  subscribeInstallState(updateInstallUI);

  registerServiceWorker();

  if (!isFirebaseConfigured(firebaseConfig)) {
    showConfigScreen(
      "Заполните js/firebase-config.js своими ключами Firebase и перезагрузите страницу.",
    );
    return;
  }

  try {
    initFirebase();
  } catch (error) {
    showConfigScreen(
      error?.message ||
        "Не удалось подключиться к Firebase. Проверьте конфигурацию и интернет.",
    );
    return;
  }

  try {
    onAuthStateChanged(handleAuthState);
  } catch (error) {
    showConfigScreen(
      error?.message ||
        "Не удалось запустить Firebase Authentication. Проверьте конфигурацию.",
    );
  }
}

function hideSplash() {
  const splash = $("splash");
  if (!splash || splash.hidden) return;
  splash.classList.add("is-leaving");
  window.setTimeout(() => {
    splash.hidden = true;
  }, 420);
}

function setScreen(name) {
  document.body.dataset.screen = name;
  $("configScreen").hidden = name !== "config";
  $("authScreen").hidden = name !== "auth";
  $("appScreen").hidden = name !== "app";
  if (name !== "splash") hideSplash();
}

function showConfigScreen(message) {
  setScreen("config");
  const error = $("configError");
  if (error) {
    error.textContent = message || "";
    error.hidden = !message;
  }
}

function handleAuthState(user) {
  if (user) {
    state.user = user;
    state.login = getLogin(user) || "";
    state.authSubmitting = false;
    updateAccountLabels();
    setScreen("app");
    attachUserData(user.uid);
    return;
  }

  detachUserData();
  state.user = null;
  state.login = "";
  state.settings = null;
  state.logs = {};
  state.model = null;
  state.settingsLoaded = false;
  state.logsLoaded = false;
  state.settingsFormDirty = false;
  state.pendingImport = null;
  state.authSubmitting = false;

  for (const id of ["onboardingModal", "dayModal", "installModal", "importModal"]) {
    if (isModalOpen(id)) closeModal(id);
  }
  updateAccountLabels();
  setScreen("auth");
  resetAuthFormState();
}

/* ========================================================================== */
/*  АВТОРИЗАЦИЯ                                                               */
/* ========================================================================== */

function setAuthMode(mode) {
  state.authMode = mode === "register" ? "register" : "login";
  const isRegister = state.authMode === "register";

  document.querySelectorAll("[data-auth-mode]").forEach((tab) => {
    const active = tab.dataset.authMode === state.authMode;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", active ? "true" : "false");
  });

  $("confirmPasswordField").hidden = !isRegister;
  $("confirmPasswordInput").required = isRegister;
  $("authTitle").textContent = isRegister
    ? "Создать аккаунт"
    : "С возвращением";
  $("authSubtitle").textContent = isRegister
    ? "Придумайте логин и пароль — настоящая почта не понадобится."
    : "Войдите, чтобы вернуться к своему календарю.";
  $("authSubmit").textContent = isRegister ? "Зарегистрироваться" : "Войти";
  $("passwordInput").autocomplete = isRegister
    ? "new-password"
    : "current-password";
  hideAuthError();
}

function resetAuthFormState() {
  setAuthMode("login");
  $("authForm").reset();
  hideAuthError();
  $("passwordInput").type = "password";
  $("togglePassword").setAttribute("aria-pressed", "false");
  $("togglePassword").setAttribute("aria-label", "Показать пароль");
  $("togglePassword").querySelector("use").setAttribute("href", "#i-eye");
}

function showAuthError(message) {
  const box = $("authError");
  box.textContent = message;
  box.hidden = false;
}

function hideAuthError() {
  const box = $("authError");
  box.hidden = true;
  box.textContent = "";
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  if (state.authSubmitting) return;
  hideAuthError();

  const loginValidation = validateLogin($("loginInput").value);
  if (!loginValidation.ok) {
    showAuthError(loginValidation.message);
    $("loginInput").focus();
    return;
  }

  const password = $("passwordInput").value;
  const passwordValidation = validatePassword(password);
  if (!passwordValidation.ok) {
    showAuthError(passwordValidation.message);
    $("passwordInput").focus();
    return;
  }

  if (state.authMode === "register") {
    if ($("confirmPasswordInput").value !== password) {
      showAuthError("Пароли не совпадают.");
      $("confirmPasswordInput").focus();
      return;
    }
  }

  state.authSubmitting = true;
  const button = $("authSubmit");
  setButtonLoading(
    button,
    true,
    state.authMode === "register" ? "Создаём аккаунт…" : "Входим…",
  );

  try {
    if (state.authMode === "register") {
      await registerWithLogin(loginValidation.login, password);
    } else {
      await signInWithLogin(loginValidation.login, password);
    }
  } catch (error) {
    showAuthError(
      authErrorMessage(
        error,
        state.authMode === "register" ? "register" : "login",
      ),
    );
    if (String(error?.code || "").includes("email-already-in-use")) {
      $("loginInput").focus();
    } else {
      $("passwordInput").focus();
    }
  } finally {
    state.authSubmitting = false;
    setButtonLoading(button, false);
  }
}

function togglePasswordVisibility() {
  const input = $("passwordInput");
  const button = $("togglePassword");
  const show = input.type === "password";
  input.type = show ? "text" : "password";
  button.setAttribute("aria-pressed", show ? "true" : "false");
  button.setAttribute(
    "aria-label",
    show ? "Скрыть пароль" : "Показать пароль",
  );
  button
    .querySelector("use")
    .setAttribute("href", show ? "#i-eye-off" : "#i-eye");
}

function bindAuthEvents() {
  $("authForm").addEventListener("submit", handleAuthSubmit);
  document.querySelectorAll("[data-auth-mode]").forEach((tab) => {
    tab.addEventListener("click", () => setAuthMode(tab.dataset.authMode));
  });
  $("togglePassword").addEventListener("click", togglePasswordVisibility);
  $("authForm").addEventListener("input", (event) => {
    if (event.target.matches("input")) hideAuthError();
  });
  $("authInstallBtn").addEventListener("click", openInstallModal);
  $("configReloadBtn").addEventListener("click", () => window.location.reload());
}

/* ========================================================================== */
/*  ДАННЫЕ ПОЛЬЗОВАТЕЛЯ, КЭШ И СИНХРОНИЗАЦИЯ                                  */
/* ========================================================================== */

function detachUserData() {
  for (const unsubscribe of state.unsubs) {
    try {
      unsubscribe();
    } catch {
      /* ignore */
    }
  }
  state.unsubs = [];
  state.connected = null;
}

function readCache(uid) {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      settings: parsed.settings || null,
      logs: parsed.logs || {},
    };
  } catch {
    return null;
  }
}

function removeCache(uid) {
  try {
    localStorage.removeItem(`${CACHE_PREFIX}${uid}`);
  } catch {
    /* ignore */
  }
}

function attachUserData(uid) {
  detachUserData();
  state.settingsLoaded = false;
  state.logsLoaded = false;
  state.settings = null;
  state.logs = {};
  state.model = null;
  state.dataError = false;
  state.dataErrorShown = false;
  state.settingsFormDirty = false;
  state.dayModalDate = null;
  state.viewDate = new Date();
  if (state.activeView !== "calendar") switchView("calendar");

  $("settingsLastPeriod").value = "";
  $("cycleLengthInput").value = 28;
  $("periodLengthInput").value = 5;
  $("settingsDerived").textContent = "";
  $("statsContent").innerHTML = `
    <div class="stats-loading"><span class="spinner"></span> Загружаем статистику…</div>
  `;
  renderOverview();

  const cached = readCache(uid);
  if (cached?.settings) {
    state.settings = normalizeSettings(cached.settings);
    state.logs = normalizeLogs(cached.logs);
    state.settingsLoaded = true;
    state.logsLoaded = true;
    rebuildModel();
    populateSettingsForm();
    renderAll();
    maybeShowOnboarding();
  } else {
    showCalendarLoading(true);
  }

  state.unsubs.push(
    subscribeSettings(
      uid,
      (settings) => {
        state.settings = settings ? normalizeSettings(settings) : null;
        state.settingsLoaded = true;
        populateSettingsForm();
        rebuildModel();
        renderAll();
        maybeShowOnboarding();
        saveCacheDebounced();
      },
      handleDataError,
    ),
  );

  state.unsubs.push(
    subscribeLogs(
      uid,
      (logs) => {
        state.logs = normalizeLogs(logs);
        state.logsLoaded = true;
        rebuildModel();
        renderAll();
        saveCacheDebounced();
      },
      handleDataError,
    ),
  );

  state.unsubs.push(subscribeConnection(updateConnectionUI));
}

function handleDataError(error) {
  console.error("Ошибка данных Firebase:", error);
  state.dataError = true;
  state.settingsLoaded = true;
  renderAll();
  if (!state.dataErrorShown) {
    state.dataErrorShown = true;
    toast(
      "Не удалось загрузить данные. Проверьте правила Realtime Database и подключение.",
      "error",
      6500,
    );
  }
}

function updateConnectionUI(connected) {
  state.connected = connected;
  const chip = $("syncChip");
  const label = $("syncLabel");
  chip.classList.remove("is-online", "is-offline", "is-connecting");

  if (connected === true) {
    chip.classList.add("is-online");
    chip.title = "Данные синхронизированы с Firebase";
    label.textContent = "Синхронизировано";
    $("settingsSyncText").textContent = "Данные синхронизированы";
  } else if (connected === false) {
    chip.classList.add("is-offline");
    chip.title = "Нет сети — изменения отправятся позже";
    label.textContent = "Не в сети";
    $("settingsSyncText").textContent =
      "Офлайн — изменения сохранятся и отправятся позже";
  } else {
    chip.classList.add("is-connecting");
    chip.title = "Подключение к Firebase";
    label.textContent = "Подключение";
    $("settingsSyncText").textContent = "Подключение к Firebase…";
  }
}

function rebuildModel() {
  state.model = buildCycleModel(state.settings, state.logs);
}

function maybeShowOnboarding() {
  if (!state.user || state.dataError) return;
  if (state.settingsLoaded && !state.settings) {
    if (!isModalOpen("onboardingModal")) {
      resetOnboardingDefaults();
      openModal("onboardingModal");
    }
    return;
  }
  if (state.settings && isModalOpen("onboardingModal") && !state.onboardingBusy) {
    closeModal("onboardingModal");
  }
}

function showCalendarLoading(show) {
  $("calendarLoading").hidden = !show;
  $("calendarGrid").hidden = show;
}

/* ========================================================================== */
/*  РЕНДЕРИНГ                                                                 */
/* ========================================================================== */

function renderAll() {
  updateAccountLabels();
  $("calendarGreeting").textContent = greetingForHour();
  renderOverview();
  renderCalendar();
  renderStats();
  renderSettingsMeta();
  updateConnectionUI(state.connected);
  const ready = state.settingsLoaded;
  showCalendarLoading(!ready);
  $("calendarGrid").hidden = !ready || !state.settings;
}

function updateAccountLabels() {
  const login = state.login;
  const display = login ? `@${login}` : "@—";
  const initial = login ? login.charAt(0).toUpperCase() : "?";
  $("headerLogin").textContent = display;
  $("settingsLogin").textContent = display;
  $("headerAvatar").textContent = initial;
  $("settingsAvatar").textContent = initial;
  $("userChip").title = login ? `Вы вошли как @${login}` : "Ваш логин";
}

function capitalize(value) {
  const text = String(value || "");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function formatDecimal(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "—";
  }
  return String(Number(value)).replace(".", ",");
}

function renderOverview() {
  const container = $("cycleOverview");
  if (!state.settings || !state.model) {
    container.innerHTML = `
      <div class="skeleton skeleton--title"></div>
      <div class="skeleton skeleton--text"></div>
      <div class="skeleton skeleton--text skeleton--short"></div>
    `;
    $("dailyTip").hidden = true;
    return;
  }

  const today = state.model.today;
  const info = getDayInfo(state.model, today);
  const phase = PHASES[info.phaseKey];
  const progress = Math.max(
    3,
    Math.min(100, Math.round((info.cycleDay / info.cycleLength) * 100)),
  );
  const daysToPeriod = Math.max(0, info.daysUntilNextPeriod);
  const daysToOvulation = Math.max(
    0,
    Math.round(
      (parseISODate(info.ovulationDate) - parseISODate(today)) / 86400000,
    ),
  );
  const nextOvulation =
    info.ovulationDate < today
      ? addDays(info.nextPeriodStart, ovulationDay(info.cycleLength) - 1)
      : info.ovulationDate;

  let hint = "";
  if (info.isMenstrual) {
    hint = "Позаботьтесь о себе: тепло, отдых и мягкий темп.";
  } else if (info.isOvulation) {
    hint = "Сегодня день овуляции — пик фертильности.";
  } else if (info.isFertile) {
    hint = "Вы в фертильном окне — повышенная вероятность зачатия.";
  } else if (info.ovulationDate > today) {
    hint = `До овуляции ${daysToOvulation} ${daysWord(daysToOvulation)}.`;
  } else {
    hint = "Фертильное окно уже позади — впереди замедление.";
  }

  container.innerHTML = `
    <div class="overview__head">
      <div class="cycle-ring" style="--progress:${progress}%;--ring-color:${phaseToneVariable(info.phaseKey)}">
        <div class="cycle-ring__inner">
          <strong>${info.cycleDay}</strong>
          <span>день</span>
        </div>
      </div>
      <div class="overview__copy">
        <span class="phase-pill phase-pill--${phase.color}">${escapeHtml(phase.title)}</span>
        <h2 class="overview__title">${escapeHtml(capitalize(phase.subtitle))}</h2>
        <p class="overview__cycle">
          ${info.cycleDay}-й день цикла · ${
            info.isMenstrual
              ? info.isActualPeriod
                ? "идут дни менструации"
                : "прогноз менструации"
              : `до месячных ${daysToPeriod} ${daysWord(daysToPeriod)}`
          }
        </p>
      </div>
    </div>
    <div class="overview__meta">
      <div class="overview__metric">
        <span>Следующие месячные</span>
        <strong>${formatShortDate(info.nextPeriodStart)}</strong>
      </div>
      <div class="overview__metric">
        <span>Овуляция</span>
        <strong>${formatShortDate(nextOvulation)}</strong>
      </div>
    </div>
    <div class="overview__hint">
      <svg class="icon"><use href="#i-sparkle"></use></svg>
      <span>${escapeHtml(hint)}</span>
    </div>
  `;

  const tip = $("dailyTip");
  tip.hidden = false;
  $("dailyTipText").textContent = phase.recommendations;
}

function monthKey(date) {
  return `${date.getFullYear()}-${date.getMonth()}`;
}

function renderCalendar(direction = "none") {
  if (!state.model) return;
  const view = state.viewDate;
  const year = view.getFullYear();
  const month = view.getMonth();
  const monthText = formatMonthYear(year, month);
  if ($("monthLabel").textContent !== monthText) {
    $("monthLabel").textContent = monthText;
  }

  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const start = addDays(toISODate(first), -offset);
  const today = state.model.today;
  const cells = [];

  for (let index = 0; index < 42; index += 1) {
    const date = addDays(start, index);
    const info = getDayInfo(state.model, date);
    const log = state.logs[date] || null;
    const dateObject = parseISODate(date);
    const isCurrentMonth =
      dateObject.getFullYear() === year && dateObject.getMonth() === month;
    const isSelected = state.dayModalDate === date;
    const classes = ["day", `phase-${info.phaseKey}`];

    if (!isCurrentMonth) classes.push("is-outside");
    if (info.isActualPeriod) {
      classes.push("is-actual-period");
      if (log?.bleeding && log.bleeding !== "none") {
        classes.push(`bleed-${log.bleeding}`);
      }
    }
    if (info.isPredictedPeriod) classes.push("is-predicted-period");
    if (info.isFertile) classes.push("is-fertile");
    if (info.isOvulation) classes.push("is-ovulation");
    if (date === today) classes.push("is-today");
    if (isSelected) classes.push("is-selected");

    const notes = [];
    if (date === today) notes.push("сегодня");
    if (info.isActualPeriod) {
      notes.push(`менструация: ${bleedingLabel(log?.bleeding).toLowerCase()}`);
    } else if (info.isPredictedPeriod) {
      notes.push("прогноз менструации");
    }
    if (info.isOvulation) notes.push("овуляция");
    else if (info.isFertile) notes.push("фертильное окно");
    if (log?.sex) notes.push("отмечена близость");
    if (log?.note) notes.push("есть заметка");
    if (!isCurrentMonth) notes.push("другой месяц");
    const currentAttribute = date === today ? 'aria-current="date"' : "";

    cells.push(`
      <button
        type="button"
        class="${classes.join(" ")}"
        data-date="${date}"
        role="gridcell"
        ${currentAttribute}
        aria-selected="${isSelected ? "true" : "false"}"
        aria-label="${escapeHtml(
          `${formatFullDate(date)}. ${PHASES[info.phaseKey].title}. ${info.cycleDay}-й день цикла.${notes.length ? ` ${notes.join(", ")}.` : ""}`,
        )}"
      >
        <span class="day__number">${dateObject.getDate()}</span>
        ${info.isOvulation ? '<span class="day__ovulation" aria-hidden="true">✦</span>' : ""}
        <span class="day__marks" aria-hidden="true">
          ${log?.sex ? '<span class="day__mark day__mark--sex"></span>' : ""}
          ${log?.note ? '<span class="day__mark day__mark--note"></span>' : ""}
        </span>
      </button>
    `);
  }

  const grid = $("calendarGrid");
  const weeks = [];
  for (let index = 0; index < 6; index += 1) {
    weeks.push(
      `<div class="calendar-week" role="row">${cells
        .slice(index * 7, index * 7 + 7)
        .join("")}</div>`,
    );
  }
  grid.innerHTML = weeks.join("");
  if (direction === "next" || direction === "prev") {
    grid.classList.remove("slide-next", "slide-prev");
    void grid.offsetWidth;
    grid.classList.add(direction === "next" ? "slide-next" : "slide-prev");
  }
}

function renderStats() {
  const container = $("statsContent");
  if (!state.settings || !state.model) {
    container.innerHTML = `
      <div class="empty-state">
        <span class="empty-state__icon"><svg class="icon"><use href="#i-calendar"></use></svg></span>
        <strong>Нужно немного данных</strong>
        <p>Настройте цикл и отметьте несколько дней — здесь появится статистика.</p>
      </div>
    `;
    return;
  }

  const stats = computeStats(state.model, state.statsRange);
  const periodValue = formatDecimal(stats.averagePeriod);
  const cycleValue = formatDecimal(stats.averageCycle);
  const sexValue = stats.totalActs;
  const perCycleValue = formatDecimal(stats.perCycle);

  const protectedText =
    stats.protectedCount > 0
      ? `<strong>${stats.protectedCount}</strong> защищ.`
      : "0 защищ.";
  const unprotectedText =
    stats.unprotectedCount > 0
      ? `<strong>${stats.unprotectedCount}</strong> незащищ.`
      : "0 незащищ.";
  const unspecifiedText =
    stats.unspecifiedCount > 0
      ? ` · ${stats.unspecifiedCount} без уточнения`
      : "";

  const historyHtml = stats.cycles.length
    ? `<ul class="cycle-list">
        ${stats.cycles
          .map((cycle) => {
            const maxLength = Math.max(
              ...stats.cycles.map((item) => item.length),
              35,
            );
            const width = Math.max(
              18,
              Math.round((cycle.length / maxLength) * 100),
            );
            return `
              <li class="cycle-row">
                <div class="cycle-row__date">
                  <strong>${formatDateRange(cycle.start, cycle.end)}</strong>
                  <span>Менструация ${cycle.periodLength} ${daysWord(cycle.periodLength)}</span>
                </div>
                <span class="cycle-row__length">${cycle.length} дн.</span>
                <div class="cycle-row__bar" aria-hidden="true">
                  <span style="width:${width}%"></span>
                </div>
              </li>
            `;
          })
          .join("")}
      </ul>`
    : `<div class="empty-state">
        <span class="empty-state__icon"><svg class="icon"><use href="#i-chart"></use></svg></span>
        <strong>Пока нет завершённых циклов</strong>
        <p>Когда вы отметите следующую менструацию, здесь появится длина предыдущего цикла.</p>
      </div>`;

  container.innerHTML = `
    <div class="stats-grid">
      <article class="metric metric--coral">
        <span class="metric__icon"><svg class="icon"><use href="#i-calendar"></use></svg></span>
        <p class="metric__label">Средняя менструация</p>
        <p class="metric__value">${periodValue}<small>дн.</small></p>
        <p class="metric__note">${
          stats.measuredPeriod === null
            ? "по настройкам"
            : `на основе ${stats.periods.length} ${pluralRu(stats.periods.length, "периода", "периодов", "периодов")}`
        }</p>
      </article>

      <article class="metric metric--mint">
        <span class="metric__icon"><svg class="icon"><use href="#i-clock"></use></svg></span>
        <p class="metric__label">Средний цикл</p>
        <p class="metric__value">${cycleValue}<small>дн.</small></p>
        <p class="metric__note">${
          stats.measuredCycle === null
            ? "пока по настройкам"
            : `${stats.cyclesCount} ${pluralRu(stats.cyclesCount, "цикл", "цикла", "циклов")}`
        }</p>
      </article>

      <article class="metric metric--lavender">
        <span class="metric__icon"><svg class="icon"><use href="#i-heart"></use></svg></span>
        <p class="metric__label">Близость</p>
        <p class="metric__value">${sexValue}<small>${pluralRu(sexValue, "раз", "раза", "раз")}</small></p>
        <p class="metric__note">${protectedText} · ${unprotectedText}${unspecifiedText}</p>
      </article>

      <article class="metric metric--peach">
        <span class="metric__icon"><svg class="icon"><use href="#i-chart"></use></svg></span>
        <p class="metric__label">В среднем за цикл</p>
        <p class="metric__value">${perCycleValue}<small>${perCycleValue === "—" ? "" : pluralRu(Number(stats.perCycle), "раз", "раза", "раз")}</small></p>
        <p class="metric__note">${
          stats.cyclesCount
            ? `${stats.cyclesCount} заверш. ${pluralRu(stats.cyclesCount, "цикл", "цикла", "циклов")}`
            : "нужен завершённый цикл"
        }</p>
      </article>
    </div>

    <article class="history-card">
      <div class="history-card__head">
        <div>
          <p class="eyebrow">История</p>
          <h2>Завершённые циклы</h2>
        </div>
        <span class="history-count">${stats.cycles.length}</span>
      </div>
      ${historyHtml}
    </article>

    <p class="stats-summary-note">
      <svg class="icon"><use href="#i-info"></use></svg>
      <span>${escapeHtml(capitalize(stats.label))}. Средние значения пересчитываются по вашим фактическим отметкам; если данных мало, используются параметры из настроек.</span>
    </p>
  `;
}

function renderSettingsMeta() {
  if (!state.model) return;
  const derived = $("settingsDerived");
  const latestActual = state.model.lastLoggedStart;

  if (!state.settings) {
    derived.textContent =
      "Настройте параметры цикла, чтобы приложение построило прогноз.";
    return;
  }

  const parts = [
    `Сейчас в расчёте: цикл ${state.model.averageCycleLength} дн., менструация ${state.model.averagePeriodLength} дн.`,
  ];
  if (state.model.experiencedCycleLength === null) {
    parts.push("Пока используются базовые параметры — добавьте больше отметок.");
  }
  if (latestActual) {
    parts.push(`Последняя фактическая менструация: ${formatDayMonth(latestActual)}.`);
  }
  derived.textContent = parts.join(" ");
}

function populateSettingsForm() {
  if (!state.settings || state.settingsFormDirty) return;
  $("settingsLastPeriod").value = state.settings.lastPeriodStart || "";
  $("cycleLengthInput").value = state.settings.cycleLength;
  $("periodLengthInput").value = state.settings.periodLength;
}

function parseNumber(value, fallback) {
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) ? number : fallback;
}

/* ========================================================================== */
/*  КАЛЕНДАРЬ И ДЕНЬ                                                          */
/* ========================================================================== */

function bindCalendarEvents() {
  $("prevMonthBtn").addEventListener("click", () => {
    state.viewDate = addMonths(state.viewDate, -1);
    renderCalendar("prev");
  });
  $("nextMonthBtn").addEventListener("click", () => {
    state.viewDate = addMonths(state.viewDate, 1);
    renderCalendar("next");
  });
  $("todayBtn").addEventListener("click", () => {
    state.viewDate = new Date();
    renderCalendar("none");
  });
  $("calendarGrid").addEventListener("click", (event) => {
    const cell = event.target.closest("[data-date]");
    if (!cell) return;
    openDay(cell.dataset.date);
  });
}

function openDay(date) {
  const parsed = parseISODate(date);
  if (!parsed) return;
  const currentMonth = monthKey(state.viewDate);
  const targetMonth = monthKey(parsed);
  if (currentMonth !== targetMonth) {
    state.viewDate = parsed;
    renderCalendar("none");
  }
  state.dayModalDate = date;
  renderCalendar();
  renderDayModal(date);
  openModal("dayModal");
}

function renderDayModal(date) {
  const info = getDayInfo(state.model, date);
  const log = normalizeLog(state.logs[date]);
  const bleeding = log?.bleeding || "none";
  const sex = Boolean(log?.sex);
  const protection = log?.protection || "protected";

  $("dayWeekday").textContent = `${capitalize(formatWeekday(date))} · ${info.cycleDay}-й день цикла`;
  $("dayModalTitle").textContent = formatFullDate(date);
  const phaseCard = $("dayPhaseCard");
  phaseCard.className = `phase-card phase-card--${info.phase.color}`;
  phaseCard.innerHTML = phaseCardHtml(info);

  document.querySelectorAll("#dayBleeding .choice").forEach((button) => {
    const active = button.dataset.bleeding === bleeding;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
  });

  $("daySex").checked = sex;
  $("dayProtectionBlock").hidden = !sex;
  document.querySelectorAll("#dayProtection .segmented__button").forEach((button) => {
    const active = button.dataset.protection === protection;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
  });

  $("dayNotes").value = log?.note || "";
  $("noteCounter").textContent = `${$("dayNotes").value.length} / 500`;
  $("dayError").hidden = true;
  setButtonLoading($("daySaveBtn"), false);
}

function phaseCardHtml(info) {
  const phase = PHASES[info.phaseKey];
  const meta = [];
  if (info.date > state.model.today) meta.push("Прогноз на будущее");
  if (info.isActualPeriod) meta.push("Фактические дни");
  else if (info.isPredictedPeriod && info.date <= state.model.today) {
    meta.push("Прогноз");
  }
  if (info.isOvulation) meta.push("Овуляция");
  else if (info.isFertile) meta.push("Фертильное окно");
  if (info.daysUntilNextPeriod > 0) {
    meta.push(
      `До месячных ${info.daysUntilNextPeriod} ${daysWord(info.daysUntilNextPeriod)}`,
    );
  }
  if (info.nextPeriodStart && !info.isPredictedPeriod) {
    meta.push(`Следующие: ${formatShortDate(info.nextPeriodStart)}`);
  }

  return `
    <div class="phase-card__top">
      <span class="phase-pill phase-pill--${phase.color}">${escapeHtml(phase.title)}</span>
      <span class="phase-card__day">${info.cycleDay}-й день</span>
    </div>
    <h3 class="phase-card__title">
      ${escapeHtml(phase.title)}
      <span class="phase-card__subtitle">${escapeHtml(phase.subtitle)}</span>
    </h3>
    <div class="phase-card__row">
      <span class="phase-card__label">Состояние</span>
      <p class="phase-card__text">${escapeHtml(phase.state)}</p>
    </div>
    <div class="phase-card__row">
      <span class="phase-card__label">Рекомендации</span>
      <p class="phase-card__text">${escapeHtml(phase.recommendations)}</p>
    </div>
    <div class="phase-card__meta">
      ${meta
        .map(
          (item) => `<span class="phase-chip">${escapeHtml(item)}</span>`,
        )
        .join("")}
    </div>
  `;
}

function bindDayEvents() {
  $("dayBleeding").addEventListener("click", (event) => {
    const button = event.target.closest("[data-bleeding]");
    if (!button) return;
    document.querySelectorAll("#dayBleeding .choice").forEach((item) => {
      const active = item === button;
      item.classList.toggle("is-active", active);
      item.setAttribute("aria-pressed", active ? "true" : "false");
    });
    $("dayError").hidden = true;
  });

  $("daySex").addEventListener("change", (event) => {
    const enabled = event.target.checked;
    $("dayProtectionBlock").hidden = !enabled;
    if (enabled) {
      const active = document.querySelector(
        "#dayProtection .segmented__button.is-active",
      );
      if (!active) {
        const first = document.querySelector(
          '#dayProtection [data-protection="protected"]',
        );
        first?.classList.add("is-active");
        first?.setAttribute("aria-pressed", "true");
      }
    }
    $("dayError").hidden = true;
  });

  $("dayProtection").addEventListener("click", (event) => {
    const button = event.target.closest("[data-protection]");
    if (!button) return;
    document.querySelectorAll("#dayProtection .segmented__button").forEach((item) => {
      const active = item === button;
      item.classList.toggle("is-active", active);
      item.setAttribute("aria-pressed", active ? "true" : "false");
    });
  });

  $("dayNotes").addEventListener("input", (event) => {
    $("noteCounter").textContent = `${event.target.value.length} / 500`;
    $("dayError").hidden = true;
  });

  $("dayForm").addEventListener("submit", handleDaySubmit);

  $("prevDayBtn").addEventListener("click", () => {
    if (!state.dayModalDate) return;
    const next = addDays(state.dayModalDate, -1);
    state.viewDate = parseISODate(next);
    renderCalendar();
    renderDayModal(next);
    state.dayModalDate = next;
    renderCalendar();
  });

  $("nextDayBtn").addEventListener("click", () => {
    if (!state.dayModalDate) return;
    const next = addDays(state.dayModalDate, 1);
    state.viewDate = parseISODate(next);
    renderCalendar();
    renderDayModal(next);
    state.dayModalDate = next;
    renderCalendar();
  });

  $("dayModal").addEventListener("modal:closed", () => {
    const closedDate = state.dayModalDate;
    state.dayModalDate = null;
    if (state.model) renderCalendar();
    if (closedDate) {
      requestAnimationFrame(() => {
        document
          .querySelector(`.day[data-date="${closedDate}"]`)
          ?.focus({ preventScroll: true });
      });
    }
  });
}

async function handleDaySubmit(event) {
  event.preventDefault();
  if (!state.user || !state.dayModalDate) return;

  const bleeding =
    document.querySelector("#dayBleeding .choice.is-active")?.dataset.bleeding ||
    "none";
  const sex = $("daySex").checked;
  const protection = sex
    ? document.querySelector("#dayProtection .segmented__button.is-active")
        ?.dataset.protection || "protected"
    : null;
  const note = $("dayNotes").value.slice(0, 500).trim();
  const log = {
    bleeding,
    sex,
    protection,
    note,
    updatedAt: Date.now(),
  };
  const hasData = hasLogData(normalizeLog(log));
  const button = $("daySaveBtn");
  const errorBox = $("dayError");
  errorBox.hidden = true;
  setButtonLoading(button, true, "Сохраняем…");

  try {
    await saveDay(state.user.uid, state.dayModalDate, log);
    closeModal("dayModal");
    toast(
      hasData ? "День сохранён и синхронизирован." : "Запись дня удалена.",
      "success",
    );
  } catch (error) {
    errorBox.textContent = humanError(error);
    errorBox.hidden = false;
  } finally {
    setButtonLoading(button, false);
  }
}

/* ========================================================================== */
/*  СТАТИСТИКА                                                                */
/* ========================================================================== */

function bindStatsEvents() {
  $("statsRange").addEventListener("click", (event) => {
    const button = event.target.closest("[data-range]");
    if (!button) return;
    state.statsRange = button.dataset.range;
    document.querySelectorAll("#statsRange [data-range]").forEach((item) => {
      const active = item === button;
      item.classList.toggle("is-active", active);
      item.setAttribute("aria-pressed", active ? "true" : "false");
    });
    renderStats();
  });
}

/* ========================================================================== */
/*  НАСТРОЙКИ                                                                 */
/* ========================================================================== */

function bindSettingsEvents() {
  $("cycleSettingsForm").addEventListener("input", () => {
    state.settingsFormDirty = true;
    $("settingsCycleError").hidden = true;
  });
  $("cycleSettingsForm").addEventListener("submit", handleCycleSettingsSubmit);

  $("changePasswordForm").addEventListener("submit", handlePasswordSubmit);
  $("changePasswordForm").addEventListener("input", () => {
    $("passwordError").hidden = true;
  });

  $("logoutBtn").addEventListener("click", handleLogout);
  $("exportBtn").addEventListener("click", handleExport);
  $("importBtn").addEventListener("click", () => $("importFile").click());
  $("demoBtn").addEventListener("click", () => handleDemoData(false));
  $("clearDataBtn").addEventListener("click", handleClearData);
  $("installSettingsBtn").addEventListener("click", openInstallModal);
}

async function handleCycleSettingsSubmit(event) {
  event.preventDefault();
  if (!state.user || !state.settings) return;
  const errorBox = $("settingsCycleError");
  const button = $("saveCycleSettings");
  errorBox.hidden = true;

  const lastPeriodStart = $("settingsLastPeriod").value;
  const today = todayISO();
  if (!isValidISODate(lastPeriodStart)) {
    errorBox.textContent = "Выберите корректную дату начала менструации.";
    errorBox.hidden = false;
    return;
  }
  if (lastPeriodStart > today) {
    errorBox.textContent = "Дата начала менструации не может быть в будущем.";
    errorBox.hidden = false;
    return;
  }

  const rawCycle = parseNumber($("cycleLengthInput").value, NaN);
  const rawPeriod = parseNumber($("periodLengthInput").value, NaN);
  if (!Number.isFinite(rawCycle) || rawCycle < 15 || rawCycle > 60) {
    errorBox.textContent = "Длина цикла должна быть от 15 до 60 дней.";
    errorBox.hidden = false;
    return;
  }
  if (!Number.isFinite(rawPeriod) || rawPeriod < 1 || rawPeriod > 12) {
    errorBox.textContent = "Длительность менструации должна быть от 1 до 12 дней.";
    errorBox.hidden = false;
    return;
  }

  setButtonLoading(button, true, "Сохраняем…");
  try {
    await saveSettings(state.user.uid, {
      ...state.settings,
      lastPeriodStart,
      cycleLength: rawCycle,
      periodLength: rawPeriod,
    });
    state.settingsFormDirty = false;
    state.settings = {
      ...state.settings,
      lastPeriodStart,
      cycleLength: rawCycle,
      periodLength: rawPeriod,
    };
    rebuildModel();
    renderAll();
    toast("Настройки цикла сохранены.", "success");
  } catch (error) {
    errorBox.textContent = humanError(error);
    errorBox.hidden = false;
  } finally {
    setButtonLoading(button, false);
  }
}

async function handlePasswordSubmit(event) {
  event.preventDefault();
  const errorBox = $("passwordError");
  const button = $("changePasswordBtn");
  errorBox.hidden = true;

  const current = $("currentPasswordInput").value;
  const next = $("newPasswordInput").value;
  const confirmation = $("confirmNewPasswordInput").value;

  if (!current) {
    errorBox.textContent = "Введите текущий пароль.";
    errorBox.hidden = false;
    return;
  }
  if (!validatePassword(next).ok) {
    errorBox.textContent = "Пароль должен быть не менее 6 символов.";
    errorBox.hidden = false;
    return;
  }
  if (next !== confirmation) {
    errorBox.textContent = "Пароли не совпадают.";
    errorBox.hidden = false;
    return;
  }

  setButtonLoading(button, true, "Обновляем…");
  try {
    await changePassword(current, next);
    $("changePasswordForm").reset();
    toast("Пароль обновлён. Используйте его при следующем входе.", "success");
  } catch (error) {
    errorBox.textContent = authErrorMessage(error, "reauth");
    errorBox.hidden = false;
  } finally {
    setButtonLoading(button, false);
  }
}

async function handleLogout() {
  try {
    await signOutUser();
  } catch (error) {
    toast(humanError(error), "error");
  }
}

/* ========================================================================== */
/*  ДЕМО-ДАННЫЕ, ОЧИСТКА, EXCEL                                                */
/* ========================================================================== */

async function handleDemoData(fromOnboarding) {
  if (!state.user) return;
  const button = fromOnboarding ? $("demoDataBtn") : $("demoBtn");

  if (!fromOnboarding && Object.keys(state.logs).length > 0) {
    const confirmed = await confirmDialog({
      title: "Загрузить демо-данные?",
      message:
        "Демо-история за последние 3 месяца будет добавлена в дневник. Совпадающие даты перезапишутся, остальные записи сохранятся.",
      confirmText: "Загрузить демо",
    });
    if (!confirmed) return;
  }

  setButtonLoading(button, true, "Создаём историю…");
  if (fromOnboarding) state.onboardingBusy = true;

  try {
    await new Promise((resolve) => window.setTimeout(resolve, 80));
    const demo = buildDemoData(todayISO());
    await saveDemoData(state.user.uid, demo, false);
    closeModal("onboardingModal");
    toast(
      "Демо-данные готовы: 3 цикла, менструации, близость и заметки.",
      "success",
      5200,
    );
  } catch (error) {
    const target = fromOnboarding
      ? $("onboardingError")
      : $("settingsCycleError");
    target.textContent = humanError(error);
    target.hidden = false;
  } finally {
    state.onboardingBusy = false;
    setButtonLoading(button, false);
  }
}

async function handleClearData() {
  if (!state.user) return;
  const confirmed = await confirmDialog({
    title: "Очистить все данные?",
    message:
      "Будут удалены настройки цикла и весь дневник: менструации, отметки близости и заметки. Аккаунт и пароль останутся. Это действие нельзя отменить.",
    confirmText: "Удалить всё",
    danger: true,
  });
  if (!confirmed) return;

  const button = $("clearDataBtn");
  setButtonLoading(button, true, "Удаляем…");
  try {
    await clearUserData(state.user.uid);
    removeCache(state.user.uid);
    state.settingsFormDirty = false;
    resetOnboardingDefaults();
    toast("Все данные удалены.", "success");
  } catch (error) {
    toast(humanError(error), "error");
  } finally {
    setButtonLoading(button, false);
  }
}

async function handleExport() {
  if (!state.settings || !state.model) {
    toast("Сначала настройте цикл и добавьте данные.", "info");
    return;
  }
  const button = $("exportBtn");
  setButtonLoading(button, true, "Готовим Excel…");
  try {
    await new Promise((resolve) => window.setTimeout(resolve, 60));
    const result = exportDiaryToExcel(state.model, state.login);
    toast(
      `Файл ${result.filename} готов: ${result.rows} дней истории.`,
      "success",
      5500,
    );
  } catch (error) {
    toast(error?.message || "Не удалось создать файл.", "error", 6000);
  } finally {
    setButtonLoading(button, false);
  }
}

function bindImportEvents() {
  $("importFile").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const button = $("importBtn");
    button.disabled = true;
    try {
      const parsed = await parseDiaryExcel(file);
      if (!parsed.fileCount) {
        toast(
          "В файле не найдено ни одной записи с датой и данными. Проверьте столбцы.",
          "error",
          6000,
        );
        return;
      }
      state.pendingImport = parsed;
      $("importSummary").textContent = `Найдено ${parsed.fileCount} ${daysWord(parsed.fileCount)} с записями.${
        parsed.invalidDates
          ? ` Пропущено строк с некорректной датой: ${parsed.invalidDates}.`
          : ""
      }`;
      $("importError").hidden = true;
      document.querySelector(
        'input[name="importMode"][value="merge"]',
      ).checked = true;
      openModal("importModal");
    } catch (error) {
      toast(error?.message || "Не удалось прочитать Excel-файл.", "error", 6000);
    } finally {
      button.disabled = false;
    }
  });

  $("importConfirmBtn").addEventListener("click", async () => {
    if (!state.user || !state.pendingImport) return;
    const errorBox = $("importError");
    const button = $("importConfirmBtn");
    errorBox.hidden = true;
    const mode =
      document.querySelector('input[name="importMode"]:checked')?.value ||
      "merge";

    setButtonLoading(button, true, "Импортируем…");
    try {
      let count = 0;
      if (mode === "replace") {
        count = await replaceImportedLogs(
          state.user.uid,
          state.pendingImport.logs,
        );
      } else {
        count = await mergeImportedLogs(
          state.user.uid,
          state.pendingImport.logs,
        );
      }
      const invalid = state.pendingImport.invalidDates || 0;
      state.pendingImport = null;
      closeModal("importModal");
      toast(
        `Импорт завершён: ${count} ${daysWord(count)}.${
          invalid ? ` Пропущено строк: ${invalid}.` : ""
        }`,
        "success",
        5500,
      );
    } catch (error) {
      errorBox.textContent = humanError(error);
      errorBox.hidden = false;
    } finally {
      setButtonLoading(button, false);
    }
  });

  $("importModal").addEventListener("modal:closed", () => {
    $("importError").hidden = true;
    state.pendingImport = null;
  });
}

/* ========================================================================== */
/*  ПЕРВИЧНАЯ НАСТРОЙКА                                                       */
/* ========================================================================== */

function resetOnboardingDefaults() {
  const dateInput = $("onboardingLastPeriod");
  dateInput.value = todayISO();
  dateInput.max = todayISO();
  $("onboardingCycleLength").value = 28;
  $("onboardingPeriodLength").value = 5;
  $("onboardingError").hidden = true;
}

async function handleOnboardingSubmit(event) {
  event.preventDefault();
  if (!state.user) return;
  const errorBox = $("onboardingError");
  errorBox.hidden = true;

  const lastPeriodStart = $("onboardingLastPeriod").value;
  const today = todayISO();
  if (!isValidISODate(lastPeriodStart)) {
    errorBox.textContent = "Выберите дату первого дня последней менструации.";
    errorBox.hidden = false;
    return;
  }
  if (lastPeriodStart > today) {
    errorBox.textContent = "Дата не может быть в будущем.";
    errorBox.hidden = false;
    return;
  }

  const cycleLength = clamp(
    parseNumber($("onboardingCycleLength").value, 28),
    15,
    60,
  );
  const periodLength = clamp(
    parseNumber($("onboardingPeriodLength").value, 5),
    1,
    12,
  );

  const logs = {};
  for (let day = 0; day < periodLength; day += 1) {
    const date = addDays(lastPeriodStart, day);
    if (date > today) break;
    logs[date] = {
      bleeding: day === 0 ? "heavy" : day === 1 ? "medium" : "light",
      sex: false,
      protection: null,
      note: "",
    };
  }

  const button = $("onboardingSubmit");
  setButtonLoading(button, true, "Настраиваем…");
  state.onboardingBusy = true;

  try {
    await saveInitialSetup(state.user.uid, {
      lastPeriodStart,
      cycleLength,
      periodLength,
      createdAt: Date.now(),
    }, logs);
    closeModal("onboardingModal");
    toast("Настройка завершена. Добро пожаловать в свой ритм.", "success");
  } catch (error) {
    errorBox.textContent = humanError(error);
    errorBox.hidden = false;
  } finally {
    state.onboardingBusy = false;
    setButtonLoading(button, false);
  }
}

function bindOnboardingEvents() {
  $("onboardingForm").addEventListener("submit", handleOnboardingSubmit);
  $("onboardingForm").addEventListener("input", () => {
    $("onboardingError").hidden = true;
  });
  $("demoDataBtn").addEventListener("click", () => handleDemoData(true));
  $("onboardingLogoutBtn").addEventListener("click", async () => {
    try {
      await signOutUser();
    } catch (error) {
      toast(humanError(error), "error");
    }
  });
}

/* ========================================================================== */
/*  УСТАНОВКА PWA                                                             */
/* ========================================================================== */

function updateInstallUI(install) {
  state.install = install || getInstallState();
  const installed = Boolean(state.install.standalone);
  $("headerInstallBtn").hidden = installed;
  $("authInstallBtn").hidden = installed;
  $("installSettingsBtn").hidden = installed;

  $("installStatus").textContent = installed
    ? "«В унисон» установлено"
    : "Установить «В унисон»";
  $("installHint").textContent = installed
    ? "Приложение уже на рабочем столе. Спасибо, что вы с нами."
    : state.install.canPrompt
      ? "Нажмите «Установить» — браузер предложит добавить иконку."
      : "Добавьте иконку на рабочий стол — приложение откроется как обычное.";
  if (!installed) {
    $("installSettingsBtn").textContent = state.install.canPrompt
      ? "Установить"
      : "Как установить";
  }

  if (isModalOpen("installModal") && !installed) {
    $("installActionBtn").hidden = !state.install.canPrompt;
  }
}

function openInstallModal() {
  const install = getInstallState();
  if (install.standalone) {
    toast("«В унисон» уже установлено на этом устройстве.", "info");
    return;
  }
  const instructions = installInstructions();
  $("installTitle").textContent = "Установить «В унисон»";
  $("installBody").innerHTML = `
    <p>${escapeHtml(
      install.platform === "ios"
        ? "На iPhone и iPad приложение добавляется через Safari."
        : install.platform === "android"
          ? "На Android «В унисон» можно установить как обычное приложение."
          : "Установите «В унисон» как приложение на компьютер.",
    )}</p>
    <ol class="install-steps">
      ${instructions.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}
    </ol>
    <div class="install-note">${escapeHtml(instructions.note)}</div>
  `;
  $("installActionBtn").hidden = !install.canPrompt;
  openModal("installModal");
}

async function handleInstallAction() {
  const result = await promptInstall();
  if (result.outcome === "accepted") {
    closeModal("installModal");
    toast("Установка началась. Иконка появится на рабочем столе.", "success");
  } else if (result.outcome === "dismissed") {
    $("installActionBtn").hidden = true;
    toast("Установка отменена. Инструкция осталась в окне.", "info");
  } else {
    $("installActionBtn").hidden = true;
    toast(
      "Браузер не предложил установку. Добавьте приложение вручную по инструкции.",
      "info",
    );
  }
}

function bindInstallEvents() {
  $("headerInstallBtn").addEventListener("click", openInstallModal);
  $("installActionBtn").addEventListener("click", handleInstallAction);
}

/* ========================================================================== */
/*  НАВИГАЦИЯ, STEPPER, ГЛОБАЛЬНЫЕ ОБРАБОТЧИКИ                                  */
/* ========================================================================== */

function switchView(view) {
  state.activeView = view;
  document.querySelectorAll(".nav-item").forEach((item) => {
    const active = item.dataset.view === view;
    item.classList.toggle("is-active", active);
    if (active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
  for (const name of ["calendar", "stats", "settings"]) {
    const section = $(`view-${name}`);
    const active = name === view;
    section.hidden = !active;
    section.classList.toggle("is-active", active);
  }
  if (view === "stats") renderStats();
  const reduceMotion = window.matchMedia?.(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
}

function bindAppEvents() {
  document.querySelectorAll(".nav-item").forEach((button) => {
    button.addEventListener("click", () => switchView(button.dataset.view));
  });
}

function bindGlobalEvents() {
  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-step]");
    if (!button) return;
    const input = $(button.dataset.target);
    if (!input) return;
    const step = Number(button.dataset.step) || 0;
    const min = Number(input.min) || 0;
    const max = Number(input.max) || 100;
    const current = Number(input.value) || min;
    input.value = clamp(current + step, min, max);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });

  window.addEventListener("offline", () => updateConnectionUI(false));
  window.addEventListener("online", () => {
    if (state.connected === false) updateConnectionUI(null);
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && state.settings) {
      rebuildModel();
      renderAll();
    }
  });

  bindOnboardingEvents();
  bindStatsEvents();
}

function humanError(error) {
  const code = String(error?.code || "");
  if (code.startsWith("auth/")) return authErrorMessage(error);
  if (code === "PERMISSION_DENIED" || code === "permission-denied") {
    return "Нет доступа к данным. Проверьте правила Realtime Database.";
  }
  if (code === "NETWORK_ERROR" || code === "network-request-failed") {
    return "Нет соединения. Изменения отправятся, когда сеть вернётся.";
  }
  return error?.message || "Не удалось выполнить действие. Попробуйте ещё раз.";
}

/* Запуск */
boot();
