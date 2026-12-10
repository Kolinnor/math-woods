"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { boundedText } from "@/lib/content-limits";
import { prisma } from "@/lib/db";
import { findDomainOption } from "@/lib/domains";
import { GLOSSARY_LIMITS, glossaryLatexKey } from "@/lib/glossary";

type GlossaryFormError = "duplicate" | "meaning" | "latex" | "domain";

function glossaryRedirect(error?: GlossaryFormError, entryId?: number): never {
  const params = new URLSearchParams();
  if (error) params.set("error", error);
  if (entryId) params.set("edit", String(entryId));
  const query = params.toString();
  redirect((`/glossary${query ? `?${query}` : ""}${entryId && !error ? `#notation-${entryId}` : ""}`) as never);
}

async function parseGlossaryForm(formData: FormData, entryId?: number) {
  const latex = boundedText(formData.get("latex"), GLOSSARY_LIMITS.latex, "LaTeX code")
    .replace(/^\$+|\$+$/g, "")
    .trim();
  const meaningFr = boundedText(formData.get("meaningFr"), GLOSSARY_LIMITS.meaning, "French meaning");
  const meaningEn = boundedText(formData.get("meaningEn"), GLOSSARY_LIMITS.meaning, "English meaning");

  if (!latex || !glossaryLatexKey(latex)) glossaryRedirect("latex", entryId);
  if (!meaningFr && !meaningEn) glossaryRedirect("meaning", entryId);
  const domainCode = findDomainOption(String(formData.get("domainCode") ?? "").trim())?.value;
  if (!domainCode) glossaryRedirect("domain", entryId);

  // Equivalent spellings (`\mathbb Q`, `\Q`, `\mathbb{Q}`) are the same notation;
  // it may have one meaning per subdomain.
  const key = glossaryLatexKey(latex);
  const existing = await prisma.glossaryEntry.findMany({ select: { id: true, latex: true, domainCode: true } });
  if (existing.some((entry) => entry.id !== entryId && entry.domainCode === domainCode && glossaryLatexKey(entry.latex) === key)) {
    glossaryRedirect("duplicate", entryId);
  }

  return { latex, domainCode, meaningFr, meaningEn };
}

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export async function createGlossaryEntryAction(formData: FormData) {
  const user = await requireAdmin();
  const data = await parseGlossaryForm(formData);
  let id: number;
  try {
    ({ id } = await prisma.glossaryEntry.create({ data: { ...data, createdById: user.id }, select: { id: true } }));
  } catch (error) {
    if (isUniqueViolation(error)) glossaryRedirect("duplicate");
    throw error;
  }
  revalidatePath("/glossary");
  redirect(`/glossary#notation-${id}` as never);
}

export async function updateGlossaryEntryAction(entryId: number, formData: FormData) {
  await requireAdmin();
  const data = await parseGlossaryForm(formData, entryId);
  try {
    await prisma.glossaryEntry.update({ where: { id: entryId }, data });
  } catch (error) {
    if (isUniqueViolation(error)) glossaryRedirect("duplicate", entryId);
    throw error;
  }
  revalidatePath("/glossary");
  redirect(`/glossary#notation-${entryId}` as never);
}

export async function deleteGlossaryEntryAction(entryId: number) {
  await requireAdmin();
  await prisma.glossaryEntry.deleteMany({ where: { id: entryId } });
  revalidatePath("/glossary");
  redirect("/glossary" as never);
}
