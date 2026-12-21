export type RecommendedProblemItem = {
  id: number; slug: string; title: string; titleHtml: string; bodyHtml: string;
  domain: string; difficulty: number | null; isExercise: boolean;
};
export type RecommendationBatchView = {
  id: string; expiresAt: number; language: string; items: RecommendedProblemItem[];
  customDifficulty: boolean;
};
export type RecommendationViewMode = "cards" | "reader";
export function recommendationRotationCopy(locale: string) {
  return locale === "fr" ? {
    refresh: "D’autres problèmes", refreshing: "Recherche…",
    difficulty: "Difficulté des recommandations", easier: "Plus faciles", harder: "Plus difficiles",
    automatic: "Revenir au réglage automatique",
    exhausted: "Pas d’autres suggestions pour le moment.",
    failed: "Impossible de renouveler les suggestions. Réessayez."
  } : {
    refresh: "Other problems", refreshing: "Finding problems…",
    difficulty: "Recommendation difficulty", easier: "Easier", harder: "Harder",
    automatic: "Reset to automatic",
    exhausted: "No other suggestions for now.",
    failed: "Could not refresh suggestions. Please try again."
  };
}
