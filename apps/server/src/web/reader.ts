import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { AiContext } from "../ai/run.ts";
import { htmlTitle, htmlToMarkdown } from "./html.ts";
import { ollamaKey, ollamaRead, WebError, webFetch } from "./ollama.ts";

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_TEXT = 200_000;

export interface ReadPage {
  url: string;
  title: string;
  /** Readable text as Markdown. */
  markdown: string;
}

/** Private, loopback and link-local addresses: the server never fetches those for the learner. */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::") return true;
    if (v.startsWith("::ffff:")) return isPrivateAddress(v.slice(7));
    return /^(fc|fd|fe8|fe9|fea|feb)/.test(v);
  }
  const [a = 0, b = 0] = ip.split(".").map(Number);
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224
  );
}

/**
 * Only public http(s) addresses; resolves the host so a name cannot point into the local network.
 * Without `resolve` (null) only the address itself is checked: for pages Ollama's servers fetch.
 */
export async function checkPublicUrl(raw: string, resolve: typeof lookup | null = lookup): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new WebError("not_allowed", "Not a web address");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw new WebError("not_allowed", "Only http(s)");
  if (url.username || url.password) throw new WebError("not_allowed", "No credentials in addresses");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local"))
    throw new WebError("not_allowed", "Local addresses are not fetched");
  if (!resolve && !isIP(host)) {
    url.hash = "";
    return url;
  }
  const addresses =
    isIP(host) || !resolve ? [{ address: host }] : await resolve(host, { all: true }).catch(() => []);
  if (addresses.length === 0) throw new WebError("fetch_failed", "Host not found");
  if (addresses.some((a) => isPrivateAddress(a.address)))
    throw new WebError("not_allowed", "Local addresses are not fetched");
  url.hash = "";
  return url;
}

async function readDirect(ctx: AiContext, url: URL, resolve: typeof lookup): Promise<ReadPage> {
  let current = url;
  for (let hop = 0; hop < 5; hop++) {
    const res = await webFetch(ctx)(current, {
      redirect: "manual",
      headers: { "user-agent": "Sokra (learning app)", accept: "text/html,text/plain;q=0.9" },
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      current = await checkPublicUrl(new URL(res.headers.get("location") ?? "", current).href, resolve);
      continue;
    }
    if (!res.ok) throw new WebError("fetch_failed", `The site answered ${res.status}`);
    const type = res.headers.get("content-type") ?? "";
    if (!/text\/(html|plain|markdown)|application\/xhtml/.test(type))
      throw new WebError("not_readable", "Not a text page");
    const body = await res.text();
    if (body.length > MAX_BYTES) throw new WebError("not_readable", "Page too large");
    const html = type.includes("html") || /<html|<body/i.test(body.slice(0, 2000));
    return {
      url: current.href,
      title: html ? htmlTitle(body) : "",
      markdown: html ? htmlToMarkdown(body) : body,
    };
  }
  throw new WebError("fetch_failed", "Too many redirects");
}

/**
 * Reads a page as Markdown: through Ollama's reader when an Ollama Cloud key is set (it handles
 * pages built by scripts), otherwise fetched by this server directly.
 */
export async function readPage(ctx: AiContext, raw: string, resolve = lookup): Promise<ReadPage> {
  const viaOllama = Boolean(ollamaKey(ctx));
  const url = await checkPublicUrl(raw, viaOllama ? null : resolve);
  let page: ReadPage;
  if (viaOllama) {
    const read = await ollamaRead(ctx, url.href);
    page = { url: url.href, title: read.title, markdown: read.content };
  } else {
    page = await readDirect(ctx, url, resolve);
  }
  const markdown = page.markdown.trim().slice(0, MAX_TEXT);
  if (markdown.length < 80) throw new WebError("not_readable", "The page has no readable text");
  return { ...page, title: page.title.trim().slice(0, 200) || url.hostname, markdown };
}
