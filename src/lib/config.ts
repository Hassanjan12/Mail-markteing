import type { SupabaseClient } from "@supabase/supabase-js";

export type Settings = {
  sender_name: string | null;
  studio_name: string | null;
  signature: string | null;
  style_guide: string | null;
  example_emails: unknown;
  followup_after_days: number;
  closed_after_followup_days: number;
  retention_months: number;
  booking_url: string | null;
  summary_email: string | null;
  test_email: string | null;
  claude_model: string | null;
  dry_run: boolean;
  last_summary_at: string | null;
};

export type Market = {
  id: string;
  code: "RO" | "LB";
  name: string;
  timezone: string;
  send_hours_start: number;
  send_hours_end: number;
  daily_send_limit: number;
  auto_approve: boolean;
  autopilot: boolean;
  paused: boolean;
  paused_reason: string | null;
  active: boolean;
  imap_last_uid: number;
  imap_uidvalidity: number | null;
};

export async function loadSettings(supabase: SupabaseClient): Promise<Settings> {
  const { data, error } = await supabase.from("settings").select("*").eq("id", 1).single();
  if (error) throw new Error(`Could not read settings: ${error.message}`);
  return data as Settings;
}

export async function loadMarkets(supabase: SupabaseClient, ids?: string[]): Promise<Market[]> {
  let q = supabase.from("markets").select("*").order("code");
  if (ids?.length) q = q.in("id", ids);
  const { data, error } = await q;
  if (error) throw new Error(`Could not read markets: ${error.message}`);
  return (data ?? []) as Market[];
}

/** The model used for writing and classifying. Settings win over the env var. */
export function modelFor(settings: Pick<Settings, "claude_model">): string {
  return settings.claude_model?.trim() || process.env.CLAUDE_MODEL?.trim() || "claude-opus-5-5";
}

/** What is missing before emails may be written (real name and contact details are legally required). */
export function settingsProblems(s: Settings): string[] {
  const p: string[] = [];
  if (!s.sender_name?.trim()) p.push("your name (Settings → Sender name)");
  if (!s.signature?.trim()) p.push("a signature with your contact details (Settings → Signature)");
  if (!process.env.ANTHROPIC_API_KEY) p.push("ANTHROPIC_API_KEY in Vercel");
  return p;
}

export type Mailbox = {
  from: string;
  smtp: { host: string; port: number; user: string; pass: string };
  imap: { host: string; port: number; user: string; pass: string } | null;
};

/** Mailbox for a market from env vars MAIL_RO_* / MAIL_LB_*. null when not configured. */
export function mailboxFor(code: string, env: NodeJS.ProcessEnv = process.env): Mailbox | null {
  const g = (k: string) => env[`MAIL_${code}_${k}`]?.trim();
  const user = g("USER");
  const pass = env[`MAIL_${code}_PASS`];
  const smtpHost = g("SMTP_HOST");
  if (!user || !pass || !smtpHost) return null;
  const imapHost = g("IMAP_HOST");
  return {
    from: g("FROM") || user,
    smtp: { host: smtpHost, port: Number(g("SMTP_PORT") || 587), user, pass },
    imap: imapHost ? { host: imapHost, port: Number(g("IMAP_PORT") || 993), user, pass } : null,
  };
}

/** Hour (0–23) and weekday (0=Sun) in a market's timezone. */
export function localClock(timezone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "numeric", hourCycle: "h23", weekday: "short" }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(wd);
  return { hour, weekday };
}

/** Sending window: Monday–Friday between the market's start and end hour (local time). */
export function inSendWindow(m: Pick<Market, "timezone" | "send_hours_start" | "send_hours_end">, now = new Date()) {
  const { hour, weekday } = localClock(m.timezone, now);
  return weekday >= 1 && weekday <= 5 && hour >= m.send_hours_start && hour < m.send_hours_end;
}

/** ISO time n days ago (kept out of components so renders stay pure). */
export function daysAgoIso(n: number, now = new Date()) {
  return new Date(now.getTime() - n * 24 * 3600_000).toISOString();
}

export function emailDomain(email: string | null | undefined): string | null {
  const at = email?.lastIndexOf("@") ?? -1;
  return at > 0 ? email!.slice(at + 1).toLowerCase().trim() : null;
}

/** Is this address or its domain on the do-not-contact list? */
export async function isSuppressed(supabase: SupabaseClient, email: string): Promise<boolean> {
  const e = email.toLowerCase().trim();
  const d = emailDomain(e);
  const { data, error } = await supabase
    .from("suppression_list")
    .select("id")
    // Values are always stored lower-case (see suppress()), so exact matching is enough.
    .or(`email.eq."${e.replace(/["\\]/g, "")}"${d ? `,domain.eq."${d.replace(/["\\]/g, "")}"` : ""}`)
    .limit(1);
  if (error) throw new Error(`Could not check opt-out list: ${error.message}`);
  return (data ?? []).length > 0;
}

export async function suppress(supabase: SupabaseClient, email: string, reason: string) {
  const e = email.toLowerCase().trim();
  if (await isSuppressed(supabase, e)) return;
  await supabase.from("suppression_list").insert({ email: e, reason });
}
