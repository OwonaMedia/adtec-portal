import type { Lang } from "./i18n";

const TXT = {
  en: {
    attachments: "Attachments", add: "Add files", upload: "Upload",
    hint: "PDF, DOCX, JPG or PNG · up to 5 files, 4 MB in total",
    errType: "Only PDF, DOCX, JPG or PNG files are allowed.",
    errSize: "The files are too large (4 MB in total).",
    errCount: "At most 5 files at a time.",
    errEmpty: "Please choose a file.",
    remove: "Remove", confirmRemove: "Remove this file?",
    docUpload: "Upload a file as document", file: "File",
  },
  fr: {
    attachments: "Pièces jointes", add: "Ajouter des fichiers", upload: "Envoyer",
    hint: "PDF, DOCX, JPG ou PNG · 5 fichiers maximum, 4 Mo au total",
    errType: "Seuls les fichiers PDF, DOCX, JPG ou PNG sont autorisés.",
    errSize: "Les fichiers sont trop volumineux (4 Mo au total).",
    errCount: "5 fichiers au maximum à la fois.",
    errEmpty: "Veuillez choisir un fichier.",
    remove: "Retirer", confirmRemove: "Retirer ce fichier ?",
    docUpload: "Envoyer un fichier comme document", file: "Fichier",
  },
} as const;

export const fileText = (lang: Lang) => TXT[lang];
export type FileErr = "type" | "size" | "count" | "empty";
export const errText = (lang: Lang, code: string): string | null => {
  const x = TXT[lang];
  return code === "type" ? x.errType : code === "size" ? x.errSize : code === "count" ? x.errCount : code === "empty" ? x.errEmpty : null;
};
