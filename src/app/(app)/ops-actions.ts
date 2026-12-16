"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getMarketFilter, marketIdsFor } from "@/lib/market";
import { describe, runPass } from "@/lib/pipeline";
import { draftFollowup, runDrafting } from "@/lib/ai/draft";
import { suppress } from "@/lib/config";

type R = { ok?: string; error?: string; lines?: string[] } | null;

async function admin() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("is_admin");
  if (!data) throw new Error("Not allowed");
  return supabase;
}

/* ---------- One click: run everything ---------- */

export async function runEverything(): Promise<R> {
  try {
    const supabase = await admin();
    const { ids } = await marketIdsFor(supabase, await getMarketFilter());
    const results = await runPass(supabase, { marketIds: ids, budgetMs: 52_000 });
    revalidatePath("/", "layout");
    return { ok: "Done. Press again to continue with the next ones.", lines: describe(results) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/* ---------- Review queue ---------- */

export async function saveDraft(_: R, form: FormData): Promise<R> {
  const supabase = await admin();
  const id = String(form.get("id"));
  const subject = String(form.get("subject") ?? "").trim();
  const body = String(form.get("body") ?? "").trim();
  if (!subject || !body) return { error: "Subject and text cannot be empty" };
  if (!/STOP/.test(body)) return { error: "Keep the STOP (opt-out) line in the text — it is legally required." };
  const intent = String(form.get("intent") ?? "save");
  const { data: email, error } = await supabase
    .from("emails")
    .update({ subject, body, ...(intent === "approve" ? { approval_state: "approved" } : {}) })
    .eq("id", id)
    .eq("approval_state", "draft")
    .select("lead_id, kind")
    .single();
  if (error) return { error: error.message };
  if (intent === "approve" && email.kind === "initial") await supabase.from("leads").update({ status: "approved" }).eq("id", email.lead_id);
  await supabase.from("activity_log").insert({ lead_id: email.lead_id, action: intent === "approve" ? "approved" : "draft_edited", details: {} });
  revalidatePath("/review");
  return { ok: intent === "approve" ? "Approved — it will be sent within the sending hours." : "Saved." };
}

export async function skipDraft(form: FormData) {
  const supabase = await admin();
  const id = String(form.get("id"));
  const { data } = await supabase.from("emails").update({ approval_state: "skipped" }).eq("id", id).eq("approval_state", "draft").select("lead_id").single();
  if (data) {
    await supabase.from("leads").update({ status: "lost", notes: "Skipped in review" }).eq("id", data.lead_id).eq("status", "draft_ready");
    await supabase.from("activity_log").insert({ lead_id: data.lead_id, action: "skipped", details: {} });
  }
  revalidatePath("/review");
}

export async function regenerateDraft(_: R, form: FormData): Promise<R> {
  const supabase = await admin();
  const id = String(form.get("id"));
  const { data: email } = await supabase.from("emails").select("lead_id, kind, approval_state").eq("id", id).single();
  if (!email || email.kind !== "initial" || email.approval_state !== "draft") return { error: "Only unsent first-email drafts can be rewritten." };
  await supabase.from("emails").delete().eq("id", id);
  await supabase.from("leads").update({ status: "enriched", draft_attempts: 0 }).eq("id", email.lead_id);
  try {
    const c = await runDrafting(supabase, { leadIds: [email.lead_id], limit: 1, budgetMs: 50_000 });
    revalidatePath("/review");
    return c.drafted ? { ok: "Rewritten." } : { error: c.errors[0] ?? "Could not rewrite now; it will be retried on the next run." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export async function approveAll(_: R, form: FormData): Promise<R> {
  const supabase = await admin();
  const ids = form.getAll("ids").map(String).filter(Boolean);
  if (!ids.length) return { error: "Nothing to approve" };
  const { data, error } = await supabase.from("emails").update({ approval_state: "approved" }).in("id", ids).eq("approval_state", "draft").select("lead_id, kind");
  if (error) return { error: error.message };
  const leadIds = (data ?? []).filter((e) => e.kind === "initial").map((e) => e.lead_id);
  if (leadIds.length) await supabase.from("leads").update({ status: "approved" }).in("id", leadIds);
  revalidatePath("/review");
  return { ok: `${data?.length ?? 0} email(s) approved.` };
}

/* ---------- Follow-ups (the ONE reminder) ---------- */

export async function sendReminders(_: R, form: FormData): Promise<R> {
  const supabase = await admin();
  const ids = form.getAll("lead_ids").map(String).filter(Boolean);
  if (!ids.length) return { error: "No business selected" };
  const start = Date.now();
  let done = 0;
  const problems: string[] = [];
  for (const id of ids) {
    if (Date.now() - start > 45_000) { problems.push(`${ids.length - done - problems.length} left: press again`); break; }
    try {
      const err = await draftFollowup(supabase, id);
      if (err) problems.push(err);
      else done++;
    } catch (e) {
      problems.push(e instanceof Error ? e.message : String(e));
    }
  }
  revalidatePath("/follow-ups");
  return { ok: `${done} reminder(s) written and queued for sending.`, lines: problems.length ? Array.from(new Set(problems)) : undefined };
}

/* ---------- Inbox ---------- */

const CLASSES = ["interested", "question", "not_interested", "unsubscribe", "auto_reply", "complaint"] as const;
export async function reclassify(form: FormData) {
  const supabase = await admin();
  const id = String(form.get("id"));
  const c = z.enum(CLASSES).parse(form.get("classification"));
  const { data } = await supabase.from("emails").update({ classification: c, classified_by: "you", classification_confidence: 1 }).eq("id", id).eq("kind", "inbound").select("lead_id, from_email").single();
  if (data?.lead_id) {
    const status = { interested: "interested", question: "question", not_interested: "not_interested", unsubscribe: "opted_out", complaint: "opted_out", auto_reply: null }[c];
    if (status) await supabase.from("leads").update({ status }).eq("id", data.lead_id);
    if (c === "unsubscribe" || c === "complaint") {
      const { data: lead } = await supabase.from("leads").select("email, market_id").eq("id", data.lead_id).single();
      for (const e of [lead?.email, data.from_email]) if (e) await suppress(supabase, e, c === "complaint" ? "spam complaint" : "replied STOP");
      if (c === "complaint" && lead) await supabase.from("markets").update({ paused: true, paused_reason: "Safety brake: spam complaint (marked by you)." }).eq("id", lead.market_id);
    }
  }
  revalidatePath("/inbox");
}

/* ---------- Opt-outs ---------- */

export async function addOptOut(_: R, form: FormData): Promise<R> {
  const supabase = await admin();
  const v = String(form.get("value") ?? "").trim().toLowerCase();
  if (!v) return { error: "Type an email or a domain" };
  if (v.includes("@")) {
    if (!z.email().safeParse(v).success) return { error: "That email does not look right" };
    await suppress(supabase, v, String(form.get("reason") || "added by you"));
    await supabase.from("leads").update({ status: "opted_out" }).ilike("email", v);
  } else {
    const d = v.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) return { error: "That domain does not look right" };
    await supabase.from("suppression_list").insert({ domain: d, reason: String(form.get("reason") || "added by you") });
    await supabase.from("leads").update({ status: "opted_out" }).ilike("email", `%@${d}`);
  }
  revalidatePath("/opt-outs");
  return { ok: "Added. They will never be emailed." };
}

/* ---------- Settings ---------- */

const SettingsForm = z.object({
  sender_name: z.string().trim().max(120),
  studio_name: z.string().trim().max(120),
  signature: z.string().trim().max(1000),
  style_guide: z.string().trim().max(4000),
  examples: z.string().max(12000),
  booking_url: z.string().trim().max(300),
  test_email: z.string().trim().max(200),
  summary_email: z.string().trim().max(200),
  claude_model: z.string().trim().max(80),
  followup_after_days: z.coerce.number().int().min(14).max(120),
  retention_months: z.coerce.number().int().min(1).max(36),
});

export async function saveSettings(_: R, form: FormData): Promise<R> {
  const supabase = await admin();
  const p = SettingsForm.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  const v = p.data;
  const examples = v.examples.split(/\n-{3,}\n/).map((x) => x.trim()).filter(Boolean).slice(0, 5);
  const dryRun = form.get("dry_run") === "on";
  const { error } = await supabase
    .from("settings")
    .update({
      sender_name: v.sender_name || null,
      studio_name: v.studio_name || null,
      signature: v.signature || null,
      style_guide: v.style_guide || null,
      example_emails: examples,
      booking_url: v.booking_url || null,
      test_email: v.test_email || null,
      summary_email: v.summary_email || null,
      claude_model: v.claude_model || null,
      followup_after_days: v.followup_after_days,
      retention_months: v.retention_months,
      dry_run: dryRun,
    })
    .eq("id", 1);
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return { ok: dryRun ? "Saved. Dry run is ON: no business will be contacted." : "Saved. Dry run is OFF: approved emails WILL be sent to businesses." };
}

const MarketForm = z.object({
  id: z.uuid(),
  send_hours_start: z.coerce.number().int().min(0).max(23),
  send_hours_end: z.coerce.number().int().min(1).max(24),
  daily_send_limit: z.coerce.number().int().min(1).max(100),
});

export async function saveMarket(_: R, form: FormData): Promise<R> {
  const supabase = await admin();
  const p = MarketForm.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: "Check the numbers" };
  if (p.data.send_hours_end <= p.data.send_hours_start) return { error: "End hour must be after start hour" };
  const paused = form.get("paused") === "on";
  const { error } = await supabase
    .from("markets")
    .update({
      send_hours_start: p.data.send_hours_start,
      send_hours_end: p.data.send_hours_end,
      daily_send_limit: p.data.daily_send_limit,
      auto_approve: form.get("auto_approve") === "on",
      autopilot: form.get("autopilot") === "on",
      paused,
      ...(paused ? {} : { paused_reason: null }),
    })
    .eq("id", p.data.id);
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}

/* ---------- Lead detail ---------- */

const LEAD_STATUSES = ["interested", "question", "demo_in_progress", "won", "lost", "not_interested", "opted_out"] as const;
export async function updateLead(_: R, form: FormData): Promise<R> {
  const supabase = await admin();
  const id = String(form.get("id"));
  const status = String(form.get("status") ?? "");
  const patch: Record<string, unknown> = { notes: String(form.get("notes") ?? "").slice(0, 4000) || null, demo_url: String(form.get("demo_url") ?? "").trim() || null };
  if ((LEAD_STATUSES as readonly string[]).includes(status)) patch.status = status;
  const { data, error } = await supabase.from("leads").update(patch).eq("id", id).select("email").single();
  if (error) return { error: error.message };
  if (status === "opted_out" && data?.email) await suppress(supabase, data.email, "marked by you");
  revalidatePath(`/leads/${id}`);
  return { ok: "Saved." };
}

export async function deleteLead(form: FormData) {
  const supabase = await admin();
  const id = String(form.get("id"));
  const { data } = await supabase.from("leads").select("email").eq("id", id).single();
  // Keep only the address on the opt-out list so we never contact them again by mistake.
  if (data?.email && form.get("keep_optout") === "on") await suppress(supabase, data.email, "data deleted on request");
  await supabase.from("leads").delete().eq("id", id);
  revalidatePath("/leads");
  redirect("/leads");
}
