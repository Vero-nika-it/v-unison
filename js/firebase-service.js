/**
 * Слой Firebase: Authentication по логину/паролю и Realtime Database.
 * Все обращения к базе собраны здесь, чтобы UI не знал путей напрямую.
 */

import {
  emailToLogin,
  firebaseConfig,
  isFirebaseConfigured,
  loginToEmail,
} from "./firebase-config.js";
import { hasLogData, normalizeLog } from "./cycle.js";

let authInstance = null;
let databaseInstance = null;
let initialized = false;

export function initFirebase() {
  if (!window.firebase || !window.firebase.initializeApp) {
    throw new Error(
      "Не удалось загрузить Firebase SDK. Проверьте интернет и обновите страницу.",
    );
  }
  if (!isFirebaseConfigured(firebaseConfig)) {
    throw new Error(
      "Firebase ещё не настроен. Заполните js/firebase-config.js.",
    );
  }

  if (!window.firebase.apps.length) {
    window.firebase.initializeApp(firebaseConfig);
  }
  authInstance = window.firebase.auth();
  databaseInstance = window.firebase.database();
  initialized = true;

  // Сессия сохраняется между запусками PWA. Это значение используется
  // по умолчанию, но задаём его явно для предсказуемости на iOS.
  authInstance
    .setPersistence(window.firebase.auth.Auth.Persistence.LOCAL)
    .catch(() => {
      /* Safari в приватном режиме может запретить persistence — работаем без него. */
    });

  return { auth: authInstance, database: databaseInstance };
}

function requireServices() {
  if (!initialized || !authInstance || !databaseInstance) {
    throw new Error("Firebase не инициализирован.");
  }
}

export function getAuth() {
  requireServices();
  return authInstance;
}

export function getDatabase() {
  requireServices();
  return databaseInstance;
}

export function onAuthStateChanged(callback) {
  requireServices();
  return authInstance.onAuthStateChanged(callback);
}

export function getCurrentUser() {
  requireServices();
  return authInstance.currentUser;
}

export function getLogin(user = getCurrentUser()) {
  return user ? emailToLogin(user.email) : "";
}

export async function registerWithLogin(login, password) {
  requireServices();
  const email = loginToEmail(login);
  const credential = await authInstance.createUserWithEmailAndPassword(
    email,
    password,
  );
  try {
    await credential.user.updateProfile({ displayName: login });
  } catch {
    // Имя профиля не критично для входа.
  }
  return credential.user;
}

export async function signInWithLogin(login, password) {
  requireServices();
  const credential = await authInstance.signInWithEmailAndPassword(
    loginToEmail(login),
    password,
  );
  return credential.user;
}

export async function signOutUser() {
  requireServices();
  await authInstance.signOut();
}

/**
 * Смена пароля: Firebase требует недавнюю аутентификацию, поэтому сначала
 * повторно входим с текущим паролем, затем обновляем пароль.
 */
export async function changePassword(currentPassword, newPassword) {
  requireServices();
  const user = authInstance.currentUser;
  if (!user || !user.email) {
    const error = new Error("Пользователь не авторизован.");
    error.code = "auth/no-current-user";
    throw error;
  }
  const credential = window.firebase.auth.EmailAuthProvider.credential(
    user.email,
    currentPassword,
  );
  await user.reauthenticateWithCredential(credential);
  await user.updatePassword(newPassword);
}

/** Понимаемые русские сообщения об ошибках Firebase Auth. */
export function authErrorMessage(error, context = "login") {
  const code = String(error?.code || "");
  switch (code) {
    case "auth/email-already-in-use":
      return "Такой логин уже занят.";
    case "auth/invalid-email":
    case "auth/missing-email":
      return "Логин содержит недопустимые символы.";
    case "auth/missing-password":
      return "Введите пароль.";
    case "auth/weak-password":
      return "Пароль должен быть не менее 6 символов.";
    case "auth/wrong-password":
    case "auth/invalid-credential":
    case "auth/invalid-login-credentials":
    case "auth/user-not-found":
      return context === "reauth"
        ? "Неверный текущий пароль."
        : "Неверный логин или пароль.";
    case "auth/user-disabled":
      return "Этот аккаунт отключён.";
    case "auth/too-many-requests":
      return "Слишком много попыток. Попробуйте немного позже.";
    case "auth/network-request-failed":
      return "Нет соединения с интернетом. Проверьте сеть и попробуйте снова.";
    case "auth/requires-recent-login":
      return "Сессия устарела. Выйдите из аккаунта и войдите снова.";
    case "auth/operation-not-allowed":
      return "В Firebase не включён вход по Email/Password. Включите его в консоли.";
    case "auth/invalid-api-key":
    case "auth/api-key-not-valid":
      return "Неверный apiKey в js/firebase-config.js.";
    case "auth/configuration-not-found":
      return "Firebase Authentication не настроен для этого проекта.";
    case "auth/no-current-user":
      return "Пользователь не авторизован.";
    case "PERMISSION_DENIED":
    case "permission-denied":
      return "Нет доступа к данным. Проверьте правила Realtime Database.";
    default:
      if (code.startsWith("auth/")) {
        return "Не удалось выполнить действие. Попробуйте ещё раз.";
      }
      return error?.message || "Что-то пошло не так. Попробуйте ещё раз.";
  }
}

/* -------------------------------------------------------------------------- */
/*                              Realtime Database                             */
/* -------------------------------------------------------------------------- */

function userRoot(uid) {
  return databaseInstance.ref(`users/${uid}`);
}

function sanitizeLogForWrite(log) {
  const normalized = normalizeLog(log);
  if (!normalized) return null;
  return {
    bleeding: normalized.bleeding,
    sex: normalized.sex,
    protection: normalized.sex ? normalized.protection : null,
    note: normalized.note,
    updatedAt: Date.now(),
  };
}

export function subscribeSettings(uid, onValue, onError) {
  requireServices();
  const ref = userRoot(uid).child("settings");
  const handler = (snapshot) => onValue(snapshot.val() || null);
  ref.on("value", handler, (error) => onError?.(error));
  return () => ref.off("value", handler);
}

export function subscribeLogs(uid, onValue, onError) {
  requireServices();
  const ref = userRoot(uid).child("logs");
  const handler = (snapshot) => onValue(snapshot.val() || {});
  ref.on("value", handler, (error) => onError?.(error));
  return () => ref.off("value", handler);
}

export function subscribeConnection(callback) {
  requireServices();
  const ref = databaseInstance.ref(".info/connected");
  const handler = (snapshot) => callback(snapshot.val() === true);
  ref.on("value", handler);
  return () => ref.off("value", handler);
}

export async function saveSettings(uid, settings) {
  requireServices();
  const payload = {
    ...settings,
    updatedAt: Date.now(),
  };
  await userRoot(uid).child("settings").set(payload);
}

export async function saveDay(uid, date, rawLog) {
  requireServices();
  const ref = userRoot(uid).child("logs").child(date);
  const log = sanitizeLogForWrite(rawLog);
  if (!log || !hasLogData(log)) {
    await ref.remove();
    return null;
  }
  await ref.set(log);
  return log;
}

/**
 * Первичная настройка: одним атомарным обновлением записываем настройки
 * и дни первой менструации.
 */
export async function saveInitialSetup(uid, settings, logs = {}) {
  requireServices();
  const updates = {};
  updates.settings = {
    ...settings,
    createdAt: settings.createdAt || Date.now(),
    updatedAt: Date.now(),
  };
  for (const [date, raw] of Object.entries(logs)) {
    const log = sanitizeLogForWrite(raw);
    if (log && hasLogData(log)) updates[`logs/${date}`] = log;
  }
  await userRoot(uid).update(updates);
}

export async function saveDemoData(uid, demo, replace = false) {
  requireServices();
  const now = Date.now();
  const updates = {};
  updates.settings = {
    ...demo.settings,
    updatedAt: now,
  };
  for (const [date, raw] of Object.entries(demo.logs || {})) {
    const log = sanitizeLogForWrite(raw);
    if (log && hasLogData(log)) updates[`logs/${date}`] = log;
  }

  if (replace) {
    // Удаляем старые отметки, оставляя аккаунт и новые настройки.
    await userRoot(uid).child("logs").remove();
  }
  await userRoot(uid).update(updates);
}

/** Объединение импорта: даты из файла перезаписываются, остальные остаются. */
export async function mergeImportedLogs(uid, logs) {
  requireServices();
  const payload = {};
  for (const [date, raw] of Object.entries(logs)) {
    const log = sanitizeLogForWrite(raw);
    if (log && hasLogData(log)) payload[date] = log;
  }
  if (!Object.keys(payload).length) return 0;
  await userRoot(uid).child("logs").update(payload);
  return Object.keys(payload).length;
}

/** Полная замена дневника данными из файла. */
export async function replaceImportedLogs(uid, logs) {
  requireServices();
  const payload = {};
  for (const [date, raw] of Object.entries(logs)) {
    const log = sanitizeLogForWrite(raw);
    if (log && hasLogData(log)) payload[date] = log;
  }
  await userRoot(uid).child("logs").set(payload);
  return Object.keys(payload).length;
}

/** Удаляет настройки и дневник, но не сам аккаунт Firebase Auth. */
export async function clearUserData(uid) {
  requireServices();
  await userRoot(uid).remove();
}
