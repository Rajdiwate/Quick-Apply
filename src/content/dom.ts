// Shared DOM helpers for the content script. Layout checks are skipped under jsdom,
// which has no layout engine.

const inJsdom = typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent);

export function textOf(el: Element | null | undefined): string {
  return (el?.textContent ?? "").replace(/\s+/g, " ").trim();
}

export function isVisible(el: Element): boolean {
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (node instanceof HTMLElement) {
      if (node.hidden) return false;
      if (node.getAttribute("aria-hidden") === "true") return false;
      const style = node.ownerDocument.defaultView?.getComputedStyle(node);
      if (style && (style.display === "none" || style.visibility === "hidden")) return false;
    }
  }
  if (el instanceof HTMLInputElement && el.type === "hidden") return false;
  if (!inJsdom && el.getClientRects().length === 0) return false;
  return true;
}

function byIds(doc: Document, ids: string | null): string {
  if (!ids) return "";
  return ids
    .split(/\s+/)
    .map((id) => textOf(doc.getElementById(id)))
    .filter(Boolean)
    .join(" ");
}

/** Text immediately before the control (previous siblings, then up to 3 ancestors' previous siblings). */
export function precedingText(el: Element): string {
  let node: Element | null = el;
  for (let hops = 0; node && hops < 4 && node !== el.ownerDocument.body; hops++) {
    for (let sib = node.previousElementSibling; sib; sib = sib.previousElementSibling) {
      if (sib.querySelector("input, select, textarea, button")) break;
      const t = textOf(sib);
      if (t.length >= 1 && t.length <= 80) return t;
    }
    node = node.parentElement;
  }
  return "";
}

/** The best human label for a control, or "" when none can be found. */
export function labelFor(el: Element): string {
  const explicit = explicitLabel(el);
  if (explicit) return explicit;
  const placeholder = el.getAttribute("placeholder")?.trim();
  if (placeholder) return placeholder;
  return precedingText(el);
}

/** A label the page declares for the control (aria, <label for>, enclosing <label>), else "". */
export function explicitLabel(el: Element): string {
  const doc = el.ownerDocument;
  const labelled = byIds(doc, el.getAttribute("aria-labelledby"));
  if (labelled) return labelled;
  const aria = el.getAttribute("aria-label")?.trim();
  if (aria) return aria;
  if (el.id) {
    const forLabel = doc.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (forLabel) return textOf(forLabel);
  }
  const enclosing = el.closest("label");
  if (enclosing) {
    const clone = enclosing.cloneNode(true) as HTMLElement;
    clone.querySelectorAll("input, select, textarea").forEach((c) => c.remove());
    const t = textOf(clone);
    if (t) return t;
  }
  return "";
}

/** The legend of the fieldset around a radio group, else the label of its first radio. */
export function groupLabel(radios: HTMLInputElement[]): string {
  const legend = radios[0].closest("fieldset")?.querySelector("legend");
  if (legend) return textOf(legend);
  return precedingText(radios[0].closest("label") ?? radios[0]) || labelFor(radios[0]);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
