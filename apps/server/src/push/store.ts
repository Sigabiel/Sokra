import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PushSubscriptionJson } from "@sokra/shared";
import { generateVAPIDKeys } from "web-push";

/** A device that receives reminders. */
export interface PushDevice {
  subscription: PushSubscriptionJson;
  timeZone: string;
  createdAt: string;
  /** Local date ("YYYY-MM-DD") of the last daily reminder check, so each day gets at most one. */
  lastReminder?: string;
}

interface PushFile {
  vapid: { publicKey: string; privateKey: string };
  devices: PushDevice[];
}

/**
 * Web Push state in the data folder, as push.json (mode 600): the server's VAPID key pair, created on
 * first use, and the devices that subscribed. Endpoints are capability URLs (whoever has one can push
 * to that browser), so the file is as private as secrets.json. Per installation, not synced.
 */
export class PushStore {
  private readonly file: string;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.file = join(dataDir, "push.json");
  }

  private read(): PushFile {
    if (existsSync(this.file)) return JSON.parse(readFileSync(this.file, "utf8")) as PushFile;
    const file: PushFile = { vapid: generateVAPIDKeys(), devices: [] };
    this.write(file);
    return file;
  }

  private write(file: PushFile) {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(file, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, this.file);
    chmodSync(this.file, 0o600);
  }

  vapid(): PushFile["vapid"] {
    return this.read().vapid;
  }

  devices(): PushDevice[] {
    return this.read().devices;
  }

  /** Adds a device, or updates its keys and time zone when the endpoint is known. */
  subscribe(subscription: PushSubscriptionJson, timeZone: string): void {
    const file = this.read();
    const existing = file.devices.find((d) => d.subscription.endpoint === subscription.endpoint);
    if (existing) {
      existing.subscription = subscription;
      existing.timeZone = timeZone;
    } else {
      file.devices.push({ subscription, timeZone, createdAt: new Date().toISOString() });
    }
    this.write(file);
  }

  unsubscribe(endpoint: string): boolean {
    const file = this.read();
    const before = file.devices.length;
    file.devices = file.devices.filter((d) => d.subscription.endpoint !== endpoint);
    if (file.devices.length === before) return false;
    this.write(file);
    return true;
  }

  markReminded(endpoint: string, localDate: string): void {
    const file = this.read();
    const device = file.devices.find((d) => d.subscription.endpoint === endpoint);
    if (!device) return;
    device.lastReminder = localDate;
    this.write(file);
  }
}
