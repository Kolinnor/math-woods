export type EditedContentKind = "mathematician" | "reference" | "milestone" | "solution";
export type EditNotificationPayload = { kind: EditedContentKind; actorName: string; contentTitle: string };

export function contentEditNotificationCopy(input: EditNotificationPayload, locale: string) {
  const fr = locale === "fr";
  const labels = {
    mathematician: ["Fiche de mathématicien modifiée", "Mathematician page edited"],
    reference: ["Référence modifiée", "Reference edited"],
    milestone: ["Repère historique modifié", "Historical milestone edited"],
    solution: ["Votre solution a été modifiée", "Your solution was edited"]
  };
  return {
    title: labels[input.kind][fr ? 0 : 1],
    body: input.kind === "solution"
      ? fr ? `${input.actorName} a modifié votre solution du problème « ${input.contentTitle} ».`
        : `${input.actorName} edited your solution to "${input.contentTitle}".`
      : fr ? `${input.actorName} a modifié la fiche « ${input.contentTitle} ».`
        : `${input.actorName} edited the page "${input.contentTitle}".`
  };
}

export function parseEditNotificationPayload(body: string): EditNotificationPayload | null {
  try {
    const data = JSON.parse(body);
    return data && ["mathematician", "reference", "milestone", "solution"].includes(data.kind)
      && typeof data.actorName === "string" && typeof data.contentTitle === "string" ? data : null;
  } catch { return null; }
}

export function conceptEditNotificationTitle(fields: readonly string[]) {
  const history = fields.some(field => ["historyMarkdown", "historyEnabled", "historySpoiler"].includes(field));
  const proofs = fields.includes("proofs");
  return history && proofs ? "Concept history and proofs edited"
    : history ? "Concept history edited" : proofs ? "Concept proofs edited" : "Concept edited";
}
