import { submitCode } from "../../actions";
import { TEXT, isCLang } from "@/lib/codes-text";

export const dynamic = "force-dynamic";

export default async function Verify({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ lang?: string; e?: string; done?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const lang = isCLang(sp.lang) ? sp.lang : "en";
  const t = TEXT[lang];
  if (sp.done) return (<><h1>{t.doneTitle}</h1><p>{t.done}</p><p className="muted small">{t.stopNote}</p></>);
  const err = ({ bad: t.errBad, expired: t.errExpired, locked: t.errLocked, unknown: t.errUnknown } as Record<string, string>)[sp.e ?? ""];
  return (
    <>
      <h1>{t.verifyTitle}</h1>
      <p>{t.verifyIntro}</p>
      <form action={submitCode} className="card">
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="lang" value={lang} />
        <label htmlFor="otp">{t.codeLabel}</label>
        <input id="otp" name="otp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required />
        {err && <p className="error" role="alert">{err}</p>}
        <p><button>{t.confirm}</button></p>
      </form>
    </>
  );
}
