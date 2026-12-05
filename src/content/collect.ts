import { explicitLabel, groupLabel, isVisible, labelFor, precedingText, sleep, textOf } from "./dom";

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
  /** For `text`: the input's `type` (text, email, tel, url, number, date, ...). */
  inputType?: string;
};

export type PageContext = { title: string; url: string; heading: string };

export const TAG = "data-quickapply-id";
const SKIP_INPUT_TYPES = new Set(["password", "hidden", "submit", "button", "search", "reset", "image"]);
const CONTROL_SELECTOR =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="combobox"], [aria-haspopup="listbox"]';
const DROPDOWN_WAIT_MS = 150;
/** Dropdown button texts that mean "nothing chosen yet". */
const PLACEHOLDER_TEXT = /^(select|choose|pick|please select|none|-+|—|…|\.\.\.)?\s*(one|an option|\.\.\.|…)?\s*[.:…]*$/i;

function isDropdown(el: Element): boolean {
  return el.getAttribute("role") === "combobox" || el.getAttribute("aria-haspopup") === "listbox";
}

/** True for anything whose click could submit a form or navigate: never clicked. */
export function isUnsafeToClick(el: Element): boolean {
  // A submit button only submits when it belongs to a form.
  if (el instanceof HTMLButtonElement) return el.type !== "button" && el.form !== null;
  if (el instanceof HTMLInputElement) return (el.type === "submit" || el.type === "image") && el.form !== null;
  if (el instanceof HTMLAnchorElement) return el.hasAttribute("href");
  return false;
}

function skipControl(el: Element): boolean {
  const isFile = el instanceof HTMLInputElement && el.type === "file";
  if (!isFile && !isVisible(el)) return true;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    if (el.disabled) return true;
    if (!(el instanceof HTMLSelectElement) && !isFile && el.readOnly && !isDropdown(el)) return true;
  }
  if (el instanceof HTMLButtonElement && el.disabled) return true;
  if (el instanceof HTMLInputElement) {
    if (SKIP_INPUT_TYPES.has(el.type)) return true;
    if (el.autocomplete === "current-password") return true;
  }
  if (el.getAttribute("role") === "searchbox" || el.closest('[role="search"]')) return true;
  return false;
}

function kindOf(el: Element): FieldKind {
  if (isDropdown(el)) return "combobox";
  if (el instanceof HTMLTextAreaElement) return "textarea";
  if (el instanceof HTMLSelectElement) return "select";
  if (el instanceof HTMLInputElement) {
    if (el.type === "radio") return "radio";
    if (el.type === "checkbox") return "checkbox";
    if (el.type === "file") return "file";
    return "text";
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

/** The listbox a dropdown controls, if it names one. */
export function listboxFor(el: Element): Element | null {
  const id = el.getAttribute("aria-controls") || el.getAttribute("aria-owns");
  return id ? el.ownerDocument.getElementById(id) : null;
}

export function visibleOptions(el: Element): string[] {
  const scope = listboxFor(el) ?? el.ownerDocument;
  return Array.from(scope.querySelectorAll('[role="option"]'))
    .filter(isVisible)
    .map(textOf)
    .filter(Boolean);
}

/** Opens a dropdown the way its library expects (focus, mousedown, click, ArrowDown). Never clicks a submit. */
export async function openDropdown(el: Element): Promise<boolean> {
  if (isUnsafeToClick(el)) return false;
  const target = el as HTMLElement;
  target.focus?.();
  target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  target.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
  target.click();
  if (el instanceof HTMLInputElement) {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  }
  await sleep(DROPDOWN_WAIT_MS);
  return true;
}

export async function closeDropdown(el: Element, before: Set<string>): Promise<void> {
  el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await sleep(50);
  const stillOpen = visibleOptions(el).some((o) => !before.has(o));
  if (stillOpen && !isUnsafeToClick(el)) (el as HTMLElement).click();
  (el as HTMLElement).blur?.();
}

/** Opens a custom dropdown, reads its options and closes it again. */
export async function readDropdownOptions(el: Element): Promise<string[] | undefined> {
  const before = new Set(visibleOptions(el));
  if (!(await openDropdown(el))) return undefined;
  const options = visibleOptions(el).filter((o) => !before.has(o));
  await closeDropdown(el, before);
  return options.length ? options : undefined;
}

/** What a dropdown currently shows, or "" when it still shows a placeholder. */
export function dropdownValue(el: Element): string {
  const text =
    el instanceof HTMLInputElement
      ? el.value.trim()
      : (el.getAttribute("aria-valuetext") ?? textOf(el)).trim();
  return PLACEHOLDER_TEXT.test(text) ? "" : text;
}

/** A file input's label, or the text of the button beside it that opens the picker. */
function fileLabel(el: HTMLInputElement): string {
  const own = explicitLabel(el);
  if (own) return own;
  const near = el.parentElement?.querySelector("button, [role='button'], label");
  const text = near ? textOf(near) : "";
  if (text && text.length <= 80) return text;
  return precedingText(el);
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
    if (value && !opts.overwrite) continue;

    const field: FieldDesc = {
      id: tag(el),
      kind,
      label: kind === "file" ? fileLabel(el as HTMLInputElement) : labelFor(el),
      value,
      required: isRequired(el),
    };
    if (kind === "text") field.inputType = (el as HTMLInputElement).type || "text";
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
  if (kind === "combobox") return dropdownValue(el);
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
