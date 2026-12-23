"use client";

import { ChevronDown, Eye, EyeOff, Lightbulb, ListOrdered, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { GuidedExerciseFields } from "@/components/GuidedExerciseFields";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { UserAvatar } from "@/components/UserAvatar";
import { displayNameForUser } from "@/lib/user-display";
import {
  changeGuidedExerciseAuthorAction,
  createGuidedExerciseAction,
  deleteGuidedExerciseAction,
  updateGuidedExerciseAction
} from "@/lib/actions/guided-exercise-actions";

const LABELS = {
  fr: {
    title: "Sous forme d'exercice guidé",
    subtitle: "Le problème découpé en questions intermédiaires qui mènent pas à pas à la démonstration.",
    count: (n: number) => (n > 1 ? `${n} exercices` : `${n} exercice`),
    tab: (i: number) => `Exercice ${i}`,
    by: "par",
    deletedUser: "utilisateur supprimé",
    questions: (n: number) => (n > 1 ? `${n} questions` : `${n} question`),
    hint: "Indication",
    answer: "Réponse",
    hideHint: "Masquer l'indication",
    hideAnswer: "Masquer la réponse",
    revealAll: "Afficher toutes les réponses",
    hideAll: "Masquer toutes les réponses",
    first: "Proposer un exercice guidé",
    propose: "Proposer un autre exercice guidé",
    edit: "Modifier",
    save: "Enregistrer",
    publish: "Publier l'exercice guidé",
    cancel: "Annuler",
    delete: "Supprimer cet exercice",
    confirmDelete: "Supprimer définitivement cet exercice guidé ?",
    changeAuthor: "Changer la personne qui a proposé cet exercice",
    searchUser: "Rechercher un utilisateur…",
    searching: "Recherche…",
    noUser: "Aucun utilisateur trouvé.",
    confirmAuthor: (name: string) => `Attribuer cet exercice guidé à ${name} ?`
  },
  en: {
    title: "As a guided exercise",
    subtitle: "The problem split into intermediate questions leading step by step to the proof.",
    count: (n: number) => (n > 1 ? `${n} exercises` : `${n} exercise`),
    tab: (i: number) => `Exercise ${i}`,
    by: "by",
    deletedUser: "deleted user",
    questions: (n: number) => (n > 1 ? `${n} questions` : `${n} question`),
    hint: "Hint",
    answer: "Answer",
    hideHint: "Hide hint",
    hideAnswer: "Hide answer",
    revealAll: "Show all answers",
    hideAll: "Hide all answers",
    first: "Suggest a guided exercise",
    propose: "Suggest another guided exercise",
    edit: "Edit",
    save: "Save",
    publish: "Publish the guided exercise",
    cancel: "Cancel",
    delete: "Delete this exercise",
    confirmDelete: "Permanently delete this guided exercise?",
    changeAuthor: "Change who proposed this exercise",
    searchUser: "Search for a user…",
    searching: "Searching…",
    noUser: "No user found.",
    confirmAuthor: (name: string) => `Credit this guided exercise to ${name}?`
  }
};
type Labels = (typeof LABELS)["fr"];

export type GuidedExerciseView = {
  id: number;
  author: {
    username: string;
    displayName: string | null;
    profileSlug: string;
    avatarUrl: string | null;
    avatarBackground: string | null;
  } | null;
  introMarkdown: string | null;
  introHtml: string | null;
  canEdit: boolean;
  questions: {
    promptMarkdown: string;
    promptHtml: string;
    hintMarkdown: string | null;
    hintHtml: string | null;
    answerMarkdown: string | null;
    answerHtml: string | null;
  }[];
};

type Props = {
  problemId: number;
  exercises: GuidedExerciseView[];
  locale: string;
  canAdd: boolean;
  canChangeAuthor: boolean;
  initialExerciseId?: number | null;
};

export function GuidedExercises({ problemId, exercises, locale, canAdd, canChangeAuthor, initialExerciseId }: Props) {
  const t = locale.startsWith("fr") ? LABELS.fr : LABELS.en;
  const initialIndex = Math.max(0, exercises.findIndex((exercise) => exercise.id === initialExerciseId));
  const [active, setActive] = useState(initialIndex);
  const [mode, setMode] = useState<"view" | "edit" | "new">("view");
  const exercise = exercises[Math.min(active, exercises.length - 1)];

  return (
    <details className="guided-exercises zen-hide" id="guided-exercises" open={initialExerciseId != null || undefined}>
      <summary className="guided-exercises-summary">
        <span className="guided-exercises-icon" aria-hidden="true">
          <ListOrdered size={22} />
        </span>
        <span className="guided-exercises-heading">
          <strong>{t.title}</strong>
          <small>{t.subtitle}</small>
        </span>
        <span className="guided-exercises-count">{t.count(exercises.length)}</span>
        <ChevronDown className="guided-exercises-chevron" size={20} aria-hidden="true" />
      </summary>

      <div className="guided-exercises-body">
        {mode === "new" ? (
          <form action={createGuidedExerciseAction.bind(null, problemId)} className="guided-exercise-form">
            <GuidedExerciseFields locale={locale} />
            <div className="guided-exercise-form-actions">
              <button type="submit">{t.publish}</button>
              <button type="button" className="secondary" onClick={() => setMode("view")}>{t.cancel}</button>
            </div>
          </form>
        ) : (
          <>
            {!exercise && canAdd && (
              <button type="button" className="secondary guided-exercises-propose" onClick={() => setMode("new")}>
                <Plus size={16} aria-hidden="true" />
                {t.first}
              </button>
            )}
            <div className="guided-exercises-tabs" role="tablist">
              {exercises.map((item, index) => {
                const select = () => {
                  setActive(index);
                  setMode("view");
                };
                return (
                  <div
                    key={item.id}
                    role="tab"
                    tabIndex={0}
                    aria-selected={index === active}
                    className={`guided-exercises-tab${index === active ? " active" : ""}`}
                    onClick={select}
                    onKeyDown={(event) => {
                      if (event.target !== event.currentTarget) return;
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        select();
                      }
                    }}
                  >
                    <strong className="guided-exercises-tab-title">{t.tab(index + 1)}</strong>
                    <span className="guided-exercises-tab-author">
                      <span>{t.by}</span>
                      <GuidedExerciseAuthor
                        exerciseId={item.id}
                        author={item.author}
                        canChange={canChangeAuthor}
                        labels={t}
                      />
                    </span>
                    <span className="guided-exercises-tab-count">{t.questions(item.questions.length)}</span>
                  </div>
                );
              })}
            </div>

            {exercise && (mode === "edit" && exercise.canEdit ? (
              <form action={updateGuidedExerciseAction.bind(null, exercise.id)} className="guided-exercise-form">
                <GuidedExerciseFields key={exercise.id} locale={locale} initial={exercise} />
                <div className="guided-exercise-form-actions">
                  <button type="submit">{t.save}</button>
                  <button type="button" className="secondary" onClick={() => setMode("view")}>{t.cancel}</button>
                  {exercises.length > 1 && (
                    <button
                      type="submit"
                      className="danger guided-exercise-delete"
                      formAction={deleteGuidedExerciseAction.bind(null, exercise.id)}
                      formNoValidate
                      onClick={(event) => {
                        if (!window.confirm(t.confirmDelete)) event.preventDefault();
                      }}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                      {t.delete}
                    </button>
                  )}
                </div>
              </form>
            ) : (
              <GuidedExercisePanel
                key={exercise.id}
                exercise={exercise}
                labels={t}
                onEdit={() => setMode("edit")}
                footerStart={
                  canAdd ? (
                    <button type="button" className="secondary guided-exercises-propose" onClick={() => setMode("new")}>
                      <Plus size={16} aria-hidden="true" />
                      {t.propose}
                    </button>
                  ) : null
                }
              />
            ))}
          </>
        )}
      </div>
    </details>
  );
}

function GuidedExercisePanel({
  exercise,
  labels: t,
  onEdit,
  footerStart
}: {
  exercise: GuidedExerciseView;
  labels: Labels;
  onEdit: () => void;
  footerStart?: ReactNode;
}) {
  const [openHints, setOpenHints] = useState<Set<number>>(new Set());
  const [openAnswers, setOpenAnswers] = useState<Set<number>>(new Set());
  const answerable = exercise.questions.flatMap((q, i) => (q.answerHtml ? [i] : []));
  const allOpen = answerable.length > 0 && answerable.every((i) => openAnswers.has(i));

  const toggle = (setter: typeof setOpenHints, questionIndex: number) =>
    setter((current) => {
      const next = new Set(current);
      if (next.has(questionIndex)) next.delete(questionIndex);
      else next.add(questionIndex);
      return next;
    });

  return (
    <div className="guided-exercise" role="tabpanel">
      {exercise.introHtml && (
        <div className="guided-exercise-intro">
          <MarkdownBlock html={exercise.introHtml} />
        </div>
      )}

      <ol className="guided-exercise-steps">
        {exercise.questions.map((question, questionIndex) => {
          const hintOpen = openHints.has(questionIndex);
          const answerOpen = openAnswers.has(questionIndex);
          return (
            <li key={questionIndex} className={`guided-step${answerOpen ? " answered" : ""}`}>
              <span className="guided-step-number" aria-hidden="true">
                {questionIndex + 1}
              </span>
              <div className="guided-step-content">
                <MarkdownBlock html={question.promptHtml} />
                {(question.hintHtml || question.answerHtml) && (
                  <div className="guided-step-actions">
                    {question.hintHtml && (
                      <button
                        type="button"
                        className={`guided-chip hint${hintOpen ? " on" : ""}`}
                        aria-expanded={hintOpen}
                        onClick={() => toggle(setOpenHints, questionIndex)}
                      >
                        <Lightbulb size={14} aria-hidden="true" />
                        {hintOpen ? t.hideHint : t.hint}
                      </button>
                    )}
                    {question.answerHtml && (
                      <button
                        type="button"
                        className={`guided-chip answer${answerOpen ? " on" : ""}`}
                        aria-expanded={answerOpen}
                        onClick={() => toggle(setOpenAnswers, questionIndex)}
                      >
                        <Eye size={14} aria-hidden="true" />
                        {answerOpen ? t.hideAnswer : t.answer}
                      </button>
                    )}
                  </div>
                )}
                {hintOpen && question.hintHtml && (
                  <div className="guided-reveal hint">
                    <MarkdownBlock html={question.hintHtml} />
                  </div>
                )}
                {answerOpen && question.answerHtml && (
                  <div className="guided-reveal answer">
                    <MarkdownBlock html={question.answerHtml} />
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      <div className="guided-exercise-footer">
        {footerStart}
        <span className="guided-exercise-tools">
          {answerable.length > 0 && (
            <button
              type="button"
              className="guided-exercise-link"
              onClick={() => setOpenAnswers(allOpen ? new Set() : new Set(answerable))}
            >
              {allOpen ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
              {allOpen ? t.hideAll : t.revealAll}
            </button>
          )}
          {exercise.canEdit && (
            <button type="button" className="guided-exercise-link" onClick={onEdit}>
              <Pencil size={14} aria-hidden="true" />
              {t.edit}
            </button>
          )}
        </span>
      </div>
    </div>
  );
}

type SuggestedUser = { avatarBackground: string | null; avatarUrl: string | null; name: string; profileSlug: string };

function GuidedExerciseAuthor({
  exerciseId,
  author,
  canChange,
  labels: t
}: {
  exerciseId: number;
  author: GuidedExerciseView["author"];
  canChange: boolean;
  labels: Labels;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState<SuggestedUser[]>([]);
  const [searching, setSearching] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const targetRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (!open || trimmed.length < 2) {
      setUsers([]);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    const timeoutId = window.setTimeout(async () => {
      setSearching(true);
      try {
        const response = await fetch(`/api/users/suggest?q=${encodeURIComponent(trimmed)}&includeSelf=1`, {
          cache: "no-store",
          signal: controller.signal
        });
        const data = response.ok ? ((await response.json()) as { users?: SuggestedUser[] }) : {};
        if (!controller.signal.aborted) {
          setUsers((data.users ?? []).filter((user) => user.profileSlug !== author?.profileSlug));
        }
      } catch {
        if (!controller.signal.aborted) setUsers([]);
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 180);
    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [author?.profileSlug, open, query]);

  const name = author ? displayNameForUser(author) : t.deletedUser;
  const identity = (
    <>
      {author && <UserAvatar user={author} size="xs" />}
      <span>{name}</span>
    </>
  );

  if (!canChange) {
    return <span className="guided-exercise-author user-name-with-avatar">{identity}</span>;
  }

  return (
    <span
      className="guided-exercise-author-picker"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        className="guided-exercise-author user-name-with-avatar editable"
        title={t.changeAuthor}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        {identity}
        <Pencil size={12} aria-hidden="true" />
      </button>
      {open && (
        <form
          ref={formRef}
          action={changeGuidedExerciseAuthorAction.bind(null, exerciseId)}
          className="guided-author-popover"
        >
          <input ref={targetRef} type="hidden" name="targetProfileSlug" />
          <div className="guided-author-popover-head">
            <strong>{t.changeAuthor}</strong>
            <button type="button" className="icon-button secondary" aria-label={t.cancel} onClick={() => setOpen(false)}>
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          <div className="problem-challenge-search">
            <Search size={16} aria-hidden="true" />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t.searchUser}
              aria-label={t.searchUser}
              autoComplete="off"
            />
          </div>
          {searching && <p className="muted">{t.searching}</p>}
          {!searching && query.trim().length >= 2 && users.length === 0 && <p className="muted">{t.noUser}</p>}
          {users.map((user) => (
            <button
              key={user.profileSlug}
              type="button"
              className="guided-author-option user-name-with-avatar"
              onClick={() => {
                if (!window.confirm(t.confirmAuthor(user.name))) return;
                if (targetRef.current) targetRef.current.value = user.profileSlug;
                formRef.current?.requestSubmit();
              }}
            >
              <UserAvatar user={{ ...user, username: user.profileSlug, displayName: user.name }} size="xs" />
              <span>{user.name}</span>
            </button>
          ))}
        </form>
      )}
    </span>
  );
}
