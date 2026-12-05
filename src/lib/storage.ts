export type Resume = { name: string; base64: string };

export type Settings = {
  apiKey: string;
  profile: string;
  templateSubject: string;
  templateBody: string;
  resume: Resume | null;
};

/** One sent recruiter email. `sentAt` is an ISO timestamp. */
export type SentEntry = { to: string; role: string; sentAt: string };

const EMPTY: Settings = {
  apiKey: "",
  profile: "",
  templateSubject: "",
  templateBody: "",
  resume: null,
};

export async function loadSettings(): Promise<Settings> {
  const { settings } = await chrome.storage.local.get("settings");
  return { ...EMPTY, ...(settings as Partial<Settings> | undefined) };
}

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  const current = await loadSettings();
  await chrome.storage.local.set({ settings: { ...current, ...patch } });
}

export async function loadSentLog(): Promise<SentEntry[]> {
  const { sentLog } = await chrome.storage.local.get("sentLog");
  return (sentLog as SentEntry[] | undefined) ?? [];
}

export async function saveSentLog(log: SentEntry[]): Promise<void> {
  await chrome.storage.local.set({ sentLog: log });
}

/** Human labels of the settings "Fill this page" needs that are still empty. */
export function missingForFill(s: Settings): string[] {
  const missing: string[] = [];
  if (!s.apiKey.trim()) missing.push("API key");
  if (!s.profile.trim()) missing.push("About me");
  if (!s.resume) missing.push("Resume");
  return missing;
}

/** Human labels of the settings "Email recruiter" needs that are still empty (Gmail sign-in aside). */
export function missingForEmail(s: Settings): string[] {
  const missing: string[] = [];
  if (!s.apiKey.trim()) missing.push("API key");
  if (!s.templateSubject.trim() || !s.templateBody.trim()) missing.push("Email template");
  if (!s.resume) missing.push("Resume");
  return missing;
}
