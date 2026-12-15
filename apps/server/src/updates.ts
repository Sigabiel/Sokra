import type { InstallKind, UpdateStatus } from "@sokra/shared";

const LATEST_RELEASE = "https://api.github.com/repos/Sigabiel/Sokra/releases/latest";
/** GitHub allows 60 unauthenticated requests an hour; a few a day are plenty. */
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/** `1.10.0` > `1.9.2`; anything after a `-` (pre-release) is ignored. Returns <0, 0 or >0. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) =>
    (v.replace(/^v/, "").split("-")[0] ?? "").split(".").map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0);
    if (diff) return diff;
  }
  return 0;
}

/** `SOKRA_INSTALL` is set by the `sokra` launcher and the Docker image; unset means a dev checkout. */
export function installKind(env: NodeJS.ProcessEnv = process.env): InstallKind {
  return env.SOKRA_INSTALL === "script" || env.SOKRA_INSTALL === "docker" ? env.SOKRA_INSTALL : "dev";
}

/**
 * Asks GitHub for the latest release, at most every six hours, and compares it with the running
 * version. Only installed copies check (not dev checkouts), and `SOKRA_UPDATE_CHECK=0` turns it off.
 * The request carries nothing about the learner.
 */
export class UpdateChecker {
  private latest: { version: string; url: string } | null = null;
  private checkedAt = 0;
  private pending: Promise<void> | null = null;

  constructor(
    private readonly current: string,
    private readonly install: InstallKind,
    private readonly enabled: boolean,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async status(): Promise<UpdateStatus> {
    if (this.enabled && Date.now() - this.checkedAt > CHECK_EVERY_MS) {
      this.pending ??= this.check().finally(() => {
        this.pending = null;
      });
      await this.pending;
    }
    const latest = this.latest;
    return {
      current: this.current,
      latest: latest?.version ?? null,
      available: !!latest && compareVersions(latest.version, this.current) > 0,
      url: latest?.url ?? null,
      install: this.install,
    };
  }

  private async check() {
    this.checkedAt = Date.now();
    try {
      const res = await this.fetchFn(LATEST_RELEASE, {
        headers: { accept: "application/vnd.github+json", "user-agent": "sokra-update-check" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return; // 404 before the first release, or rate limited: try again later
      const release = (await res.json()) as { tag_name?: string; html_url?: string };
      if (release.tag_name)
        this.latest = { version: release.tag_name.replace(/^v/, ""), url: release.html_url ?? "" };
    } catch {
      // Offline: keep the last answer.
    }
  }
}
