import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import type { FieldDesc, PageContext } from "../src/content/collect";
import type { Fill } from "../src/content/fill";
import { draftEmail, fillPage, sendEmail, type Ports } from "../src/lib/flows";
import type { SentEntry, Settings } from "../src/lib/storage";

const ctx: PageContext = { title: "t", url: "u", heading: "h" };
const f = (id: string, label: string): FieldDesc => ({ id, kind: "text", label, value: "", required: false });

const fullSettings: Settings = {
  apiKey: "k",
  profile: "p",
  templateSubject: "s {{role}}",
  templateBody: "b {{name}}",
  resumes: [{ name: "cv.pdf", base64: "AA==" }],
};

type Overrides = {
  settings?: Partial<Settings>;
  collect?: { fields: FieldDesc[]; context: PageContext; hasIframes: boolean };
  plan?: Fill[];
  planResume?: string | null;
  fill?: { filled: string[]; blank: string[] };
  post?: string;
  draft?: { role: string; values: { name: string; value: string | null }[]; body?: string; resume?: string | null };
  log?: SentEntry[];
  token?: string | null;
};

function ports(o: Overrides = {}) {
  const tabMessages: any[] = [];
  const sent: string[] = [];
  const savedLog: SentEntry[][] = [];
  let planCalls = 0;
  let injected = 0;
  const p: Ports & {
    tabMessages: any[];
    sent: string[];
    savedLog: SentEntry[][];
    planCalls: () => number;
    injected: () => number;
  } = {
    settings: async () => ({ ...fullSettings, ...o.settings }),
    inject: async () => {
      injected++;
    },
    tab: async (_tabId, msg: any) => {
      tabMessages.push(msg);
      if (msg.type === "collect") return o.collect ?? { fields: [], context: ctx, hasIframes: false };
      if (msg.type === "fill") return o.fill ?? { filled: [], blank: [] };
      if (msg.type === "findPost") return { post: o.post ?? "" };
      throw new Error("unexpected");
    },
    client: () => ({}) as Anthropic,
    plan: async () => {
      planCalls++;
      return { fills: o.plan ?? [], resume: o.planResume ?? null };
    },
    draft: async () => ({ role: "", values: [], body: "", resume: null, ...o.draft }),
    token: async () => (o.token === undefined ? "tok" : o.token),
    send: async (_token, mime) => {
      sent.push(mime);
    },
    log: async () => o.log ?? [],
    saveLog: async (l) => {
      savedLog.push(l);
    },
    now: () => new Date("2026-12-05T12:00:00Z"),
    tabMessages,
    sent,
    savedLog,
    planCalls: () => planCalls,
    injected: () => injected,
  };
  return p;
}

describe("fillPage", () => {
  it("reports embedded form when no fields and iframes exist", async () => {
    const p = ports({ collect: { fields: [], context: ctx, hasIframes: true } });
    expect(await fillPage(p, 1, false)).toEqual({ filled: 0, blank: [], embedded: true, resume: null });
    expect(p.planCalls()).toBe(0);
    expect(p.injected()).toBe(1);
  });

  it("fills and reports blank labels", async () => {
    const p = ports({
      collect: { fields: [f("qa-1", "First name"), f("qa-2", "Salary")], context: ctx, hasIframes: false },
      plan: [
        { id: "qa-1", value: "Raj" },
        { id: "qa-2", value: null },
      ],
      fill: { filled: ["qa-1"], blank: ["qa-2"] },
    });
    expect(await fillPage(p, 1, false)).toEqual({ filled: 1, blank: ["Salary"], embedded: false, resume: null });
    expect(p.tabMessages[0]).toEqual({ type: "collect", overwrite: false });
    expect(p.tabMessages[1]).toMatchObject({
      type: "fill",
      fills: [
        { id: "qa-1", value: "Raj" },
        { id: "qa-2", value: null },
      ],
      resume: { name: "cv.pdf" },
    });
  });

  it("uploads the resume Claude picks and names it", async () => {
    const ai = { name: "AI.pdf", base64: "QQ==" };
    const p = ports({
      settings: { resumes: [{ name: "cv.pdf", base64: "AA==" }, ai] },
      collect: { fields: [{ ...f("qa-1", "Resume"), kind: "file" }], context: ctx, hasIframes: false },
      plan: [{ id: "qa-1", value: "resume" }],
      planResume: "AI.pdf",
      fill: { filled: ["qa-1"], blank: [] },
    });
    expect(await fillPage(p, 1, false)).toEqual({ filled: 1, blank: [], embedded: false, resume: "AI.pdf" });
    expect(p.tabMessages[1].resume).toEqual(ai);
  });

  it("falls back to the first resume when Claude names one that does not exist", async () => {
    const p = ports({
      collect: { fields: [{ ...f("qa-1", "Resume"), kind: "file" }], context: ctx, hasIframes: false },
      plan: [{ id: "qa-1", value: "resume" }],
      planResume: "Missing.pdf",
      fill: { filled: ["qa-1"], blank: [] },
    });
    expect((await fillPage(p, 1, false)).resume).toBe("cv.pdf");
  });

  it("reports no upload for a non-file field or a file field that did not fill", async () => {
    const notFile = ports({
      collect: { fields: [{ ...f("qa-1", "Document"), kind: "select" }], context: ctx, hasIframes: false },
      plan: [{ id: "qa-1", value: "resume" }],
      fill: { filled: ["qa-1"], blank: [] },
    });
    expect((await fillPage(notFile, 1, false)).resume).toBeNull();
    const failed = ports({
      collect: { fields: [{ ...f("qa-1", "Resume"), kind: "file" }], context: ctx, hasIframes: false },
      plan: [{ id: "qa-1", value: "resume" }],
      fill: { filled: [], blank: ["qa-1"] },
    });
    expect((await fillPage(failed, 1, false)).resume).toBeNull();
  });

  it("names missing settings", async () => {
    const p = ports({ settings: { apiKey: "", resumes: [] } });
    await expect(fillPage(p, 1, false)).rejects.toThrow("Missing in Settings: API key, Resume");
    expect(p.injected()).toBe(0);
  });
});

describe("draftEmail", () => {
  it("fills the subject locally, takes Claude's body, and suggests the resume Claude picks", async () => {
    const p = ports({
      settings: { resumes: [{ name: "cv.pdf", base64: "AA==" }, { name: "AI.pdf", base64: "QQ==" }] },
      post: "We hire",
      draft: {
        role: "SDE II",
        values: [
          { name: "role", value: "SDE II" },
          { name: "name", value: null },
        ],
        body: "Hi {{name}}, I build backends for {{role}} work.",
        resume: "AI.pdf",
      },
    });
    expect(await draftEmail(p, 1, " Jane@Acme.com ")).toEqual({
      role: "SDE II",
      subject: "s SDE II",
      body: "Hi {{name}}, I build backends for SDE II work.",
      resumeName: "AI.pdf",
    });
    expect(p.tabMessages[0]).toEqual({ type: "findPost", email: "jane@acme.com" });
  });

  it("falls back to the template body, filling its blanks, and the first resume when Claude gives neither", async () => {
    const p = ports({ post: "We hire", draft: { role: "SDE II", values: [{ name: "name", value: "Jane" }], body: " ", resume: null } });
    const result = await draftEmail(p, 1, "jane@acme.com");
    expect(result.body).toBe("b Jane");
    expect(result.resumeName).toBe("cv.pdf");
  });

  it("fills {{resume_link}} with the suggested resume's link, and keeps it when that resume has none", async () => {
    const resumes = [
      { name: "cv.pdf", base64: "AA==" },
      { name: "AI.pdf", base64: "QQ==", link: "https://drive.example/ai" },
    ];
    const withLink = ports({ settings: { resumes }, post: "We hire", draft: { role: "", values: [], body: "Resume: {{resume_link}}", resume: "AI.pdf" } });
    expect((await draftEmail(withLink, 1, "jane@acme.com")).body).toBe("Resume: https://drive.example/ai");
    const noLink = ports({ settings: { resumes }, post: "We hire", draft: { role: "", values: [], body: "Resume: {{resume_link}}", resume: "cv.pdf" } });
    expect((await draftEmail(noLink, 1, "jane@acme.com")).body).toBe("Resume: {{resume_link}}");
  });

  it("never fills a detail's blank from the post", async () => {
    const p = ports({
      post: "We hire. Share your current CTC.",
      draft: { role: "", values: [{ name: "current_ctc", value: "5 LPA" }], body: "Current CTC: {{current_ctc}}" },
    });
    expect((await draftEmail(p, 1, "jane@acme.com")).body).toBe("Current CTC: {{current_ctc}}");
  });

  it("keeps the template body when the post is not found", async () => {
    const p = ports({ post: "", draft: { role: "", values: [{ name: "name", value: null }], body: "Hi there, tailored." } });
    expect((await draftEmail(p, 1, "jane@acme.com")).body).toBe("b {{name}}");
  });

  it("uses the detected role for a {{role}} blank when Claude leaves the value empty", async () => {
    const p = ports({ post: "We hire", draft: { role: "SDE II", values: [] } });
    const result = await draftEmail(p, 1, "jane@acme.com");
    expect(result.subject).toBe("s SDE II");
    expect(result.role).toBe("SDE II");
  });

  it("rejects an address that is not an email", async () => {
    await expect(draftEmail(ports(), 1, "not an email")).rejects.toThrow("Enter a valid email address");
  });
});

describe("sendEmail", () => {
  const req = {
    type: "sendEmail",
    to: "jane@acme.com",
    role: "sde ii",
    subject: "s",
    body: "b",
    resume: "cv.pdf",
    force: false,
  } as const;

  it("refuses to send a 2-day duplicate unless forced, then logs the send", async () => {
    const dup = { to: "jane@acme.com", role: "SDE II", sentAt: "2026-12-04T12:00:00Z" };
    const p = ports({ log: [dup] });
    expect(await sendEmail(p, req)).toEqual({ sent: false, duplicate: dup });
    expect(p.sent.length).toBe(0);
    expect(await sendEmail(p, { ...req, force: true })).toEqual({ sent: true });
    expect(p.sent.length).toBe(1);
    expect(p.sent[0]).toContain("To: jane@acme.com");
    expect(p.savedLog.at(-1)!.length).toBe(2);
    expect(p.savedLog.at(-1)!.at(-1)).toEqual({ to: "jane@acme.com", role: "sde ii", sentAt: "2026-12-05T12:00:00.000Z" });
  });

  it("attaches the chosen resume", async () => {
    const p = ports({ settings: { resumes: [{ name: "cv.pdf", base64: "AA==" }, { name: "AI.pdf", base64: "QQ==" }] } });
    await sendEmail(p, { ...req, resume: "AI.pdf" });
    expect(p.sent[0]).toContain('filename="AI.pdf"');
  });

  it("refuses when the chosen resume is gone", async () => {
    const p = ports();
    await expect(sendEmail(p, { ...req, resume: "Removed.pdf" })).rejects.toThrow("Pick a resume to attach");
    expect(p.sent.length).toBe(0);
  });

  it("refuses while a placeholder remains", async () => {
    await expect(sendEmail(ports(), { ...req, body: "Hi {{name}}" })).rejects.toThrow(
      "Fill in the remaining {{...}} blanks before sending",
    );
  });

  it("reports when Gmail is not signed in", async () => {
    await expect(sendEmail(ports({ token: null }), req)).rejects.toThrow(
      "Gmail is not signed in (sign in in Settings)",
    );
  });
});
