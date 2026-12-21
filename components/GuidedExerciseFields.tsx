"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { MarkdownEditor } from "@/components/markdown/MarkdownEditor";
import {
  GUIDED_EXERCISE_MAX_QUESTIONS,
  GUIDED_INTRO_FIELD,
  GUIDED_QUESTION_KEY_FIELD,
  guidedAnswerField,
  guidedHintField,
  guidedPromptField
} from "@/lib/guided-exercise-fields";

export type GuidedExerciseFieldsInitial = {
  introMarkdown?: string | null;
  questions: { promptMarkdown: string; hintMarkdown?: string | null; answerMarkdown?: string | null }[];
};

const LABELS = {
  fr: {
    intro: "Introduction (facultatif)",
    question: (n: number) => `Question ${n}`,
    prompt: "Énoncé de la question",
    hint: "Indication (facultatif)",
    answer: "Réponse (facultatif)",
    add: "Ajouter une question",
    remove: "Retirer la question",
    up: "Monter",
    down: "Descendre",
    required: "Écrivez au moins une question : sans elle, le problème ne peut pas être mis en ligne.",
    emptyQuestion: "Chaque question doit avoir un énoncé : complétez-la ou retirez-la."
  },
  en: {
    intro: "Introduction (optional)",
    question: (n: number) => `Question ${n}`,
    prompt: "Question statement",
    hint: "Hint (optional)",
    answer: "Answer (optional)",
    add: "Add a question",
    remove: "Remove question",
    up: "Move up",
    down: "Move down",
    required: "Write at least one question: the problem cannot be published without it.",
    emptyQuestion: "Every question needs a statement: fill it in or remove it."
  }
};

type Item = {
  key: string;
  // Frozen at mount: editors must not receive changing initial values (docs/editor-regressions.md).
  initial: { prompt: string; hint: string; answer: string };
};

export function GuidedExerciseFields({
  initial,
  locale
}: {
  initial?: GuidedExerciseFieldsInitial;
  locale: string;
}) {
  const t = locale.startsWith("fr") ? LABELS.fr : LABELS.en;
  const counter = useRef(0);
  const nextKey = () => `q${Date.now().toString(36)}${(counter.current++).toString(36)}`;
  const [items, setItems] = useState<Item[]>(() => {
    const questions = initial?.questions.length ? initial.questions : [{ promptMarkdown: "" }];
    return questions.map((question) => ({
      key: nextKey(),
      initial: {
        prompt: question.promptMarkdown,
        hint: question.hintMarkdown ?? "",
        answer: question.answerMarkdown ?? ""
      }
    }));
  });

  // Latest prompt Markdown per question, only used to validate before submitting.
  const [prompts, setPrompts] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.map((item) => [item.key, item.initial.prompt]))
  );
  const [showRequired, setShowRequired] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);
  const isEmpty = (key: string) => !(prompts[key] ?? "").trim();
  const hasQuestion = items.some((item) => !isEmpty(item.key));
  const isValid = hasQuestion && items.every((item) => !isEmpty(item.key));
  const errorMessage = !hasQuestion ? t.required : t.emptyQuestion;

  const move = (index: number, delta: number) =>
    setItems((current) => {
      const next = [...current];
      const [item] = next.splice(index, 1);
      next.splice(index + delta, 0, item);
      return next;
    });

  return (
    <div className="guided-fields">
      <div className="guided-fields-label">
        <span>{t.intro}</span>
        <MarkdownEditor
          name={GUIDED_INTRO_FIELD}
          initialValue={initial?.introMarkdown ?? ""}
          minHeight="4rem"
          lineNumbers={false}
        />
      </div>

      {/* Native constraint validation blocks every submit path until one question is written. */}
      <input
        className="guided-fields-guard"
        required
        value={isValid ? "ok" : ""}
        onChange={() => undefined}
        tabIndex={-1}
        aria-hidden="true"
        onInvalid={(event) => {
          event.preventDefault();
          setShowRequired(true);
          listRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        }}
      />

      <ol ref={listRef} className="guided-fields-list">
        {items.map((item, index) => (
          <li key={item.key} className={`guided-fields-question${showRequired && isEmpty(item.key) ? " missing" : ""}`}>
            <input type="hidden" name={GUIDED_QUESTION_KEY_FIELD} value={item.key} />
            <div className="guided-fields-question-head">
              <span className="guided-step-number" aria-hidden="true">{index + 1}</span>
              <strong>{t.question(index + 1)}</strong>
              <span className="guided-fields-tools">
                <button type="button" className="icon-button secondary" aria-label={t.up} title={t.up}
                  disabled={index === 0} onClick={() => move(index, -1)}>
                  <ArrowUp size={15} aria-hidden="true" />
                </button>
                <button type="button" className="icon-button secondary" aria-label={t.down} title={t.down}
                  disabled={index === items.length - 1} onClick={() => move(index, 1)}>
                  <ArrowDown size={15} aria-hidden="true" />
                </button>
                <button type="button" className="icon-button secondary" aria-label={t.remove} title={t.remove}
                  disabled={items.length === 1}
                  onClick={() => setItems((current) => current.filter((other) => other.key !== item.key))}>
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </span>
            </div>
            <div className="guided-fields-label">
              <span>{t.prompt}</span>
              <MarkdownEditor name={guidedPromptField(item.key)} initialValue={item.initial.prompt}
                minHeight="4.5rem" lineNumbers={false}
                onValueChange={(value) => setPrompts((current) => ({ ...current, [item.key]: value }))} />
            </div>
            <div className="guided-fields-pair">
              <div className="guided-fields-label">
                <span>{t.hint}</span>
                <MarkdownEditor name={guidedHintField(item.key)} initialValue={item.initial.hint}
                  minHeight="3.5rem" lineNumbers={false} />
              </div>
              <div className="guided-fields-label">
                <span>{t.answer}</span>
                <MarkdownEditor name={guidedAnswerField(item.key)} initialValue={item.initial.answer}
                  minHeight="3.5rem" lineNumbers={false} />
              </div>
            </div>
          </li>
        ))}
      </ol>

      {showRequired && !isValid && (
        <p className="guided-fields-error" role="alert">{errorMessage}</p>
      )}

      {items.length < GUIDED_EXERCISE_MAX_QUESTIONS && (
        <button
          type="button"
          className="secondary guided-fields-add"
          onClick={() =>
            setItems((current) => [...current, { key: nextKey(), initial: { prompt: "", hint: "", answer: "" } }])
          }
        >
          <Plus size={16} aria-hidden="true" />
          {t.add}
        </button>
      )}
    </div>
  );
}
