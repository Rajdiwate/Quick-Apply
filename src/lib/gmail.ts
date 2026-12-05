import type { Resume } from "./storage";

const SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
const USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";

export class GmailAuthError extends Error {}

function utf8ToBase64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

export function toBase64Url(s: string): string {
  return utf8ToBase64(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodeHeader(value: string): string {
  const ascii = [...value].every((ch) => ch.charCodeAt(0) < 128);
  return ascii ? value : `=?utf-8?B?${utf8ToBase64(value)}?=`;
}

function wrap76(base64: string): string {
  return base64.replace(/(.{76})/g, "$1\r\n");
}

/** An RFC 2822 multipart/mixed message: a text part and the resume as a PDF attachment. No From header. */
export function buildMime(opts: {
  to: string;
  subject: string;
  body: string;
  attachment: Resume;
}): string {
  const boundary = `quickapply_${Math.random().toString(36).slice(2)}`;
  const lines = [
    `To: ${opts.to}`,
    `Subject: ${encodeHeader(opts.subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
    "",
    opts.body,
    "",
    `--${boundary}`,
    `Content-Type: application/pdf; name="${opts.attachment.name}"`,
    "Content-Transfer-Encoding: base64",
    `Content-Disposition: attachment; filename="${opts.attachment.name}"`,
    "",
    wrap76(opts.attachment.base64),
    `--${boundary}--`,
    "",
  ];
  return lines.join("\r\n");
}

/** The cached Google token, or null when not signed in and `interactive` is false. */
export async function getToken(interactive: boolean): Promise<string | null> {
  try {
    const result = await chrome.identity.getAuthToken({ interactive });
    return result?.token ?? null;
  } catch (err) {
    if (interactive) throw new GmailAuthError("Google sign-in was cancelled or failed");
    return null;
  }
}

export async function signedInEmail(token: string, fetchFn: typeof fetch = fetch): Promise<string> {
  const res = await fetchFn(USERINFO_URL, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new GmailAuthError("Gmail sign-in expired (sign in again in Settings)");
  const info = (await res.json()) as { email?: string };
  return info.email ?? "";
}

export async function signOut(fetchFn: typeof fetch = fetch): Promise<void> {
  const token = await getToken(false);
  if (!token) return;
  await chrome.identity.removeCachedAuthToken({ token });
  await fetchFn(REVOKE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `token=${encodeURIComponent(token)}`,
  }).catch(() => undefined);
}

export async function sendMail(
  token: string,
  mime: string,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const res = await fetchFn(SEND_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: toBase64Url(mime) }),
  });
  if (res.status === 401) {
    await chrome.identity.removeCachedAuthToken({ token });
    throw new GmailAuthError("Gmail sign-in expired (sign in again in Settings)");
  }
  if (!res.ok) throw new Error(`Gmail refused the message (${res.status})`);
}
