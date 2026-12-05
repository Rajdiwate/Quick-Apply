import { clearTags, TAG } from "./collect";
import { isVisible, labelFor, sleep, textOf } from "./dom";
import type { Resume } from "../lib/storage";

/** One value for one tagged field. `"resume"` on a file field means the stored resume. */
export type Fill = { id: string; value: string | boolean | null };

export type FillOutcome = { filled: string[]; blank: string[] };

const HIGHLIGHT_CLASS = "quickapply-filled";
const STYLE_ID = "quickapply-style";
const DROPDOWN_WAIT_MS = 150;

function norm(s: string): string {
  return s.replace(/\s+/g, " ").trim().toLowerCase();
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function fillSelect(el: HTMLSelectElement, value: string): boolean {
  const index = Array.from(el.options).findIndex((o) => norm(textOf(o)) === norm(value));
  if (index < 0) return false;
  el.selectedIndex = index;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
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
  return true;
}

function fillCheckbox(el: HTMLInputElement, value: boolean): boolean {
  if (el.checked !== value) el.click();
  return true;
}

async function fillCombobox(el: HTMLElement, value: string): Promise<boolean> {
  const doc = el.ownerDocument;
  el.click();
  await sleep(DROPDOWN_WAIT_MS);
  const option = Array.from(doc.querySelectorAll('[role="option"]'))
    .filter(isVisible)
    .find((o) => norm(textOf(o)) === norm(value)) as HTMLElement | undefined;
  if (!option) {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    return false;
  }
  option.click();
  await sleep(50);
  return true;
}

function base64ToBytes(base64: string): Uint8Array {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function fillFile(el: HTMLInputElement, resume: Resume | null): boolean {
  if (!resume) return false;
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
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

function ensureStyle(doc: Document): void {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `.${HIGHLIGHT_CLASS} { outline: 2px solid #f97316 !important; outline-offset: 1px; transition: outline-color 1s; }`;
  doc.head.appendChild(style);
}

async function fillOne(el: Element, value: string | boolean, resume: Resume | null): Promise<boolean> {
  if (el instanceof HTMLInputElement) {
    switch (el.type) {
      case "radio":
        return typeof value === "string" && fillRadio(el, value);
      case "checkbox":
        return fillCheckbox(el, value === true || value === "true");
      case "file":
        return fillFile(el, resume);
      default:
        setNativeValue(el, String(value));
        return true;
    }
  }
  if (el instanceof HTMLTextAreaElement) {
    setNativeValue(el, String(value));
    return true;
  }
  if (el instanceof HTMLSelectElement) return fillSelect(el, String(value));
  if (el.getAttribute("role") === "combobox" || el.getAttribute("aria-haspopup") === "listbox") {
    return fillCombobox(el as HTMLElement, String(value));
  }
  if ((el as HTMLElement).isContentEditable || el.hasAttribute("contenteditable")) {
    el.textContent = String(value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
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
    const el = root.querySelector(`[${TAG}="${fill.id}"]`);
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
