"use server";

import type { Route } from "next";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { NotificationType } from "@prisma/client";
import { acquireTransactionLock } from "@/lib/transaction-lock";
import { requireUser } from "@/lib/auth";
import { boundedText, CONTENT_LIMITS } from "@/lib/content-limits";
import { prisma } from "@/lib/db";
import {
  canAddGuidedExercise,
  canChangeGuidedExerciseAuthor,
  canEditGuidedExercise,
  parseGuidedExerciseForm
} from "@/lib/guided-exercises";
import { notifyProblemAuthor } from "@/lib/notifications";
import { assertRateLimit } from "@/lib/rate-limit";
import { displayNameForUser } from "@/lib/user-display";

function backToProblem(slug: string, exerciseId?: number): never {
  revalidatePath(`/problems/${slug}`);
  redirect(`/problems/${slug}?guided=${exerciseId ?? "saved"}#guided-exercises` as Route);
}

export async function createGuidedExerciseAction(problemId: number, formData: FormData) {
  // Open to every signed-in contributor, verified or not.
  const user = await requireUser();
  await assertRateLimit(`guided-exercise:${user.id}`, 20, 60_000);
  const problem = await prisma.problem.findUnique({
    where: { id: problemId },
    select: { id: true, slug: true, title: true, status: true, hasGuidedExercise: true }
  });
  if (!problem || problem.status === "ARCHIVED") throw new Error("Problem not found.");
  if (!canAddGuidedExercise(user, problem)) throw new Error("You cannot add a guided exercise to this problem.");

  const draft = await parseGuidedExerciseForm(formData);
  const created = await prisma.$transaction(async (tx) => {
    await acquireTransactionLock(tx, `guided-exercises:${problemId}`);
    const last = await tx.guidedExercise.findFirst({
      where: { problemId },
      orderBy: { position: "desc" },
      select: { position: true }
    });
    return tx.guidedExercise.create({
      data: {
        problemId,
        authorId: user.id,
        position: (last?.position ?? -1) + 1,
        introMarkdown: draft.introMarkdown,
        introHtml: draft.introHtml,
        questions: { create: draft.questions }
      },
      select: { id: true }
    });
  });
  await notifyProblemAuthor({
    problemId,
    actorId: user.id,
    type: NotificationType.GUIDED_EXERCISE_ADDED,
    title: "New guided exercise on your problem",
    body: `${displayNameForUser(user)} added a guided exercise to "${problem.title}".`,
    href: `/problems/${problem.slug}?guided=${created.id}#guided-exercises`
  });
  backToProblem(problem.slug, created.id);
}

async function editableExercise(exerciseId: number) {
  // Unverified contributors can still edit the exercises they wrote.
  const user = await requireUser();
  await assertRateLimit(`guided-exercise:${user.id}`, 20, 60_000);
  const exercise = await prisma.guidedExercise.findUnique({
    where: { id: exerciseId },
    select: { id: true, authorId: true, problemId: true, problem: { select: { slug: true, status: true } } }
  });
  if (!exercise || exercise.problem.status === "ARCHIVED") throw new Error("Guided exercise not found.");
  return { user, exercise };
}

export async function updateGuidedExerciseAction(exerciseId: number, formData: FormData) {
  const { user, exercise } = await editableExercise(exerciseId);
  if (!canEditGuidedExercise(user, exercise)) throw new Error("You cannot edit this guided exercise.");

  const draft = await parseGuidedExerciseForm(formData);
  await prisma.$transaction([
    prisma.guidedExerciseQuestion.deleteMany({ where: { exerciseId } }),
    prisma.guidedExercise.update({
      where: { id: exerciseId },
      data: {
        introMarkdown: draft.introMarkdown,
        introHtml: draft.introHtml,
        questions: { create: draft.questions }
      }
    })
  ]);
  backToProblem(exercise.problem.slug, exerciseId);
}

export async function deleteGuidedExerciseAction(exerciseId: number) {
  const { user, exercise } = await editableExercise(exerciseId);
  if (!canEditGuidedExercise(user, exercise)) throw new Error("You cannot delete this guided exercise.");

  await prisma.$transaction(async (tx) => {
    await acquireTransactionLock(tx, `guided-exercises:${exercise.problemId}`);
    const remaining = await tx.guidedExercise.count({ where: { problemId: exercise.problemId } });
    // Another tab may already have removed the other exercise.
    if (remaining > 1) await tx.guidedExercise.deleteMany({ where: { id: exerciseId } });
  });
  backToProblem(exercise.problem.slug);
}

export async function changeGuidedExerciseAuthorAction(exerciseId: number, formData: FormData) {
  const { user, exercise } = await editableExercise(exerciseId);
  if (!canChangeGuidedExerciseAuthor(user)) throw new Error("Only trusted users can change who proposed a guided exercise.");

  const profileSlug = boundedText(formData.get("targetProfileSlug"), CONTENT_LIMITS.shortText, "New author");
  const target = profileSlug
    ? await prisma.user.findUnique({ where: { profileSlug }, select: { id: true, deletedAt: true } })
    : null;
  if (!target || target.deletedAt) throw new Error("The selected user is unavailable.");

  await prisma.guidedExercise.update({ where: { id: exerciseId }, data: { authorId: target.id } });
  backToProblem(exercise.problem.slug, exerciseId);
}
