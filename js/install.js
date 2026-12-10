/**
 * Установка PWA: перехват beforeinstallprompt для Android/Chrome,
 * определение iOS и регистрация Service Worker.
 */

let deferredPrompt = null;
let installedEvent = false;
const listeners = new Set();

function notify() {
  const state = getInstallState();
  for (const listener of listeners) {
    try {
      listener(state);
    } catch {
      /* слушатель не должен ломать установку */
    }
  }
}

export function isStandalone() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    window.navigator.standalone === true ||
    installedEvent
  );
}

export function isIOS() {
  const ua = window.navigator.userAgent || "";
  const iPhone = /iPhone|iPod/i.test(ua);
  const iPad =
    /iPad/i.test(ua) ||
    (window.navigator.platform === "MacIntel" &&
      window.navigator.maxTouchPoints > 1);
  return iPhone || iPad;
}

export function isAndroid() {
  return /Android/i.test(window.navigator.userAgent || "");
}

export function getPlatform() {
  if (isIOS()) return "ios";
  if (isAndroid()) return "android";
  return "desktop";
}

export function getInstallState() {
  return {
    standalone: isStandalone(),
    platform: getPlatform(),
    canPrompt: Boolean(deferredPrompt),
  };
}

export function subscribeInstallState(listener) {
  listeners.add(listener);
  listener(getInstallState());
  return () => listeners.delete(listener);
}

export async function promptInstall() {
  if (!deferredPrompt) {
    return { outcome: "unavailable" };
  }
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    notify();
    return { outcome: choice?.outcome || "dismissed" };
  } catch {
    notify();
    return { outcome: "error" };
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;
    notify();
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    installedEvent = true;
    notify();
  });

  const displayMode = window.matchMedia?.("(display-mode: standalone)");
  displayMode?.addEventListener?.("change", notify);
}

/** Регистрирует sw.js. Ошибки не мешают работе приложения. */
export async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return null;
  try {
    const registration = await navigator.serviceWorker.register("./sw.js", {
      scope: "./",
    });
    return registration;
  } catch (error) {
    console.warn("Service Worker не зарегистрирован:", error);
    return null;
  }
}

/** Понятная инструкция для текущей платформы. */
export function installInstructions() {
  const platform = getPlatform();
  if (platform === "ios") {
    return {
      title: "Установка на iPhone / iPad",
      steps: [
        "Откройте «В унисон» в Safari.",
        "Нажмите кнопку «Поделиться» в нижней панели Safari.",
        "Выберите «На экран «Домой»».",
        "Нажмите «Добавить» — иконка появится на рабочем столе.",
      ],
      note: "В других браузерах на iOS установка PWA может быть недоступна. Используйте Safari.",
    };
  }
  if (platform === "android") {
    return {
      title: "Установка на Android",
      steps: [
        "Откройте меню браузера (три точки в правом верхнем углу).",
        "Выберите «Установить приложение» или «Добавить на главный экран».",
        "Подтвердите установку.",
      ],
      note: "Если браузер предложит установить приложение сам — согласитесь. После установки «В унисон» откроется без адресной строки.",
    };
  }
  return {
    title: "Установка на компьютер",
    steps: [
      "В Chrome или Edge нажмите значок установки в адресной строке (справа).",
      "Либо откройте меню браузера и выберите «Установить «В унисон»».",
      "Подтвердите установку.",
    ],
    note: "PWA устанавливается только по HTTPS (или на localhost).",
  };
}
