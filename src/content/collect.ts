import { groupLabel, isVisible, labelFor, sleep, textOf } from "./dom";

export type FieldKind =
  | "text"
  | "textarea"
  | "select"
  | "radio"
  | "checkbox"
  | "file"
  | "combobox"
  | "contenteditable";

export type FieldDesc = {
  id: string;
  kind: FieldKind;
  label: string;
  value: string;
  required: boolean;
  options?: string[];
};

export type PageContext = { title: string; url: string; heading: string };

export const TAG = "data-quickapply-id";
const SKIP_INPUT_TYPES = new Set(["password", "hidden", "submit", "button", "search", "reset", "image"]);
const CONTROL_SELECTOR =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="combobox"], button[aria-haspopup="listbox"]';
const DROPDOWN_WAIT_MS = 150;

function skipControl(el: Element): boolean {
  if (!isVisible(el)) return true;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    if (el.disabled) return true;
    if (!(el instanceof HTMLSelectElement) && el.readOnly) return true;
  }
  if (el instanceof HTMLButtonElement && el.disabled) return true;
  if (el instanceof HTMLInputElement) {
    if (SKIP_INPUT_TYPES.has(el.type)) return true;
    if (el.autocomplete === "current-password") return true;
  }
  return false;
}

function kindOf(el: Element): FieldKind {
  if (el instanceof HTMLTextAreaElement) return "textarea";
  if (el instanceof HTMLSelectElement) return "select";
  if (el instanceof HTMLInputElement) {
    if (el.type === "radio") return "radio";
    if (el.type === "checkbox") return "checkbox";
    if (el.type === "file") return "file";
    return "text";
  }
  if (el.getAttribute("role") === "combobox" || el.getAttribute("aria-haspopup") === "listbox") {
    return "combobox";
  }
  return "contenteditable";
}

function isRequired(el: Element): boolean {
  return (
    el.hasAttribute("required") ||
    el.getAttribute("aria-required") === "true" ||
    /\*\s*$/.test(labelFor(el))
  );
}

function visibleOptions(doc: Document): string[] {
  return Array.from(doc.querySelectorAll('[role="option"]'))
    .filter(isVisible)
    .map(textOf)
    .filter(Boolean);
}

/** Opens a custom dropdown, reads its options and closes it again. */
export async function readDropdownOptions(el: Element): Promise<string[] | undefined> {
  const doc = el.ownerDocument;
  const before = new Set(visibleOptions(doc));
  (el as HTMLElement).click();
  await sleep(DROPDOWN_WAIT_MS);
  const options = visibleOptions(doc).filter((o) => !before.has(o));
  el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await sleep(50);
  if (visibleOptions(doc).some((o) => options.includes(o) && !before.has(o))) {
    (el as HTMLElement).click();
  }
  return options.length ? options : undefined;
}

export async function collectFields(
  root: Document,
  opts: { overwrite: boolean },
): Promise<{ fields: FieldDesc[]; context: PageContext; hasIframes: boolean }> {
  clearTags(root);
  const fields: FieldDesc[] = [];
  const seenRadioGroups = new Set<string>();
  let n = 0;
  const tag = (el: Element): string => {
    const id = `qa-${++n}`;
    el.setAttribute(TAG, id);
    return id;
  };

  for (const el of Array.from(root.querySelectorAll(CONTROL_SELECTOR))) {
    if (skipControl(el)) continue;
    const kind = kindOf(el);

    if (kind === "radio") {
      const radio = el as HTMLInputElement;
      const key = radio.name || radio.id;
      if (seenRadioGroups.has(key)) continue;
      seenRadioGroups.add(key);
      const group = radio.name
        ? (Array.from(root.querySelectorAll(`input[type="radio"]`)) as HTMLInputElement[]).filter(
            (r) => r.name === radio.name,
          )
        : [radio];
      const checked = group.find((r) => r.checked);
      if (checked && !opts.overwrite) continue;
      fields.push({
        id: tag(radio),
        kind,
        label: groupLabel(group),
        value: checked ? labelFor(checked) : "",
        required: group.some(isRequired),
        options: group.map(labelFor),
      });
      continue;
    }

    const value = currentValue(el, kind);
    if (value && !opts.overwrite && kind !== "checkbox") continue;

    const field: FieldDesc = { id: tag(el), kind, label: labelFor(el), value, required: isRequired(el) };
    if (kind === "select") {
      field.options = Array.from((el as HTMLSelectElement).options)
        .map((o) => textOf(o))
        .filter(Boolean);
    } else if (kind === "combobox") {
      const options = await readDropdownOptions(el);
      if (options) field.options = options;
    }
    fields.push(field);
  }

  return { fields, context: pageContext(root), hasIframes: root.querySelector("iframe") !== null };
}

function currentValue(el: Element, kind: FieldKind): string {
  if (kind === "checkbox") return (el as HTMLInputElement).checked ? "true" : "";
  if (kind === "file") return (el as HTMLInputElement).files?.length ? "(file chosen)" : "";
  if (kind === "select") {
    const select = el as HTMLSelectElement;
    const selected = select.options[select.selectedIndex];
    return selected && select.selectedIndex > 0 ? textOf(selected) : "";
  }
  if (kind === "combobox") return "";
  if (kind === "contenteditable") return textOf(el);
  return (el as HTMLInputElement).value.trim();
}

function pageContext(root: Document): PageContext {
  const heading = (["h1", "h2"] as const)
    .flatMap((tag) => Array.from(root.querySelectorAll(tag)))
    .filter(isVisible)
    .map(textOf)
    .find((t) => t.length > 0 && t.length <= 120);
  return {
    title: root.title.trim(),
    url: root.location?.href ?? "",
    heading: heading ?? "",
  };
}

/** The smallest element around `email` whose text is at least 200 chars, capped at 4000; "" when not found. */
export function findPost(root: Document, email: string): string {
  const needle = email.trim().toLowerCase();
  if (!needle) return "";
  const walker = root.createTreeWalker(root.body, NodeFilter.SHOW_TEXT);
  let hit: Element | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.textContent?.toLowerCase().includes(needle)) {
      hit = node.parentElement;
      break;
    }
  }
  if (!hit) return "";
  for (let el: Element | null = hit; el; el = el.parentElement) {
    const text = textOf(el);
    if (text.length >= 200 || el === root.body) return text.slice(0, 4000);
  }
  return "";
}

export function clearTags(root: Document): void {
  root.querySelectorAll(`[${TAG}]`).forEach((el) => el.removeAttribute(TAG));
}
