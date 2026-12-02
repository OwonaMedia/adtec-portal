import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { startChat } from "../actions";
import { TEXT, isCLang } from "@/lib/codes-text";

export const dynamic = "force-dynamic";

export default async function Landing({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ lang?: string; e?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const lang = isCLang(sp.lang) ? sp.lang : "en";
  const t = TEXT[lang];
  const camp = await db()`select name from campaigns where slug = ${slug} and active`;
  if (!camp.length) notFound();
  const err = ({ consent: t.errConsent, phone: t.errPhone, limit: t.errLimit, campaign: t.errCampaign, channel: t.errChannel } as Record<string, string>)[sp.e ?? ""];
  return (
    <>
      <div className="row"><h1>{t.title}</h1>
        <span className="small"><a href={`/c/${slug}?lang=en`}>EN</a> / <a href={`/c/${slug}?lang=fr`}>FR</a></span></div>
      <p className="muted">{camp[0].name}</p>
      <p>{t.intro}</p>
      <form action={startChat} className="card">
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="lang" value={lang} />
        <p><label><input type="checkbox" name="consent_chat" /> {t.consentChat}</label></p>
        <p><label><input type="checkbox" name="consent_promo" /> {t.consentPromo}</label></p>
        <p><label><input type="checkbox" name="consent_privacy" /> {t.privacy}</label> (<a href={t.privacyUrl}>{t.privacyLink}</a>)</p>
        {err && <p className="error" role="alert">{err}</p>}
        <p><button name="channel" value="telegram">{t.viaTelegram}</button> <button name="channel" value="messenger">{t.viaMessenger}</button></p>
      </form>
      <p className="muted small">{t.stopNote}</p>
    </>
  );
}
