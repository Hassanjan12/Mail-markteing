import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";

// Models that accept the server-side refusal fallback ("default" mode).
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-opus-5", "claude-fable-5-1", "claude-fable-5-2", "claude-sonnet-5-5"]);

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set in Vercel");
  client ??= new Anthropic({ timeout: 50_000, maxRetries: 1 });
  return client;
}

export type AskFn = <S extends z.ZodType>(args: {
  model: string;
  system: string;
  user: string;
  schema: S;
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
}) => Promise<z.infer<S>>;

/** One Claude call that must return JSON matching `schema`. Throws on refusal or unparseable output. */
export const askClaude: AskFn = async ({ model, system, user, schema, effort = "medium", maxTokens = 8000 }) => {
  const fallback = FALLBACK_MODELS.has(model);
  const res = await getClient().beta.messages.parse({
    model,
    max_tokens: maxTokens,
    thinking: { type: "adaptive" },
    output_config: { effort, format: betaZodOutputFormat(schema) },
    system,
    messages: [{ role: "user", content: user }],
    ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
  });
  if (res.stop_reason === "refusal") throw new Error("Claude declined to write this one");
  if (res.stop_reason === "max_tokens") throw new Error("Claude's answer was cut off");
  if (!res.parsed_output) throw new Error("Claude's answer could not be read");
  return res.parsed_output as z.infer<typeof schema>;
};
