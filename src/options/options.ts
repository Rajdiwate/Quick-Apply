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

function describeResume(resume: Resume | null): string {
  if (!resume) return "No resume yet";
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
  const resumeInfo = $("resumeInfo");
  const gmailStatus = $("gmailStatus");
  const gmailButton = $<HTMLButtonElement>("gmailButton");
  const save = $<HTMLButtonElement>("save");
  const saved = $("saved");

  let current = await deps.load();
  apiKey.value = current.apiKey;
  // Examples are placeholders only: nothing fictional can ever be saved as the owner's facts.
  profile.placeholder = DEFAULT_PROFILE;
  templateSubject.placeholder = DEFAULT_SUBJECT;
  templateBody.placeholder = DEFAULT_BODY;
  profile.value = current.profile;
  templateSubject.value = current.templateSubject;
  templateBody.value = current.templateBody;
  resumeInfo.textContent = describeResume(current.resume);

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
      const file = resumeInput.files?.[0];
      const resume = file ? await fileToResume(file) : current.resume;
      const patch: Partial<Settings> = {
        apiKey: apiKey.value.trim(),
        profile: profile.value,
        templateSubject: templateSubject.value,
        templateBody: templateBody.value,
        resume,
      };
      await deps.save(patch);
      current = { ...current, ...patch };
      resumeInfo.textContent = describeResume(current.resume);
      saved.textContent = "Saved";
      setTimeout(() => {
        saved.textContent = "";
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
