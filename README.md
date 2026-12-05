# QuickApply

A Chrome extension for one person that takes the typing out of job hunting.

**Fill this page.** On any job form (Workday, Greenhouse, Lever, Ashby and the like), click the
extension and pick "Fill this page". Every visible field is filled from your own profile text
(which should say everything your resume says). You review, fix what is wrong, and move to the
next step yourself. It never presses Next or Submit.

**Email recruiter.** When a LinkedIn post says "send your resume to someone@company.com", paste
that address into the extension. It drafts the email from your template (filling the company,
role and name from the post), shows an editable preview, and sends it from your Gmail with your
resume attached when you click Send.

## Install

```bash
npm install
npm run build
```

Open `chrome://extensions`, turn on Developer mode, click "Load unpacked" and pick the `dist/`
folder. After each `npm run build`, click the reload icon on the extension card.

## Settings

Right-click the extension icon → Options (or click "Settings ⚙" in the popup).

- **Anthropic API key**: from the [Anthropic Console](https://platform.claude.com). API use is
  billed per request, separately from a Claude subscription. A page fill costs a few cents.
- **About me**: free-form text about you: contact details, links, work authorization, notice
  period, salary expectations, where you'd relocate, and answers you like to reuse. Replace the
  example text. Say which questions you want left blank (for example demographic questions).
- **Email template**: a subject and body. Any `{{word}}` is a blank Claude fills from the
  hiring post; `{{company}}`, `{{role}}` and `{{name}}` are the usual ones. Everything else is
  sent exactly as you wrote it. A blank the post does not answer stays visible as `{{word}}`
  so you can fill it in before sending.
- **Resume**: one PDF, used for every form upload and every email. It is never sent to Claude,
  so put everything on it into "About me" too.
- **Gmail**: "Sign in with Google" after the setup below.

## Google Cloud setup (once)

Sending through Gmail needs an OAuth client of your own.

1. Create a project at [console.cloud.google.com](https://console.cloud.google.com) and enable
   the **Gmail API**.
2. **OAuth consent screen**: External, publishing status Testing, and add your Gmail as a test
   user. Scopes: `https://www.googleapis.com/auth/gmail.send` and
   `https://www.googleapis.com/auth/userinfo.email`.
3. Give the extension a stable ID. On `chrome://extensions`, click "Pack extension" with the
   `dist/` folder as the root; this writes `dist.crx` and `dist.pem` next to it. Then:

   ```bash
   openssl rsa -in dist.pem -pubout -outform DER | openssl base64 -A
   ```

   Paste the output as `"key": "..."` in `manifest.json`, run `npm run build`, remove the
   unpacked extension and load `dist/` again. The ID shown on the card is now fixed. Keep
   `dist.pem` out of the repo (`.gitignore` covers `*.pem`).
4. **Credentials → Create credentials → OAuth client ID**, type **Chrome Extension**, with that
   ID. Put the client ID into `manifest.json` under `oauth2.client_id`, rebuild, reload.
5. In Settings, click "Sign in with Google" and accept the "unverified app" screen.

The extension can only send through the Google account your Chrome profile is signed into. If
your everyday Chrome is signed into another account, use a separate Chrome profile for job
hunting. While the Cloud project is in Testing mode, Google may ask you to sign in again from
time to time; Settings shows "Signed in as …" so you can tell.

## Using it

**Forms**: open the form, click the extension, "Fill this page". Filled fields are outlined in
orange for a few seconds and the popup lists what was left blank. Fields that already have a
value are left alone unless you tick "Overwrite filled fields" (useful when Workday's resume
parser has filled a step badly). Workday shows one step at a time: fill, review, press Next
yourself, repeat.

**Emails**: open the post, click the extension, "Email recruiter", paste the address, "Draft".
Edit the role, subject and body if you like, then "Send". If you emailed the same address for
the same role in the last two days, it warns you first; a different role goes through without
a warning.

## What it never does

- Press Next, Continue or Submit on a form.
- Send an email without you clicking Send.
- Invent facts about you. A factual field the profile does not answer stays blank.
  Open-ended questions ("Why do you want to work here?") are drafted from your profile and the
  company and role on the page, in your voice, for you to review.

## Privacy

Your profile, resume, API key and the log of sent emails live only in this browser's
extension storage. When you fill a form, the page's field labels and options and your profile
go to Anthropic. When you draft an email, only the post text and your template go to Anthropic.
Your resume PDF never goes to Anthropic; it is uploaded to forms and attached to emails, which
go to Google to be sent. The extension injects nothing into pages until you click an action.

Model: `claude-sonnet-5-5`. Roughly 1–2¢ per email draft and 2–3¢ per form page, so $5 of
credit covers a few hundred emails or a few dozen multi-step applications.

## Development

```bash
npm run build -- --watch   # rebuild src/ on change (rerun for html/css/manifest changes)
npm test                   # Vitest
npm run check              # tsc --noEmit
```

Design: `docs/superpowers/specs/2026-12-05-quickapply-design.md`.
