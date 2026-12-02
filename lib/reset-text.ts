import type { Lang } from "./i18n";

const TXT = {
  en: {
    create: "Password link",
    created: "Password reset link (shown once, valid 24 hours):",
    title: "Set a new password",
    intro: "Choose a new password for",
    invalid: "This link is invalid, already used or expired. Ask the owner for a new one.",
    save: "Save password",
    label: "New password (at least 12 characters)",
    tooShort: "The password needs at least 12 characters.",
    limit: "Too many attempts. Please try again in 15 minutes.",
  },
  fr: {
    create: "Lien mot de passe",
    created: "Lien de réinitialisation (affiché une seule fois, valable 24 heures) :",
    title: "Nouveau mot de passe",
    intro: "Choisissez un nouveau mot de passe pour",
    invalid: "Ce lien est invalide, déjà utilisé ou expiré. Demandez-en un nouveau au propriétaire.",
    save: "Enregistrer le mot de passe",
    label: "Nouveau mot de passe (au moins 12 caractères)",
    tooShort: "Le mot de passe doit contenir au moins 12 caractères.",
    limit: "Trop de tentatives. Réessayez dans 15 minutes.",
  },
} as const;

export const resetText = (lang: Lang) => TXT[lang];
