"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { runCampaign } from "@/lib/discover";

const schema = z.object({
  market_id: z.string().uuid("Choose a market"),
  city: z.string().trim().min(2, "Enter a city").max(80),
  category: z.string().trim().min(2, "Enter a category").max(80),
  max_new_per_run: z.coerce.number().int().min(1).max(100),
});

export type FormState = { error?: string; ok?: string } | null;

export async function createCampaign(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = schema.safeParse({
    market_id: formData.get("market_id"),
    city: formData.get("city"),
    category: formData.get("category"),
    max_new_per_run: formData.get("max_new_per_run") || 50,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const { city, category } = parsed.data;
  const { error } = await supabase.from("campaigns").insert({
    ...parsed.data,
    name: `${category} · ${city}`,
    auto_run: formData.get("auto_run") === "on",
  });
  if (error) return { error: error.message };
  revalidatePath("/campaigns");
  return { ok: "Campaign created." };
}

export async function runNow(_: FormState, formData: FormData): Promise<FormState> {
  const id = String(formData.get("campaign_id"));
  const supabase = await createClient();
  try {
    const c = await runCampaign(supabase, id);
    revalidatePath("/campaigns");
    revalidatePath("/leads");
    return { ok: `Found ${c.inserted} new, ${c.duplicates} duplicates, ${c.skipped} skipped (${c.fetched} fetched).` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Run failed" };
  }
}

export async function toggleCampaign(formData: FormData) {
  const id = String(formData.get("campaign_id"));
  const field = String(formData.get("field"));
  const value = formData.get("value") === "true";
  if (field !== "auto_run" && field !== "paused") return;
  const supabase = await createClient();
  await supabase.from("campaigns").update(field === "paused" ? { status: value ? "paused" : "active" } : { auto_run: value }).eq("id", id);
  revalidatePath("/campaigns");
}
