export type RecommendedProblemItem = {
  id: number; slug: string; title: string; titleHtml: string; bodyHtml: string;
  domain: string; difficulty: number | null; isExercise: boolean;
};
export type RecommendationBatchView = {
  id: string; dateKey: string; language: string; items: RecommendedProblemItem[];
};
export type RecommendationViewMode = "cards" | "reader";
export function recommendationRotationCopy(locale: string) {
  return locale === "fr" ? {
    refresh: "D’autres problèmes", refreshing: "Recherche…",
    exhausted: "Pas d’autres suggestions pour le moment.",
    failed: "Impossible de renouveler les suggestions. Réessayez."
  } : {
    refresh: "Other problems", refreshing: "Finding problems…",
    exhausted: "No other suggestions for now.",
    failed: "Could not refresh suggestions. Please try again."
  };
}
