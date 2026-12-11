# Requested Details Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When a post asks for listed details (CTC, notice period and the like), the email draft adds them from the profile, with a blank for any the profile lacks.

**Architecture:** A rule in the email prompt, plus one guard in the draft flow so a detail's blank is never filled from the post.

**Tech Stack:** TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-requested-details-design.md`

## Global Constraints

- The list: current CTC, expected CTC, notice period, current location, total experience, earliest joining date.
- Blank names: `{{current_ctc}}`, `{{expected_ctc}}`, `{{notice_period}}`, `{{current_location}}`, `{{total_experience}}`, `{{joining_date}}`.
- Requests outside the list are ignored. Form fills do not change.

## Review Focus

- A post asks for something off the list (date of birth, PAN, Aadhaar): nothing is added. Prompt-only; the owner checks real drafts.
- The template already states a detail the post asks for: it is not added twice. Prompt-only.
- Claude returns a `values` entry for a detail blank, taken from the post: the blank must stay, since the post is not a source of the applicant's facts. Pinned by the flows test below.
- Claude writes a blank name off the list (`{{ctc}}`): Send stays blocked, as for any `{{`. Already covered by the template tests.

---

### Task 1: Details the post asks for

**Files:**
- Modify: `src/lib/prompts.ts` (`EMAIL_SYSTEM`)
- Modify: `src/lib/flows.ts` (`draftEmail`: keep only `values` for the template's placeholders)
- Test: `test/claude.test.ts`, `test/flows.test.ts`

- [ ] **Step 1: Write the failing tests**

`test/claude.test.ts`, `describe("EMAIL_SYSTEM")`, it "adds only the listed details a post asks for, with a blank for each the profile lacks": the prompt contains each label and each blank name from Global Constraints, and no longer contains "Leave out salary, notice period and other personal details unless the template already has them."

`test/flows.test.ts`, it "never fills a detail's blank from the post": the fake draft returns body "Current CTC: {{current_ctc}}" and values `[{ name: "current_ctc", value: "5 LPA" }]`; the result's body is still "Current CTC: {{current_ctc}}".

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run test/claude.test.ts test/flows.test.ts`
Expected: both new tests FAIL.

- [ ] **Step 3: Change `EMAIL_SYSTEM` and `draftEmail`**

Prompt: one rule under "body" with the list, the `Label: value` block before the sign-off in the post's order, values only from the profile, the blank names, "not counted toward the template's length", and "skip a detail the template already gives". Narrow the salary rule to posts that do not ask.
Flow: build `found` only from `values` whose name is in `placeholders(subject + body of the template)`.

- [ ] **Step 4: Run the whole suite and the typecheck**

Run: `npx vitest run && npx tsc --noEmit`
Expected: all pass.

- [ ] **Step 5: Build, and commit when the owner asks**

Run: `npm run build`
