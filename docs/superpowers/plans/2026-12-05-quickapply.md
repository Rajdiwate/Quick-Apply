# QuickApply Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Chrome extension that fills the visible fields of any job form from the owner's profile and resume in one click, and drafts and sends a recruiter email from a pasted address through the owner's Gmail.

**Architecture:** Popup → service worker → (content script in the active tab, Claude, Gmail). The popup only renders and sends messages; the worker owns every network call and the fill/draft/send flows; the content script, injected on demand, collects and fills fields and finds the post around an address. Pure logic (templates, MIME, sent log, field collection, fill application) lives in `src/lib` and `src/content` as functions of plain inputs so Vitest covers it without a browser.

**Tech Stack:** TypeScript 6.x, esbuild (bundles each entry as a classic script, which `chrome.scripting` needs for content scripts), `@anthropic-ai/sdk` + `zod`, Vitest + jsdom, Chrome MV3 (`chrome.identity`, `chrome.scripting`, `chrome.storage`), Gmail REST API.

**Spec:** `docs/superpowers/specs/2026-12-05-quickapply-design.md`

## Global Constraints

- Manifest V3; permissions exactly `activeTab`, `scripting`, `storage`, `unlimitedStorage`, `identity`; host permissions `https://api.anthropic.com/*`, `https://gmail.googleapis.com/*`, `https://www.googleapis.com/*` (the last for the sign-in email lookup and token revoke).
- Model `claude-opus-5-5`; omit `thinking`; `output_config.effort: "medium"`; `fallbacks: "default"` with beta `server-side-fallback-2026-07-01`; structured output via `output_config.format` built with `zodOutputFormat`.
- No button is ever clicked by the extension except dropdown options, radios and checkboxes. No email is sent without the owner clicking Send.
- Nothing personal in the repo: no profile text, no resume, no API key, no email address. Example settings text is fictional.
- Plain TypeScript, no UI framework. npm. TypeScript 6.x. `type: "module"` package with `tsc --noEmit` as the type check.
- Git: this repo is set up with `/Users/rajdiwate/Desktop/project/.scripts/use-personal-git.sh` before the first commit. Commit messages are one line, no body, no trailers. Plain `git commit`, never the `commit` skill, never `--no-verify`. No remote and no push until the owner says so.
- Every user-visible error is one plain line with the next step (spec § Errors).

## Review Focus

1. A page with zero fillable fields but with iframes: the popup must say the form seems embedded, not "Filled 0 fields". (Task 7 test `reports embedded form when no fields and iframes exist`.)
2. A Claude fill whose option text does not match any option exactly (case or whitespace differences): the match must be case- and whitespace-insensitive, and an unmatched option is reported blank, never a wrong click. (Task 5 test `matches option text ignoring case and surrounding whitespace`.)
3. A template placeholder Claude leaves unfilled: Send stays disabled while `{{` remains in subject or body. (Task 9 test `disables Send while a placeholder remains`.)
4. A Gmail token that has expired (401 from the API): the worker clears the cached token and reports "Gmail sign-in expired (sign in again in Settings)", not a raw error. (Task 3 test `clears cached token and reports expiry on 401`.)
5. A field already holding a value when "Overwrite filled fields" is off: it is excluded from the request entirely, so Claude cannot change it and it is not counted as blank. (Task 4 test `excludes prefilled fields unless overwrite is set`.)

---

### Task 1: Scaffold, build and repo setup

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `build.mjs`, `manifest.json`, `.gitignore`, `src/popup/popup.html`, `src/options/options.html`, `src/popup/popup.ts`, `src/options/options.ts`, `src/background/worker.ts`, `src/content/content.ts` (placeholders that compile)
- Test: `test/build.test.ts`

**Interfaces:**
- Produces: `npm run build` → `dist/` containing `manifest.json`, `popup.html`, `popup.js`, `popup.css`, `options.html`, `options.js`, `options.css`, `worker.js`, `content.js`. `npm test`, `npm run check` (`tsc --noEmit`).

- [ ] **Step 1: Initialise the repo under the personal identity**

Run, from `/Users/rajdiwate/Desktop/project/QuickApply`: `git init -b main` then `/Users/rajdiwate/Desktop/project/.scripts/use-personal-git.sh .`
Expected: the script exits 0 and `git config --local user.email` prints the personal email. Do not add a remote.

- [ ] **Step 2: Write `package.json`**

`"name": "quickapply"`, `"private": true`, `"type": "module"`, scripts `build: node build.mjs`, `check: tsc --noEmit`, `test: vitest run`. Dependencies: `@anthropic-ai/sdk`, `zod`. Dev: `typescript@^6`, `esbuild`, `vitest`, `jsdom`, `@types/chrome`, `@types/node`. Run `npm install`; pin whatever versions it resolves.

- [ ] **Step 3: Write `tsconfig.json`**

`target: ES2022`, `module: ESNext`, `moduleResolution: Bundler`, `strict: true`, `lib: ["ES2022", "DOM", "DOM.Iterable", "WebWorker"]`, `types: ["chrome", "node"]`, `include: ["src", "test", "build.mjs"]`, `noEmit: true`, `allowJs: true`.

- [ ] **Step 4: Write the failing build test**

```ts
// test/build.test.ts
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, it, expect, beforeAll } from "vitest";

describe("build", () => {
  beforeAll(() => { execSync("node build.mjs", { stdio: "inherit" }); });
  it("emits every entry the manifest refers to", () => {
    const manifest = JSON.parse(readFileSync("dist/manifest.json", "utf8"));
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.background.service_worker).toBe("worker.js");
    expect(manifest.action.default_popup).toBe("popup.html");
    expect(manifest.options_page).toBe("options.html");
    expect(manifest.permissions.sort()).toEqual(["activeTab", "identity", "scripting", "storage", "unlimitedStorage"]);
    for (const f of ["popup.html", "popup.js", "popup.css", "options.html", "options.js", "options.css", "worker.js", "content.js"]) {
      expect(existsSync(`dist/${f}`), f).toBe(true);
    }
  });
  it("bundles content.js as a classic script (no import/export)", () => {
    const src = readFileSync("dist/content.js", "utf8");
    expect(src).not.toMatch(/^\s*(import|export)\b/m);
  });
});
```

- [ ] **Step 5: Run it to verify it fails**

Run: `npx vitest run test/build.test.ts`
Expected: FAIL (build.mjs missing).

- [ ] **Step 6: Write `build.mjs`**

esbuild `build()` with entryPoints `{ popup: "src/popup/popup.ts", options: "src/options/options.ts", worker: "src/background/worker.ts", content: "src/content/content.ts" }`, `bundle: true`, `format: "iife"`, `target: "chrome120"`, `outdir: "dist"`, `sourcemap: true`, `define: { "process.env.NODE_ENV": '"production"' }`. Then copy `manifest.json`, `src/popup/popup.html`, `src/popup/popup.css`, `src/options/options.html`, `src/options/options.css` into `dist/` (flat). `rm -rf dist` first. Accept `--watch` to rebuild on change (esbuild context API).

- [ ] **Step 7: Write `manifest.json`**

```json
{
  "manifest_version": 3,
  "name": "QuickApply",
  "version": "0.1.0",
  "description": "Fill job forms and email recruiters from your own profile, with your review.",
  "action": { "default_popup": "popup.html", "default_title": "QuickApply" },
  "options_page": "options.html",
  "background": { "service_worker": "worker.js" },
  "permissions": ["activeTab", "scripting", "storage", "unlimitedStorage", "identity"],
  "host_permissions": ["https://api.anthropic.com/*", "https://gmail.googleapis.com/*", "https://www.googleapis.com/*"],
  "oauth2": {
    "client_id": "REPLACE_ME.apps.googleusercontent.com",
    "scopes": ["https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/userinfo.email"]
  }
}
```

The `key` field is added by the owner after the README's Google Cloud steps (Task 10).

- [ ] **Step 8: Write the placeholder entries, `vitest.config.ts` and `.gitignore`**

Each `.ts` entry exports nothing and contains one `console.debug("quickapply <name>")`. HTML files: minimal documents linking their css and js. `vitest.config.ts`: `test: { environment: "node", environmentMatchGlobs: [["test/content/**", "jsdom"]] }` (if `environmentMatchGlobs` is removed in the installed Vitest, use a `// @vitest-environment jsdom` comment at the top of each content test instead and say so in the file). `.gitignore`: `node_modules/`, `dist/`, `*.pem`.

- [ ] **Step 9: Run the tests and the type check**

Run: `npm run check && npm test`
Expected: both pass.

- [ ] **Step 10: Commit**

```bash
git add -A && git commit -m "Scaffold the extension: manifest, esbuild build, Vitest"
```

---

### Task 2: Storage, template and sent log

**Files:**
- Create: `src/lib/storage.ts`, `src/lib/template.ts`, `src/lib/sentLog.ts`
- Test: `test/template.test.ts`, `test/sentLog.test.ts`

**Interfaces:**
- Produces:
  - `storage.ts`: `type Resume = { name: string; base64: string }`; `type Settings = { apiKey: string; profile: string; templateSubject: string; templateBody: string; resume: Resume | null }`; `type SentEntry = { to: string; role: string; sentAt: string }` (ISO); `loadSettings(): Promise<Settings>` (defaults: empty strings, `null`), `saveSettings(patch: Partial<Settings>): Promise<void>`, `loadSentLog(): Promise<SentEntry[]>`, `saveSentLog(log: SentEntry[]): Promise<void>`, `missingSettings(s: Settings): string[]` → human labels of empty required settings (`"API key"`, `"About me"`, `"Email template"`, `"Resume"`). All over `chrome.storage.local`.
  - `template.ts`: `placeholders(text: string): string[]` (unique names inside `{{ }}`, trimmed, in order), `hasUnfilled(text: string): boolean` (`/\{\{/`), `DEFAULT_SUBJECT`, `DEFAULT_BODY` (fictional example copy using `{{company}}`, `{{role}}`, `{{name}}`), `DEFAULT_PROFILE` (fictional example).
  - `sentLog.ts`: `findRecentDuplicate(log: SentEntry[], to: string, role: string, now: Date, windowMs = 48 * 3600 * 1000): SentEntry | undefined`, `appendSent(log: SentEntry[], entry: SentEntry, now: Date, keepMs = 90 * 86400 * 1000): SentEntry[]`.

- [ ] **Step 1: Write the failing tests**

```ts
// test/template.test.ts
it("lists unique placeholders in order", () => {
  expect(placeholders("Hi {{name}}, re {{ role }} at {{company}} — {{name}}")).toEqual(["name", "role", "company"]);
});
it("detects unfilled placeholders", () => {
  expect(hasUnfilled("Hi {{name}}")).toBe(true);
  expect(hasUnfilled("Hi Jane")).toBe(false);
});
// test/sentLog.test.ts
const now = new Date("2026-12-05T12:00:00Z");
const entry = { to: "Jane@Acme.com", role: "SDE II", sentAt: "2026-12-04T12:00:00Z" };
it("warns for same address and role within 48h, ignoring case and spaces", () => {
  expect(findRecentDuplicate([entry], "jane@acme.com", "  sde ii ", now)).toEqual(entry);
});
it("does not warn for a different role", () => {
  expect(findRecentDuplicate([entry], "jane@acme.com", "SDE III", now)).toBeUndefined();
});
it("does not warn after 48h", () => {
  expect(findRecentDuplicate([entry], "jane@acme.com", "SDE II", new Date("2026-12-06T12:00:01Z"))).toBeUndefined();
});
it("appends and drops entries older than 90 days", () => {
  const old = { to: "a@b.c", role: "x", sentAt: "2026-09-01T00:00:00Z" };
  const result = appendSent([old], { to: "n@b.c", role: "y", sentAt: now.toISOString() }, now);
  expect(result.map((e) => e.to)).toEqual(["n@b.c"]);
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run test/template.test.ts test/sentLog.test.ts`
Expected: FAIL (modules missing).

- [ ] **Step 3: Implement the three modules with the signatures above**

`storage.ts` wraps `chrome.storage.local.get/set` with the keys `settings` and `sentLog`.

- [ ] **Step 4: Run the tests and the type check**

Run: `npm run check && npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Add settings storage, template placeholders and the sent log"
```

---

### Task 3: Gmail: MIME message, send, sign-in

**Files:**
- Create: `src/lib/gmail.ts`
- Test: `test/gmail.test.ts`

**Interfaces:**
- Consumes: `Resume` from Task 2.
- Produces: `buildMime(opts: { to: string; subject: string; body: string; attachment: Resume }): string` (RFC 2822 `multipart/mixed`; `text/plain; charset=utf-8` part, then `application/pdf` base64 part with `Content-Disposition: attachment; filename="..."`; no `From`; subject RFC 2047 encoded when non-ASCII); `toBase64Url(s: string): string`; `getToken(interactive: boolean): Promise<string | null>` (wraps `chrome.identity.getAuthToken`, `null` when not signed in and non-interactive); `signedInEmail(token: string): Promise<string>` (GET `https://www.googleapis.com/oauth2/v3/userinfo`); `signOut(): Promise<void>` (remove cached token + revoke); `sendMail(token: string, mime: string, fetchFn = fetch): Promise<void>` → POST `https://gmail.googleapis.com/gmail/v1/users/me/messages/send` with `{ raw }`; on 401 calls `chrome.identity.removeCachedAuthToken` and throws `GmailAuthError("Gmail sign-in expired (sign in again in Settings)")`; on other non-2xx throws `Error("Gmail refused the message (<status>)")`.

- [ ] **Step 1: Write the failing tests**

```ts
it("builds a multipart message with a text part and a pdf attachment", () => {
  const mime = buildMime({ to: "jane@acme.com", subject: "Hi", body: "Hello\n", attachment: { name: "resume.pdf", base64: "JVBERi0=" } });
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
it("encodes base64url without padding", () => {
  expect(toBase64Url("hi?>")).toBe("aGk_Pg");
});
it("clears cached token and reports expiry on 401", async () => {
  const removed: string[] = [];
  globalThis.chrome = { identity: { removeCachedAuthToken: async ({ token }: { token: string }) => { removed.push(token); } } } as never;
  const fetchFn = (async () => new Response("", { status: 401 })) as typeof fetch;
  await expect(sendMail("tok", "raw", fetchFn)).rejects.toThrow("Gmail sign-in expired (sign in again in Settings)");
  expect(removed).toEqual(["tok"]);
});
```

- [ ] **Step 2: Run to verify failure** — `npx vitest run test/gmail.test.ts` → FAIL.

- [ ] **Step 3: Implement `src/lib/gmail.ts`**

Use `TextEncoder` + `btoa` for base64 (no Node `Buffer`; this runs in the worker). Base64url: replace `+/` with `-_`, strip `=`.

- [ ] **Step 4: Run tests and type check** — `npm run check && npm test` → PASS.

- [ ] **Step 5: Commit** — `git add -A && git commit -m "Add Gmail MIME building, sending and sign-in helpers"`

---

### Task 4: Content script: collect fields, page context and the post

**Files:**
- Create: `src/content/collect.ts`, `src/content/dom.ts` (shared helpers: `isVisible`, `labelFor`, `textOf`)
- Test: `test/content/collect.test.ts`, fixtures inline as HTML strings

**Interfaces:**
- Produces:
  - `type FieldKind = "text" | "textarea" | "select" | "radio" | "checkbox" | "file" | "combobox" | "contenteditable"`
  - `type FieldDesc = { id: string; kind: FieldKind; label: string; value: string; required: boolean; options?: string[] }`
  - `type PageContext = { title: string; url: string; heading: string }`
  - `collectFields(root: Document, opts: { overwrite: boolean }): Promise<{ fields: FieldDesc[]; context: PageContext; hasIframes: boolean }>` — tags each control with `data-quickapply-id="qa-<n>"`; skips invisible, disabled, readonly, `type=password|hidden|submit|button|search`, `autocomplete=current-password`; radios grouped by `name` into one `radio` field whose options are the radios' labels; when `overwrite` is false, fields with a non-empty value (or a checked radio in the group) are excluded; comboboxes (`[role=combobox]`, `button[aria-haspopup=listbox]`) are opened by click, `[role=option]` texts read after a short wait, closed with Escape, and described with those options (or without `options` if none appear).
  - `findPost(root: Document, email: string): string` — smallest ancestor of the text node containing `email` (case-insensitive) whose `textContent` trimmed is ≥ 200 chars, capped at 4000; `""` when not found.
  - `clearTags(root: Document): void`.

- [ ] **Step 1: Write the failing tests**

```ts
// @vitest-environment jsdom
const plain = `<title>Acme — SDE II</title><h1>Software Engineer II</h1>
<label for="fn">First name</label><input id="fn">
<label>Email <input type="email" value="x@y.z"></label>
<input type="password" aria-label="Password">
<label for="c">Country</label><select id="c"><option>India</option><option>USA</option></select>
<fieldset><legend>Relocate?</legend><label><input type="radio" name="r" value="y">Yes</label><label><input type="radio" name="r" value="n">No</label></fieldset>
<label for="cv">Resume</label><input id="cv" type="file">
<iframe src="about:blank"></iframe>`;
it("describes visible fields with labels, kinds and options", async () => {
  document.body.innerHTML = plain;
  const { fields, context, hasIframes } = await collectFields(document, { overwrite: true });
  expect(fields.map((f) => [f.kind, f.label])).toEqual([
    ["text", "First name"], ["text", "Email"], ["select", "Country"], ["radio", "Relocate?"], ["file", "Resume"],
  ]);
  expect(fields[2].options).toEqual(["India", "USA"]);
  expect(fields[3].options).toEqual(["Yes", "No"]);
  expect(context).toEqual({ title: "Acme — SDE II", url: expect.any(String), heading: "Software Engineer II" });
  expect(hasIframes).toBe(true);
  expect(document.getElementById("fn")!.dataset.quickapplyId).toMatch(/^qa-\d+$/);
});
it("excludes prefilled fields unless overwrite is set", async () => {
  document.body.innerHTML = plain;
  const { fields } = await collectFields(document, { overwrite: false });
  expect(fields.map((f) => f.label)).not.toContain("Email");
});
it("reads a custom dropdown's options by opening it", async () => {
  document.body.innerHTML = `<label id="l">Source</label><button aria-labelledby="l" aria-haspopup="listbox">Select</button><div hidden><ul role="listbox"><li role="option">LinkedIn</li><li role="option">Referral</li></ul></div>`;
  const list = document.querySelector("div")!;
  document.querySelector("button")!.addEventListener("click", () => { list.hidden = !list.hidden; });
  const { fields } = await collectFields(document, { overwrite: true });
  expect(fields[0]).toMatchObject({ kind: "combobox", label: "Source", options: ["LinkedIn", "Referral"] });
});
it("finds the post containing an email, not the whole feed", () => {
  const post = `<div class="post">${"We are hiring an SDE II at Acme. ".repeat(10)} Send resumes to Jane@Acme.com</div>`;
  document.body.innerHTML = `<div class="feed"><div class="post">${"Other post. ".repeat(40)}</div>${post}</div>`;
  const text = findPost(document, "jane@acme.com");
  expect(text).toContain("hiring an SDE II");
  expect(text).not.toContain("Other post");
  expect(findPost(document, "nobody@nowhere.com")).toBe("");
});
```

Note: jsdom has no layout, so `isVisible` must treat an element as visible unless it or an ancestor has `hidden`, `display:none`, `visibility:hidden`, `aria-hidden="true"` or `type=hidden`; in a real page it additionally checks `getClientRects().length > 0`. Implement `isVisible(el, { useLayout: typeof el.getClientRects === "function" && el.getClientRects().length > 0 || !inJsdom })` as: hidden-attribute checks always; layout check only when `window.navigator.userAgent` does not contain `jsdom`.

- [ ] **Step 2: Run to verify failure** — `npx vitest run test/content/collect.test.ts` → FAIL.

- [ ] **Step 3: Implement `dom.ts` and `collect.ts`**

Label priority: `aria-labelledby` → `aria-label` → `<label for>` → enclosing `<label>` → for radio groups the enclosing `fieldset > legend` → `placeholder` → nearest preceding element text within the same form row (walk previous siblings, then parent's previous siblings, max 3 hops; take the first with 1–80 chars of text). `heading`: first visible `h1`, else `h2`, text ≤ 120 chars. Combobox wait: 150 ms after click; close with `keydown` Escape on the button, then click it again if the listbox is still visible.

- [ ] **Step 4: Run tests and type check** → PASS.

- [ ] **Step 5: Commit** — `git add -A && git commit -m "Collect form fields, page context and the post around an address"`

---

### Task 5: Content script: apply fills

**Files:**
- Create: `src/content/fill.ts`
- Modify: `src/content/content.ts` (message listener)
- Test: `test/content/fill.test.ts`

**Interfaces:**
- Consumes: `FieldDesc`, `clearTags` from Task 4; `Resume` from Task 2.
- Produces:
  - `type Fill = { id: string; value: string | boolean | null }` (`"resume"` means the stored resume for file fields).
  - `applyFills(root: Document, fills: Fill[], resume: Resume | null): Promise<{ filled: string[]; blank: string[] }>` — arrays of field ids. Text/textarea: set through the prototype's native value setter (`Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set`), then dispatch `input` and `change` (bubbles). Contenteditable: set `textContent`, dispatch `input`. Select: choose the option whose text matches (`norm(a) === norm(b)` where `norm` lowercases and collapses whitespace); dispatch `change`. Radio: click the radio whose label matches. Checkbox: click when `checked !== value`. Combobox: click to open, wait 150 ms, click the `[role=option]` whose text matches; if none, Escape and report blank. File: `new File([bytes], resume.name, { type: "application/pdf" })` via `DataTransfer`, assign `input.files`, dispatch `change`. `null` values and unmatched options → `blank`. Each filled element gets class `quickapply-filled` (outline injected via a `<style>` tag) removed after 4 s. Calls `clearTags` at the end.
  - `content.ts`: guards with `window.__quickapplyLoaded`; `chrome.runtime.onMessage` handling `{ type: "collect", overwrite }` → `collectFields` result, `{ type: "fill", fills, resume }` → `applyFills` result, `{ type: "findPost", email }` → `{ post }`. Returns `true` and uses `sendResponse` asynchronously.

- [ ] **Step 1: Write the failing tests**

```ts
// @vitest-environment jsdom
it("fills text, select, radio, checkbox and reports blanks", async () => {
  document.body.innerHTML = `<input data-quickapply-id="qa-1"><select data-quickapply-id="qa-2"><option>India</option><option>USA</option></select>
  <input type="radio" name="r" value="y" data-quickapply-id="qa-3"><label for="ry">Yes</label><input type="radio" name="r" value="n" id="rn"><label for="rn">No</label>
  <input type="checkbox" data-quickapply-id="qa-4"><input data-quickapply-id="qa-5">`;
  const events: string[] = [];
  document.querySelector("input")!.addEventListener("input", () => events.push("input"));
  const r = await applyFills(document, [
    { id: "qa-1", value: "Raj" }, { id: "qa-2", value: "USA" }, { id: "qa-3", value: "No" }, { id: "qa-4", value: true }, { id: "qa-5", value: null },
  ], null);
  expect((document.querySelector("input") as HTMLInputElement).value).toBe("Raj");
  expect(events).toEqual(["input"]);
  expect((document.querySelector("select") as HTMLSelectElement).value).toBe("USA");
  expect((document.getElementById("rn") as HTMLInputElement).checked).toBe(true);
  expect((document.querySelector("[type=checkbox]") as HTMLInputElement).checked).toBe(true);
  expect(r).toEqual({ filled: ["qa-1", "qa-2", "qa-3", "qa-4"], blank: ["qa-5"] });
  expect(document.querySelector("[data-quickapply-id]")).toBeNull();
});
it("matches option text ignoring case and surrounding whitespace, and reports a miss as blank", async () => {
  document.body.innerHTML = `<select data-quickapply-id="qa-1"><option> United States </option></select><select data-quickapply-id="qa-2"><option>A</option></select>`;
  const r = await applyFills(document, [{ id: "qa-1", value: "united states" }, { id: "qa-2", value: "B" }], null);
  expect(r).toEqual({ filled: ["qa-1"], blank: ["qa-2"] });
  expect((document.querySelector("select") as HTMLSelectElement).selectedIndex).toBe(0);
});
it("attaches the resume to a file input", async () => {
  document.body.innerHTML = `<input type="file" data-quickapply-id="qa-1">`;
  await applyFills(document, [{ id: "qa-1", value: "resume" }], { name: "cv.pdf", base64: btoa("%PDF-1.4") });
  const input = document.querySelector("input") as HTMLInputElement;
  expect(input.files!.length).toBe(1);
  expect(input.files![0].name).toBe("cv.pdf");
});
```

Radio matching uses the radio group's `name` from the tagged radio: find all radios with that name, match by their labels (reuse `labelFor` from `dom.ts`).

- [ ] **Step 2: Run to verify failure** → FAIL.

- [ ] **Step 3: Implement `fill.ts` and the `content.ts` listener**

- [ ] **Step 4: Run tests, type check and build** — `npm run check && npm test` → PASS (the build test confirms `content.js` is still a classic script).

- [ ] **Step 5: Commit** — `git add -A && git commit -m "Apply Claude's fills to the page and wire the content script"`

---

### Task 6: Claude: plan fills and draft the email

**Files:**
- Create: `src/lib/claude.ts`, `src/lib/prompts.ts`
- Test: `test/claude.test.ts`

**Interfaces:**
- Consumes: `FieldDesc`, `PageContext` (Task 4), `Fill` (Task 5), `Settings` (Task 2).
- Produces:
  - `makeClient(apiKey: string): Anthropic` → `new Anthropic({ apiKey, dangerouslyAllowBrowser: true })`.
  - `planFills(client: Anthropic, s: Settings, fields: FieldDesc[], context: PageContext): Promise<Fill[]>`.
  - `draftEmail(client: Anthropic, s: Settings, post: string): Promise<{ role: string; subject: string; body: string }>`.
  - Both call `client.beta.messages.create({ model: "claude-opus-5-5", max_tokens: 16000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default", output_config: { effort: "medium", format: zodOutputFormat(Schema) }, system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }], messages: [{ role: "user", content: [...] }] })`, then: if `stop_reason === "refusal"` throw `Error("Claude declined this request")`; otherwise take the first `text` block, `JSON.parse`, `Schema.parse`. Zod schemas: `FillsSchema = z.object({ fills: z.array(z.object({ id: z.string(), value: z.union([z.string(), z.boolean(), z.null()]) })) })`; `EmailSchema = z.object({ role: z.string(), subject: z.string(), body: z.string() })`.
  - User content for `planFills`, in order: `{ type: "text", text: "# About the applicant\n" + profile }`, `{ type: "document", source: { type: "base64", media_type: "application/pdf", data: resume.base64 }, title: resume.name, cache_control: { type: "ephemeral" } }` (only when a resume exists), `{ type: "text", text: "# Page\n" + JSON.stringify(context) + "\n\n# Fields\n" + JSON.stringify(fields) }`. For `draftEmail`: profile text, then `"# Template subject\n…\n\n# Template body\n…\n\n# Post\n" + (post || "(not found on the page)")`.
  - `prompts.ts`: `FILL_SYSTEM` and `EMAIL_SYSTEM` strings carrying the spec's rules: fill factual fields only from the profile and resume, `null` when unknown; choice fields take exactly one of the given `options` verbatim; file fields take `"resume"` when the label mentions resume/CV, else `null`; checkboxes `true`/`false` only when the profile settles it; open-ended questions answered in the first person from profile, resume and page context without inventing facts about the applicant, 60–150 words; return one entry per field id. Email: fill each `{{placeholder}}` from the post, keep every other character unchanged, leave a placeholder as-is when the post does not say, `role` = the job title in the post or `""`.

- [ ] **Step 1: Write the failing tests**

```ts
function fakeClient(reply: unknown, stop = "end_turn") {
  const calls: any[] = [];
  const client = { beta: { messages: { create: async (req: any) => { calls.push(req); return { stop_reason: stop, content: [{ type: "text", text: JSON.stringify(reply) }] }; } } } };
  return { client: client as unknown as Anthropic, calls };
}
const settings = { apiKey: "k", profile: "Name: Test", templateSubject: "Re {{role}}", templateBody: "Hi {{name}}", resume: { name: "cv.pdf", base64: "AA==" } };
it("sends profile, resume and fields with the pinned request shape", async () => {
  const { client, calls } = fakeClient({ fills: [{ id: "qa-1", value: "x" }] });
  const fills = await planFills(client, settings, [{ id: "qa-1", kind: "text", label: "First name", value: "", required: true }], { title: "t", url: "u", heading: "h" });
  expect(fills).toEqual([{ id: "qa-1", value: "x" }]);
  const req = calls[0];
  expect(req.model).toBe("claude-opus-5-5");
  expect(req.fallbacks).toBe("default");
  expect(req.betas).toEqual(["server-side-fallback-2026-07-01"]);
  expect(req.output_config.effort).toBe("medium");
  expect(req.output_config.format.type).toBe("json_schema");
  expect(req.thinking).toBeUndefined();
  expect(req.system[0].cache_control).toEqual({ type: "ephemeral" });
  const content = req.messages[0].content;
  expect(content[0].text).toContain("Name: Test");
  expect(content[1]).toMatchObject({ type: "document", source: { media_type: "application/pdf", data: "AA==" }, cache_control: { type: "ephemeral" } });
  expect(content[2].text).toContain('"label":"First name"');
});
it("throws a plain error on refusal", async () => {
  const { client } = fakeClient({}, "refusal");
  await expect(draftEmail(client, settings, "post")).rejects.toThrow("Claude declined this request");
});
it("returns the drafted email", async () => {
  const { client } = fakeClient({ role: "SDE II", subject: "Re SDE II", body: "Hi Jane" });
  expect(await draftEmail(client, settings, "We hire an SDE II, contact Jane")).toEqual({ role: "SDE II", subject: "Re SDE II", body: "Hi Jane" });
});
```

If `zodOutputFormat` produces a `type` other than `"json_schema"`, update that one assertion to what it produces.

- [ ] **Step 2: Run to verify failure** → FAIL.

- [ ] **Step 3: Implement `prompts.ts` and `claude.ts`**

Import `zodOutputFormat` from `@anthropic-ai/sdk/helpers/zod`. If the installed SDK's `beta.messages.create` types reject `fallbacks: "default"`, cast the request object (`as any`) and leave a comment with the SDK version; do not drop the field.

- [ ] **Step 4: Run tests and type check** → PASS.

- [ ] **Step 5: Commit** — `git add -A && git commit -m "Ask Claude for field values and the recruiter email draft"`

---

### Task 7: Worker flows

**Files:**
- Create: `src/lib/flows.ts` (pure orchestration with injected ports), `src/lib/messages.ts` (message types)
- Modify: `src/background/worker.ts`
- Test: `test/flows.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `messages.ts`: `type Request = { type: "fillPage"; tabId: number; overwrite: boolean } | { type: "draftEmail"; tabId: number; to: string } | { type: "sendEmail"; to: string; role: string; subject: string; body: string; force: boolean } | { type: "gmailStatus" } | { type: "gmailSignIn" } | { type: "gmailSignOut" }`; `type FillResult = { filled: number; blank: string[]; embedded: boolean }`; `type DraftResult = { role: string; subject: string; body: string; resumeName: string }`; `type SendResult = { sent: true } | { sent: false; duplicate: SentEntry }`; `type GmailStatus = { email: string | null }`; `type Response<T> = { ok: true; value: T } | { ok: false; error: string }`.
  - `flows.ts`: `type Ports = { settings: () => Promise<Settings>; tab: (tabId: number, msg: unknown) => Promise<any>; inject: (tabId: number) => Promise<void>; plan: typeof planFills; draft: typeof draftEmail; client: (apiKey: string) => Anthropic; token: (interactive: boolean) => Promise<string | null>; send: (token: string, mime: string) => Promise<void>; log: () => Promise<SentEntry[]>; saveLog: (l: SentEntry[]) => Promise<void>; now: () => Date }`; `fillPage(p: Ports, tabId, overwrite): Promise<FillResult>`; `draftEmail(p: Ports, tabId, to): Promise<DraftResult>`; `sendEmail(p: Ports, req): Promise<SendResult>`. `fillPage`: inject → `collect` → if `fields.length === 0` return `{ filled: 0, blank: [], embedded: hasIframes }` (no Claude call) → `plan` → `fill` → `{ filled: filled.length, blank: labels of blank ids, embedded: false }`. `sendEmail`: when `!force`, `findRecentDuplicate` → `{ sent: false, duplicate }`; else `token(false)` (throw `"Gmail is not signed in (sign in in Settings)"` when null) → `buildMime` → `send` → `appendSent` → `{ sent: true }`. Missing settings throw `"Missing in Settings: API key, Resume"` (joined labels).
  - `worker.ts`: `chrome.runtime.onMessage` → `switch` on `type`, wraps each flow in try/catch into `Response`, real ports: `chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] })`, `chrome.tabs.sendMessage`, `getToken`, `sendMail`, storage functions. Errors: `Anthropic.AuthenticationError` → `"API key rejected (check Settings)"`; `Anthropic.APIConnectionError` → `"Could not reach Claude; check your connection"`; a tab message failure → `"Could not read the page; reload it and try again"`; `GmailAuthError` passes through; anything else → its `message`.

- [ ] **Step 1: Write the failing tests**

```ts
it("reports embedded form when no fields and iframes exist", async () => {
  const p = ports({ collect: { fields: [], context: ctx, hasIframes: true } });
  expect(await fillPage(p, 1, false)).toEqual({ filled: 0, blank: [], embedded: true });
  expect(p.planCalls).toBe(0);
});
it("fills and reports blank labels", async () => {
  const p = ports({ collect: { fields: [f("qa-1", "First name"), f("qa-2", "Salary")], context: ctx, hasIframes: false }, plan: [{ id: "qa-1", value: "Raj" }, { id: "qa-2", value: null }], fill: { filled: ["qa-1"], blank: ["qa-2"] } });
  expect(await fillPage(p, 1, false)).toEqual({ filled: 1, blank: ["Salary"], embedded: false });
  expect(p.tabMessages[1]).toMatchObject({ type: "fill", fills: [{ id: "qa-1", value: "Raj" }, { id: "qa-2", value: null }] });
});
it("refuses to send a 2-day duplicate unless forced, then logs the send", async () => {
  const dup = { to: "jane@acme.com", role: "SDE II", sentAt: "2026-12-04T12:00:00Z" };
  const p = ports({ log: [dup] });
  const req = { type: "sendEmail", to: "jane@acme.com", role: "sde ii", subject: "s", body: "b", force: false } as const;
  expect(await sendEmail(p, req)).toEqual({ sent: false, duplicate: dup });
  expect(await sendEmail(p, { ...req, force: true })).toEqual({ sent: true });
  expect(p.sent.length).toBe(1);
  expect(p.savedLog.at(-1)!.length).toBe(2);
});
it("names missing settings", async () => {
  const p = ports({ settings: { apiKey: "", resume: null } });
  await expect(fillPage(p, 1, false)).rejects.toThrow("Missing in Settings: API key, Resume");
});
```

`ports(overrides)` is a test helper building fake `Ports` that record `tabMessages`, `planCalls`, `sent`, `savedLog`.

- [ ] **Step 2: Run to verify failure** → FAIL.

- [ ] **Step 3: Implement `messages.ts`, `flows.ts`, `worker.ts`**

- [ ] **Step 4: Run tests, type check, build** → PASS.

- [ ] **Step 5: Commit** — `git add -A && git commit -m "Add the fill, draft and send flows and the service worker"`

---

### Task 8: Settings page

**Files:**
- Modify: `src/options/options.html`, `src/options/options.ts`, create `src/options/options.css`
- Test: `test/options.test.ts` (jsdom; load the HTML, stub `chrome`)

**Interfaces:**
- Consumes: `loadSettings`, `saveSettings`, defaults from `template.ts`; worker messages `gmailStatus`, `gmailSignIn`, `gmailSignOut`.
- Produces: `initOptions(doc: Document, deps: { load: typeof loadSettings; save: typeof saveSettings; send: (r: Request) => Promise<Response<any>> }): Promise<void>` exported from `options.ts`, which calls it with real deps when `document.readyState` allows.

Page (spec § Settings): fields `#apiKey` (password), `#profile` (textarea, help text from the spec), `#templateSubject` (input), `#templateBody` (textarea), `#resume` (file, `accept="application/pdf"`) with `#resumeInfo` showing "name · size KB" or "No resume yet", `#gmail` block with `#gmailStatus` text and `#gmailButton` ("Sign in with Google" / "Sign out"), `#save` button, `#saved` line ("Saved" for 2 s). Empty profile/template on first load show the `DEFAULT_*` example text as the textarea *value* so the shape is visible; the help text says to replace it. Styling: one column, max-width 640px, system font, `prefers-color-scheme` dark variables.

- [ ] **Step 1: Write the failing tests**

```ts
// @vitest-environment jsdom
it("loads saved settings into the form and shows the resume name", async () => { /* stub load → settings with resume cv.pdf; expect #apiKey.value, #resumeInfo text contains "cv.pdf" */ });
it("shows example text when profile is empty", async () => { /* load → empty profile; expect #profile.value toBe(DEFAULT_PROFILE) */ });
it("saves the form, reading the chosen pdf as base64", async () => { /* set values, set a File on #resume via DataTransfer, click #save; expect save called with { apiKey, profile, templateSubject, templateBody, resume: { name: "cv.pdf", base64: btoa("%PDF") } } */ });
it("shows the signed-in address and toggles sign out", async () => { /* send gmailStatus → { email: "me@example.com" }; expect #gmailStatus text contains it and button text "Sign out" */ });
```

- [ ] **Step 2: Run to verify failure** → FAIL.

- [ ] **Step 3: Implement the page**

Read the PDF with `file.arrayBuffer()` → base64 via `btoa(String.fromCharCode(...))` in 8 KB chunks.

- [ ] **Step 4: Run tests, type check, build** → PASS.

- [ ] **Step 5: Commit** — `git add -A && git commit -m "Add the settings page"`

---

### Task 9: Popup

**Files:**
- Modify: `src/popup/popup.html`, `src/popup/popup.ts`, create `src/popup/popup.css`
- Test: `test/popup.test.ts` (jsdom)

**Interfaces:**
- Consumes: `missingSettings`, `loadSettings`, `hasUnfilled`, worker `Request`/`Response` types.
- Produces: `initPopup(doc: Document, deps: { load: typeof loadSettings; send: (r: Request) => Promise<Response<any>>; activeTabId: () => Promise<number>; openOptions: () => void }): Promise<void>`.

Screens (spec § Screens), all in one HTML with `hidden` toggling: `#home` (`#fill` button, `#overwrite` checkbox unticked on open, `#email` button, `#settingsLink`), `#fillResult` ("Filled N fields, M left blank" + `<ul>` of blank labels, or "The form seems to be embedded; open it in its own tab", or an error line), `#emailForm` (`#to` input, `#draft` button), `#preview` (`#toText`, `#role`, `#subject`, `#body`, `#attachment` "📎 name", `#dupWarning` hidden with text "Emailed <to> for "<role>" <n> days ago." and `#sendAnyway`, `#send`), `#sent` ("Sent to <to>", `#done`). When `missingSettings` is non-empty, `#fill` and `#email` are replaced by `#missing` text "Add <labels> in Settings" linking to Settings. While working, the active button reads "Filling…" / "Drafting…" / "Sending…" and is disabled. `#send` disabled while `hasUnfilled(subject) || hasUnfilled(body)`. Every error from a `Response` goes into `#error` as text.

- [ ] **Step 1: Write the failing tests**

```ts
// @vitest-environment jsdom
it("tells what is missing instead of showing the actions", async () => { /* load → apiKey "" ; expect #missing text "Add API key in Settings"; #fill hidden */ });
it("runs fill and shows the summary", async () => { /* send fillPage → { filled: 14, blank: ["Salary", "Start date"], embedded: false }; expect text "Filled 14 fields, 2 left blank" and two <li> */ });
it("shows the embedded hint", async () => { /* embedded: true → text contains "seems to be embedded" */ });
it("drafts, previews and disables Send while a placeholder remains", async () => { /* draft → { role: "SDE II", subject: "Re {{role}}", body: "Hi {{name}}" }; expect #send.disabled true; set #subject/#body to filled text, dispatch input → disabled false */ });
it("shows the duplicate warning and sends on Send anyway", async () => { /* first sendEmail → { sent: false, duplicate: { sentAt: 2 days ago } } → #dupWarning visible with "2 days ago"; click #sendAnyway → second request has force: true → #sent shows "Sent to jane@acme.com" */ });
```

- [ ] **Step 2: Run to verify failure** → FAIL.

- [ ] **Step 3: Implement the popup**

`activeTabId`: `chrome.tabs.query({ active: true, currentWindow: true })`. Days ago: `Math.round((now - sentAt) / 86400000)`, "today" when 0.

- [ ] **Step 4: Run tests, type check, build** → PASS.

- [ ] **Step 5: Commit** — `git add -A && git commit -m "Add the popup with fill and email flows"`

---

### Task 10: README, manual check, hand-off

**Files:**
- Create: `README.md`
- Modify: `manifest.json` (nothing yet; the owner fills `client_id` and `key`)

- [ ] **Step 1: Write `README.md`**

Sections: what it does (two paragraphs from the spec); install (`npm install`, `npm run build`, load `dist/` unpacked at `chrome://extensions`); Settings (API key from the Anthropic Console, billed separately; profile; template with `{{company}}`, `{{role}}`, `{{name}}` or any `{{word}}`; resume PDF); Google Cloud setup — the five spec steps verbatim, plus how to get a stable `key`: `chrome://extensions` → Pack extension on `dist/` → `openssl rsa -in dist.pem -pubout -outform DER | openssl base64 -A` → paste as `"key"` in `manifest.json`, rebuild, reload; the Testing-mode re-consent caveat; using it (fill: one step at a time, review, the overwrite box; email: paste, Draft, edit, Send; the 2-day duplicate warning); what it never does (submit, send on its own, invent facts); privacy (what goes to Anthropic and Google, what stays local); development (`npm run build -- --watch`, `npm test`, `npm run check`).

- [ ] **Step 2: Build, load unpacked, and check by hand**

Run `npm run build`, load `dist/` in Chrome. Check: popup shows the missing-settings line; Settings saves and shows the resume name; on a public Greenhouse or Lever job page, "Fill this page" fills fields and outlines them; on a page without a form the popup reports zero fields. Gmail sign-in is checked after the owner creates the OAuth client. Record what was and was not verified in the final message to the owner.

- [ ] **Step 3: Type check and tests** — `npm run check && npm test` → PASS.

- [ ] **Step 4: Commit** — `git add -A && git commit -m "Add the README with setup and usage"`

- [ ] **Step 5: Tell the owner** what to do next: create the GitHub repo and add the remote with `git remote add origin https://github.com/Rajdiwate/QuickApply.git` (through the folder's rules), the Google Cloud steps, and add a `QuickApply/` row to `/Users/rajdiwate/Desktop/project/CLAUDE.md`'s layout table (the owner's file; propose the row, do not edit without asking).
