import { parseContributionTaskKey, contributionTaskCopyKey } from "./contribution-tasks.ts";
import { en } from "./i18n/dictionaries/en.ts";
import { fr } from "./i18n/dictionaries/fr.ts";
import { contentEditNotificationCopy, parseEditNotificationPayload } from "./content-edit-notification-copy.ts";
import { problemLikeNotificationCopy } from "./problem-like-notification-copy.ts";
import { articleNotificationCopy } from "./article-notification-copy.ts";
import { ARTICLE_NOTIFICATION_TYPES } from "./notification-policy.ts";
import { NotificationType } from "@prisma/client";
import { forumNotificationCopy } from "./forum-policy.ts";
import { siteImprovementReminderCopy } from "./site-improvement-reminder-copy.ts";
import { localizeAchievementNotification } from "./achievement-copy.ts";
import type { InterfaceLocale } from "./i18n/types.ts";
import {
  USER_REGISTRATION_SUMMARY_KEY,
  userRegistrationSummaryCopy
} from "./user-registration-summary.ts";

type LocalizableNotification = {
  type: NotificationType;
  reactionActorIds?: number[];
  aggregationKey?: string | null;
  title: string;
  body: string;
  actor?: {
    username: string;
    displayName?: string | null;
  } | null;
  siteImprovementReview?: {
    improvement: { title: string };
  } | null;
};

type LocalizedNotification = { title: string; body: string };

type NotificationLocalizationContext = {
  recentRegistrationCount?: number;
};

const PROBLEM_FIELD_LABELS_FR: Record<string, string> = {
  title: "titre",
  language: "langue",
  statement: "énoncé",
  difficulty: "difficulté",
  domains: "domaines",
  origin: "origine",
  "origin chapter": "chapitre d’origine",
  "origin page": "page d’origine",
  "origin note": "note sur l’origine",
  visibility: "visibilité",
  "content type": "type de contenu",
  "conjecture status": "statut de conjecture",
  "problem styles": "styles du problème",
  "related-problems visibility": "visibilité des problèmes liés",
  "front page eligibility": "présence possible sur la page d’accueil",
  "publication status": "statut de publication",
  quality: "qualité",
  "verification mode": "mode de vérification",
  "verification prompt": "consigne de vérification",
  "verification answer": "réponse de vérification",
  "translation freshness": "actualité de la traduction",
  tags: "étiquettes",
  "spoiler tags": "étiquettes masquées",
  "related problems": "problèmes liés"
};

const STATUS_LABELS_FR: Record<string, string> = {
  draft: "brouillon",
  published: "publié",
  archived: "archivé",
  stub: "ébauche",
  reviewed: "relu",
  unreviewed: "non relu"
};

const REPORT_CATEGORY_FR: Record<string, string> = {
  "mathematical error": "une erreur mathématique",
  "incomplete argument": "un argument incomplet",
  "unclear explanation": "une explication peu claire",
  "irrelevant or inappropriate content": "du contenu hors sujet ou inapproprié",
  "other issue": "un autre problème"
};

function actorName(notification: LocalizableNotification) {
  return notification.actor?.displayName?.trim() || notification.actor?.username || null;
}

function textBefore(body: string, marker: string) {
  const index = body.indexOf(marker);
  return index > 0 ? body.slice(0, index).trim() : null;
}

function notificationActor(notification: LocalizableNotification, marker: string) {
  return actorName(notification) ?? textBefore(notification.body, marker) ?? "Quelqu’un";
}

function quotedValues(value: string) {
  return [...value.matchAll(/"([^"\r\n]+)"/g)].map((match) => match[1]);
}

function firstQuoted(value: string) {
  return quotedValues(value)[0] ?? null;
}

function trailingTextAfterQuotedSentence(value: string) {
  const boundary = value.indexOf('".');
  return boundary >= 0 ? value.slice(boundary + 2).trim() : "";
}

function trailingTextAfterDelivery(value: string) {
  const marker = '" with you.';
  const boundary = value.indexOf(marker);
  return boundary >= 0 ? value.slice(boundary + marker.length).trim() : "";
}

function translatedProblemFields(value: string) {
  return value
    .split(",")
    .map((field) => field.trim())
    .filter(Boolean)
    .map((field) => PROBLEM_FIELD_LABELS_FR[field.toLowerCase()] ?? field)
    .join(", ");
}

function translateEnglishDateWords(value: string) {
  const replacements: Record<string, string> = {
    Monday: "lundi",
    Tuesday: "mardi",
    Wednesday: "mercredi",
    Thursday: "jeudi",
    Friday: "vendredi",
    Saturday: "samedi",
    Sunday: "dimanche",
    January: "janvier",
    February: "février",
    March: "mars",
    April: "avril",
    May: "mai",
    June: "juin",
    July: "juillet",
    August: "août",
    September: "septembre",
    October: "octobre",
    November: "novembre",
    December: "décembre"
  };

  return Object.entries(replacements).reduce(
    (translated, [english, french]) => translated.replace(new RegExp(`\\b${english}\\b`, "g"), french),
    value
  );
}

function localizedProblemEdit(notification: LocalizableNotification): LocalizedNotification {
  const actor = notificationActor(notification, " edited ");
  const problemTitle = firstQuoted(notification.body);
  if (!problemTitle) return { title: "Problème modifié", body: notification.body };

  const tail = trailingTextAfterQuotedSentence(notification.body);
  const changedMatch = tail.match(/(?:^|\s)Changed: (.*?)(?:\. Summary: |\.$)/);
  const summaryMarker = tail.indexOf("Summary: ");
  const summary = summaryMarker >= 0 ? tail.slice(summaryMarker + "Summary: ".length).replace(/\.$/, "") : "";
  const details = [
    changedMatch?.[1] ? `Champs modifiés : ${translatedProblemFields(changedMatch[1])}.` : "",
    summary ? `Résumé : ${summary}.` : ""
  ].filter(Boolean);

  return {
    title: "Problème modifié",
    body: `${actor} a modifié « ${problemTitle} ».${details.length ? ` ${details.join(" ")}` : ""}`
  };
}

function localizedConceptEdit(notification: LocalizableNotification): LocalizedNotification {
  const sectionTitles: Record<string, string> = {
    "Concept history edited": "Histoire du concept modifiée",
    "Concept proofs edited": "Preuves du concept modifiées",
    "Concept history and proofs edited": "Histoire et preuves du concept modifiées"
  };
  if (sectionTitles[notification.title]) return {
    title: sectionTitles[notification.title],
    body: `${notificationActor(notification, " edited ")} a modifié « ${firstQuoted(notification.body) ?? "un concept"} ».`
  };
  const exerciseMatch = notification.body.match(/^(.+?) added exercise "([\s\S]+)" to concept "([\s\S]+)"\.$/);
  if (exerciseMatch) {
    return {
      title: "Exercice ajouté à votre concept",
      body: `${exerciseMatch[1]} a ajouté l’exercice « ${exerciseMatch[2]} » au concept « ${exerciseMatch[3]} ».`
    };
  }
  const conceptTitle = firstQuoted(notification.body);
  if (!conceptTitle) return { title: "Concept modifié", body: notification.body };

  if (notification.body.includes(" rolled back ")) {
    const actor = notificationActor(notification, " rolled back ");
    return { title: "Concept modifié", body: `${actor} a restauré une ancienne version de « ${conceptTitle} ».` };
  }

  const statusMatch = notification.body.match(/ changed "[\s\S]+" from ([a-z_]+) to ([a-z_]+)\.$/i);
  if (statusMatch) {
    const actor = notificationActor(notification, " changed ");
    const before = STATUS_LABELS_FR[statusMatch[1].toLowerCase()] ?? statusMatch[1].toLowerCase();
    const after = STATUS_LABELS_FR[statusMatch[2].toLowerCase()] ?? statusMatch[2].toLowerCase();
    return {
      title: "Statut du concept modifié",
      body: `${actor} a fait passer « ${conceptTitle} » du statut ${before} au statut ${after}.`
    };
  }

  const actor = notificationActor(notification, " edited ");
  return { title: "Concept modifié", body: `${actor} a modifié « ${conceptTitle} ».` };
}

function localizedSolutionReport(notification: LocalizableNotification): LocalizedNotification {
  const problemTitle = firstQuoted(notification.body);

  if (notification.title === "Potential issue reported on your solution") {
    const actor = notificationActor(notification, " reported a ");
    const category = notification.body.match(/ reported a (.*?) on your solution/)?.[1] ?? "other issue";
    const localizedCategory = REPORT_CATEGORY_FR[category] ?? `un problème de type « ${category} »`;
    return {
      title: "Un problème potentiel a été signalé dans votre solution",
      body: problemTitle
        ? `${actor} a signalé ${localizedCategory} dans votre solution à « ${problemTitle} ».`
        : `${actor} a signalé ${localizedCategory} dans votre solution.`
    };
  }

  const actor = notificationActor(notification, notification.body.includes(" marked ") ? " marked " : " reviewed ");
  if (notification.title === "Your solution report was addressed") {
    return {
      title: "Votre signalement a été pris en compte",
      body: problemTitle
        ? `${actor} a marqué votre signalement concernant « ${problemTitle} » comme traité.`
        : `${actor} a marqué votre signalement comme traité.`
    };
  }

  return {
    title: "Votre signalement a été examiné",
    body: problemTitle
      ? `${actor} a examiné puis classé votre signalement concernant « ${problemTitle} ».`
      : `${actor} a examiné puis classé votre signalement.`
  };
}

function localizedProblemDelivery(
  notification: LocalizableNotification,
  intent: "challenge" | "share"
): LocalizedNotification {
  const marker = intent === "challenge" ? " challenged you to solve " : " shared the problem ";
  const actor = notificationActor(notification, marker);
  const problemTitle = firstQuoted(notification.body);
  const personalMessage = intent === "challenge"
    ? trailingTextAfterQuotedSentence(notification.body)
    : trailingTextAfterDelivery(notification.body);
  const translated = intent === "challenge"
    ? `${actor} vous a mis au défi de résoudre « ${problemTitle ?? "ce problème"} ».`
    : `${actor} a partagé avec vous le problème « ${problemTitle ?? "problème partagé"} ».`;

  return {
    title: intent === "challenge" ? "Nouveau défi" : "Un problème a été partagé avec vous",
    body: `${translated}${personalMessage ? ` ${personalMessage}` : ""}`
  };
}

function localizedConceptShare(notification: LocalizableNotification): LocalizedNotification {
  const actor = notificationActor(notification, " shared the concept ");
  const conceptTitle = firstQuoted(notification.body);
  const personalMessage = trailingTextAfterDelivery(notification.body);

  return {
    title: "Un concept a été partagé avec vous",
    body: `${actor} a partagé avec vous le concept « ${conceptTitle ?? "concept partagé"} ».${personalMessage ? ` ${personalMessage}` : ""}`
  };
}

function localizedLibraryKind(body: string) {
  if (body.includes("historical milestone")) return "repère historique";
  if (body.includes("mathematician")) return "mathématicien";
  return "référence";
}

function dailyTaskCopy(notification: LocalizableNotification, locale: InterfaceLocale) {
  const task = parseContributionTaskKey(notification.title);
  const copy = locale === "fr" ? fr.contributionTasks : en.contributionTasks;
  const label = task ? copy.tasks[contributionTaskCopyKey(task)].title : copy.title;
  // Older alerts have no count. Keep the snapshot from delivery to avoid querying the queue on every page.
  const count = Number(notification.body);
  const body = task && Number.isSafeInteger(count) && count > 0 ? `${label} · ${copy.remaining(count)}` : label;
  return { title: copy.daily, body };
}

function localizeFrenchNotification(notification: LocalizableNotification): LocalizedNotification {
  const problemTitle = firstQuoted(notification.body);

  switch (notification.type) {
    case NotificationType.PROBLEM_LIKED:
      return problemLikeNotificationCopy(Number(notification.title), notification.body, actorName(notification), "fr");
    case NotificationType.FORUM_TOPIC_CREATED:
      return { title: "Nouveau sujet sur le forum", body: notification.body };
    case NotificationType.FORUM_REPLIED:
      return forumNotificationCopy(Math.max(1, Number.parseInt(notification.title, 10) || 1), notification.body, "fr");
    case NotificationType.PROBLEM_ATTEMPTED: {
      const actor = notificationActor(notification, " started working on ");
      return {
        title: "Quelqu’un travaille sur votre problème",
        body: problemTitle
          ? `${actor} a commencé à travailler sur « ${problemTitle} ».`
          : `${actor} a commencé à travailler sur votre problème.`
      };
    }
    case NotificationType.PROBLEM_SOLVED: {
      const actor = notificationActor(notification, " solved ");
      return {
        title: "Votre problème a été résolu",
        body: problemTitle ? `${actor} a résolu « ${problemTitle} ».` : `${actor} a résolu votre problème.`
      };
    }
    case NotificationType.PROBLEM_REVIEWED:
      return {
        title: "Votre problème a été relu",
        body: `${actorName(notification) ?? "Un membre"} a relu « ${notification.body} ».`
      };
    case NotificationType.CONCEPT_REVIEWED:
      return {
        title: "Votre concept a été relu",
        body: `${actorName(notification) ?? "Un membre"} a relu votre concept « ${notification.body} ».`
      };
    case NotificationType.PROBLEM_EDITED:
      return localizedProblemEdit(notification);
    case NotificationType.PROBLEM_EDIT_PROPOSED: {
      const actor = notificationActor(notification, " proposed changes to ");
      return {
        title: "Modification de problème proposée",
        body: problemTitle
          ? `${actor} a proposé des modifications pour « ${problemTitle} ».`
          : `${actor} a proposé une modification de problème.`
      };
    }
    case NotificationType.PROBLEM_EDIT_APPROVED:
      return {
        title: "Modification proposée approuvée",
        body: problemTitle
          ? `Vos modifications proposées pour « ${problemTitle} » sont maintenant publiques.`
          : "Vos modifications proposées sont maintenant publiques."
      };
    case NotificationType.PROBLEM_EDIT_REJECTED: {
      const reasonMarker = notification.body.indexOf(" were not accepted: ");
      const reason = reasonMarker >= 0 ? notification.body.slice(reasonMarker + " were not accepted: ".length) : "";
      return {
        title: "Modification proposée non retenue",
        body: `${problemTitle
          ? `Vos modifications proposées pour « ${problemTitle} » n’ont pas été retenues.`
          : "Vos modifications proposées n’ont pas été retenues."}${reason ? ` Motif : ${reason}` : ""}`
      };
    }
    case NotificationType.CONCEPT_EDIT_PROPOSED: {
      const actor = notificationActor(notification, " proposed changes to ");
      return {
        title: "Modification de concept proposée",
        body: problemTitle
          ? `${actor} a proposé des modifications pour « ${problemTitle} ».`
          : `${actor} a proposé une modification de concept.`
      };
    }
    case NotificationType.CONCEPT_EDIT_APPROVED:
      return {
        title: "Modification de concept approuvée",
        body: problemTitle
          ? `Vos modifications proposées pour « ${problemTitle} » sont maintenant publiques.`
          : "Vos modifications proposées sont maintenant publiques."
      };
    case NotificationType.CONCEPT_EDIT_REJECTED: {
      const reasonMarker = notification.body.indexOf(" were not accepted: ");
      const reason = reasonMarker >= 0 ? notification.body.slice(reasonMarker + " were not accepted: ".length) : "";
      return {
        title: "Modification de concept non retenue",
        body: `${problemTitle
          ? `Vos modifications proposées pour « ${problemTitle} » n’ont pas été retenues.`
          : "Vos modifications proposées n’ont pas été retenues."}${reason ? ` Motif : ${reason}` : ""}`
      };
    }
    case NotificationType.SOLUTION_EDITED:
    case NotificationType.LIBRARY_ENTRY_EDITED: {
      const payload = parseEditNotificationPayload(notification.body);
      return payload ? contentEditNotificationCopy(payload, "fr") : { title: notification.type === NotificationType.SOLUTION_EDITED ? "Votre solution a été modifiée" : "Fiche de la bibliothèque modifiée", body: notification.body };
    }
    case NotificationType.HINT_ADDED: {
      const actor = notificationActor(notification, " added a hint");
      return {
        title: "Nouvelle indication à votre problème",
        body: problemTitle ? `${actor} a ajouté une indication à « ${problemTitle} ».` : `${actor} a ajouté une indication.`
      };
    }
    case NotificationType.GUIDED_EXERCISE_ADDED: {
      const actor = notificationActor(notification, " added a guided exercise");
      return {
        title: "Nouvel exercice guidé sur votre problème",
        body: problemTitle
          ? `${actor} a ajouté un exercice guidé à « ${problemTitle} ».`
          : `${actor} a ajouté un exercice guidé.`
      };
    }
    case NotificationType.PROOF_ADDED: {
      if (notification.title === "Your solution was translated") {
        const actor = notificationActor(notification, " translated your solution");
        return {
          title: "Votre solution a été traduite",
          body: problemTitle
            ? `${actor} a traduit votre solution à « ${problemTitle} ».`
            : `${actor} a traduit votre solution.`
        };
      }
      const actor = notificationActor(notification, " added a solution");
      return { title: "Nouvelle solution à votre problème", body: `${actor} a ajouté une solution.` };
    }
    case NotificationType.SOLUTION_VOTED: {
      const actor = notificationActor(notification, " marked your solution ");
      return {
        title: "Votre solution a été jugée utile",
        body: problemTitle
          ? `${actor} a marqué votre solution à « ${problemTitle} » comme utile.`
          : `${actor} a marqué votre solution comme utile.`
      };
    }
    case NotificationType.SOLUTION_REPORTED:
      return localizedSolutionReport(notification);
    case NotificationType.DISCUSSION_POSTED: {
      if (notification.title === "New reply to your comment") {
        const actor = notificationActor(notification, " replied to your comment in ");
        return {
          title: "Nouvelle réponse à votre commentaire",
          body: problemTitle
            ? `${actor} a répondu à votre commentaire dans la discussion de « ${problemTitle} ».`
            : `${actor} a répondu à votre commentaire.`
        };
      }
      if (notification.title === "New message in a concept discussion you follow") {
        const actor = notificationActor(notification, " posted in the discussion of ");
        return {
          title: "Nouveau message dans une discussion de concept suivie",
          body: problemTitle
            ? `${actor} a publié un message dans la discussion du concept « ${problemTitle} ».`
            : `${actor} a publié un message dans une discussion de concept que vous suivez.`
        };
      }
      if (notification.title === "New message in a solution discussion you follow") {
        const actor = notificationActor(notification, " posted in the discussion of ");
        return {
          title: "Nouveau message dans une discussion de solution suivie",
          body: problemTitle
            ? `${actor} a publié un message dans la discussion d’une solution à « ${problemTitle} ».`
            : `${actor} a publié un message dans une discussion de solution que vous suivez.`
        };
      }
      if (notification.title === "New message about your solution") {
        const actor = notificationActor(notification, " commented on your solution to ");
        return {
          title: "Nouveau message au sujet de votre solution",
          body: problemTitle
            ? `${actor} a commenté votre solution à « ${problemTitle} ».`
            : `${actor} a commenté votre solution.`
        };
      }
      const actor = notificationActor(notification, " posted in the discussion of ");
      return {
        title: "Nouveau message de discussion",
        body: problemTitle
          ? `${actor} a publié un message dans la discussion de « ${problemTitle} ».`
          : `${actor} a publié un message dans une discussion que vous suivez.`
      };
    }
    case NotificationType.ACHIEVEMENT_UNLOCKED:
      return localizeAchievementNotification(notification, "fr");
    case NotificationType.VERIFICATION_REQUESTED: {
      const actor = notificationActor(notification, " requested verification for ");
      return {
        title: "Vérification d’une solution demandée",
        body: problemTitle
          ? `${actor} a demandé la vérification de sa réponse à « ${problemTitle} ».`
          : `${actor} a demandé la vérification d’une solution.`
      };
    }
    case NotificationType.VERIFICATION_MESSAGE: {
      const actor = notificationActor(notification, " replied about ");
      return {
        title: "Nouveau message de vérification",
        body: problemTitle
          ? `${actor} a répondu au sujet de « ${problemTitle} ».`
          : `${actor} a répondu dans une discussion de vérification.`
      };
    }
    case NotificationType.VERIFICATION_APPROVED:
      return {
        title: "Solution vérifiée",
        body: problemTitle
          ? `Votre réponse à « ${problemTitle} » a été acceptée.`
          : "Votre réponse a été acceptée."
      };
    case NotificationType.VERIFICATION_REJECTED:
      return {
        title: "Vérification de la solution refusée",
        body: problemTitle
          ? `Votre réponse à « ${problemTitle} » n’a pas encore été acceptée.`
          : "Votre réponse n’a pas encore été acceptée."
      };
    case NotificationType.SITE_ERROR_REPORTED:
      return { title: "Erreur du site signalée", body: notification.body };
    case NotificationType.USER_REGISTERED: {
      const actor = notificationActor(notification, " joined Math Woods");
      return { title: "Nouveau compte créé", body: `${actor} a rejoint Math Woods.` };
    }
    case NotificationType.PROBLEM_CREATED: {
      const actor = notificationActor(notification, " created ");
      if (notification.title === "New problem translation") {
        const titles = quotedValues(notification.body);
        const languageMatch = notification.body.match(/ in ([^".]+)(?: titled |\.)/);
        const language = languageMatch?.[1]?.trim().replace(/^English$/i, "anglais").replace(/^Français$/i, "français");
        return {
          title: "Nouvelle traduction d’un problème",
          body: `${actor} a créé une traduction de « ${titles[0] ?? "un problème"} »${language ? ` en ${language}` : ""}${titles[1] ? ` sous le titre « ${titles[1]} »` : ""}.`
        };
      }
      return {
        title: "Nouveau problème créé",
        body: problemTitle ? `${actor} a créé « ${problemTitle} ».` : `${actor} a créé un problème.`
      };
    }
    case NotificationType.PROBLEM_DELETED: {
      const actor = notificationActor(notification, " deleted ");
      return {
        title: "Problème supprimé",
        body: problemTitle ? `${actor} a supprimé « ${problemTitle} ».` : `${actor} a supprimé un problème.`
      };
    }
    case NotificationType.PROBLEM_ATTRIBUTION_TRANSFERRED: {
      const actor = notificationActor(notification, " transferred attribution of ");
      if (notification.title === "Problem attributed to you") {
        return {
          title: "Un problème vous a été attribué",
          body: problemTitle
            ? `${actor} vous a attribué « ${problemTitle} ».`
            : `${actor} vous a attribué un problème.`
        };
      }
      const targetName = notification.body.match(/ from you to (.+)\.$/)?.[1];
      return {
        title: "Attribution d’un problème transférée",
        body: problemTitle
          ? `${actor} a transféré l’attribution de « ${problemTitle} »${targetName ? ` à ${targetName}` : ""}.`
          : `${actor} a transféré l’attribution d’un problème.`
      };
    }
    case NotificationType.CONCEPT_CREATED: {
      if (notification.title === "New concept translation") {
        const actor = notificationActor(notification, " translated ");
        const titles = quotedValues(notification.body);
        const languageMatch = notification.body.match(/ into ([^".]+)(?: as |\.)/);
        const language = languageMatch?.[1]?.trim().replace(/^English$/i, "anglais").replace(/^Français$/i, "français");
        return {
          title: "Nouvelle traduction d’un concept",
          body: `${actor} a traduit « ${titles[0] ?? "un concept"} »${language ? ` en ${language}` : ""}${titles[1] ? ` sous le titre « ${titles[1]} »` : ""}.`
        };
      }
      const actor = notificationActor(notification, " created ");
      return {
        title: "Nouveau concept créé",
        body: problemTitle ? `${actor} a créé « ${problemTitle} ».` : `${actor} a créé un concept.`
      };
    }
    case NotificationType.CONCEPT_EDITED:
      return localizedConceptEdit(notification);
    case NotificationType.LIBRARY_ENTRY_SUBMITTED: {
      const actor = notificationActor(notification, " submitted a library ");
      const entryTitle = firstQuoted(notification.body);
      return {
        title: "Fiche de la bibliothèque à relire",
        body: `${actor} a envoyé ${localizedLibraryKind(notification.body) === "référence" ? "une" : "un"} ${localizedLibraryKind(notification.body)} en relecture${entryTitle ? ` : « ${entryTitle} »` : ""}.`
      };
    }
    case NotificationType.LIBRARY_ENTRY_PUBLISHED: {
      const reviewed = notification.title === "Library entry reviewed";
      const actor = notificationActor(notification, reviewed ? " reviewed your library " : " published your library ");
      const entryTitle = firstQuoted(notification.body);
      return {
        title: reviewed ? "Votre fiche de la bibliothèque a été relue" : "Votre fiche de la bibliothèque a été publiée",
        body: `${actor} a ${reviewed ? "relu" : "publié"} votre ${localizedLibraryKind(notification.body)}${entryTitle ? ` « ${entryTitle} »` : ""}.`
      };
    }
    case NotificationType.LIBRARY_ENTRY_CHANGES_REQUESTED: {
      const actor = notificationActor(notification, " requested changes to your library ");
      const entryTitle = firstQuoted(notification.body);
      const feedbackMarker = notification.body.indexOf(". Feedback: ");
      const feedback = feedbackMarker >= 0 ? notification.body.slice(feedbackMarker + ". Feedback: ".length) : "";
      return {
        title: "Modifications demandées sur votre fiche",
        body: `${actor} a demandé des modifications sur votre ${localizedLibraryKind(notification.body)}${entryTitle ? ` « ${entryTitle} »` : ""}.${feedback ? ` Retour : ${feedback}` : ""}`
      };
    }
    case NotificationType.CONTRIBUTION_REQUEST_CLAIMED: {
      const actor = notificationActor(notification, " started working on ");
      const request = firstQuoted(notification.body);
      const kind = notification.body.includes(" a concept request") ? "concept" : "problème";
      return {
        title: "Demande de contribution prise en charge",
        body: request
          ? `${actor} a commencé à travailler sur une demande de ${kind} : « ${request} ».`
          : `${actor} a pris en charge une demande de contribution.`
      };
    }
    case NotificationType.CONTRIBUTION_REQUEST_REMINDER: {
      const count = Number(notification.body.match(/You have (\d+) requests/)?.[1] ?? (notification.body.includes("one request") ? 1 : 0));
      const request = firstQuoted(notification.body);
      return {
        title: count === 1 ? "Rappel de demande de contribution" : "Rappel de demandes de contribution",
        body: count === 1
          ? `Vous avez une demande en cours${request ? ` : « ${request} ».` : "."}`
          : `Vous avez ${count || "plusieurs"} demandes en cours${request ? `, dont : « ${request} ».` : "."}`
      };
    }
    case NotificationType.FRIEND_REQUEST: {
      if (notification.title === "Friend request accepted") {
        const actor = notificationActor(notification, " accepted your friend request");
        return { title: "Demande d’ami acceptée", body: `${actor} a accepté votre demande d’ami.` };
      }
      const actor = notificationActor(notification, " sent you a friend request");
      return { title: "Nouvelle demande d’ami", body: `${actor} vous a envoyé une demande d’ami.` };
    }
    case NotificationType.CHAT_MESSAGE: {
      const actor = notificationActor(notification, " sent you a message");
      return { title: "Nouveau message", body: `${actor} vous a envoyé un message.` };
    }
    case NotificationType.PROBLEM_CHALLENGE:
      return localizedProblemDelivery(notification, "challenge");
    case NotificationType.PROBLEM_SHARED:
      return localizedProblemDelivery(notification, "share");
    case NotificationType.CONCEPT_SHARED:
      return localizedConceptShare(notification);
    case NotificationType.PROBLEM_OF_THE_DAY: {
      const date = notification.body.match(/ will be featured on (.+)\.$/)?.[1];
      return {
        title: "Votre problème a été sélectionné comme problème du jour",
        body: problemTitle
          ? `« ${problemTitle} » sera mis à l’honneur${date ? ` le ${translateEnglishDateWords(date)}` : ""}.`
          : notification.body
      };
    }
    case NotificationType.ARTICLE_PUBLISHED:
    case NotificationType.ARTICLE_COLLABORATION:
    case NotificationType.ARTICLE_COMMENTED:
    case NotificationType.ARTICLE_REVIEWED:
    case NotificationType.ARTICLE_LIKED:
      return articleNotificationCopy(notification, actorName(notification), "fr");
    case NotificationType.EXPLORATION_PUBLISHED: {
      const explorationTitle = notification.title.replace(/ was published$/, "");
      return {
        title: explorationTitle === notification.title ? "Exploration publiée" : `${explorationTitle} a été publiée`,
        body: "L’exploration est prête à être lue."
      };
    }
    case NotificationType.DAILY_CONTENT_TASK:
      return dailyTaskCopy(notification, "fr");
    case NotificationType.DAILY_CONCEPT_REVIEW:
      return {
        title: "Révision quotidienne d’un concept",
        body: problemTitle
          ? `Vous pouvez aider à améliorer Math Woods en relisant « ${problemTitle} ».`
          : "Vous pouvez aider à améliorer Math Woods en relisant ce concept."
      };
    case NotificationType.CONTEST_UPDATE:
      if (notification.title === "The results of your contest are available") {
        return {
          title: "Les résultats de votre concours sont disponibles",
          body: "Les résultats du concours auquel vous avez participé sont publiés. Découvrez les problèmes récompensés."
        };
      }
      if (notification.title === "You won the weekly contest") {
        return { title: "Vous avez remporté le concours hebdomadaire", body: "Votre problème a remporté le prix du concours hebdomadaire." };
      }
      if (notification.title === "Your problem received an honorable mention") {
        return { title: "Votre problème a reçu une mention honorable", body: "Les administrateurs ont mis en avant votre participation au concours." };
      }
      if (notification.title === "A new weekly contest has begun") {
        return { title: "Un nouveau concours hebdomadaire a commencé", body: notification.body };
      }
      if (notification.title === "The weekly contest ends today") {
        return { title: "Le concours hebdomadaire se termine aujourd’hui", body: "Vous pouvez encore modifier le problème proposé jusqu’à la fin de la journée, heure de Paris." };
      }
      return { title: "Actualité du concours hebdomadaire", body: notification.body };
    case NotificationType.TRUSTED_USER_CANDIDATE: {
      const actor = actorName(notification) ?? textBefore(notification.body, " has reached ") ?? "Cet utilisateur";
      const reputation = notification.body.match(/ has reached (\d+) reputation/)?.[1];
      return {
        title: "Proposition d’utilisateur de confiance",
        body: `${actor} a atteint${reputation ? ` ${reputation} points de` : " le seuil de"} réputation. Voulez-vous lui accorder le statut d’utilisateur de confiance ?`
      };
    }
    case NotificationType.TRUSTED_USER_PROMOTED:
      return {
        title: "Vous êtes désormais un utilisateur de confiance",
        body: "Vous avez maintenant accès aux outils de contribution et de modération réservés aux utilisateurs de confiance."
      };
    case NotificationType.SITE_IMPROVEMENT_REMINDER:
      return {
        title: "Rappel des améliorations du site",
        body: "Consultez la liste des améliorations du site restant à faire."
      };
    case NotificationType.SITE_IMPROVEMENT_COMPLETED: {
      const improvementTitle = notification.siteImprovementReview?.improvement.title ?? problemTitle;
      return {
        title: "Votre suggestion a bien été prise en compte",
        body: improvementTitle
          ? `« ${improvementTitle} » est prête à être testée. Vérifiez que tout fonctionne comme prévu, puis confirmez lorsque vous êtes satisfait.`
          : notification.body
      };
    }
    case NotificationType.ANNOUNCEMENT_COMMENTED: {
      const actor = notificationActor(notification, " commented on ");
      return {
        title: "Nouveau commentaire sur votre annonce",
        body: problemTitle
          ? `${actor} a commenté « ${problemTitle} ».`
          : `${actor} a commenté votre annonce.`
      };
    }
  }
}

export function localizeNotification(
  notification: LocalizableNotification,
  locale: InterfaceLocale,
  context: NotificationLocalizationContext = {}
) {
  if (locale === "en" && notification.type === NotificationType.DAILY_CONTENT_TASK) {
    return dailyTaskCopy(notification, locale);
  }
  if (locale === "en" && ARTICLE_NOTIFICATION_TYPES.includes(notification.type)) {
    return articleNotificationCopy(notification, actorName(notification), locale);
  }
  if (notification.type === NotificationType.SOLUTION_EDITED || notification.type === NotificationType.LIBRARY_ENTRY_EDITED) {
    const payload = parseEditNotificationPayload(notification.body);
    if (payload) return contentEditNotificationCopy(payload, locale);
  }
  if (notification.type === NotificationType.PROBLEM_LIKED) {
    return problemLikeNotificationCopy(Number(notification.title), notification.body, actorName(notification), locale);
  }
  if (locale === "en" && (notification.type === NotificationType.PROBLEM_REVIEWED || notification.type === NotificationType.CONCEPT_REVIEWED)) {
    const prefix = notification.type === NotificationType.CONCEPT_REVIEWED ? "your concept " : "";
    return {
      title: notification.title,
      body: `${actorName(notification) ?? "Someone"} reviewed ${prefix}“${notification.body}”.`
    };
  }
  if (notification.type === NotificationType.FORUM_TOPIC_CREATED) {
    return { title: locale === "fr" ? "Nouveau sujet sur le forum" : "New forum topic", body: notification.body };
  }
  if (notification.type === NotificationType.FORUM_REPLIED) {
    return forumNotificationCopy(Math.max(1, Number.parseInt(notification.title, 10) || 1), notification.body, locale);
  }
  if (
    notification.type === NotificationType.USER_REGISTERED
    && notification.aggregationKey === USER_REGISTRATION_SUMMARY_KEY
  ) {
    const storedCount = Number.parseInt(notification.title, 10);
    return userRegistrationSummaryCopy(
      locale,
      context.recentRegistrationCount ?? (Number.isFinite(storedCount) ? storedCount : 0)
    );
  }

  if (notification.type === NotificationType.ACHIEVEMENT_UNLOCKED) {
    return localizeAchievementNotification(notification, locale);
  }

  if (notification.type === NotificationType.SITE_IMPROVEMENT_REMINDER) {
    const count = Number.parseInt(notification.title, 10);
    if (Number.isFinite(count) && count >= 0) return siteImprovementReminderCopy(count, locale);
  }

  if (notification.type === NotificationType.SITE_IMPROVEMENT_COMPLETED) {
    const improvementTitle = notification.siteImprovementReview?.improvement.title;
    if (improvementTitle) {
      return locale === "fr"
        ? localizeFrenchNotification(notification)
        : {
            title: "Your suggestion has been implemented",
            body: `"${improvementTitle}" is ready to test. Check that it works as expected, then confirm when you are satisfied.`
          };
    }
  }

  return locale === "fr"
    ? localizeFrenchNotification(notification)
    : { title: notification.title, body: notification.body };
}
