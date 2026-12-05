// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { applyFills } from "../../src/content/fill";

describe("applyFills", () => {
  it("fills text, select, radio, checkbox and reports blanks", async () => {
    document.body.innerHTML = `<input data-quickapply-id="qa-1"><select data-quickapply-id="qa-2"><option>India</option><option>USA</option></select>
    <input type="radio" name="r" value="y" data-quickapply-id="qa-3" id="ry"><label for="ry">Yes</label><input type="radio" name="r" value="n" id="rn"><label for="rn">No</label>
    <input type="checkbox" data-quickapply-id="qa-4"><input data-quickapply-id="qa-5">`;
    const events: string[] = [];
    const first = document.querySelector("input")!;
    first.addEventListener("input", () => events.push("input"));
    first.addEventListener("change", () => events.push("change"));
    const r = await applyFills(
      document,
      [
        { id: "qa-1", value: "Raj" },
        { id: "qa-2", value: "USA" },
        { id: "qa-3", value: "No" },
        { id: "qa-4", value: true },
        { id: "qa-5", value: null },
      ],
      null,
    );
    expect((document.querySelector("input") as HTMLInputElement).value).toBe("Raj");
    expect(events).toEqual(["input", "change"]);
    expect((document.querySelector("select") as HTMLSelectElement).value).toBe("USA");
    expect((document.getElementById("rn") as HTMLInputElement).checked).toBe(true);
    expect((document.querySelector("[type=checkbox]") as HTMLInputElement).checked).toBe(true);
    expect(r).toEqual({ filled: ["qa-1", "qa-2", "qa-3", "qa-4"], blank: ["qa-5"] });
    expect(document.querySelector("[data-quickapply-id]")).toBeNull();
  });

  it("matches option text ignoring case and surrounding whitespace, and reports a miss as blank", async () => {
    document.body.innerHTML = `<select data-quickapply-id="qa-1"><option>Pick</option><option> United States </option></select><select data-quickapply-id="qa-2"><option>A</option></select>`;
    const r = await applyFills(
      document,
      [
        { id: "qa-1", value: "united states" },
        { id: "qa-2", value: "B" },
      ],
      null,
    );
    expect(r).toEqual({ filled: ["qa-1"], blank: ["qa-2"] });
    expect((document.querySelector("select") as HTMLSelectElement).selectedIndex).toBe(1);
  });

  it("attaches the resume to a file input", async () => {
    document.body.innerHTML = `<input type="file" data-quickapply-id="qa-1">`;
    const r = await applyFills(document, [{ id: "qa-1", value: "resume" }], {
      name: "cv.pdf",
      base64: btoa("%PDF-1.4"),
    });
    const input = document.querySelector("input") as HTMLInputElement;
    expect(input.files!.length).toBe(1);
    expect(input.files![0].name).toBe("cv.pdf");
    expect(r.filled).toEqual(["qa-1"]);
  });

  it("leaves a file input blank when no resume is stored", async () => {
    document.body.innerHTML = `<input type="file" data-quickapply-id="qa-1">`;
    const r = await applyFills(document, [{ id: "qa-1", value: "resume" }], null);
    expect(r).toEqual({ filled: [], blank: ["qa-1"] });
  });

  it("picks a custom dropdown option by clicking it", async () => {
    document.body.innerHTML = `<button data-quickapply-id="qa-1" aria-haspopup="listbox">Select</button><div hidden><ul role="listbox"><li role="option">LinkedIn</li><li role="option">Referral</li></ul></div>`;
    const list = document.querySelector("div")!;
    const button = document.querySelector("button")!;
    button.addEventListener("click", () => {
      list.hidden = !list.hidden;
    });
    list.querySelectorAll("li").forEach((li) =>
      li.addEventListener("click", () => {
        button.textContent = li.textContent;
        list.hidden = true;
      }),
    );
    const r = await applyFills(document, [{ id: "qa-1", value: "referral" }], null);
    expect(button.textContent).toBe("Referral");
    expect(r).toEqual({ filled: ["qa-1"], blank: [] });
  });

  it("marks filled fields and removes the mark later", async () => {
    document.body.innerHTML = `<input data-quickapply-id="qa-1">`;
    await applyFills(document, [{ id: "qa-1", value: "x" }], null, { highlightMs: 10 });
    const input = document.querySelector("input")!;
    expect(input.classList.contains("quickapply-filled")).toBe(true);
    await new Promise((r) => setTimeout(r, 30));
    expect(input.classList.contains("quickapply-filled")).toBe(false);
  });
});
