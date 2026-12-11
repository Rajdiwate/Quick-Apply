# Details a post asks for, in the email (11 Dec 2026)

## Why

Some posts say "along with your resume, share current CTC, expected CTC, notice period, current
location". Today the email leaves these out, because the prompt tells Claude to ignore what the
post says the email should include and to leave out salary and notice period. The recruiter then
has to ask, or skips the email.

## Goals

- When the post asks for any of a fixed list of details, the draft adds one line per detail
  asked for, with the value from the profile.
- A detail the profile does not have shows as a `{{blank}}`, so Send stays blocked until the owner
  fills it in the preview.

## Non-goals and anti-goals

- No new settings fields or popup boxes: the profile text stays the single source of facts.
- A post must not be able to pull anything else into the email. Requests outside the list are
  ignored, as today.
- Form fills do not change.

## Approaches

1. **From the profile (chosen by the owner).** The owner adds the details to the profile once;
   Claude adds only the lines the post asks for. Cheapest: a prompt change, no new UI.
2. Asked in the popup each time, prefilled from the profile. More clicks per email; useful only
   if expected CTC changes per job. Not chosen.

## Design

- The list: current CTC, expected CTC, notice period, current location, total experience,
  earliest joining date.
- `EMAIL_SYSTEM` in `src/lib/prompts.ts`: if the post asks the applicant to share any detail on the
  list, add a short block before the sign-off, one `Label: value` line per detail asked for, in
  the order the post lists them, with the value copied from the profile. A detail the profile does
  not give becomes `{{current_ctc}}`, `{{expected_ctc}}`, `{{notice_period}}`,
  `{{current_location}}`, `{{total_experience}}` or `{{joining_date}}`. The block does not count
  toward "no longer than the template". The rule "leave out salary and notice period" now applies
  only when the post does not ask for them.
- Nothing else changes: the existing check that blocks Send while `{{` remains covers the blanks,
  and the preview is already editable.
- The owner adds "Current CTC: …" to the profile in Settings (the profile already has notice
  period, location, experience, start date and a salary expectation, which serves as expected CTC).

## Left to the builder

- Exact prompt wording, and a test that pins the list and the blank names in the prompt.
