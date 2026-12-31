import nodemailer from "nodemailer";

import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { PORTAL_TEAM_EMAIL, PORTAL_URL } from "./portal.config.js";

// Portal emails, sent through the same mail server (SMTP_...) as the main app.

/** Not from a test on a PC: a link to localhost opens nothing for a customer. */
export const canSendMail = () => !!env.SMTP_HOST && !!env.SMTP_USER && !/^https?:\/\/(localhost|127\.)/.test(PORTAL_URL);

const escape = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

async function send(to: string, subject: string, paragraphs: string[], button: { label: string; url: string }, replyTo?: string, picture?: { image: Buffer; alt: string }): Promise<boolean> {
  if (!env.SMTP_HOST || !env.SMTP_USER) return false;
  const address = env.SMTP_FROM_EMAIL || /<([^>]+)>/.exec(env.SMTP_FROM ?? "")?.[1] || env.SMTP_FROM || env.SMTP_USER;
  const line = (p: string) => `<p style="font-size:15px;line-height:1.6;margin:0 0 14px;white-space:pre-line">${escape(p)}</p>`;
  const [first, ...rest] = paragraphs;
  // Inside the email itself (cid), so it also shows when a mail app blocks pictures from the internet.
  const body = picture
    ? `${line(first)}<img src="cid:card" alt="${escape(picture.alt)}" width="592" style="display:block;width:100%;height:auto;border:0;border-radius:12px;margin:0 0 18px">${rest.map(line).join("")}`
    : paragraphs.map(line).join("");
  const html = `<div style="font-family:system-ui,'Segoe UI',Arial,sans-serif;max-width:${picture ? 592 : 520}px;margin:0 auto;padding:24px;color:#0F172A">
    <p style="font-size:18px;font-weight:700;margin:0 0 16px">QuasarAISEO</p>
    ${body}
    <p style="margin:22px 0"><a href="${escape(button.url)}" style="background:#D11F76;color:#fff;text-decoration:none;padding:12px 22px;border-radius:12px;font-weight:600;display:inline-block">${escape(button.label)}</a></p>
    <p style="font-size:12px;color:#64748B;word-break:break-all">${escape(button.url)}</p></div>`;
  try {
    await nodemailer
      .createTransport({ host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_SECURE, auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } })
      .sendMail({ from: { name: "QuasarAISEO", address }, to, subject, html, ...(replyTo && { replyTo }),
        ...(picture && { attachments: [{ filename: "card.jpg", content: picture.image, contentType: "image/jpeg", cid: "card" }] }),
        text: `${(picture ? [first, picture.alt, ...rest] : paragraphs).join("\n\n")}\n\n${button.url}` });
    return true;
  } catch (error) {
    logger.error({ error: error instanceof Error ? error.message : error }, "Could not send a portal email");
    return false;
  }
}

export function sendInvite(user: { email: string; name: string; lang: string }, url: string): Promise<boolean> {
  return user.lang === "en"
    ? send(user.email, "Your QuasarAISEO portal", [`Hello ${user.name},`, "Your portal is ready. There you see how your website is found in Google and in AI answers, what we are doing for you, and you can ask us questions.", "Choose a password to get started. This link works for 7 days."], { label: "Choose a password", url })
    : send(user.email, "Uw QuasarAISEO-portaal", [`Beste ${user.name},`, "Uw portaal staat klaar. U ziet er hoe uw website gevonden wordt in Google en in AI-antwoorden, wat wij voor u doen, en u kunt ons vragen stellen.", "Kies een wachtwoord om te beginnen. Deze link werkt 7 dagen."], { label: "Kies een wachtwoord", url });
}

export function sendReset(user: { email: string; name: string; lang: string }, url: string): Promise<boolean> {
  return user.lang === "en"
    ? send(user.email, "Choose a new password", [`Hello ${user.name},`, "Use the button below to choose a new password for your portal. The link works for 1 hour. Did you not ask for this? Then you can ignore this email."], { label: "New password", url })
    : send(user.email, "Kies een nieuw wachtwoord", [`Beste ${user.name},`, "Kies via de knop hieronder een nieuw wachtwoord voor uw portaal. De link werkt 1 uur. Heeft u dit niet aangevraagd? Dan kunt u deze e-mail negeren."], { label: "Nieuw wachtwoord", url });
}

export function sendLink(to: { email: string; name: string; lang: string; siteName: string; expiresAt: Date | null }, url: string): Promise<boolean> {
  const until = to.expiresAt?.toLocaleDateString(to.lang === "en" ? "en-GB" : "nl-NL", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Amsterdam" });
  return to.lang === "en"
    ? send(to.email, `The results of ${to.siteName}`, [`Hello ${to.name},`, `See how ${to.siteName} is found in Google and in AI answers, what we have done and what is coming up. You do not need to sign in.`, `${until ? `The link works until ${until}. ` : ""}It is personal: anyone who has it can open the page.`], { label: "View the results", url })
    : send(to.email, `De resultaten van ${to.siteName}`, [`Beste ${to.name},`, `Bekijk hoe ${to.siteName} gevonden wordt in Google en in AI-antwoorden, wat wij hebben gedaan en wat eraan komt. U hoeft niet in te loggen.`, `${until ? `De link werkt tot en met ${until}. ` : ""}Hij is persoonlijk: iedereen die de link heeft, kan de pagina openen.`], { label: "Bekijk de resultaten", url });
}

/** One email about several websites that all open with the same link. */
export function sendClientLinks(to: { email: string; name: string; lang: string; siteNames: string[]; expiresAt: Date | null }, url: string): Promise<boolean> {
  const { siteNames: names, ...rest } = to;
  if (names.length === 1) return sendLink({ ...rest, siteName: names[0] }, url);
  const en = to.lang === "en";
  const until = to.expiresAt?.toLocaleDateString(en ? "en-GB" : "nl-NL", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Amsterdam" });
  // The email itself names every website; a subject with more than three is cut off by mail apps.
  const subject = new Intl.ListFormat(en ? "en-GB" : "nl-NL").format(names.length > 3 ? [...names.slice(0, 2), en ? `${names.length - 2} more websites` : `nog ${names.length - 2} websites`] : names);
  const list = names.map((name) => `• ${name}`).join("\n");
  return en
    ? send(to.email, `The results of ${subject}`, [`Hello ${to.name},`, "See how your websites are found in Google and in AI answers, what we have done and what is coming up:", list, "One link opens them all. You do not need to sign in.", `${until ? `The link works until ${until}. ` : ""}It is personal: anyone who has it can open the page.`], { label: "View the results", url })
    : send(to.email, `De resultaten van ${subject}`, [`Beste ${to.name},`, "Bekijk hoe uw websites gevonden worden in Google en in AI-antwoorden, wat wij hebben gedaan en wat eraan komt:", list, "Met één link opent u ze allemaal. U hoeft niet in te loggen.", `${until ? `De link werkt tot en met ${until}. ` : ""}Hij is persoonlijk: iedereen die de link heeft, kan de pagina openen.`], { label: "Bekijk de resultaten", url });
}

/** A greeting card (portal.greetings.ts). The texts of an occasion are in portal.occasions.ts. */
export function sendGreeting(to: { email: string; name: string; lang: string }, card: { subject: string; title: string; message: string; image: Buffer }, url: string): Promise<boolean> {
  const picture = { image: card.image, alt: card.title };
  return to.lang === "en"
    ? send(to.email, card.subject, [`Hello ${to.name},`, card.message, "Kind regards,\nTeam QuasarAISEO"], { label: "Open your portal", url }, undefined, picture)
    : send(to.email, card.subject, [`Beste ${to.name},`, card.message, "Met vriendelijke groet,\nTeam QuasarAISEO"], { label: "Open uw portaal", url }, undefined, picture);
}

/** Our own mailbox: PORTAL_TEAM_EMAIL, else the address the mail is sent from. */
export const teamMailbox = () =>
  PORTAL_TEAM_EMAIL || env.SMTP_FROM_EMAIL || /<([^>]+)>/.exec(env.SMTP_FROM ?? "")?.[1] || env.SMTP_FROM || env.SMTP_USER || "";

/** A visitor without a link left their details. Replying to the email answers the visitor. */
export function sendEnquiry(e: { name: string | null; email: string; website: string | null; message: string | null }, url: string): Promise<boolean> {
  const to = teamMailbox();
  if (!to) return Promise.resolve(false);
  const who = (e.name || e.email).replace(/[\r\n]+/g, " ");
  return send(to, `New enquiry from ${who}`, [
    "Someone opened the client portal without a link and left their details.",
    [`Name: ${e.name || "-"}`, `Email: ${e.email}`, `Website: ${e.website || "-"}`].join("\n"),
    ...(e.message ? [`Message:\n${e.message}`] : []),
    "Reply to this email to answer them.",
  ], { label: "Open Enquiries", url }, e.email);
}

/** Tells the team about something a client did. Never blocks or fails the client's request. */
export function notifyTeam(subject: string, text: string): void {
  if (PORTAL_TEAM_EMAIL) void send(PORTAL_TEAM_EMAIL, subject, [text], { label: "Open the portal", url: `${PORTAL_URL}/team` });
}

/** An email about a portal message (portal.chat.ts). Never throws; false when it was not sent. */
export const sendMessageEmail = (to: string, subject: string, paragraphs: string[], button: { label: string; url: string }) =>
  send(to, subject, paragraphs, button);
