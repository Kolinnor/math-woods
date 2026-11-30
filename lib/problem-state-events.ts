import type { ProblemBrowserOperation, ProblemBrowserResult, ProblemBrowserState } from "./problem-browser-state";

export const PROBLEM_STATE_CHANGED_EVENT = "mw:problem-state-changed";

export type ProblemStateChange = {
  translationGroupId: string;
  source: string;
  operation: ProblemBrowserOperation;
  pending: boolean;
  state?: ProblemBrowserState;
};

const pendingGroups = new Set<string>();

export function isProblemStatePending(groupId: string) {
  return pendingGroups.has(groupId);
}

function announce(detail: ProblemStateChange) {
  window.dispatchEvent(new CustomEvent<ProblemStateChange>(PROBLEM_STATE_CHANGED_EVENT, { detail }));
}

/** One mutation per translation family, shared by the reader and the rows below it. */
export async function updateProblemBrowserState({
  problemId, translationGroupId, operation, source, optimistic, rollback
}: {
  problemId: number;
  translationGroupId: string;
  operation: ProblemBrowserOperation;
  source: string;
  optimistic?: () => void;
  rollback?: () => void;
}): Promise<ProblemBrowserResult | null> {
  if (pendingGroups.has(translationGroupId)) return null;
  pendingGroups.add(translationGroupId);
  announce({ translationGroupId, source, operation, pending: true });
  let state: ProblemBrowserState | undefined;
  try {
    optimistic?.();
    const response = await fetch(`/api/problems/${problemId}/browser-state`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation })
    });
    if (!response.ok) throw new Error("Problem state update failed.");
    const result = await response.json() as ProblemBrowserResult;
    if (!result.state || result.state.translationGroupId !== translationGroupId) throw new Error("Invalid problem state.");
    state = result.state;
    return result;
  } catch (error) {
    rollback?.();
    throw error;
  } finally {
    pendingGroups.delete(translationGroupId);
    announce({ translationGroupId, source, operation, pending: false, state });
  }
}
