const PLACEHOLDER = /\{\{\s*([^{}]+?)\s*\}\}/g;

/** Unique placeholder names inside `{{ }}`, trimmed, in order of first appearance. */
export function placeholders(text: string): string[] {
  const names: string[] = [];
  for (const match of text.matchAll(PLACEHOLDER)) {
    const name = match[1];
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

/** Substitutes known values; a null or missing value leaves its `{{placeholder}}` in place for the owner. */
export function fillTemplate(text: string, values: Record<string, string | null | undefined>): string {
  return text.replace(PLACEHOLDER, (whole, name: string) => {
    const value = values[name];
    return value === null || value === undefined || value === "" ? whole : value;
  });
}

/** True while any `{{` remains, which means a blank Claude could not fill. */
export function hasUnfilled(text: string): boolean {
  return /\{\{/.test(text);
}

// Fictional example copy shown in Settings until the owner replaces it.

export const DEFAULT_SUBJECT = "Application for {{role}} at {{company}}";

export const DEFAULT_BODY = `Hi {{name}},

I saw your post about the {{role}} opening at {{company}} and would love to be considered. I'm a software engineer with four years of experience building web products, most recently on a payments platform in TypeScript and Go.

My resume is attached. I'd be glad to talk whenever suits you.

Best regards,
Alex Example
+1 555 010 0100 · linkedin.com/in/alexexample`;

export const DEFAULT_PROFILE = `# About me

- Name: Alex Example
- Email: alex@example.com · Phone: +1 555 010 0100
- Location: Austin, TX · Willing to relocate within the US; open to remote
- LinkedIn: linkedin.com/in/alexexample · GitHub: github.com/alexexample
- Work authorization: US citizen, no sponsorship needed
- Notice period: 2 weeks
- Salary expectation: $150k–$170k base
- Preferred pronouns: they/them

# Reusable answers

- How did you hear about us? LinkedIn
- Why are you looking? Looking for a product-focused team where I can own features end to end.
- Start date: within a month of an offer

# Do not fill

- Gender, ethnicity, veteran and disability questions: leave blank; I answer these myself.`;
