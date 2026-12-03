// Standardkanaele: Telegram und Facebook Messenger. Die WhatsApp-Texte (phone, consentWa, verify*, done) gehoeren zur spaeteren Option.
// ENTWURF: Texte und Version sind nicht anwaltlich geprueft. Neue Textversion = neue Version, alte Bestaetigungen gelten nicht weiter.
import { tenant } from "./tenant";

export const CONSENT_VERSION = "draft-0.3";
const brand = tenant();
export type CLang = "en" | "fr";
export const isCLang = (v: unknown): v is CLang => v === "en" || v === "fr";

export const TEXT = {
  en: {
    title: "Get your code",
    intro: "Choose Telegram or Facebook Messenger. You start the chat and share your phone number there; then you receive your personal code in that chat.",
    consentChat: brand.texts.en.consentChat,
    privacyUrl: "/privacy.html",
    consentPromo: brand.texts.en.consentPromo,
    viaTelegram: "Continue with Telegram",
    viaMessenger: "Continue with Facebook Messenger",
    errChannel: "This channel is not available right now.",
    phone: "WhatsApp number (international format, e.g. +237…)",
    consentWa: brand.texts.en.consentWa,
    privacy: "I have read the privacy information.",
    privacyLink: "Privacy information",
    send: "Send verification code",
    errConsent: "Please tick both boxes.",
    errPhone: "Please enter a valid number in international format.",
    errLimit: "Too many requests. Please try again later.",
    errCampaign: "This offer is not available.",
    verifyTitle: "Confirm your number",
    verifyIntro: "Enter the 6-digit code we sent you on WhatsApp.",
    codeLabel: "Verification code",
    confirm: "Confirm",
    errBad: "Wrong code.", errExpired: "The code has expired. Please start again.", errLocked: "Too many attempts. Please start again.", errUnknown: "Please start again.",
    doneTitle: "Done",
    done: "Your number is confirmed. Your personal code is on its way by WhatsApp.",
    stopNote: "Send STOP to end promotions or STOP ALL to end all messages.",
  },
  fr: {
    title: "Recevez votre code",
    intro: "Choisissez Telegram ou Facebook Messenger. Vous démarrez la discussion et y partagez votre numéro ; vous recevez ensuite votre code personnel dans cette discussion.",
    consentChat: brand.texts.fr.consentChat,
    consentPromo: brand.texts.fr.consentPromo,
    privacyUrl: "/privacy-fr.html",
    viaTelegram: "Continuer avec Telegram",
    viaMessenger: "Continuer avec Facebook Messenger",
    errChannel: "Ce canal n'est pas disponible pour le moment.",
    phone: "Numéro WhatsApp (format international, ex. +237…)",
    consentWa: brand.texts.fr.consentWa,
    privacy: "J'ai lu l'information sur la protection des données.",
    privacyLink: "Information sur la protection des données",
    send: "Envoyer le code de vérification",
    errConsent: "Veuillez cocher les deux cases.",
    errPhone: "Veuillez saisir un numéro valide au format international.",
    errLimit: "Trop de demandes. Réessayez plus tard.",
    errCampaign: "Cette offre n'est pas disponible.",
    verifyTitle: "Confirmez votre numéro",
    verifyIntro: "Saisissez le code à 6 chiffres reçu sur WhatsApp.",
    codeLabel: "Code de vérification",
    confirm: "Confirmer",
    errBad: "Code incorrect.", errExpired: "Le code a expiré. Recommencez.", errLocked: "Trop de tentatives. Recommencez.", errUnknown: "Veuillez recommencer.",
    doneTitle: "Terminé",
    done: "Votre numéro est confirmé. Votre code personnel arrive par WhatsApp.",
    stopNote: "Envoyez STOP pour arrêter les promotions ou STOP TOUT pour arrêter tous les messages.",
  },
} as const;
