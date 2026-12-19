/**
 * ============================================================================
 *  В УНИСОН — конфигурация Firebase
 * ============================================================================
 *
 *  КАК ЗАПОЛНИТЬ:
 *  1. Откройте https://console.firebase.google.com/ и создайте проект.
 *  2. В разделе «Обзор проекта» нажмите значок </> («Веб») и создайте
 *     веб-приложение. Firebase покажет объект firebaseConfig.
 *  3. Скопируйте значения из консоли в объект ниже.
 *  4. В разделе Authentication → Sign-in method включите
 *     «Email/Password» (пароль по email).
 *  5. В разделе Realtime Database создайте базу данных и опубликуйте
 *     правила из файла firebase-rules.json.
 *
 *  ВАЖНО:
 *  • databaseURL обязателен — без него Realtime Database не подключится.
 *  • apiKey не является секретом: доступ к данным защищают правила Firebase
 *    и Firebase Authentication. Не храните в этом файле пароли.
 *  • Технический домен нужен, чтобы пользователь входил по короткому логину,
 *    а не по настоящей почте. Логин «anna» превращается в
 *    anna@vunison.local. Этот домен не обязан существовать.
 *  • Если Firebase отклоняет домен .local (редко), замените значение
 *    TECHNICAL_EMAIL_DOMAIN на любой технический домен, например
 *    vunison-app.example. Менять его после регистрации пользователей нельзя.
 *  • Переменная ниже должна называться именно firebaseConfig. Не создавайте
 *    второй объект с тем же именем — это вызовет SyntaxError, и приложение
 *    остановится на заставке.
 *
 *  НИЖЕ — КОНФИГУРАЦИЯ ВАШЕГО ПРОЕКТА v-unison. Если будете использовать
 *  другой проект Firebase, замените значения на свои.
 * ============================================================================
 */

export const firebaseConfig = {
  apiKey: "AIzaSyABhZcGdhx-_DUHvP7nTT_lBnqmhCLoZJ8",
  authDomain: "v-unison.firebaseapp.com",
  // Пример: "https://your-project-default-rtdb.europe-west1.firebasedatabase.app"
  // или "https://your-project-default-rtdb.firebaseio.com"
  databaseURL:
    "https://v-unison-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "v-unison",
  storageBucket: "v-unison.firebasestorage.app",
  messagingSenderId: "942105630675",
  appId: "1:942105630675:web:f6a9446fa8c71343098126",
};

/**
 * Необязательное переопределение конфигурации во время запуска.
 * Например, для CI/тестов можно до загрузки приложения выполнить:
 *   window.__V_UNISON_FIREBASE_CONFIG__ = { ... };
 * В обычной работе ничего задавать не нужно.
 */
const runtimeConfig =
  typeof window !== "undefined" && window.__V_UNISON_FIREBASE_CONFIG__
    ? window.__V_UNISON_FIREBASE_CONFIG__
    : {};
Object.assign(firebaseConfig, runtimeConfig);

/** Технический домен для входа по логину (не настоящая почта). */
export const TECHNICAL_EMAIL_DOMAIN = "vunison.local";

/** Превращает логин в служебный email для Firebase Authentication. */
export function loginToEmail(login) {
  return `${String(login).trim().toLowerCase()}@${TECHNICAL_EMAIL_DOMAIN}`;
}

/** Достаёт логин из служебного email. */
export function emailToLogin(email) {
  if (!email || !email.includes("@")) return "";
  return email.slice(0, email.lastIndexOf("@"));
}

/** Проверяет, что конфигурация заполнена, а не оставлена заглушкой. */
export function isFirebaseConfigured(config = firebaseConfig) {
  const required = [
    "apiKey",
    "authDomain",
    "databaseURL",
    "projectId",
    "appId",
  ];
  return required.every((key) => {
    const value = String(config[key] || "").trim();
    return (
      value.length > 0 &&
      !/^(PASTE|YOUR_)/i.test(value) &&
      !value.includes("YOUR_PROJECT_ID")
    );
  });
}
