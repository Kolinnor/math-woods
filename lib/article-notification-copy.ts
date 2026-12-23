import type { NotificationType } from "@prisma/client";
import type { InterfaceLocale } from "./i18n/types.ts";

// Notification.title stores the event, body only ever stores a published title.
// A raw title may itself contain quotation marks, Markdown or LaTeX.
export const articleEventTypes = {
  invitation: "ARTICLE_COLLABORATION",
  draft: "ARTICLE_COLLABORATION",
  edit: "ARTICLE_COLLABORATION",
  contribution: "ARTICLE_COLLABORATION",
  translation: "ARTICLE_COLLABORATION",
  publication: "ARTICLE_PUBLISHED",
  comment: "ARTICLE_COMMENTED",
  correction: "ARTICLE_COMMENTED",
  review: "ARTICLE_REVIEWED",
  reopened: "ARTICLE_REVIEWED",
  hidden: "ARTICLE_REVIEWED",
  restored: "ARTICLE_REVIEWED",
  like: "ARTICLE_LIKED"
} as const satisfies Record<string, NotificationType>;

export type ArticleEvent = keyof typeof articleEventTypes;

export function articleNotificationCopy(
  notice: { title: string; body: string; reactionActorIds?: number[] },
  actor: string | null, locale: InterfaceLocale
) {
  const fr = locale === "fr";
  const who = actor || (fr ? "Un membre" : "Someone");
  const name = fr ? "« " + notice.body + " »" : "“" + notice.body + "”";
  const count = notice.reactionActorIds?.length ?? 0;
  function message(titleFr: string, bodyFr: string, titleEn: string, bodyEn: string) {
    return fr ? { title: titleFr, body: bodyFr } : { title: titleEn, body: bodyEn };
  }
  switch (notice.title) {
    case "invitation":
      return message("Invitation à collaborer", who + " vous invite à collaborer à une exploration.",
        "Invitation to collaborate", who + " invited you to collaborate on an exploration.");
    case "draft":
      return message("Brouillon modifié", who + " a modifié le brouillon de votre exploration.",
        "Draft updated", who + " edited the draft of your exploration.");
    case "edit":
      return message("Exploration modifiée", who + " a modifié votre exploration " + name + ".",
        "Exploration edited", who + " edited your exploration " + name + ".");
    case "contribution":
      return message("Contribution publiée", who + " a publié votre contribution à " + name + ".",
        "Contribution published", who + " published your contribution to " + name + ".");
    case "translation":
      return message("Nouvelle traduction", who + " a publié une traduction de votre exploration sous le titre " + name + ".",
        "New translation", who + " published a translation of your exploration titled " + name + ".");
    case "publication":
      return message("Nouvelle exploration", who + " a publié " + name + ".",
        "New exploration", who + " published " + name + ".");
    case "correction":
      return message("Correction proposée", who + " a proposé une correction pour " + name + ".",
        "Suggested correction", who + " suggested a correction to " + name + ".");
    case "comment":
      return message("Nouveau commentaire", who + " a commenté l’exploration " + name + ".",
        "New comment", who + " commented on the exploration " + name + ".");
    case "review":
      return message("Exploration relue", who + " a relu votre exploration " + name + ".",
        "Exploration reviewed", who + " reviewed your exploration " + name + ".");
    case "reopened":
      return message("Nouvelle relecture demandée", who + " a remis " + name + " au statut « Non relu ». La raison figure dans l’historique.",
        "New review requested", who + " marked " + name + " as unreviewed. See the history for the reason.");
    case "hidden":
      return message("Exploration masquée", who + " a masqué l’une de vos explorations.",
        "Exploration hidden", who + " hid one of your explorations.");
    case "restored":
      return message("Exploration rétablie", who + " a rétabli votre exploration " + name + ".",
        "Exploration restored", who + " restored your exploration " + name + ".");
    case "like":
      return count > 1
        ? message("Votre exploration a reçu des mentions « J’aime »", count + " personnes ont aimé " + name + ".",
          "Your exploration received likes", count + " people liked " + name + ".")
        : message("Votre exploration a reçu une mention « J’aime »", who + " a aimé " + name + ".",
          "Your exploration received a like", who + " liked " + name + ".");
    default:
      return message("Explorations", "Du nouveau dans vos explorations.", "Explorations", "There is an update to your explorations.");
  }
}
