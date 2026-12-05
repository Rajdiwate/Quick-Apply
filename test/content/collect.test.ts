// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { collectFields, findPost } from "../../src/content/collect";

const plain = `<title>Acme — SDE II</title><h1>Software Engineer II</h1>
<label for="fn">First name</label><input id="fn">
<label>Email <input type="email" value="x@y.z"></label>
<input type="password" aria-label="Password">
<label for="c">Country</label><select id="c"><option>India</option><option>USA</option></select>
<fieldset><legend>Relocate?</legend><label><input type="radio" name="r" value="y">Yes</label><label><input type="radio" name="r" value="n">No</label></fieldset>
<label for="cv">Resume</label><input id="cv" type="file">
<iframe src="about:blank"></iframe>`;

describe("collectFields", () => {
  it("describes visible fields with labels, kinds and options", async () => {
    document.head.innerHTML = "<title>Acme — SDE II</title>";
    document.body.innerHTML = plain;
    const { fields, context, hasIframes } = await collectFields(document, { overwrite: true });
    expect(fields.map((f) => [f.kind, f.label])).toEqual([
      ["text", "First name"],
      ["text", "Email"],
      ["select", "Country"],
      ["radio", "Relocate?"],
      ["file", "Resume"],
    ]);
    expect(fields[1].value).toBe("x@y.z");
    expect(fields[2].options).toEqual(["India", "USA"]);
    expect(fields[3].options).toEqual(["Yes", "No"]);
    expect(context).toEqual({
      title: "Acme — SDE II",
      url: expect.any(String),
      heading: "Software Engineer II",
    });
    expect(hasIframes).toBe(true);
    expect(document.getElementById("fn")!.dataset.quickapplyId).toMatch(/^qa-\d+$/);
  });

  it("excludes prefilled fields unless overwrite is set", async () => {
    document.body.innerHTML = plain;
    const { fields } = await collectFields(document, { overwrite: false });
    expect(fields.map((f) => f.label)).not.toContain("Email");
    expect(fields.map((f) => f.label)).toContain("First name");
  });

  it("skips hidden, disabled and readonly controls", async () => {
    document.body.innerHTML = `<input aria-label="Shown"><input aria-label="Hidden" hidden>
      <div style="display:none"><input aria-label="In hidden div"></div>
      <input aria-label="Disabled" disabled><input aria-label="Readonly" readonly>
      <input type="hidden" aria-label="Type hidden"><input type="search" aria-label="Search">`;
    const { fields } = await collectFields(document, { overwrite: true });
    expect(fields.map((f) => f.label)).toEqual(["Shown"]);
  });

  it("reads a custom dropdown's options by opening it", async () => {
    document.body.innerHTML = `<label id="l">Source</label><button aria-labelledby="l" aria-haspopup="listbox">Select</button><div hidden><ul role="listbox"><li role="option">LinkedIn</li><li role="option">Referral</li></ul></div>`;
    const list = document.querySelector("div")!;
    document.querySelector("button")!.addEventListener("click", () => {
      list.hidden = !list.hidden;
    });
    const { fields } = await collectFields(document, { overwrite: true });
    expect(fields[0]).toMatchObject({
      kind: "combobox",
      label: "Source",
      options: ["LinkedIn", "Referral"],
    });
    expect(list.hidden).toBe(true);
  });

  it("uses the nearest preceding text when a control has no label", async () => {
    document.body.innerHTML = `<div><div>Years of experience</div><div><input></div></div>`;
    const { fields } = await collectFields(document, { overwrite: true });
    expect(fields[0].label).toBe("Years of experience");
  });
});

describe("findPost", () => {
  it("finds the post containing an email, not the whole feed", () => {
    const post = `<div class="post">${"We are hiring an SDE II at Acme. ".repeat(10)} Send resumes to Jane@Acme.com</div>`;
    document.body.innerHTML = `<div class="feed"><div class="post">${"Other post. ".repeat(40)}</div>${post}</div>`;
    const text = findPost(document, "jane@acme.com");
    expect(text).toContain("hiring an SDE II");
    expect(text).not.toContain("Other post");
    expect(findPost(document, "nobody@nowhere.com")).toBe("");
  });
});
