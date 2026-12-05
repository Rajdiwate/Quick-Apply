import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { BetaContentBlockParam, BetaMessageParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { z } from "zod";
import type { FieldDesc, PageContext } from "../content/collect";
import type { Fill } from "../content/fill";
import { EMAIL_SYSTEM, FILL_SYSTEM } from "./prompts";
import type { Settings } from "./storage";

export const MODEL = "claude-opus-5-5";
const BETAS = ["server-side-fallback-2026-07-01"];

const FillsSchema = z.object({
  fills: z.array(z.object({ id: z.string(), value: z.union([z.string(), z.boolean(), z.null()]) })),
});

const EmailSchema = z.object({ role: z.string(), subject: z.string(), body: z.string() });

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
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: BETAS,
    fallbacks: "default",
    output_config: { effort: "medium", format: zodOutputFormat(schema) },
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    messages,
  });
  if (response.stop_reason === "refusal") throw new Error("Claude declined this request");
  const text = response.content.find((b) => b.type === "text")?.text ?? "";
  try {
    return schema.parse(JSON.parse(text));
  } catch {
    throw new Error("Claude's answer could not be read; try again");
  }
}

function profileBlock(s: Settings): BetaContentBlockParam {
  return { type: "text", text: `# About the applicant\n${s.profile}` };
}

function resumeBlock(s: Settings): BetaContentBlockParam[] {
  if (!s.resume) return [];
  return [
    {
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: s.resume.base64 },
      title: s.resume.name,
      cache_control: { type: "ephemeral" },
    },
  ];
}

/** One value per field, decided by Claude from the profile, resume and page context. */
export async function planFills(
  client: Anthropic,
  s: Settings,
  fields: FieldDesc[],
  context: PageContext,
): Promise<Fill[]> {
  const content: BetaContentBlockParam[] = [
    profileBlock(s),
    ...resumeBlock(s),
    { type: "text", text: `# Page\n${JSON.stringify(context)}\n\n# Fields\n${JSON.stringify(fields)}` },
  ];
  const { fills } = await ask(client, FILL_SYSTEM, content, FillsSchema);
  return fills;
}

/** The template with its placeholders filled from the post. */
export async function draftEmail(client: Anthropic, s: Settings, post: string): Promise<EmailDraft> {
  const content: BetaContentBlockParam[] = [
    profileBlock(s),
    {
      type: "text",
      text: `# Template subject\n${s.templateSubject}\n\n# Template body\n${s.templateBody}\n\n# Post\n${post || "(not found on the page)"}`,
    },
  ];
  return ask(client, EMAIL_SYSTEM, content, EmailSchema);
}
