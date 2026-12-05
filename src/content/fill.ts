import {
  clearTags,
  closeDropdown,
  dropdownValue,
  isUnsafeToClick,
  listboxFor,
  openDropdown,
  TAG,
  visibleOptions,
} from "./collect";
import { isVisible, labelFor, sleep, textOf } from "./dom";
import type { Resume } from "../lib/storage";

/** One value for one tagged field. `"resume"` on a file field means the stored resume. */
export type Fill = { id: string; value: string | boolean | null };

export type FillOutcome = { filled: string[]; blank: string[] };

const HIGHLIGHT_CLASS = "quickapply-filled";
const STYLE_ID = "quickapply-style";
const ID_RE = /^qa-\d+$/;

function norm(s: string): string {
  return s.replace(/\s+/g, " ").trim().toLowerCase();
}

function fire(el: Element, ...types: string[]): void {
  for (const type of types) el.dispatchEvent(new Event(type, { bubbles: true }));
}

/** Values a typed input would reject are refused up front, so a bad fill is reported, not silently emptied. */
function acceptable(el: HTMLInputElement, value: string): boolean {
  switch (el.type) {
    case "date":
      return /^\d{4}-\d{2}-\d{2}$/.test(value);
    case "month":
      return /^\d{4}-\d{2}$/.test(value);
    case "time":
      return /^\d{2}:\d{2}(:\d{2})?$/.test(value);
    case "number":
    case "range":
      return value.trim() !== "" && Number.isFinite(Number(value));
    default:
      return true;
  }
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): boolean {
  if (el instanceof HTMLInputElement && !acceptable(el, value)) return false;
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
  fire(el, "input", "change");
  // The browser may sanitise or truncate; count it filled only if something stuck.
  return el.value !== "" && norm(value).startsWith(norm(el.value).slice(0, 1));
}

function fillSelect(el: HTMLSelectElement, value: string): boolean {
  const index = Array.from(el.options).findIndex((o) => norm(textOf(o)) === norm(value));
  if (index < 0) return false;
  el.selectedIndex = index;
  fire(el, "input", "change");
  return el.selectedIndex === index;
}

function fillRadio(el: HTMLInputElement, value: string): boolean {
  const root = el.ownerDocument;
  const group = el.name
    ? (Array.from(root.querySelectorAll('input[type="radio"]')) as HTMLInputElement[]).filter(
        (r) => r.name === el.name,
      )
    : [el];
  const target = group.find((r) => norm(labelFor(r)) === norm(value) || norm(r.value) === norm(value));
  if (!target) return false;
  if (!target.checked) target.click();
  return target.checked;
}

function fillCheckbox(el: HTMLInputElement, value: string | boolean): boolean {
  const wanted = value === true || value === "true" ? true : value === false || value === "false" ? false : null;
  if (wanted === null) return false;
  if (el.checked !== wanted) el.click();
  return el.checked === wanted;
}

async function fillCombobox(el: HTMLElement, value: string): Promise<boolean> {
  if (isUnsafeToClick(el)) return false;
  const before = new Set(visibleOptions(el));
  const beforeValue = dropdownValue(el);
  if (!(await openDropdown(el))) return false;
  const scope = listboxFor(el) ?? el.ownerDocument;
  const option = Array.from(scope.querySelectorAll('[role="option"]'))
    .filter(isVisible)
    .find((o) => norm(textOf(o)) === norm(value)) as HTMLElement | undefined;
  if (!option || isUnsafeToClick(option)) {
    await closeDropdown(el, before);
    return false;
  }
  option.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  option.click();
  await sleep(50);
  const after = dropdownValue(el);
  const took = after !== "" && (norm(after) === norm(value) || after !== beforeValue);
  if (!took) await closeDropdown(el, before);
  return took;
}

function base64ToBytes(base64: string): Uint8Array {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function fillFile(el: HTMLInputElement, value: string | boolean, resume: Resume | null): boolean {
  if (value !== "resume" || !resume) return false;
  const file = new File([base64ToBytes(resume.base64) as BlobPart], resume.name, { type: "application/pdf" });
  if (typeof DataTransfer === "function") {
    const transfer = new DataTransfer();
    transfer.items.add(file);
    el.files = transfer.files;
  } else {
    // No DataTransfer (jsdom): expose a FileList-like object on the element instead.
    const list = { 0: file, length: 1, item: (i: number) => (i === 0 ? file : null) };
    Object.defineProperty(el, "files", { value: list, configurable: true });
  }
  fire(el, "input", "change");
  return (el.files?.length ?? 0) > 0;
}

function ensureStyle(doc: Document): void {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `.${HIGHLIGHT_CLASS} { outline: 2px solid #f97316 !important; outline-offset: 1px; transition: outline-color 1s; }`;
  doc.head.appendChild(style);
}

async function fillOne(el: Element, value: string | boolean, resume: Resume | null): Promise<boolean> {
  if (el.getAttribute("role") === "combobox" || el.getAttribute("aria-haspopup") === "listbox") {
    return typeof value === "string" && fillCombobox(el as HTMLElement, value);
  }
  if (el instanceof HTMLInputElement) {
    switch (el.type) {
      case "radio":
        return typeof value === "string" && fillRadio(el, value);
      case "checkbox":
        return fillCheckbox(el, value);
      case "file":
        return fillFile(el, value, resume);
      default:
        return typeof value === "string" && setNativeValue(el, value);
    }
  }
  if (el instanceof HTMLTextAreaElement) return typeof value === "string" && setNativeValue(el, value);
  if (el instanceof HTMLSelectElement) return typeof value === "string" && fillSelect(el, value);
  if ((el as HTMLElement).isContentEditable || el.hasAttribute("contenteditable")) {
    el.textContent = String(value);
    fire(el, "input");
    return true;
  }
  return false;
}

/** Applies Claude's values to the tagged fields. Never presses a button. */
export async function applyFills(
  root: Document,
  fills: Fill[],
  resume: Resume | null,
  opts: { highlightMs?: number } = {},
): Promise<FillOutcome> {
  const highlightMs = opts.highlightMs ?? 4000;
  const outcome: FillOutcome = { filled: [], blank: [] };
  ensureStyle(root);
  const marked: Element[] = [];

  for (const fill of fills) {
    const el = ID_RE.test(fill.id) ? root.querySelector(`[${TAG}="${fill.id}"]`) : null;
    if (!el || fill.value === null || fill.value === "") {
      outcome.blank.push(fill.id);
      continue;
    }
    let ok = false;
    try {
      ok = await fillOne(el, fill.value, resume);
    } catch {
      ok = false;
    }
    if (ok) {
      outcome.filled.push(fill.id);
      el.classList.add(HIGHLIGHT_CLASS);
      marked.push(el);
    } else {
      outcome.blank.push(fill.id);
    }
  }

  clearTags(root);
  setTimeout(() => marked.forEach((el) => el.classList.remove(HIGHLIGHT_CLASS)), highlightMs);
  return outcome;
}
