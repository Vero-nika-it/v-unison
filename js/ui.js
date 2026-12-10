/**
 * Небольшой UI-слой: модальные окна, тосты, состояния кнопок,
 * подтверждения и ловушка фокуса.
 */

import { escapeHtml } from "./utils.js";

const modalStack = [];
const lastFocus = new Map();
let confirmResolver = null;
let confirmResolved = false;

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function updateBodyLock() {
  document.body.classList.toggle("modal-open", modalStack.length > 0);
}

function getTopModal() {
  return modalStack.at(-1) || null;
}

function focusFirst(element) {
  const target =
    element.querySelector("[autofocus]") ||
    element.querySelector(FOCUSABLE_SELECTOR);
  target?.focus({ preventScroll: true });
}

export function openModal(id) {
  const modal = document.getElementById(id);
  if (!modal || modalStack.includes(modal)) return;
  const active = document.activeElement;
  if (active instanceof HTMLElement) lastFocus.set(id, active);

  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
  modalStack.push(modal);
  updateBodyLock();

  requestAnimationFrame(() => {
    modal.classList.add("is-open");
    focusFirst(modal);
  });
}

export function closeModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  const index = modalStack.indexOf(modal);
  if (index >= 0) modalStack.splice(index, 1);
  modal.classList.remove("is-open");
  modal.setAttribute("aria-hidden", "true");
  updateBodyLock();

  window.setTimeout(() => {
    if (!modalStack.includes(modal)) modal.hidden = true;
  }, 220);

  const previous = lastFocus.get(id);
  lastFocus.delete(id);
  if (previous?.isConnected) {
    window.setTimeout(() => previous.focus({ preventScroll: true }), 20);
  }

  modal.dispatchEvent(new CustomEvent("modal:closed"));
}

export function closeTopModal() {
  const modal = getTopModal();
  if (!modal) return;
  closeModal(modal.id);
}

export function isModalOpen(id) {
  return modalStack.some((modal) => modal.id === id);
}

/** Инициализация делегированных обработчиков. Вызывается один раз. */
export function initUI() {
  document.addEventListener("click", (event) => {
    const closeTarget = event.target.closest("[data-close]");
    if (!closeTarget) return;
    const modal = closeTarget.closest(".modal");
    if (!modal || modal.dataset.locked === "true") return;
    closeModal(modal.id);
  });

  document.addEventListener("keydown", (event) => {
    const top = getTopModal();
    if (!top) return;

    if (event.key === "Escape") {
      if (top.dataset.locked === "true") return;
      if (top.id === "confirmModal") {
        finishConfirm(false);
      } else {
        closeModal(top.id);
      }
      return;
    }

    if (event.key !== "Tab") return;
    const focusable = [
      ...top.querySelectorAll(FOCUSABLE_SELECTOR),
    ].filter((element) => element.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  const confirmModal = document.getElementById("confirmModal");
  confirmModal?.addEventListener("modal:closed", () => {
    if (!confirmResolved) finishConfirm(false, true);
  });

  document.getElementById("confirmOk")?.addEventListener("click", () => {
    finishConfirm(true);
  });
  document.getElementById("confirmCancel")?.addEventListener("click", () => {
    finishConfirm(false);
  });
}

/** Показывает тост. type: success | error | info. */
export function toast(message, type = "info", timeout = 4300) {
  const region = document.getElementById("toastRegion");
  if (!region) return;
  const element = document.createElement("div");
  const icon = type === "success" ? "✓" : type === "error" ? "!" : "i";
  element.className = `toast toast--${type}`;
  element.setAttribute("role", type === "error" ? "alert" : "status");
  element.innerHTML = `
    <span class="toast__icon" aria-hidden="true">${icon}</span>
    <span class="toast__text">${escapeHtml(message)}</span>
    <button class="toast__close" type="button" aria-label="Закрыть уведомление">×</button>
  `;
  const remove = () => {
    element.classList.remove("is-visible");
    window.setTimeout(() => element.remove(), 220);
  };
  element
    .querySelector(".toast__close")
    .addEventListener("click", remove);
  region.append(element);
  requestAnimationFrame(() => element.classList.add("is-visible"));

  while (region.children.length > 3) {
    region.firstElementChild?.remove();
  }

  if (timeout > 0) window.setTimeout(remove, timeout);
}

/** Блокирует кнопку и показывает спиннер. */
export function setButtonLoading(button, loading, label = "Подождите…") {
  if (!button) return;
  if (loading) {
    if (button.dataset.loading === "true") return;
    button.dataset.loading = "true";
    button.dataset.originalHtml = button.innerHTML;
    button.dataset.wasDisabled = button.disabled ? "true" : "false";
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    button.innerHTML = `<span class="spinner" aria-hidden="true"></span><span>${escapeHtml(label)}</span>`;
  } else {
    if (button.dataset.loading !== "true") return;
    button.dataset.loading = "false";
    button.innerHTML = button.dataset.originalHtml || "";
    button.disabled = button.dataset.wasDisabled === "true";
    button.removeAttribute("aria-busy");
  }
}

/**
 * Красивый confirm вместо window.confirm.
 * @returns {Promise<boolean>}
 */
export function confirmDialog({
  title = "Подтвердите действие",
  message = "",
  confirmText = "Подтвердить",
  cancelText = "Отмена",
  danger = false,
} = {}) {
  const modal = document.getElementById("confirmModal");
  if (!modal) return Promise.resolve(false);

  if (confirmResolver) finishConfirm(false, true);

  document.getElementById("confirmTitle").textContent = title;
  document.getElementById("confirmMessage").textContent = message;
  const okButton = document.getElementById("confirmOk");
  const cancelButton = document.getElementById("confirmCancel");
  okButton.textContent = confirmText;
  cancelButton.textContent = cancelText;
  okButton.classList.toggle("btn--danger", Boolean(danger));
  okButton.classList.toggle("btn--primary", !danger);

  confirmResolved = false;
  openModal("confirmModal");

  return new Promise((resolve) => {
    confirmResolver = resolve;
  });
}

function finishConfirm(result, fromClose = false) {
  if (confirmResolved) return;
  confirmResolved = true;
  const resolve = confirmResolver;
  confirmResolver = null;
  if (!fromClose) closeModal("confirmModal");
  if (resolve) resolve(result);
}
