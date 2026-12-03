"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { rateLimited } from "@/lib/session";
import { normalizePhone } from "@/lib/codes-core";
import { CONSENT_VERSION } from "@/lib/codes-text";
import { tenant } from "@/lib/tenant";
import { confirmVerification, startMessaging, startVerification } from "@/lib/codes-service";

const VCOOKIE = "elcon_v";

export async function submitLead(formData: FormData) {
  const slug = String(formData.get("slug") ?? "");
  const lang = formData.get("lang") === "fr" ? "fr" : "en";
  const back = (e: string) => redirect(`/c/${encodeURIComponent(slug)}?lang=${lang}&e=${e}`);
  if (await rateLimited("lead", 10, 900)) back("limit");
  // Haken sind nie vorausgewaehlt; nur ein ausdruecklich gesetzter Haken zaehlt.
  const wa = formData.get("consent_wa") === "on";
  const pr = formData.get("consent_privacy") === "on";
  if (!wa || !pr) back("consent");
  const phone = normalizePhone(String(formData.get("phone") ?? ""));
  if (!phone) back("phone");
  const r = await startVerification(db(), { slug, phone: phone!, consentWhatsapp: wa, consentPrivacy: pr, textVersion: CONSENT_VERSION });
  if (!r.ok) back(r.error === "limit" ? "limit" : r.error === "campaign" ? "campaign" : "consent");
  if (r.ok) {
    (await cookies()).set(VCOOKIE, r.token, { httpOnly: true, secure: true, sameSite: "lax", path: "/c", maxAge: 900 });
    redirect(`/c/${encodeURIComponent(slug)}/verify?lang=${lang}`);
  }
}

export async function submitCode(formData: FormData) {
  const slug = String(formData.get("slug") ?? "");
  const lang = formData.get("lang") === "fr" ? "fr" : "en";
  const to = (q: string) => redirect(`/c/${encodeURIComponent(slug)}/verify?lang=${lang}&${q}`);
  if (await rateLimited("verify", 20, 900)) to("e=locked");
  const token = (await cookies()).get(VCOOKIE)?.value ?? "";
  const r = await confirmVerification(db(), token, String(formData.get("otp") ?? ""));
  if (!r.ok) to(`e=${r.error}`);
  (await cookies()).delete(VCOOKIE);
  // Der Code wird nur per WhatsApp zugestellt, nicht auf der Seite angezeigt.
  redirect(`/c/${encodeURIComponent(slug)}/verify?lang=${lang}&done=1`);
}

// Standardweg: Einwilligung im Web, dann Start-Link in Telegram oder Messenger.
export async function startChat(formData: FormData) {
  const slug = String(formData.get("slug") ?? "");
  const lang = formData.get("lang") === "fr" ? "fr" : "en";
  const back = (e: string) => redirect(`/c/${encodeURIComponent(slug)}?lang=${lang}&e=${e}`);
  const channel = formData.get("channel") === "messenger" ? "messenger" : "telegram";
  if (await rateLimited("lead", 10, 900)) back("limit");
  const consent = formData.get("consent_chat") === "on";
  const pr = formData.get("consent_privacy") === "on";
  if (!consent || !pr) back("consent");
  const envName = channel === "telegram" ? tenant().bot.telegramUsernameEnv : tenant().bot.messengerUsernameEnv;
  const handle = process.env[envName];
  if (!handle || !/^[A-Za-z0-9_.]{3,64}$/.test(handle)) back("channel");
  const r = await startMessaging(db(), { slug, channel, consentChannel: consent, consentPromo: formData.get("consent_promo") === "on", consentPrivacy: pr, textVersion: CONSENT_VERSION, lang });
  if (!r.ok) back(r.error === "campaign" ? "campaign" : "consent");
  if (r.ok) redirect(channel === "telegram" ? `https://t.me/${handle}?start=${r.token}` : `https://m.me/${handle}?ref=${r.token}`);
}
