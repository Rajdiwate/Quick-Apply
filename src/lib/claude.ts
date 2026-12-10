import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type {
  BetaContentBlockParam,
  BetaMessageParam,
  BetaThinkingConfigParam,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { z } from "zod";
import type { FieldDesc, PageContext } from "../content/collect";
import { EMAIL_SYSTEM, FILL_SYSTEM } from "./prompts";
import type { Settings } from "./storage";
import { placeholders } from "./template";

// Haiku keeps each call cheap; the profile text is the single source of truth about the
// applicant (resume PDFs are only uploaded to forms and attached to emails; only their names come here).
// No server-side fallback exists for Haiku 5.5, so a refusal is reported as is.
export const MODEL = "claude-haiku-5-5";

// An enum of the stored names, so structured outputs can only return an exact name.
const resumeName = (s: Settings) => z.enum(s.resumes.map((r) => r.name) as [string, ...string[]]).nullable();

const fillsSchema = (s: Settings) =>
  z.object({
    fills: z.array(z.object({ id: z.string(), value: z.union([z.string(), z.boolean(), z.null()]) })),
    resume: resumeName(s),
  });

export type FillPlan = z.infer<ReturnType<typeof fillsSchema>>;

// Pairs rather than a record: the API's strict schema turns a record into an object with no allowed keys.
const emailSchema = (s: Settings) =>
  z.object({
    role: z.string(),
    values: z.array(z.object({ name: z.string(), value: z.string().nullable() })),
    body: z.string(),
    resume: resumeName(s),
  });

export type EmailDraft = z.infer<ReturnType<typeof emailSchema>>;

export function makeClient(apiKey: string): Anthropic {
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
}

async function ask<S extends z.ZodType>(
  client: Anthropic,
  system: string,
  content: BetaContentBlockParam[],
  schema: S,
  thinking?: BetaThinkingConfigParam,
): Promise<z.infer<S>> {
  const messages: BetaMessageParam[] = [{ role: "user", content }];
  // Streaming: headers arrive in seconds, so the fetch never trips Chrome's 30 s service-worker limit.
  const response = await client.beta.messages
    .stream({
      model: MODEL,
      max_tokens: 16000,
      thinking,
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
  return ask(client, FILL_SYSTEM, content, fillsSchema(s));
}

/**
 * The template's placeholder values, the template body rewritten for the post, and the
 * best-fitting resume name. The subject is substituted locally, so its wording never changes.
 */
export async function draftEmail(client: Anthropic, s: Settings, post: string): Promise<EmailDraft> {
  const content: BetaContentBlockParam[] = [
    {
      type: "text",
      text: `# About the applicant\n${s.profile}\n\n# Resumes\n${JSON.stringify(s.resumes.map((r) => r.name))}\n\n# Template body\n${s.templateBody}`,
      cache_control: { type: "ephemeral" },
    },
    {
      type: "text",
      text: `# Placeholders\n${JSON.stringify(placeholders(`${s.templateSubject}\n${s.templateBody}`))}\n\n# Post\n${post || "(not found on the page)"}`,
    },
  ];
  // Thinking is off: the draft stays close to the template, and thinking only delayed the reply.
  return ask(client, EMAIL_SYSTEM, content, emailSchema(s), { type: "disabled" });
}
