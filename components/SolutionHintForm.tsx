"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { MarkdownEditor } from "@/components/markdown/MarkdownEditor";
import {
  saveSolutionHintAction,
  type SolutionHintActionState
} from "@/lib/actions/proof-actions";
import { CONTENT_LIMITS } from "@/lib/content-limits";

const initialState: SolutionHintActionState = { error: null };

type Solution = {
  label: string;
  initialValue?: string;
  problemId: number;
  proofId: number;
  resetSignal: number;
};

type SolutionHintFormProps = {
  solutions: Solution[];
  initialProofId: number;
  labels: {
    solution: string;
    required: string;
    save: string;
    tooLong: string;
  };
};

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending}>{label}</button>;
}

export function SolutionHintForm({ initialProofId, solutions, labels }: SolutionHintFormProps) {
  const [selectedId, setSelectedId] = useState(initialProofId);
  const selected = solutions.find(solution => solution.proofId === selectedId) ?? solutions[0];
  if (!selected) return null;
  return (
    <>
      {solutions.length > 1 && (
        <label className="problem-hint-target grid gap-2">
          <span className="text-sm font-medium">{labels.solution}</span>
          <select value={selected.proofId} onChange={event => setSelectedId(Number(event.target.value))}>
            {solutions.map(solution => (
              <option key={solution.proofId} value={solution.proofId}>{solution.label}</option>
            ))}
          </select>
        </label>
      )}
      <HintEditor key={selected.proofId} solution={selected} labels={labels} />
    </>
  );
}

function HintEditor({ solution, labels }: { solution: Solution; labels: SolutionHintFormProps["labels"] }) {
  const { problemId, proofId, initialValue, resetSignal } = solution;
  const [state, formAction] = useActionState(
    saveSolutionHintAction.bind(null, problemId, proofId),
    initialState
  );
  const errorMessage = state.error === "required"
    ? labels.required
    : state.error === "too-long"
      ? labels.tooLong
      : null;

  return (
    <form action={formAction} className="grid gap-3">
      <MarkdownEditor
        name="bodyMarkdown"
        initialValue={initialValue}
        minHeight="8rem"
        lineNumbers={false}
        draftKey={`problem:${problemId}:proof:${proofId}:hint`}
        resetSignal={resetSignal}
        maxLength={CONTENT_LIMITS.discussionPost}
      />
      {errorMessage && <p className="form-error" role="alert">{errorMessage}</p>}
      <SubmitButton label={labels.save} />
    </form>
  );
}
