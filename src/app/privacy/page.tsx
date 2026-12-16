import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata = { title: "Privacy" };

// Public page (linked from the website checker's User-Agent). Keep it accurate; have a lawyer review it.
export default async function PrivacyPage() {
  await connection(); // read the current sender name on each visit
  let who = "the sender";
  try {
    const { data } = await createAdminClient().from("settings").select("sender_name, studio_name, signature").eq("id", 1).single();
    if (data?.sender_name) who = `${data.sender_name}${data.studio_name ? ` (${data.studio_name})` : ""}`;
  } catch { /* page still renders */ }
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6 text-sm leading-relaxed">
      <h1 className="text-2xl font-semibold">Privacy notice</h1>
      <p>This service is run by {who}, a web designer who contacts local businesses once with an offer of a free website demo.</p>
      <h2 className="font-semibold">What we collect</h2>
      <p>Only public business information: the name, address, phone, rating and website from the business’s public map listing, and the
        business email address that the business itself published on its own website (we save the page and date where we found it).
        We do not collect personal email addresses of employees and we never guess addresses.</p>
      <h2 className="font-semibold">How we check websites</h2>
      <p>Our checker (User-Agent “OutreachEngine”) visits a few public pages, respects robots.txt, and only measures basic things
        such as speed, mobile-friendliness and HTTPS.</p>
      <h2 className="font-semibold">How many emails</h2>
      <p>At most two: one first email and, if there is no answer, one reminder about a month later. Never more.</p>
      <h2 className="font-semibold">Stop at any time</h2>
      <p>Reply “STOP” to any of our emails and your address is put on a permanent do-not-contact list immediately.</p>
      <h2 className="font-semibold">How long we keep data</h2>
      <p>Businesses that never respond are deleted automatically after a few months. Only the do-not-contact entry is kept, so we never contact you again.</p>
      <h2 className="font-semibold">Your rights</h2>
      <p>You can ask for a copy of the data we hold about your business, or for its deletion, by replying to our email.</p>
    </main>
  );
}
