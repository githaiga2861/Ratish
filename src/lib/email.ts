import "server-only";
import { emailEnv } from "./env";

/**
 * Sends one plain email through a Resend-compatible service. Never put resident information in an email.
 * Returns false when email isn't set up or the service refuses, so callers can offer another way.
 */
export async function sendEmail(to: string | string[], subject: string, lines: string[], link?: { label: string; url: string }): Promise<boolean> {
  const config = emailEnv();
  if (!config) return false;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const html = `<div style="font:16px/1.5 sans-serif;color:#334155;max-width:34rem">${lines.map((l) => `<p>${esc(l)}</p>`).join("")}${link ? `<p><a href="${esc(link.url)}" style="background:#2F6FED;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block">${esc(link.label)}</a></p>` : ""}<p>CareSync</p></div>`;
  try {
    const res = await fetch(config.EMAIL_API_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${config.EMAIL_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: config.EMAIL_FROM, to, subject: subject.replace(/[\r\n]+/g, " "), html, text: [...lines, ...(link ? [`${link.label}: ${link.url}`] : []), "CareSync"].join("\n\n") }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error("Email service refused a message", res.status);
    return res.ok;
  } catch {
    console.error("Email service could not be reached");
    return false;
  }
}
