/** Types and constants shared by the web app and the server. */

export * from "./api.ts";
export * from "./auth.ts";
export * from "./settings.ts";
export * from "./visualKit.ts";

/** Every API route lives under this prefix; the web dev server proxies it to the Node server. */
export const API_PREFIX = "/api";

/** Default port of the local API server (`SOKRA_PORT` overrides it). */
export const DEFAULT_SERVER_PORT = 8787;

export interface HealthResponse {
  status: "ok";
  version: string;
}

/** How this copy of Sokra was installed; decides how the app tells the learner to update. */
export type InstallKind = "script" | "docker" | "dev";

/** Whether a newer GitHub release than the running version exists. */
export interface UpdateStatus {
  current: string;
  /** Version of the latest release without the leading "v", or null if unknown or not checked. */
  latest: string | null;
  available: boolean;
  /** Release notes of the latest release. */
  url: string | null;
  install: InstallKind;
}

/** A browser's push subscription, as `PushSubscription.toJSON()` returns it. */
export interface PushSubscriptionJson {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Reminder settings and the server's public VAPID key, which browsers need to subscribe. */
export interface PushConfig {
  publicKey: string;
  /** Local time of the daily reminder on each device, "HH:MM" (24 h). */
  time: string;
  /** Number of devices that receive reminders. */
  devices: number;
}

export interface PushSubscribeInput {
  subscription: PushSubscriptionJson;
  /** IANA time zone of the device, so the reminder comes at its local time ("Europe/Berlin"). */
  timeZone: string;
}

/** What the service worker shows; the server writes it in the app language. */
export interface PushMessage {
  title: string;
  body: string;
  /** Path the app opens when the notification is clicked. */
  url: string;
  /** Notifications with the same tag replace each other instead of piling up. */
  tag: string;
}
