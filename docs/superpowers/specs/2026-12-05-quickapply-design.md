# QuickApply: design

Date: 5 December 2026. Status: draft for the owner's approval.

## What this is

A Chrome extension for one person (the owner) that removes the two slowest manual steps of
job hunting:

1. **Filling application forms.** Workday, Greenhouse, Lever, Ashby and similar forms are long
   and repetitive. The owner clicks the extension, picks "Fill this page", and every visible
   field on the current page is filled from their profile and resume. They review, fix what is
   wrong, and move to the next step themselves.
2. **Emailing recruiters from LinkedIn posts.** Hiring posts often say "send your resume to
   name@company.com". The owner pastes that address into the extension, which rewrites their
   template for that post in short, simple sentences, picks the resume that fits, shows an
   editable preview, and sends it from their Gmail with that resume attached.

## Why

The owner applies to many jobs. Each Workday application takes 10 to 20 minutes of retyping
the same facts; each recruiter email means copying an address, switching to Gmail, finding the
template and the resume. Both are mechanical. Success means: a form page is filled in one click
and a few seconds, the owner only reviews and corrects; a recruiter email takes one paste, one
glance and one click, without leaving the LinkedIn tab.

## Goals

- Fill all visible fields on the current page in one click, from free-form text the owner
  wrote about themselves plus their resume.
- Draft and send a recruiter email from one pasted address, from the owner's Gmail, with the
  best-fitting resume attached, built from the owner's own template and facts.
- Work on any job form without site-specific code. Workday's custom widgets get best-effort
  support (below).
- Be simple to set up and simple to use: one popup with two actions, one settings page.

## Non-goals

- Clicking "Next", "Continue" or "Submit" on any form. The owner navigates.
- Sending any email without the owner clicking Send.
- Tracking applications, scraping job boards, searching for jobs, writing cover letters.
- Supporting other browsers, other people, or an app store listing. This is loaded unpacked
  from the repo on the owner's Mac.
- Mail providers other than Gmail.

## Anti-goals

- Submitting a form or sending an email on its own. Even once would make the tool untrusted.
- Inventing facts. A factual field whose answer is not in the profile or resume stays blank; a
  template blank the post does not answer stays visibly unfilled. Never guess a salary, a date,
  a yes/no on work authorization, or a recruiter's name. Open-ended questions ("Why do you want
  to work here?") are different: Claude drafts them from the profile and resume plus the company
  and role read off the page, in the owner's voice, without inventing anything about the owner.
- Leaking the owner's details. Profile, resume, API key and the sent log live only in the
  extension's local storage, never in the repo.

## Constraints

- Chrome extension, Manifest V3.
- Claude through the Anthropic API with the owner's own API key (billed separately from a
  Claude subscription). Model `claude-haiku-5-5` at effort `medium` (changed from Opus with the
  owner on 5 Dec 2026 to keep the per-email cost low, as emails are ~90% of use; then from
  `claude-sonnet-5-5` to Haiku on 6 Dec 2026, about 20 times cheaper per token). Email drafts
  run with thinking off; form fills keep Haiku's default adaptive thinking. Haiku 5.5 has
  no server-side fallback, so a refusal is shown as is.
- Gmail through the Gmail API, authorised with the Chrome identity API
  (`chrome.identity.getAuthToken`). This needs a one-time Google Cloud setup by the owner
  (below), and it only works with the Google account that the Chrome profile itself is signed
  into. The owner uses their personal Gmail for job hunting; if their everyday Chrome profile is
  signed into another account, they use a separate Chrome profile for this extension.
- The OAuth client ID and the fixed extension `key` are committed in `manifest.json` even though
  the repo is public (the owner's call, 5 Dec 2026): neither is a secret by Google's definition
  (the private signing key stays in the git-ignored `me/`), and a copy of the extension under the
  same ID could only obtain tokens for whoever installs that copy, never for the owner. The API
  key and everything personal never enter the repo.
- Lives at `~/Desktop/project/QuickApply/`, pushed to `github.com/Rajdiwate/Quick-Apply` (public), under
  the folder's rules: personal identity via `.scripts/use-personal-git.sh`, HTTPS remote, no
  commits until the owner says so, then small single-line commits.
- Plain TypeScript, no UI framework. Vite builds the extension. npm, no workspaces.
  TypeScript stays on 6.x (typescript-eslint does not support 7 yet).

## Approaches considered

### Where the code runs

1. **Extension only (chosen).** The extension calls the Anthropic API directly (the TypeScript
   SDK runs in the browser with `dangerouslyAllowBrowser`) and sends mail through the Gmail API
   after a one-time Google sign-in. Nothing to host or keep running. Cost: ~10 minutes of
   Google Cloud setup once, and an "unverified app" screen at first sign-in.
2. **Extension plus a small Node server.** The server holds the API key and sends mail with an
   app password, so the Google Cloud setup is skipped. Rejected: the server must be running
   every time the owner applies, and it is more code for a one-time saving.
3. **Use an existing form filler (Simplify) and build only the email part.** Rejected: the
   owner wants control over how fields are filled and one tool, not two.

### How fields get their values

1. **Claude for every field (chosen).** The page's fields go to Claude in one request with the
   profile and resume; Claude returns a value for each. A single free-form profile is enough
   and nothing is duplicated. Cost: a few seconds and well under a cent per page.
2. **Rules first, Claude for the rest.** Rejected: with a free-form profile, the rules would
   just duplicate it in a second format.
3. **Rules only.** Rejected: leaves every custom question blank, which is most of the typing.

### Recruiter email text

1. **Claude fills the template's blanks from the post.** Only `{{...}}` placeholders change;
   everything else is the owner's words. Chosen on 5 Dec 2026; replaced by option 3 for the
   body on 6 Dec 2026, and still used for the subject.
2. **Fixed template, owner types the blanks.** Rejected: the owner would type company and role
   every time, which is the chore being removed.
3. **Claude rewrites the body per post (chosen, 6 Dec 2026).** The owner applies to different
   kinds of roles, so one fixed body fits few of them. Claude keeps the greeting, sign-off,
   signature and links, writes short, simple sentences, and uses only facts from the profile and the template.
   The preview stays editable, so the owner reads it before sending.

### Picking the post

1. **Paste the address into the popup (chosen).** Simplest. The extension then looks for that
   address in the page text and takes the post containing it, so the right post is read even
   in a busy feed. If it is not found, the blanks stay unfilled for the owner to type.
2. **Highlight the address and right-click "Email recruiter".** Rejected by the owner as more
   to learn.

## The design

### Screens

**Popup** (click the toolbar icon):

```
┌ QuickApply ─────────────────────────┐
│ [ Fill this page ]                   │
│ ☐ Overwrite filled fields            │
│ [ Email recruiter ]                  │
│                           Settings ⚙ │
└──────────────────────────────────────┘
```

Fields that already have a value are skipped unless "Overwrite filled fields" is ticked. So a
re-run after the owner corrected a few fields by hand leaves those alone; when Workday's resume
parser has filled a step with wrong values, the owner ticks the box and re-runs. The checkbox
resets to unticked each time the popup opens.

If settings are incomplete (no API key, no profile, no resume, or Gmail not signed in for the
email action), the relevant button is replaced by a line saying what is missing, linking to
Settings.

**Fill this page**: the button shows "Filling…"; when done, the popup shows "Filled 14 fields,
3 left blank" with the blank ones listed by label. On the page, each filled field is outlined
in a colour for a few seconds so the owner can see what changed. The owner then reviews, edits
and continues on their own.

**Email recruiter**: the popup turns into a small form.

```
┌ Email recruiter ─────────────────────┐
│ To:  [ jane@acme.com            ]    │
│                        [ Draft ]     │
└──────────────────────────────────────┘
```

Pressing Draft reads the page, asks Claude, and shows the preview:

```
┌ Email recruiter ─────────────────────┐
│ To:      jane@acme.com               │
│ Role:    [ SDE II                 ]  │
│ Subject: [ Application for SDE II ]  │
│ ┌──────────────────────────────────┐ │
│ │ Hi Jane,                         │ │  ← editable
│ │ I saw your post about ...        │ │
│ └──────────────────────────────────┘ │
│ Resume:  [ Backend.pdf          ▾ ]  │
│ ⚠ Emailed jane@acme.com for "SDE II" │
│   2 days ago.         [ Send anyway ]│
│                            [ Send ]  │
└──────────────────────────────────────┘
```

After Send: "Sent to jane@acme.com" and a "Done" button.

**Settings page** (the extension's options page), one column:

- Anthropic API key (password field).
- About me: a large textarea of markdown. Help text: "Facts about you in your own words:
  contact details, links, work authorization, notice period, salary expectations, locations
  you'd relocate to, and answers you like to reuse for common questions."
- Email template: subject line and body, each a textarea, with `{{role}}` shown as the
  example. Claude rewrites the body per job; the subject's `{{word}}` blanks are filled from
  the post.
- Resumes: a file picker for one or more PDFs, and a list of the stored files with their sizes
  and a Remove link. A new file with a stored file's name replaces it. Each file is named for
  the kind of role it fits (for example `Backend.pdf`, `AI.pdf`); Claude picks one per form and
  per email from the names. Each resume has an optional link field. The extension, not Claude,
  fills `{{resume_link}}` with the attached resume's link and swaps it when the preview's resume
  changes; with no link the blank stays and blocks Send.
- Gmail: "Sign in with Google" / "Signed in as x@gmail.com" with a "Sign out" link.
- Save button; a line confirming the save.

The settings page ships with example text for the profile and the template so the owner can
see the expected shape, but nothing personal is in the repo.

### Filling a page

1. The popup sends "collect" to the content script in the active tab.
2. The content script finds every fillable control that is visible and enabled: `input` (text,
   email, tel, url, number, date, checkbox, radio, file), `textarea`, `select`, elements with
   `contenteditable`, and custom widgets with `role="combobox"`, `role="listbox"` or a button
   with `aria-haspopup="listbox"`. Hidden, disabled and read-only controls are skipped, as are
   search boxes and sign-in fields (type=password, autocomplete=current-password).
   Only the top frame is read in v1: `activeTab` gives no access to cross-origin frames. If no
   fields are found and the page contains iframes, the popup says "The form seems to be
   embedded; open it in its own tab" (most embedded Greenhouse and Lever forms have a direct
   link). The content script also collects page context: the page title, the URL, and the
   first visible heading that looks like a company or job title, for open-ended questions.
3. Each control gets a temporary `data-quickapply-id`. The content script builds a description:
   id, kind, label (from `<label for>`, `aria-label`, `aria-labelledby`, the enclosing label,
   `placeholder`, or the nearest preceding text), current value, whether it is required, and
   its options: for `select` the option texts; for radio groups the labels of each radio; for
   custom dropdowns the visible options after opening them (open, read `role="option"` items,
   press Escape). If a custom dropdown's options cannot be read, it is described without them.
4. The description list and the page context go to Claude in one request, with a system prompt
   that says: fill factual fields only from the profile and resume and return nothing when they
   do not answer; pick exactly one of the given options for choice fields; for open-ended
   questions, draft an answer in the first person in the owner's voice from the profile and the
   page context, without inventing anything about the owner. The profile text goes in the
   request with a cache breakpoint so repeated pages reuse it. The resume PDF is never sent to
   Claude: the profile is the single source of truth about the owner (decided 5 Dec 2026), and
   the PDF is only uploaded to forms and attached to emails. Only the resume file names are
   sent. Structured output (`output_config.format`) returns `{ fills: [{ id, value }], resume }`
   where `value` is a string, an option text, `true`/`false` for a checkbox, `"resume"` for a
   file input, or null, and `resume` names the file that best fits the page. An unknown name
   falls back to the first resume. The popup says which file was uploaded.
5. The content script applies the fills: set the value through the element's native value
   setter and dispatch `input` and `change` events (so React forms notice); for a `select` pick
   the matching option; for radios click the matching one; for checkboxes click if the state
   differs; for custom dropdowns open and click the option whose text matches; for file inputs
   build a `File` from the stored resume and set it through a `DataTransfer`. A fill whose
   option cannot be matched is reported as left blank. The temporary ids are removed.
6. Nothing is clicked except dropdown options, radios and checkboxes. No button is pressed.

Workday notes: Workday renders one step at a time without a page reload, so "Fill this page"
simply handles whatever step is showing. Its dropdowns are the custom-widget case above. Its
"upload resume" step has a real file input, so the resume goes in the usual way. Workday's
auto-parse of the resume may then overwrite fields; the owner re-runs "Fill this page" on the
next step if needed.

### Drafting and sending an email

Before anything else, the popup checks the sent log for the address alone: if it was emailed in
the last 48 hours, for any role, it shows "Emailed jane@acme.com for "SDE II" 1 day ago." with
"Draft anyway", and no Claude call is made until the owner clicks it. Only the address is known
before the draft names the role, so any role counts here; the check on Send below still applies.

1. The popup sends "find post" with the address to the content script. The content script
   searches the page's visible text for the address; the post is the smallest ancestor
   element containing it whose text is at least 200 characters, capped at 4000 characters.
   LinkedIn's "…more" truncation is handled by reading the element's full text content, which
   includes the hidden part. If the address is not on the page, the post text is empty.
2. Claude gets the profile, the resume file names and the template body (cached), then the
   template's placeholder names and the post text. It returns `{ role, values, body, resume }`:
   `values` as `{ name, value }` pairs (a record would reach the API's strict schema as an
   object with no allowed keys), the job title, the body rewritten for the post, and the
   best-fitting resume name, which the schema limits to the stored names. The extension fills
   the subject itself, so its wording never changes, and a null keeps its `{{placeholder}}`
   visible. With no post, or an empty body, the template body is used with its blanks filled
   locally; anything still unknown keeps Send blocked.
   (6 Dec 2026: the body is rewritten per post. Before that, the template text never went to
   Claude.)
3. The preview shows To, Role, Subject, Body and a Resume dropdown, all editable except To. Unfilled
   `{{placeholders}}` are visible to the owner. Send is disabled while the subject or body still
   contains `{{`.
   The draft is kept per tab in `chrome.storage.session`, so closing the popup loses nothing:
   the worker saves "drafting", then the draft or its error, and the popup saves every edit.
   Reopening the popup on that tab shows the preview as it was left, or "Drafting…" until the
   draft lands, or the error once. A draft still "drafting" after 2 minutes counts as cut off.
   Back, Send and closing the tab discard it; Chrome empties session storage when it quits.
4. On Send, the duplicate check runs on the final values: if the sent log has an entry with
   the same address (case-insensitive) and the same role (trimmed, case-insensitive) in the
   last 48 hours, show the warning and require "Send anyway". A different role to the same
   address sends without a warning.
5. The message is built as RFC 2822 `multipart/mixed`: a `text/plain` part and the chosen resume as
   `application/pdf`, base64. It is base64url-encoded and posted to
   `gmail/v1/users/me/messages/send` with the token from `chrome.identity.getAuthToken`. The
   `From` header is left out so Gmail sets the signed-in account.
6. On success, `{ to, role, sentAt }` is appended to the sent log in `chrome.storage.local`.
   Entries older than 90 days are dropped on each write.

### Storage

All in `chrome.storage.local` (with the `unlimitedStorage` permission so the resume fits):
`apiKey`, `profile`, `templateSubject`, `templateBody`, `resumes` (array of `{ name, base64, link? }`),
`sentLog` (array). Settings saved with the older single `resume` load as a one-item list. Nothing is synced. The API key is stored as entered; this is a single-user
tool on the owner's own machine, and the key is only ever sent to `api.anthropic.com`.

### Permissions

`activeTab`, `scripting`, `storage`, `unlimitedStorage`, `identity`; host permissions for
`https://api.anthropic.com/*` and `https://gmail.googleapis.com/*`. No content script runs
until the owner clicks an action (injected with `chrome.scripting` on demand), so the
extension is inert on every page otherwise.

### Google Cloud setup (owner, once, documented in the README)

1. Create a Google Cloud project; enable the Gmail API.
2. OAuth consent screen: External, Testing, add the owner's Gmail as a test user. Scope
   `https://www.googleapis.com/auth/gmail.send` only.
3. Load the extension unpacked once to get its ID. Put a fixed `key` in the manifest so the ID
   stays the same across machines.
4. Create an OAuth client ID of type "Chrome Extension" with that ID; put the client ID in the
   manifest's `oauth2` block.
5. Click "Sign in with Google" in Settings; accept the unverified-app warning.

Known caveat: while the project is in Testing mode, Google may ask for re-consent
periodically. The Settings page shows "Signed in as …" so the owner can tell.

### Errors

Every failure is shown in the popup in one plain line with the next step: "API key rejected
(check Settings)", "Gmail sign-in expired (sign in again in Settings)", "Could not read the
page; reload it and try again", "Claude did not answer; try again". Nothing is retried
silently more than the SDK's own default retries.

### Repo layout

```
QuickApply/
  manifest.json
  src/
    popup/      popup.html, popup.ts, popup.css
    options/    options.html, options.ts, options.css
    content/    collect.ts (find + describe fields, find post), fill.ts (apply fills)
    background/ worker.ts (routes messages, holds the Claude and Gmail calls)
    lib/        claude.ts, gmail.ts (MIME + send), storage.ts, template.ts, sentLog.ts
  test/         unit tests
  docs/superpowers/specs/   this document
  README.md     setup: load unpacked, API key, Google Cloud steps, how to use
```

Tests: Vitest. Unit tests for template placeholder handling, the duplicate check, MIME
building (parse the output back and check parts and attachment), and field collection against
small HTML fixtures (a plain form, a React-style form, a Workday-like custom dropdown) using a
DOM test environment. Claude and Gmail calls are mocked. No end-to-end browser tests in v1.

### Costs

Each page fill sends the profile (cached after the first page) and a few hundred tokens of
field descriptions. Each email draft sends the profile, the template and the post. On Haiku 5.5
($0.10 / $0.50 per million input / output tokens, 6 Dec 2026) either is roughly 0.1–0.3¢,
thinking included. There is no other running cost.

## Left to the builder

- Exact label-extraction heuristics and the visibility test.
- The system prompts and the structured-output schemas, within the rules above.
- Vite configuration for an MV3 build, lint and formatting setup.
- Popup and settings styling (plain, readable, dark-mode aware; no design system).
- How confidence is shown, if at all; the minimum is listing the blank fields.
- Which SDK call shape to use; follow the current Anthropic TypeScript SDK docs.

## Decisions made with the owner (for the record)

- Workday: fill only the visible step; the owner navigates. (5 Dec 2026)
- One free-form markdown profile and an email template with placeholders, instead of a rigid
  profile form. (5 Dec 2026)
- Claude fills the template blanks from the post. (5 Dec 2026)
- Duplicate warning only for same address and same role within 2 days. (5 Dec 2026)
- Paste the address into the popup, not a right-click action. (5 Dec 2026)
- Extension only, no server. One popup with two buttons, a settings page instead of files in a
  folder, plain TypeScript without a framework. Repo named QuickApply. (5 Dec 2026)
- No commits until the owner says so; then under the folder's personal-GitHub rules.
  (5 Dec 2026)
- Gmail sign-in through the Chrome profile's account, which is the owner's personal Gmail; a
  separate Chrome profile if needed. Open-ended questions are drafted from profile, resume and
  page context. One resume for everything. Private repo, so the OAuth client ID and extension
  key are committed. (5 Dec 2026, after the reviewer's questions)
- Builder's calls after the review: already-filled fields are skipped unless "Overwrite filled
  fields" is ticked; only the top frame is read in v1, with a hint when the form is embedded.
  (5 Dec 2026)
- Several resumes, named by kind of role. Claude suggests one per email and per form; the email
  preview has a dropdown to change it. Claude rewrites the email body per post in short, simple
  sentences; the subject still only has its blanks filled. This replaces "one resume for
  everything" and "the template text never goes to Claude". (6 Dec 2026)
- Both calls run on `claude-haiku-5-5` at `medium` effort instead of `claude-sonnet-5-5`, to cut
  the cost per call about 20 times; no quality eval yet, so the owner judges the first drafts
  and fills. (6 Dec 2026)
- A link per resume fills `{{resume_link}}`, so the link always matches the attached file.
  (6 Dec 2026)
- Email drafts run with thinking off. Drafts stayed close to the template, and thinking only
  delayed the reply; the owner found drafts faster without it. Form fills still think.
  (10 Dec 2026)
- Each tab's email draft is kept in session storage, so a click outside the popup no longer
  loses it. Chosen over moving to Chrome's side panel, which would need a new permission and
  would stay open across tabs. (11 Dec 2026)
- The sent log is also checked before drafting, by address alone, so no tokens go to an email
  that would only trigger the duplicate warning. (11 Dec 2026)
- When a post asks for current or expected CTC, notice period, current location, total
  experience or earliest joining date, the draft adds those lines from the profile, with a blank
  for any the profile lacks; other requests in the post are still ignored. Design:
  `docs/superpowers/specs/2026-12-11-requested-details-design.md`. (11 Dec 2026)
