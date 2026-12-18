import type { SourceTrust, WebSettings } from "@sokra/shared";

/**
 * A small built-in judgement of web sources by their site. The research agent adds its own
 * judgement later; the learner can always allow or block sites in Settings.
 */

/** Official documentation, standards bodies, specifications, universities, scholarly publishers. */
const PRIMARY = [
  "rfc-editor.org",
  "ietf.org",
  "w3.org",
  "whatwg.org",
  "iso.org",
  "nist.gov",
  "ieee.org",
  "acm.org",
  "arxiv.org",
  "doi.org",
  "nature.com",
  "science.org",
  "springer.com",
  "sciencedirect.com",
  "ncbi.nlm.nih.gov",
  "developer.mozilla.org",
  "docs.python.org",
  "kernel.org",
  "man7.org",
  "kubernetes.io",
  "docs.docker.com",
  "git-scm.com",
  "learn.microsoft.com",
  "docs.aws.amazon.com",
  "cloud.google.com",
  "developer.apple.com",
  "docs.github.com",
  "opencontainers.org",
  "postgresql.org",
  "sqlite.org",
  "nodejs.org",
  "rust-lang.org",
  "go.dev",
  "openjdk.org",
  "terraform.io",
  "developer.hashicorp.com",
  "opentelemetry.io",
  "prometheus.io",
  "nginx.org",
  "apache.org",
  "ocw.mit.edu",
  "stanford.edu",
  "mit.edu",
  "ox.ac.uk",
  "cam.ac.uk",
  "ethz.ch",
  "tum.de",
];

/** Established reference works, books and well-known authors. */
const REFERENCE = [
  "wikipedia.org",
  "britannica.com",
  "plato.stanford.edu",
  "martinfowler.com",
  "sre.google",
  "dora.dev",
  "oreilly.com",
  "khanacademy.org",
  "mathworld.wolfram.com",
  "betterexplained.com",
  "cncf.io",
  "owasp.org",
];

/** Suffixes that mark a university or government site in many countries. */
const PRIMARY_SUFFIXES = [".edu", ".gov", ".ac.uk", ".ac.jp", ".edu.au", ".uni-", ".tu-"];

export function siteOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

/** Whether a host is the given domain or one of its subdomains ("docs.x.org" matches "x.org"). */
export function matchesDomain(host: string, domain: string): boolean {
  const d = domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "");
  return d !== "" && (host === d || host.endsWith(`.${d}`));
}

/** How far a page can be trusted, or "blocked" when the learner blocked its site. */
export function judgeSource(url: string, web: WebSettings): SourceTrust | "blocked" {
  const host = siteOf(url);
  if (!host) return "unrated";
  if (web.block.some((d) => matchesDomain(host, d))) return "blocked";
  if (web.allow.some((d) => matchesDomain(host, d))) return "primary";
  if (REFERENCE.some((d) => matchesDomain(host, d))) return "reference";
  if (PRIMARY.some((d) => matchesDomain(host, d))) return "primary";
  if (PRIMARY_SUFFIXES.some((s) => (s.endsWith("-") ? host.includes(s.slice(1)) : host.endsWith(s))))
    return "primary";
  return "unrated";
}

/** Cleans a list of domains typed by the learner: one per entry, lower case, no scheme or path. */
export function cleanDomains(list: string[]): string[] {
  const out = list
    .flatMap((l) => l.split(/[\s,]+/))
    .map((d) =>
      d
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, "")
        .replace(/^www\./, "")
        .replace(/\/.*$/, ""),
    )
    .filter((d) => /^[a-z0-9.-]+\.[a-z0-9-]+$/.test(d));
  return [...new Set(out)].slice(0, 200);
}
