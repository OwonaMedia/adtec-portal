import type { Lang } from "./i18n";

const TXT = {
  en: {
    newTask: "New task", create: "Create task", checklist: "Checklist", checklistHint: "Checklist items, one per line (optional)",
    addItem: "Add item", itemPh: "What needs to be done?", priority: "Priority", pr_low: "Low", pr_normal: "Normal", pr_high: "High",
    v_open: "Open", v_mine: "Mine", v_overdue: "Overdue", v_done: "Done", v_all: "All", allAreas: "All areas",
    assignTo: "Assign to", roleGroup: "Roles", personGroup: "People", unassigned: "Unassigned",
    overdue: "Overdue", doneBy: "Done by", createdBy: "Created by", markDone: "Mark as done", reopen: "Reopen",
    details: "Details", edit: "Edit task", history: "History", comments: "Comments", writeComment: "Write a comment…",
    send: "Send", noComments: "No comments yet.", back: "All tasks", progress: "Checklist", open: "open", late: "late",
    removeItem: "Remove", openTask: "Open",
    ev_created: "created the task", ev_status: "set the status to", ev_assign: "assigned to", ev_due: "set the due date to",
    ev_priority: "set the priority to", ev_unassigned: "removed the assignment", ev_nodue: "removed the due date",
    summaryOpen: "open", summaryOverdue: "overdue", summaryDone: "done",
    onlyManagers: "Only owner, site manager, architect, engineers and lawyer create tasks. You can comment and tick off tasks assigned to you.",
    requestedBy: "Requested by", requestNote: "Requests to others need a person or role to be assigned.",
    noAccess: "You can read this task but not change it.",
  },
  fr: {
    newTask: "Nouvelle tâche", create: "Créer la tâche", checklist: "Liste de contrôle", checklistHint: "Points de la liste, un par ligne (facultatif)",
    addItem: "Ajouter un point", itemPh: "Que faut-il faire ?", priority: "Priorité", pr_low: "Basse", pr_normal: "Normale", pr_high: "Haute",
    v_open: "Ouvertes", v_mine: "Les miennes", v_overdue: "En retard", v_done: "Terminées", v_all: "Toutes", allAreas: "Tous les domaines",
    assignTo: "Attribuer à", roleGroup: "Rôles", personGroup: "Personnes", unassigned: "Non attribuée",
    overdue: "En retard", doneBy: "Terminée par", createdBy: "Créée par", markDone: "Marquer comme terminée", reopen: "Rouvrir",
    details: "Détails", edit: "Modifier la tâche", history: "Historique", comments: "Commentaires", writeComment: "Écrire un commentaire…",
    send: "Envoyer", noComments: "Aucun commentaire.", back: "Toutes les tâches", progress: "Liste", open: "ouvertes", late: "en retard",
    removeItem: "Retirer", openTask: "Ouvrir",
    ev_created: "a créé la tâche", ev_status: "a mis le statut à", ev_assign: "a attribué à", ev_due: "a fixé l'échéance au",
    ev_priority: "a mis la priorité à", ev_unassigned: "a retiré l'attribution", ev_nodue: "a retiré l'échéance",
    summaryOpen: "ouvertes", summaryOverdue: "en retard", summaryDone: "terminées",
    onlyManagers: "Seuls le propriétaire, le conducteur de travaux, l'architecte, les ingénieurs et l'avocat créent des tâches. Vous pouvez commenter et cocher les tâches qui vous sont attribuées.",
    requestedBy: "Demandée par", requestNote: "Une demande à d'autres exige une personne ou un rôle.",
    noAccess: "Vous pouvez lire cette tâche mais pas la modifier.",
  },
} as const;

export const taskText = (lang: Lang) => TXT[lang];
export type TaskTxt = (typeof TXT)[Lang];
