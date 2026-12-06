import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { BetaContentBlockParam, BetaMessageParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { z } from "zod";
import type { FieldDesc, PageContext } from "../content/collect";
import { EMAIL_SYSTEM, FILL_SYSTEM } from "./prompts";
import type { Settings } from "./storage";
import { placeholders } from "./template";

// Sonnet keeps each call cheap; the profile text is the single source of truth about the
// applicant (the resume PDF is only uploaded to forms and attached to emails, never sent here).
export const MODEL = "claude-sonnet-5-5";
const BETAS = ["server-side-fallback-2026-07-01"];

const FillsSchema = z.object({
  fills: z.array(z.object({ id: z.string(), value: z.union([z.string(), z.boolean(), z.null()]) })),
  resume: z.string().nullable(),
});

export type FillPlan = z.infer<typeof FillsSchema>;

const EmailSchema = z.object({ role: z.string(), values: z.record(z.string(), z.string().nullable()) });

export type EmailDraft = z.infer<typeof EmailSchema>;

export function makeClient(apiKey: string): Anthropic {
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
}

async function ask<S extends z.ZodType>(
  client: Anthropic,
  system: string,
  content: BetaContentBlockParam[],
  schema: S,
): Promise<z.infer<S>> {
  const messages: BetaMessageParam[] = [{ role: "user", content }];
  // Streaming: headers arrive in seconds, so the fetch never trips Chrome's 30 s service-worker limit.
  const response = await client.beta.messages
    .stream({
      model: MODEL,
      max_tokens: 16000,
      betas: BETAS,
      fallbacks: "default",
      output_config: { effort: "medium", format: zodOutputFormat(schema) },
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      messages,
    })
    .finalMessage();
  if (response.stop_reason === "refusal") throw new Error("Claude declined this request");
  if (response.stop_reason === "max_tokens") throw new Error("Claude's answer was cut short; try again");
  const text = response.content.find((b) => b.type === "text")?.text ?? "";
  try {
    return schema.parse(JSON.parse(text));
  } catch {
    throw new Error("Claude's answer could not be read; try again");
  }
}

/** One value per field and the best-fitting resume name, decided by Claude from the profile and page context. */
export async function planFills(
  client: Anthropic,
  s: Settings,
  fields: FieldDesc[],
  context: PageContext,
): Promise<FillPlan> {
  const content: BetaContentBlockParam[] = [
    // The profile and resume names are the same on every page, so they end the cached prefix.
    {
      type: "text",
      text: `# About the applicant\n${s.profile}\n\n# Resumes\n${JSON.stringify(s.resumes.map((r) => r.name))}`,
      cache_control: { type: "ephemeral" },
    },
    { type: "text", text: `# Page\n${JSON.stringify(context)}\n\n# Fields\n${JSON.stringify(fields)}` },
  ];
  return ask(client, FILL_SYSTEM, content, FillsSchema);
}

/**
 * Values for the template's placeholders, read from the post. The template text itself never
 * goes to Claude and is substituted locally, so it is sent exactly as the owner wrote it.
 */
export async function draftEmail(client: Anthropic, s: Settings, post: string): Promise<EmailDraft> {
  const names = placeholders(`${s.templateSubject}\n${s.templateBody}`);
  const content: BetaContentBlockParam[] = [
    {
      type: "text",
      text: `# Placeholders\n${JSON.stringify(names)}\n\n# Post\n${post || "(not found on the page)"}`,
    },
  ];
  return ask(client, EMAIL_SYSTEM, content, EmailSchema);
}
