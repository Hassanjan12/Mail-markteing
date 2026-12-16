// Pure HTML helpers for enrichment. Regex-based on purpose (no heavy parser on serverless).

export type EmailCandidate = { email: string; viaMailto: boolean; pageUrl: string; onContactPage: boolean };
export type PickedEmail = { email: string; sourceUrl: string };

const FREE_MAIL = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.ro", "yahoo.fr", "outlook.com", "hotmail.com",
  "live.com", "icloud.com", "me.com", "mail.com", "protonmail.com", "proton.me", "aol.com", "gmx.com",
]);

// Role-based inboxes. Personal addresses of named employees are NEVER kept.
const GENERIC_LOCALS = new Set([
  "office", "contact", "contacts", "contactus", "info", "infos", "hello", "hi", "mail", "email",
  "reservations", "reservation", "booking", "bookings", "book", "rezervari", "rezervare", "programari",
  "programare", "receptie", "reception", "secretariat", "clinica", "cabinet", "sales", "vanzari",
  "comenzi", "orders", "order", "shop", "store", "support", "service", "servicii", "admin", "office1",
  "salut", "bonjour", "welcome", "enquiries", "enquiry", "inquiries", "salon", "restaurant", "hotel",
  "clinic", "dental", "dentist", "team", "echipa", "client", "clienti", "customer", "frontdesk",
]);
const PERSON_PREFIX = /^(dr|doc|prof|ing|av|mr|mrs|ms)[._-]/;
const IGNORE_DOMAINS = /(^|\.)(example\.(com|org)|sentry\.io|wixpress\.com|domain\.com|email\.com|yourdomain\.com|sentry-next\.wixpress\.com)$/;
const FILE_TLD = /\.(png|jpe?g|gif|svg|webp|css|js|ico|bmp|tiff?)$/i;

export function decodeEntities(html: string): string {
  return html
    .replace(/&#64;|&#x40;|&commat;/gi, "@")
    .replace(/&#46;|&#x2e;|&period;/gi, ".")
    .replace(/%40/g, "@")
    .replace(/&amp;/g, "&");
}

/** Cloudflare "email protection" obfuscation: <a data-cfemail="hex"> */
export function decodeCfEmail(hex: string): string | null {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length < 4) return null;
  const key = parseInt(hex.slice(0, 2), 16);
  let out = "";
  for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return out;
}

export function extractEmailCandidates(html: string, pageUrl: string, onContactPage: boolean): EmailCandidate[] {
  const out = new Map<string, EmailCandidate>();
  const add = (raw: string, viaMailto: boolean) => {
    const email = raw.trim().toLowerCase().replace(/^mailto:/, "").split("?")[0];
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) return;
    const domain = email.split("@")[1];
    if (FILE_TLD.test(email) || IGNORE_DOMAINS.test(domain)) return;
    const prev = out.get(email);
    out.set(email, { email, viaMailto: viaMailto || !!prev?.viaMailto, pageUrl, onContactPage });
  };
  const decoded = decodeEntities(html.replace(/<style[\s\S]*?<\/style>/gi, " "));
  for (const m of decoded.matchAll(/mailto:([^"'\s>]+)/gi)) {
    try { add(decodeURIComponent(m[1]), true); } catch { add(m[1], true); }
  }
  for (const m of html.matchAll(/data-cfemail=["']([0-9a-f]+)["']/gi)) {
    const e = decodeCfEmail(m[1]);
    if (e) add(e, true);
  }
  for (const m of decoded.matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)) add(m[0], false);
  return [...out.values()];
}

function nameTokens(businessName: string, host: string | null): string[] {
  const fromName = businessName.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/);
  const fromHost = host ? host.split(".")[0].split(/[^a-z0-9]+/) : [];
  const joinedHost = host ? host.split(".")[0].replace(/[^a-z0-9]/g, "") : "";
  return [...new Set([...fromName, ...fromHost, joinedHost])].filter((t) => t.length >= 4);
}

function domainMatches(domain: string, host: string | null): boolean {
  if (!host) return false;
  return domain === host || domain.endsWith(`.${host}`) || host.endsWith(`.${domain}`);
}

/**
 * Chooses the best email the business published itself, or null.
 * Kept: role inboxes (office@, contact@, info@ ...) or brand-named inboxes, on the business's own
 * domain, or on a free-mail domain / other domain only when it was clearly listed (mailto or contact page).
 * Never kept: addresses that look like a named person's (andrei.popescu@, dr.melnic@ ...).
 */
export function pickBestEmail(
  candidates: EmailCandidate[],
  ctx: { host: string | null; businessName: string },
): { picked: PickedEmail | null; rejected: number } {
  const tokens = nameTokens(ctx.businessName, ctx.host);
  let best: { c: EmailCandidate; score: number } | null = null;
  let rejected = 0;
  for (const c of candidates) {
    const [localRaw, domain] = c.email.split("@");
    const local = localRaw.split("+")[0];
    const flat = local.replace(/[._-]/g, "");
    const generic = GENERIC_LOCALS.has(local) || GENERIC_LOCALS.has(flat) || /^(office|contact|info|rezervari|programari)\d*$/.test(local);
    const brand = !PERSON_PREFIX.test(local) && tokens.some((t) => flat.includes(t) || (flat.length >= 4 && t.includes(flat)));
    const own = domainMatches(domain, ctx.host);
    const listed = c.viaMailto || c.onContactPage;
    if (!(generic || brand) || (!own && !listed)) { rejected++; continue; }
    const score = (own ? 4 : 0) + (generic ? 3 : 0) + (brand ? 2 : 0) + (c.viaMailto ? 1 : 0) + (FREE_MAIL.has(domain) ? 0 : 1);
    if (!best || score > best.score) best = { c, score };
  }
  return { picked: best ? { email: best.c.email, sourceUrl: best.c.pageUrl } : null, rejected };
}

const CONTACT_WORDS = /contact|kontakt|contacte|contacteaza|despre|about|rezerv|reserv|programar|اتصل|تواصل|من-نحن|عنا/i;
const SKIP_FILES = /\.(pdf|jpe?g|png|gif|svg|webp|zip|docx?|xlsx?|mp4)(\?|$)/i;

/** Contact/about pages on the same site, found in the page links, plus common paths. Max `limit`. */
export function findContactLinks(html: string, baseUrl: string, limit = 3): string[] {
  const base = new URL(baseUrl);
  const sameHost = (u: URL) => u.hostname.replace(/^www\./, "") === base.hostname.replace(/^www\./, "");
  const found: string[] = [];
  const push = (u: URL) => {
    u.hash = "";
    const s = u.toString();
    if (s !== base.toString() && !found.includes(s)) found.push(s);
  };
  for (const m of html.matchAll(/<a\s[^>]*href=["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = m[1];
    const text = m[2].replace(/<[^>]+>/g, " ");
    if (/^(mailto|tel|javascript|whatsapp):/i.test(href) || SKIP_FILES.test(href)) continue;
    if (!CONTACT_WORDS.test(href) && !CONTACT_WORDS.test(text)) continue;
    try {
      const u = new URL(href, base);
      if (/^https?:$/.test(u.protocol) && sameHost(u)) push(u);
    } catch { /* ignore bad links */ }
    if (found.length >= limit) return found;
  }
  for (const path of ["/contact", "/contacte", "/contact-us", "/kontakt", "/despre-noi", "/about"]) {
    if (found.length >= limit) break;
    if (!found.some((f) => new URL(f).pathname.replace(/\/$/, "") === path)) push(new URL(path, base));
  }
  return found.slice(0, limit);
}

export type HtmlAnalysis = {
  title: string | null;
  description: string | null;
  hasViewport: boolean;
  copyrightYear: number | null;
  oldHtml: boolean;
};

export function analyzeHtml(html: string): HtmlAnalysis {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() || null;
  const description =
    html.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i)?.[1]?.trim() ||
    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["']/i)?.[1]?.trim() ||
    null;
  const hasViewport = /<meta[^>]+name=["']viewport["']/i.test(html);
  let copyrightYear: number | null = null;
  for (const m of html.matchAll(/(?:©|&copy;|&#169;|copyright)[^0-9<]{0,40}((?:19|20)\d{2})(?:\s*[-–]\s*((?:19|20)\d{2}))?/gi)) {
    const y = Math.max(Number(m[1]), m[2] ? Number(m[2]) : 0);
    copyrightYear = Math.max(copyrightYear ?? 0, y);
  }
  const oldHtml = /<(font|center|marquee|frameset|blink)\b/i.test(html) || /\.swf["'?]/i.test(html);
  return { title, description, hasViewport, copyrightYear, oldHtml };
}
