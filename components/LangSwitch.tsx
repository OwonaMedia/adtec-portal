import { setLang } from "@/app/actions";
import type { Lang } from "@/lib/i18n";

export default function LangSwitch({ lang, back }: { lang: Lang; back: string }) {
  return (
    <form action={setLang} className="lang">
      <input type="hidden" name="back" value={back} />
      <button name="lang" value="fr" className={lang === "fr" ? "sel" : "secondary"} aria-pressed={lang === "fr"}>FR</button>
      <button name="lang" value="en" className={lang === "en" ? "sel" : "secondary"} aria-pressed={lang === "en"}>EN</button>
    </form>
  );
}
