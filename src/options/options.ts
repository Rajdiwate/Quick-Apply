import { ask, type Request, type Response } from "../lib/messages";
import { loadSettings, saveSettings, type Resume, type Settings } from "../lib/storage";
import { DEFAULT_BODY, DEFAULT_PROFILE, DEFAULT_SUBJECT } from "../lib/template";

export type OptionsDeps = {
  load: () => Promise<Settings>;
  save: (patch: Partial<Settings>) => Promise<void>;
  send: (r: Request) => Promise<Response<any>>;
};

async function fileToResume(file: File): Promise<Resume> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x2000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x2000));
  }
  return { name: file.name, base64: btoa(bin) };
}

function describeResume(resume: Resume): string {
  const kb = Math.round((resume.base64.length * 3) / 4 / 1024);
  return `${resume.name} · ${kb} KB`;
}

export async function initOptions(doc: Document, deps: OptionsDeps): Promise<void> {
  const $ = <T extends HTMLElement>(id: string) => doc.getElementById(id) as T;
  const apiKey = $<HTMLInputElement>("apiKey");
  const profile = $<HTMLTextAreaElement>("profile");
  const templateSubject = $<HTMLInputElement>("templateSubject");
  const templateBody = $<HTMLTextAreaElement>("templateBody");
  const resumeInput = $<HTMLInputElement>("resume");
  const resumeList = $("resumeList");
  const resumeInfo = $("resumeInfo");
  const gmailStatus = $("gmailStatus");
  const gmailButton = $<HTMLButtonElement>("gmailButton");
  const save = $<HTMLButtonElement>("save");
  const saved = $("saved");

  const current = await deps.load();
  apiKey.value = current.apiKey;
  // Examples are placeholders only: nothing fictional can ever be saved as the owner's facts.
  profile.placeholder = DEFAULT_PROFILE;
  templateSubject.placeholder = DEFAULT_SUBJECT;
  templateBody.placeholder = DEFAULT_BODY;
  profile.value = current.profile;
  templateSubject.value = current.templateSubject;
  templateBody.value = current.templateBody;

  const UNSAVED = "Click Save to apply";
  let resumes = current.resumes;
  const showResumes = () => {
    resumeList.replaceChildren(
      ...resumes.map((r) => {
        const li = doc.createElement("li");
        const remove = doc.createElement("button");
        remove.type = "button";
        remove.className = "link";
        remove.textContent = "Remove";
        remove.addEventListener("click", () => {
          resumes = resumes.filter((x) => x !== r);
          showResumes();
          saved.textContent = UNSAVED;
        });
        const link = doc.createElement("input");
        link.type = "url";
        link.placeholder = "Drive link for {{resume_link}} (optional)";
        link.value = r.link ?? "";
        link.addEventListener("input", () => {
          r.link = link.value.trim() || undefined;
          saved.textContent = UNSAVED;
        });
        li.append(`${describeResume(r)} `, remove, link);
        return li;
      }),
    );
    resumeInfo.hidden = resumes.length > 0;
  };
  showResumes();

  resumeInput.addEventListener("change", async () => {
    try {
      const read = await Promise.all(Array.from(resumeInput.files ?? [], (file) => fileToResume(file)));
      const picked = new Map(read.map((r) => [r.name, r]));
      // A stored name is replaced where it stands, so the first (fallback) resume stays first.
      resumes = [
        ...resumes.map((r) => {
          const p = picked.get(r.name);
          return p ? { ...p, link: r.link } : r;
        }),
        ...[...picked.values()].filter((r) => !resumes.some((x) => x.name === r.name)),
      ];
      showResumes();
      saved.textContent = UNSAVED;
    } catch (err) {
      saved.textContent = err instanceof Error ? err.message : String(err);
    } finally {
      resumeInput.value = "";
    }
  });

  let signedIn: string | null = null;
  const showGmail = (email: string | null) => {
    signedIn = email;
    gmailStatus.textContent = email ? `Signed in as ${email}` : "Not signed in";
    gmailButton.textContent = email ? "Sign out" : "Sign in with Google";
  };
  const gmail = async (req: Request) => {
    gmailButton.disabled = true;
    const res = await deps.send(req);
    gmailButton.disabled = false;
    if (res.ok) showGmail((res.value as { email: string | null }).email);
    else gmailStatus.textContent = res.error;
  };
  await gmail({ type: "gmailStatus" });
  gmailButton.addEventListener("click", () => {
    void gmail({ type: signedIn ? "gmailSignOut" : "gmailSignIn" });
  });

  save.addEventListener("click", async () => {
    save.disabled = true;
    try {
      const patch: Partial<Settings> = {
        apiKey: apiKey.value.trim(),
        profile: profile.value,
        templateSubject: templateSubject.value,
        templateBody: templateBody.value,
        resumes,
      };
      await deps.save(patch);
      // A Remove or pick made while saving is not in this patch.
      saved.textContent = patch.resumes === resumes ? "Saved" : UNSAVED;
      setTimeout(() => {
        if (saved.textContent === "Saved") saved.textContent = "";
      }, 2000);
    } catch (err) {
      saved.textContent = err instanceof Error ? err.message : String(err);
    } finally {
      save.disabled = false;
    }
  });
}

if (typeof chrome !== "undefined" && chrome.runtime?.id && document.getElementById("save")) {
  void initOptions(document, {
    load: loadSettings,
    save: saveSettings,
    send: async (r) => {
      try {
        return { ok: true, value: await ask(r) };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
  });
}
