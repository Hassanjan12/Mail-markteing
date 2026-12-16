import type { HtmlAnalysis } from "./extract";

export type Issue = { code: string; text: string };

/** 0-100, higher = better website. Issues are plain-language and used later to write the email. */
export function scoreWebsite(a: HtmlAnalysis, info: { https: boolean; loadMs: number }, now = new Date()): { score: number; issues: Issue[] } {
  const issues: Issue[] = [];
  let score = 100;
  const add = (code: string, text: string, penalty: number) => { issues.push({ code, text }); score -= penalty; };

  if (!info.https) add("no_https", "The site is not secured with HTTPS, so browsers can show a “Not secure” warning.", 25);
  if (!a.hasViewport) add("not_mobile_friendly", "The site does not seem to be built for phones (no mobile viewport).", 25);
  // Measured from our server, not a visitor's phone: treat as an indication only.
  if (info.loadMs > 6000) add("slow", `The homepage took about ${Math.round(info.loadMs / 1000)} seconds to load.`, 20);
  else if (info.loadMs > 3000) add("slow", `The homepage took about ${Math.round(info.loadMs / 1000)} seconds to load.`, 10);
  const year = now.getFullYear();
  if (a.copyrightYear && a.copyrightYear <= year - 3) add("outdated", `The site footer still says ${a.copyrightYear}, so it looks outdated.`, 15);
  else if (a.copyrightYear && a.copyrightYear <= year - 2) add("outdated", `The site footer still says ${a.copyrightYear}.`, 8);
  if (!a.title) add("no_title", "The homepage has no page title, which hurts Google search.", 10);
  if (!a.description) add("no_description", "The homepage has no description for Google search results.", 8);
  if (a.oldHtml) add("old_html", "The site uses very old web technology.", 15);
  return { score: Math.max(0, Math.min(100, score)), issues };
}
