import { isAllowed, parseRobots, type Robots } from "./robots";

export const UA_TOKEN = "OutreachEngine";
export function userAgent(): string {
  const site = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return `${UA_TOKEN}/1.0 (checks a business website before a one-off personal enquiry${site ? `; +https://${site}/privacy` : ""})`;
}

export type PageResult = { ok: boolean; status: number; finalUrl: string; html: string; ms: number; blocked?: boolean; error?: string };

// Never fetch internal/private addresses (basic SSRF guard; does not cover DNS rebinding).
const PRIVATE_HOST =
  /^(localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|\[?::1\]?|\[?f[cd][0-9a-f]{2}:.*)$/i;
export function isSafeUrl(u: URL): boolean {
  return /^https?:$/.test(u.protocol) && !PRIVATE_HOST.test(u.hostname);
}

async function readLimited(res: Response, max = 1_500_000): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
    if (size >= max) { await reader.cancel().catch(() => {}); break; }
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Polite fetcher: checks robots.txt per site (cached), short timeouts, clear User-Agent, size cap. */
export class PoliteFetcher {
  private robots = new Map<string, Robots>();
  constructor(private fetchImpl: typeof fetch = fetch, private timeoutMs = 8000) {}

  private signal(outer?: AbortSignal) {
    const t = AbortSignal.timeout(this.timeoutMs);
    return outer ? AbortSignal.any([t, outer]) : t;
  }

  /** robots.txt rules, or "error" when it could not be read (temporary: try the site again later). */
  private async robotsFor(origin: string, outer?: AbortSignal): Promise<Robots | "error"> {
    const cached = this.robots.get(origin);
    if (cached) return cached;
    try {
      const res = await this.fetchImpl(`${origin}/robots.txt`, { headers: { "User-Agent": userAgent() }, signal: this.signal(outer) });
      let result: Robots;
      if (res.ok) result = parseRobots((await readLimited(res, 200_000)) || "", UA_TOKEN);
      else if (res.status >= 400 && res.status < 500) result = { rules: [] }; // no robots.txt: allowed
      else return "error"; // server error: do not visit now, retry later
      this.robots.set(origin, result);
      return result;
    } catch {
      return "error";
    }
  }

  /** true = allowed, false = disallowed by robots.txt, "error" = robots.txt unreadable right now. */
  async allowed(u: URL, outer?: AbortSignal): Promise<boolean | "error"> {
    const r = await this.robotsFor(u.origin, outer);
    return r === "error" ? "error" : isAllowed(r, u.pathname + u.search);
  }

  async get(url: string, outer?: AbortSignal): Promise<PageResult> {
    let u: URL;
    try { u = new URL(url); } catch { return { ok: false, status: 0, finalUrl: url, html: "", ms: 0, error: "bad url" }; }
    if (!isSafeUrl(u)) return { ok: false, status: 0, finalUrl: url, html: "", ms: 0, error: "unsafe url" };
    const permission = await this.allowed(u, outer);
    if (permission === "error") return { ok: false, status: 0, finalUrl: url, html: "", ms: 0, error: "robots.txt could not be read" };
    if (!permission) return { ok: false, status: 0, finalUrl: url, html: "", ms: 0, blocked: true };
    const t0 = Date.now();
    try {
      const res = await this.fetchImpl(u, {
        headers: { "User-Agent": userAgent(), Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" },
        redirect: "follow",
        signal: this.signal(outer),
      });
      const finalUrl = res.url || u.toString();
      const fu = new URL(finalUrl);
      if (!isSafeUrl(fu)) return { ok: false, status: 0, finalUrl, html: "", ms: Date.now() - t0, error: "unsafe redirect" };
      if (fu.origin !== u.origin) {
        const p2 = await this.allowed(fu, outer);
        if (p2 !== true) {
          await res.body?.cancel().catch(() => {});
          return p2 === "error"
            ? { ok: false, status: 0, finalUrl, html: "", ms: Date.now() - t0, error: "robots.txt could not be read" }
            : { ok: false, status: 0, finalUrl, html: "", ms: Date.now() - t0, blocked: true };
        }
      }
      const type = res.headers.get("content-type") ?? "";
      let html = "";
      if (!type || /html|xml|text\/plain/i.test(type)) html = await readLimited(res);
      else await res.body?.cancel().catch(() => {});
      return { ok: res.ok, status: res.status, finalUrl, html, ms: Date.now() - t0 };
    } catch (e) {
      return { ok: false, status: 0, finalUrl: url, html: "", ms: Date.now() - t0, error: e instanceof Error ? e.message : String(e) };
    }
  }
}
