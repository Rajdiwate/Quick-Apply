import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { draftEmail, planFills } from "../src/lib/claude";
import type { Settings } from "../src/lib/storage";
import { EMAIL_SYSTEM } from "../src/lib/prompts";

function fakeClient(reply: unknown, stop = "end_turn") {
  const calls: any[] = [];
  // Only the streaming API is offered: a non-streaming call would hit Chrome's 30 s fetch limit.
  const client = {
    beta: {
      messages: {
        stream: (req: any) => {
          calls.push(req);
          return {
            finalMessage: async () => ({ stop_reason: stop, content: [{ type: "text", text: JSON.stringify(reply) }] }),
          };
        },
      },
    },
  };
  return { client: client as unknown as Anthropic, calls };
}

const settings: Settings = {
  apiKey: "k",
  profile: "Name: Test",
  templateSubject: "Re {{role}}",
  templateBody: "Hi {{name}}",
  resumes: [{ name: "cv.pdf", base64: "AA==" }],
};

describe("planFills", () => {
  it("sends profile, resume names and fields with the pinned request shape", async () => {
    const { client, calls } = fakeClient({ fills: [{ id: "qa-1", value: "x" }], resume: "cv.pdf" });
    const fills = await planFills(
      client,
      settings,
      [{ id: "qa-1", kind: "text", label: "First name", value: "", required: true }],
      { title: "t", url: "u", heading: "h" },
    );
    expect(fills).toEqual({ fills: [{ id: "qa-1", value: "x" }], resume: "cv.pdf" });
    const req = calls[0];
    expect(req.model).toBe("claude-haiku-5-5");
    expect(req.fallbacks).toBeUndefined();
    expect(req.betas).toBeUndefined();
    expect(req.output_config.effort).toBe("medium");
    expect(req.output_config.format.type).toBe("json_schema");
    expect(req.thinking).toBeUndefined();
    expect(req.system[0].cache_control).toEqual({ type: "ephemeral" });
    const content = req.messages[0].content;
    expect(content[0].text).toContain("Name: Test");
    expect(content[0].text).toContain('["cv.pdf"]');
    expect(content.map((c: any) => c.type)).toEqual(["text", "text"]);
    expect(content[0].cache_control).toEqual({ type: "ephemeral" });
    expect(content[1].text).toContain('"label":"First name"');
    expect(content[1].text).toContain('"heading":"h"');
    expect(req.output_config.format.schema.properties.resume.anyOf[0].enum).toEqual(["cv.pdf"]);
  });

  it("never sends the resume PDF; the profile is the source of truth", async () => {
    const { client, calls } = fakeClient({ fills: [], resume: null });
    await planFills(client, settings, [], { title: "", url: "", heading: "" });
    expect(JSON.stringify(calls[0])).not.toContain("application/pdf");
    expect(JSON.stringify(calls[0])).not.toContain("AA==");
  });

  it("throws a plain error on refusal", async () => {
    const { client } = fakeClient({ role: "", values: {} }, "refusal");
    await expect(draftEmail(client, settings, "post")).rejects.toThrow("Claude declined this request");
  });

  it("throws a plain error when the reply is not the expected shape", async () => {
    const { client } = fakeClient({ nonsense: true });
    await expect(planFills(client, settings, [], { title: "", url: "", heading: "" })).rejects.toThrow(
      "Claude's answer could not be read; try again",
    );
  });
});

describe("draftEmail", () => {
  it("sends the profile, resume names, template body, subject placeholders and post", async () => {
    const reply = { role: "SDE II", values: [{ name: "role", value: "SDE II" }], body: "Hi Jane", resume: "cv.pdf" };
    const { client, calls } = fakeClient(reply);
    expect(await draftEmail(client, settings, "We hire an SDE II, contact Jane")).toEqual(reply);
    const content = calls[0].messages[0].content;
    expect(content[0].cache_control).toEqual({ type: "ephemeral" });
    const text = content.map((c: any) => c.text).join("\n");
    expect(text).toContain("Name: Test");
    expect(text).toContain('["cv.pdf"]');
    expect(text).toContain("Hi {{name}}");
    expect(text).toContain('# Placeholders\n["role","name"]');
    expect(text).toContain("We hire an SDE II");
    expect(JSON.stringify(calls[0])).not.toContain("AA==");
    const schema = calls[0].output_config.format.schema;
    expect(schema.properties.values.type).toBe("array");
    expect(schema.properties.resume.anyOf[0].enum).toEqual(["cv.pdf"]);
  });

  it("drafts without thinking, so the reply starts at once", async () => {
    const { client, calls } = fakeClient({ role: "", values: [], body: "b", resume: null });
    await draftEmail(client, settings, "post");
    expect(calls[0].thinking).toEqual({ type: "disabled" });
    expect(calls[0].output_config.effort).toBe("medium");
  });

  it("says when the post was not found", async () => {
    const { client, calls } = fakeClient({ role: "", values: [], body: "b", resume: null });
    await draftEmail(client, settings, "");
    const text = calls[0].messages[0].content.map((c: any) => c.text).join("\n");
    expect(text).toContain("(not found on the page)");
  });
});

describe("EMAIL_SYSTEM", () => {
  it("adds only the listed details a post asks for, with a blank for each the profile lacks", () => {
    for (const label of ["current CTC", "expected CTC", "notice period", "current location", "total experience", "earliest joining date"]) {
      expect(EMAIL_SYSTEM).toContain(label);
    }
    for (const blank of ["current_ctc", "expected_ctc", "notice_period", "current_location", "total_experience", "joining_date"]) {
      expect(EMAIL_SYSTEM).toContain(`{{${blank}}}`);
    }
    expect(EMAIL_SYSTEM).not.toContain("Leave out salary, notice period and other personal details unless the template already has them.");
  });
});
