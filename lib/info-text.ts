import type { Lang } from "./i18n";

type Entry = { title: string; body: string; tips?: string[] };

const EN: Record<string, Entry> = {
  overview: { title: "Overview", body: "The dashboard shows where the project stands at a glance.", tips: ["Use the Menu (top left) to open any area.", "Numbers update as soon as someone changes an entry.", "Open the Guide for the step-by-step procedure in Limbe."] },
  tasks: { title: "Tasks", body: "All work items of the project, per area, with responsible person and due date.", tips: ["Owner, site manager, architect, engineers and lawyer create tasks and can assign them to others (requests).", "Responsible people tick tasks off and change the status.", "Tabs: Open, Mine, Overdue, Done, All. Late tasks are red.", "Click a title for details, checklist, files and comments."] },
  permits: { title: "Permits", body: "Tracks every permit and approval: status, dates, documents and comments.", tips: ["Update the status when the authority answers.", "Attach the stamped PDF or a photo of the receipt.", "Discuss open points in the comments (Messages > Threads)."] },
  budget: { title: "Budget", body: "Planned versus actual costs in XAF per category.", tips: ["Enter the planned amount first, then actual payments.", "Only roles with edit rights can change figures."] },
  risks: { title: "Risks", body: "Things that could delay or raise the cost of the project, with an owner and a countermeasure.", tips: ["Rate likelihood and impact honestly.", "Assign an owner role and review regularly."] },
  diary: { title: "Site diary", body: "Daily log of what happened on site: weather, work done, people, problems.", tips: ["One short entry per day is enough.", "Attach photos as proof (JPG/PNG)."] },
  documents: { title: "Documents", body: "Central list of plans, contracts, reports and certificates.", tips: ["Attach PDF, DOCX, JPG or PNG (max 5 files, 4 MB per upload).", "Only people with access to this area can open the files."] },
  team: { title: "Team", body: "Invite partners, manage accounts and see who may do what.", tips: ["Invite by e-mail and choose a role.", "Deactivate accounts of people who left.", "The role matrix shows view/edit rights per area."] },
  guide: { title: "Guide", body: "Practical procedure for building in Limbe: authorities, documents, fees, order of steps.", tips: ["Confirm deadlines and fees with Limbe City Council before relying on them."] },
  messages: { title: "Messages", body: "Talk to the team without leaving the portal.", tips: ["Channels: everyone, or one role.", "Direct: private message to one person.", "Threads: comments on a task or permit.", "A badge in the menu shows unread messages."] },
  task_new: { title: "Create a task", body: "Owner, site manager, architect, engineers and lawyer can create tasks.", tips: ["Choose area, priority and due date.", "Assign to a whole role or to one person (required for requests).", "You can edit or delete tasks you created yourself; owner and site manager manage all.", "Optional checklist: one step per line."] },
  task_filters: { title: "Filters", body: "Narrow the list by status view and by area.", tips: ["Mine = open tasks assigned to you or your role.", "Overdue = due date passed and not done."] },
  task_status: { title: "Status & done", body: "Responsible people and managers can update progress.", tips: ["Mark as done closes the task and records who did it.", "Reopen if work is needed again.", "Blocked = waiting for something; explain in a comment."] },
  task_checklist: { title: "Checklist", body: "Break the task into small steps and tick them off.", tips: ["Anyone responsible can add, tick or remove steps.", "Progress (e.g. 2/5) is shown in the task list."] },
  task_edit: { title: "Edit task", body: "Managers (and the creator of a task) can change title, area, priority, assignee and due date. Every change is logged in the history." },
  task_comments: { title: "Comments", body: "Ask questions or report progress. Everyone who can see the task can comment and attach files." },
  task_history: { title: "History", body: "Automatic log: who created, assigned or changed the task and when." },
  files: { title: "Attachments", body: "Add PDF, DOCX, JPG or PNG files.", tips: ["Up to 5 files and 4 MB per upload.", "The file type is checked; other formats are refused."] },
  team_invite: { title: "Invite", body: "Creates a personal link for a new partner. Choose the right role: it decides what the person can see and edit." },
  team_users: { title: "Accounts", body: "Active users and their roles. Deactivate accounts that are no longer needed." },
  team_roles: { title: "Role matrix", body: "Shows per role and area whether the person can view or edit." },
  team_audit: { title: "Audit log", body: "Record of important actions (logins, invitations, changes) for security." },
};

const FR: Record<string, Entry> = {
  overview: { title: "Vue d'ensemble", body: "Le tableau de bord montre l'état du projet en un coup d'œil.", tips: ["Ouvrez le Menu (en haut à gauche) pour accéder à chaque domaine.", "Les chiffres se mettent à jour dès qu'une entrée change.", "Le Guide décrit la procédure à Limbé pas à pas."] },
  tasks: { title: "Tâches", body: "Toutes les tâches du projet, par domaine, avec responsable et échéance.", tips: ["Propriétaire, conducteur de travaux, architecte, ingénieurs et avocat créent des tâches et peuvent les attribuer à d'autres (demandes).", "Les responsables cochent les tâches et changent le statut.", "Onglets : Ouvertes, Les miennes, En retard, Terminées, Toutes. Les retards sont en rouge.", "Cliquez sur un titre pour le détail, la liste, les fichiers et les commentaires."] },
  permits: { title: "Autorisations", body: "Suivi de chaque autorisation : statut, dates, documents et commentaires.", tips: ["Mettez le statut à jour quand l'administration répond.", "Joignez le PDF tamponné ou la photo du reçu.", "Discutez des points ouverts dans les commentaires (Messages > Fils)."] },
  budget: { title: "Budget", body: "Coûts prévus et réels en XAF par catégorie.", tips: ["Saisissez d'abord le montant prévu, puis les paiements réels.", "Seuls les rôles avec droit de modification peuvent changer les chiffres."] },
  risks: { title: "Risques", body: "Ce qui pourrait retarder ou renchérir le projet, avec un responsable et une parade.", tips: ["Évaluez honnêtement probabilité et impact.", "Attribuez un rôle responsable et revoyez régulièrement."] },
  diary: { title: "Journal de chantier", body: "Journal quotidien : météo, travaux réalisés, personnes, problèmes.", tips: ["Une courte entrée par jour suffit.", "Joignez des photos comme preuve (JPG/PNG)."] },
  documents: { title: "Documents", body: "Liste centrale des plans, contrats, rapports et certificats.", tips: ["Joignez PDF, DOCX, JPG ou PNG (5 fichiers, 4 Mo par envoi).", "Seules les personnes ayant accès à ce domaine ouvrent les fichiers."] },
  team: { title: "Équipe", body: "Inviter des partenaires, gérer les comptes et voir qui peut faire quoi.", tips: ["Invitez par e-mail et choisissez un rôle.", "Désactivez les comptes des personnes parties.", "La matrice des rôles montre les droits de lecture/modification."] },
  guide: { title: "Guide", body: "Procédure pratique pour construire à Limbé : administrations, documents, frais, ordre des étapes.", tips: ["Confirmez délais et frais auprès de la mairie de Limbé avant de vous y fier."] },
  messages: { title: "Messages", body: "Échangez avec l'équipe sans quitter le portail.", tips: ["Canaux : tout le monde, ou un seul rôle.", "Direct : message privé à une personne.", "Fils : commentaires sur une tâche ou une autorisation.", "Une pastille dans le menu indique les messages non lus."] },
  task_new: { title: "Créer une tâche", body: "Propriétaire, conducteur de travaux, architecte, ingénieurs et avocat peuvent créer des tâches.", tips: ["Choisissez domaine, priorité et échéance.", "Attribuez à un rôle entier ou à une personne (obligatoire pour une demande).", "Vous modifiez ou supprimez vos propres tâches ; propriétaire et conducteur gèrent toutes.", "Liste facultative : une étape par ligne."] },
  task_filters: { title: "Filtres", body: "Réduisez la liste par vue de statut et par domaine.", tips: ["Les miennes = tâches ouvertes qui vous sont attribuées, à vous ou à votre rôle.", "En retard = échéance dépassée et pas terminée."] },
  task_status: { title: "Statut et terminé", body: "Les responsables et les managers mettent à jour l'avancement.", tips: ["« Marquer comme terminée » clôt la tâche et enregistre qui l'a fait.", "Rouvrez si le travail doit reprendre.", "Bloquée = en attente de quelque chose ; expliquez en commentaire."] },
  task_checklist: { title: "Liste de contrôle", body: "Découpez la tâche en petites étapes et cochez-les.", tips: ["Tout responsable peut ajouter, cocher ou retirer des points.", "La progression (ex. 2/5) apparaît dans la liste des tâches."] },
  task_edit: { title: "Modifier la tâche", body: "Les managers (et le créateur de la tâche) modifient titre, domaine, priorité, responsable et échéance. Chaque changement est consigné dans l'historique." },
  task_comments: { title: "Commentaires", body: "Posez des questions ou signalez l'avancement. Toute personne voyant la tâche peut commenter et joindre des fichiers." },
  task_history: { title: "Historique", body: "Journal automatique : qui a créé, attribué ou modifié la tâche, et quand." },
  files: { title: "Pièces jointes", body: "Ajoutez des fichiers PDF, DOCX, JPG ou PNG.", tips: ["Jusqu'à 5 fichiers et 4 Mo par envoi.", "Le type de fichier est vérifié ; les autres formats sont refusés."] },
  team_invite: { title: "Inviter", body: "Crée un lien personnel pour un nouveau partenaire. Choisissez le bon rôle : il détermine ce que la personne voit et modifie." },
  team_users: { title: "Comptes", body: "Utilisateurs actifs et leurs rôles. Désactivez les comptes devenus inutiles." },
  team_roles: { title: "Matrice des rôles", body: "Montre par rôle et par domaine si la personne peut consulter ou modifier." },
  team_audit: { title: "Journal d'audit", body: "Trace des actions importantes (connexions, invitations, modifications) pour la sécurité." },
};

export const infoEntry = (lang: Lang, k: string): Entry | null => (lang === "fr" ? FR : EN)[k] ?? null;
export const infoLabels = (lang: Lang) =>
  lang === "fr" ? { label: "Aide : que faire ici ?", close: "Fermer" } : { label: "Help: what can I do here?", close: "Close" };
