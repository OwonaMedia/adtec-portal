import type { Lang } from "@/lib/i18n";
import { infoEntry, infoLabels } from "@/lib/info-text";
import Info from "./Info";

// Kleines (i) mit erklaerendem Fenster.
export default function Tip({ k, lang }: { k: string; lang: Lang }) {
  const e = infoEntry(lang, k);
  if (!e) return null;
  const l = infoLabels(lang);
  return <Info title={e.title} body={e.body} tips={e.tips} label={l.label} close={l.close} />;
}
