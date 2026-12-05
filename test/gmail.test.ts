import { afterEach, describe, expect, it } from "vitest";
import { buildMime, sendMail, toBase64Url } from "../src/lib/gmail";

describe("gmail", () => {
  afterEach(() => {
    // @ts-expect-error test cleanup of the stubbed global
    delete globalThis.chrome;
  });

  it("builds a multipart message with a text part and a pdf attachment", () => {
    const mime = buildMime({
      to: "jane@acme.com",
      subject: "Hi",
      body: "Hello\n",
      attachment: { name: "resume.pdf", base64: "JVBERi0=" },
    });
    expect(mime).toMatch(/^To: jane@acme.com\r\n/m);
    expect(mime).toMatch(/^Subject: Hi\r\n/m);
    expect(mime).not.toMatch(/^From:/m);
    const boundary = /boundary="([^"]+)"/.exec(mime)![1];
    const parts = mime.split(`--${boundary}`);
    expect(parts[1]).toMatch(/Content-Type: text\/plain; charset=utf-8/);
    expect(parts[1]).toMatch(/Hello/);
    expect(parts[2]).toMatch(/Content-Type: application\/pdf; name="resume.pdf"/);
    expect(parts[2]).toMatch(/Content-Transfer-Encoding: base64/);
    expect(parts[2]).toMatch(/JVBERi0=/);
  });

  it("encodes a non-ASCII subject", () => {
    const mime = buildMime({
      to: "a@b.c",
      subject: "Café — SDE",
      body: "x",
      attachment: { name: "r.pdf", base64: "AA==" },
    });
    expect(mime).toMatch(/^Subject: =\?utf-8\?B\?[A-Za-z0-9+/=]+\?=\r\n/m);
  });

  it("encodes base64url without padding", () => {
    expect(toBase64Url("hi?>")).toBe("aGk_Pg");
  });

  it("clears cached token and reports expiry on 401", async () => {
    const removed: string[] = [];
    globalThis.chrome = {
      identity: {
        removeCachedAuthToken: async ({ token }: { token: string }) => {
          removed.push(token);
        },
      },
    } as never;
    const fetchFn = (async () => new Response("", { status: 401 })) as typeof fetch;
    await expect(sendMail("tok", "raw", fetchFn)).rejects.toThrow(
      "Gmail sign-in expired (sign in again in Settings)",
    );
    expect(removed).toEqual(["tok"]);
  });

  it("posts the base64url raw message and reports other failures by status", async () => {
    const seen: { url: string; body: string }[] = [];
    const ok = (async (url: string, init: RequestInit) => {
      seen.push({ url, body: String(init.body) });
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    await sendMail("tok", "hi?>", ok);
    expect(seen[0].url).toBe("https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
    expect(JSON.parse(seen[0].body)).toEqual({ raw: "aGk_Pg" });
    const bad = (async () => new Response("", { status: 500 })) as typeof fetch;
    await expect(sendMail("tok", "raw", bad)).rejects.toThrow("Gmail refused the message (500)");
  });
});
