"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { requireModerator } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { renderMarkdown } from "@/lib/markdown";
import { getInterfaceLocale } from "@/lib/i18n/server";
import { assertRateLimit } from "@/lib/rate-limit";
import { acknowledgeCitationDraft } from "@/lib/citation-draft-receipt";
import { notifyContentEdit } from "@/lib/content-edit-notifications";
import { displayNameForUser } from "@/lib/user-display";
import { ReferencePageError, saveReferencePage } from "@/lib/reference-page-save";

export async function saveReferencePageAction(referenceId: number, _state: { error: string }, form: FormData) {
  const user = await requireModerator();
  const fr = (await getInterfaceLocale()) === "fr";
  const language = form.get("language");
  if (language !== "fr" && language !== "en") return { error: fr ? "Langue inconnue." : "Unknown language." };
  const title = String(form.get("title") ?? "");
  try {
    await assertRateLimit(`reference-page:${user.id}`, 30, 60_000);
    const href = await prisma.$transaction(async tx => {
      const { book, key, changed } = await saveReferencePage(tx, referenceId, user, {
        key: String(form.get("key") ?? "") || null, language, title,
        presentation: form.get("presentation") === "yes",
        version: Number(form.get("version") ?? -1), markdown: String(form.get("markdown") ?? ""),
        sourceVersion: String(form.get("sourceVersion") ?? "") || null, transfer: form.get("transfer") === "yes"
      }, renderMarkdown, fr);
      const url = `/library/references/${book.slug}?lang=${language}${key ? "&part=" + key : ""}`;
      if (changed) await notifyContentEdit(tx, { kind: "reference", actorId: user.id, actorName: displayNameForUser(user),
        creatorId: book.createdById, entryStatus: book.status, contentTitle: title ? book.canonicalTitle + " · " + title : book.canonicalTitle, href: url });
      return url;
    }, { timeout: 15000 });
    await acknowledgeCitationDraft(form);
    revalidatePath(href.split("?")[0]);
    revalidatePath("/library/references");
    redirect(href as never);
  } catch (error) {
    unstable_rethrow(error);
    return { error: error instanceof ReferencePageError ? error.message :
      fr ? "Enregistrement impossible. Votre texte est conservé dans le formulaire." : "Unable to save. Your text is still in the form." };
  }
}
