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

describe("applyFills: review fixes", () => {
  it("reports blank when a date or number input rejects the value", async () => {
    document.body.innerHTML = `<input type="date" data-quickapply-id="qa-1"><input type="number" data-quickapply-id="qa-2"><input type="date" data-quickapply-id="qa-3">`;
    const r = await applyFills(
      document,
      [
        { id: "qa-1", value: "March 2026" },
        { id: "qa-2", value: "two" },
        { id: "qa-3", value: "2026-03-01" },
      ],
      null,
    );
    expect(r).toEqual({ filled: ["qa-3"], blank: ["qa-1", "qa-2"] });
  });

  it("accepts only booleans for checkboxes and only \"resume\" for file inputs", async () => {
    document.body.innerHTML = `<input type="checkbox" data-quickapply-id="qa-1"><input type="checkbox" data-quickapply-id="qa-2"><input type="file" data-quickapply-id="qa-3">`;
    const r = await applyFills(
      document,
      [
        { id: "qa-1", value: "Yes" },
        { id: "qa-2", value: "true" },
        { id: "qa-3", value: "N/A" },
      ],
      { name: "cv.pdf", base64: btoa("%PDF") },
    );
    expect(r).toEqual({ filled: ["qa-2"], blank: ["qa-1", "qa-3"] });
    expect((document.querySelector("[type=file]") as HTMLInputElement).files?.length ?? 0).toBe(0);
  });

  it("fills a typeahead combobox by opening it and clicking the option in its own listbox", async () => {
    document.body.innerHTML = `<input role="combobox" aria-controls="lb" data-quickapply-id="qa-1"><ul id="lb" role="listbox" hidden><li role="option">SCOE Pune</li></ul>
      <ul role="listbox"><li role="option">SCOE Pune</li></ul>`;
    const input = document.querySelector("input") as HTMLInputElement;
    const lb = document.getElementById("lb")!;
    let wrongClicks = 0;
    document.querySelectorAll("ul:not(#lb) li").forEach((li) => li.addEventListener("click", () => wrongClicks++));
    input.addEventListener("mousedown", () => {
      lb.hidden = false;
    });
    lb.querySelector("li")!.addEventListener("click", () => {
      input.value = "SCOE Pune";
      lb.hidden = true;
    });
    const r = await applyFills(document, [{ id: "qa-1", value: "scoe pune" }], null);
    expect(r).toEqual({ filled: ["qa-1"], blank: [] });
    expect(input.value).toBe("SCOE Pune");
    expect(wrongClicks).toBe(0);
  });

  it("reports a combobox blank when clicking the option changes nothing", async () => {
    document.body.innerHTML = `<button type="button" aria-haspopup="listbox" data-quickapply-id="qa-1">Select One</button><ul role="listbox" hidden><li role="option">A</li></ul>`;
    const lb = document.querySelector("ul")!;
    document.querySelector("button")!.addEventListener("click", () => {
      lb.hidden = !lb.hidden;
    });
    const r = await applyFills(document, [{ id: "qa-1", value: "A" }], null);
    expect(r).toEqual({ filled: [], blank: ["qa-1"] });
  });

  it("never clicks a submit button to fill a dropdown", async () => {
    document.body.innerHTML = `<form><button aria-haspopup="listbox" data-quickapply-id="qa-1">Select</button><ul role="listbox"><li role="option">A</li></ul></form>`;
    let submits = 0;
    document.querySelector("form")!.addEventListener("submit", (e) => {
      submits++;
      e.preventDefault();
    });
    const r = await applyFills(document, [{ id: "qa-1", value: "A" }], null);
    expect(submits).toBe(0);
    expect(r).toEqual({ filled: [], blank: ["qa-1"] });
  });

  it("ignores an id that is not a tag it created", async () => {
    document.body.innerHTML = `<input data-quickapply-id="qa-1">`;
    const r = await applyFills(document, [{ id: "qa-1]", value: "x" }, { id: "qa-1", value: "y" }], null);
    expect(r).toEqual({ filled: ["qa-1"], blank: ["qa-1]"] });
  });
});
