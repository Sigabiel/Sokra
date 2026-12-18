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
  devices: PushDevice[];
}

type Vapid = { publicKey: string; privateKey: string };

/** Write to a temp file and rename, private to the user (mode 600). */
function writePrivate(file: string, value: unknown) {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, file);
  chmodSync(file, 0o600);
}

/**
 * Web Push state, private files (mode 600) like secrets.json:
 * - vapid.json in the data folder: the server's VAPID key pair, created on first use, one per
 *   installation (every user's browsers subscribe with the same public key).
 * - push.json in the user's workspace: the devices that subscribed. Endpoints are capability URLs
 *   (whoever has one can push to that browser). Not synced.
 */
export class PushStore {
  private readonly file: string;
  private readonly keysFile: string;

  constructor(workspaceDir: string, dataDir = workspaceDir) {
    mkdirSync(workspaceDir, { recursive: true });
    mkdirSync(dataDir, { recursive: true });
    this.file = join(workspaceDir, "push.json");
    this.keysFile = join(dataDir, "vapid.json");
  }

  private read(): PushFile {
    if (!existsSync(this.file)) return { devices: [] };
    return JSON.parse(readFileSync(this.file, "utf8")) as PushFile;
  }

  private write(file: PushFile) {
    writePrivate(this.file, file);
  }

  vapid(): Vapid {
    if (existsSync(this.keysFile)) return JSON.parse(readFileSync(this.keysFile, "utf8")) as Vapid;
    const keys = generateVAPIDKeys();
    writePrivate(this.keysFile, keys);
    return keys;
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
