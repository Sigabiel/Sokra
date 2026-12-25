import { useSyncExternalStore } from "react";
import { DEMO } from "@/demo/flag.ts";
import { api } from "@/lib/api.ts";

/**
 * Sokra as an installable app (PWA) and its reminder notifications, in this browser.
 * The service worker is public/sw.js; see docs/architecture.md (Installable app and reminders).
 */

/** Chrome's and Edge's install event; not in the DOM typings because only Chromium has it. */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/**
 * - installed: running as the installed app, or installed in this session
 * - available: the browser offers installing (Chrome, Edge); `install()` opens its dialog
 * - ios: Safari on iPhone or iPad, which installs only by hand (Share, Add to Home Screen)
 * - unsupported: the browser has no install, or has its own menu entry (Firefox, Safari on Mac)
 * - insecure: not HTTPS or localhost, so no service worker at all
 */
export type InstallState = "installed" | "available" | "ios" | "unsupported" | "insecure";

let installEvent: BeforeInstallPromptEvent | null = null;
let installedNow = false;
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};

function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIos(): boolean {
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform))
  );
}

export function installState(): InstallState {
  if (DEMO) return "unsupported";
  if (!window.isSecureContext || !("serviceWorker" in navigator)) return "insecure";
  if (installedNow || isStandalone()) return "installed";
  if (installEvent) return "available";
  if (isIos()) return "ios";
  return "unsupported";
}

/**
 * Registers the service worker and listens for the browser's install offer. Runs before React
 * renders, because Chrome fires `beforeinstallprompt` early. The browser keeps its own install entry
 * (address bar, menu); the app offers the same dialog in the sidebar and in Settings.
 */
export function registerServiceWorker() {
  if (installState() === "insecure") return;
  window.addEventListener("beforeinstallprompt", (event) => {
    installEvent = event as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    installEvent = null;
    installedNow = true;
    emit();
  });
  navigator.serviceWorker
    .register("/sw.js")
    .then(() => resyncSubscription())
    .catch((error: unknown) => console.warn("Service worker not registered:", error));
}

/** Opens the browser's install dialog; true if the learner installed. */
export async function install(): Promise<boolean> {
  const event = installEvent;
  if (!event) return false;
  await event.prompt();
  const { outcome } = await event.userChoice;
  // The event can be used once; Chrome fires a new one if installing is offered again.
  installEvent = null;
  if (outcome === "accepted") installedNow = true;
  emit();
  return outcome === "accepted";
}

/** The install state, updated when the browser offers installing or the app gets installed. */
export function useInstallState(): InstallState {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, installState);
}

// ---------- Reminder notifications ----------

/**
 * - ready: notifications can be turned on
 * - ios-install: Safari on iPhone and iPad allows them only in the installed app
 * - unsupported: no Push API (or not a secure context)
 */
export type PushSupport = "ready" | "ios-install" | "unsupported";

export function pushSupport(): PushSupport {
  if (DEMO) return "unsupported";
  const state = installState();
  if (state === "insecure") return "unsupported";
  if (state === "ios") return "ios-install";
  if (!("PushManager" in window) || !("Notification" in window)) return "unsupported";
  return "ready";
}

export function notificationPermission(): NotificationPermission {
  return "Notification" in window ? Notification.permission : "denied";
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== "ready") return null;
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

function sameKey(subscription: PushSubscription, publicKey: string): boolean {
  const current = subscription.options.applicationServerKey;
  if (!current) return false;
  const a = new Uint8Array(current);
  const b = base64UrlToBytes(publicKey);
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

function toInput(subscription: PushSubscription) {
  const json = subscription.toJSON();
  return {
    subscription: {
      endpoint: subscription.endpoint,
      keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
    },
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

export class PermissionDeniedError extends Error {}

/** Asks for permission, subscribes this browser and registers it with the server. */
export async function enableReminders(): Promise<PushSubscription> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new PermissionDeniedError(permission);
  const { publicKey } = await api.push();
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  // A subscription for another key (e.g. a new data folder) cannot receive our pushes.
  if (subscription && !sameKey(subscription, publicKey)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: base64UrlToBytes(publicKey),
  });
  await api.subscribePush(toInput(subscription));
  return subscription;
}

export async function disableReminders(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await api.unsubscribePush(subscription.endpoint).catch(() => {});
  await subscription.unsubscribe();
}

/**
 * On every start: tells the server about this browser's subscription again, so a new time zone
 * (travel) or a lost push.json is picked up. Turning reminders off removes the subscription, so this
 * never turns them back on.
 */
async function resyncSubscription() {
  if (notificationPermission() !== "granted") return;
  const subscription = await currentSubscription();
  if (!subscription) return;
  const { publicKey } = await api.push();
  if (sameKey(subscription, publicKey)) await api.subscribePush(toInput(subscription));
  else await enableReminders();
}
