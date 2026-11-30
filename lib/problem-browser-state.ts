export type ProblemBrowserState = {
  translationGroupId: string;
  solved: boolean;
  attempted: boolean;
  favorite: boolean;
  favoriteCount: number;
};

export type ProblemBrowserOperation = "solve" | "unsolve" | "attempt" | "unattempt" | "favorite";

export type ProblemBrowserResult = { likePrompt?: boolean; state: ProblemBrowserState };
