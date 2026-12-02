import type { Lang } from "./i18n";

const TXT = {
  en: {
    nav: "Messages", channels: "Channels", direct: "Direct", threads: "Discussions",
    ch_all: "Everyone", send: "Send", placeholder: "Write a message…", empty: "No messages yet.",
    pickUser: "Choose a person to write to.", pickThread: "Choose a task or permit.",
    tasks: "Tasks", permits: "Permits", you: "You", onlyRole: "Only members of this role and the owner can read this channel.",
  },
  fr: {
    nav: "Messages", channels: "Canaux", direct: "Direct", threads: "Discussions",
    ch_all: "Tout le monde", send: "Envoyer", placeholder: "Écrire un message…", empty: "Aucun message pour le moment.",
    pickUser: "Choisissez une personne.", pickThread: "Choisissez une tâche ou une autorisation.",
    tasks: "Tâches", permits: "Autorisations", you: "Vous", onlyRole: "Seuls les membres de ce rôle et le propriétaire peuvent lire ce canal.",
  },
} as const;

export const msgText = (lang: Lang) => TXT[lang];
