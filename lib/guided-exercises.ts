import type { Role } from "@prisma/client";
import { boundedText, CONTENT_LIMITS } from "@/lib/content-limits";
import { renderMarkdown } from "@/lib/markdown";
import { hasTrustedPrivileges } from "@/lib/permissions";

import {
  GUIDED_EXERCISE_MAX_QUESTIONS,
  GUIDED_INTRO_FIELD,
  GUIDED_QUESTION_KEY_FIELD,
  guidedAnswerField,
  guidedHintField,
  guidedPromptField
} from "@/lib/guided-exercise-fields";

export * from "@/lib/guided-exercise-fields";

type GuidedPermissionUser = { id: number; role: Role };

/** Any signed-in contributor can add another guided exercise to a guided problem; its author is notified. */
export function canAddGuidedExercise(_user: GuidedPermissionUser, problem: { hasGuidedExercise: boolean }) {
  return problem.hasGuidedExercise;
}

/** Trusted users and the person who wrote the guided exercise can edit or delete it. */
export function canEditGuidedExercise(user: GuidedPermissionUser, exercise: { authorId: number | null }) {
  return hasTrustedPrivileges(user.role) || (exercise.authorId !== null && exercise.authorId === user.id);
}

/** Only trusted users can change who is credited for a guided exercise. */
export function canChangeGuidedExerciseAuthor(user: GuidedPermissionUser) {
  return hasTrustedPrivileges(user.role);
}

export type GuidedExerciseDraft = {
  introMarkdown: string | null;
  introHtml: string | null;
  questions: {
    position: number;
    promptMarkdown: string;
    promptHtml: string;
    hintMarkdown: string | null;
    hintHtml: string | null;
    answerMarkdown: string | null;
    answerHtml: string | null;
  }[];
};

export class GuidedExerciseValidationError extends Error {}

async function renderOptional(markdown: string) {
  return markdown ? renderMarkdown(markdown) : null;
}

export async function parseGuidedExerciseForm(formData: FormData): Promise<GuidedExerciseDraft> {
  const keys = [...new Set(formData.getAll(GUIDED_QUESTION_KEY_FIELD).map(String))].filter((key) =>
    /^[A-Za-z0-9_-]{1,64}$/.test(key)
  );
  if (keys.length > GUIDED_EXERCISE_MAX_QUESTIONS) {
    throw new GuidedExerciseValidationError(`A guided exercise has at most ${GUIDED_EXERCISE_MAX_QUESTIONS} questions.`);
  }

  const introMarkdown = boundedText(formData.get(GUIDED_INTRO_FIELD), CONTENT_LIMITS.discussionPost, "Introduction");
  const rawQuestions = keys.map((key) => ({
    prompt: boundedText(formData.get(guidedPromptField(key)), CONTENT_LIMITS.discussionPost, "Question"),
    hint: boundedText(formData.get(guidedHintField(key)), CONTENT_LIMITS.discussionPost, "Hint"),
    answer: boundedText(formData.get(guidedAnswerField(key)), CONTENT_LIMITS.discussionPost, "Answer")
  }));
  const questions = rawQuestions.filter((question) => question.prompt || question.hint || question.answer);
  if (questions.some((question) => !question.prompt)) {
    throw new GuidedExerciseValidationError("Every guided question needs a statement.");
  }
  if (questions.length === 0) {
    throw new GuidedExerciseValidationError("A guided exercise needs at least one question.");
  }

  return {
    introMarkdown: introMarkdown || null,
    introHtml: await renderOptional(introMarkdown),
    questions: await Promise.all(
      questions.map(async (question, position) => ({
        position,
        promptMarkdown: question.prompt,
        promptHtml: await renderMarkdown(question.prompt),
        hintMarkdown: question.hint || null,
        hintHtml: await renderOptional(question.hint),
        answerMarkdown: question.answer || null,
        answerHtml: await renderOptional(question.answer)
      }))
    )
  };
}

export const guidedExerciseAuthorSelect = {
  id: true,
  username: true,
  displayName: true,
  profileSlug: true,
  avatarUrl: true,
  avatarBackground: true
} as const;

export const guidedExerciseInclude = {
  author: { select: guidedExerciseAuthorSelect },
  questions: { orderBy: [{ position: "asc" as const }, { id: "asc" as const }] }
};
