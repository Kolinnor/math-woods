export function problemLikeNotificationCopy(count: number, problemTitle: string, actor: string | null, locale: "fr" | "en") {
  const total = Number.isSafeInteger(count) && count > 0 ? count : 1;
  if (locale === "fr") return {
    title: total === 1 ? "Votre problème a reçu un J’aime" : "Votre problème a reçu des J’aime",
    body: total === 1 ? (actor || "Quelqu’un") + " a aimé « " + problemTitle + " »." : total + " personnes ont aimé « " + problemTitle + " »."
  };
  return {
    title: total === 1 ? "Your problem received a like" : "Your problem received likes",
    body: total === 1 ? (actor || "Someone") + " liked “" + problemTitle + "”." : total + " people liked “" + problemTitle + "”."
  };
}
