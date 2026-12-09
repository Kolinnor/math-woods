import { LibraryStatus, NotificationType, Role, type Prisma } from "@prisma/client";
import { contentEditNotificationCopy, type EditNotificationPayload } from "./content-edit-notification-copy.ts";

import { canViewLibraryEntry, canViewLibraryMathematician, hasTrustedPrivileges } from "./permissions.ts";

// Store edits in the content transaction: a rolled-back save must not notify anyone.
export async function notifyContentEdit(tx: Prisma.TransactionClient, input: EditNotificationPayload & {
  actorId: number; creatorId: number | null; href: string; entryStatus?: LibraryStatus;
}) {
  const type = input.kind === "solution" ? NotificationType.SOLUTION_EDITED : NotificationType.LIBRARY_ENTRY_EDITED;
  const recipients = await tx.user.findMany({
    where: {
      deletedAt: null, id: { not: input.actorId },
      OR: [
        ...(input.creatorId ? [{ id: input.creatorId }] : []),
        ...(input.kind === "solution" ? [] : [{ username: "ancient-tree", role: Role.OWNER }])
      ]
    }, select: { id: true, role: true }
  });
  for (const recipient of recipients) {
    if (input.kind !== "solution") {
      const entry = { createdById: input.creatorId, status: input.entryStatus ?? LibraryStatus.PUBLISHED };
      const canView = input.kind === "mathematician" ? canViewLibraryMathematician : canViewLibraryEntry;
      if (!hasTrustedPrivileges(recipient.role) || !canView(recipient, entry)) continue;
    }
    const preference = await tx.notificationPreference.findUnique({
      where: { userId_type: { userId: recipient.id, type } }, select: { enabled: true }
    });
    if (preference?.enabled === false) continue;
    const payload = { kind: input.kind, actorName: input.actorName, contentTitle: input.contentTitle };
    await tx.notification.create({ data: {
      userId: recipient.id, actorId: input.actorId, type,
      title: contentEditNotificationCopy(payload, "en").title,
      body: JSON.stringify(payload), href: input.href
    } });
  }
}

type LibraryKind = Exclude<EditNotificationPayload["kind"], "solution">;
export function libraryEditSnapshot(tx: Prisma.TransactionClient, kind: LibraryKind, id: number) {
  if (kind === "mathematician") return tx.mathematician.findUnique({ where: { id }, include: { translations: { include: { relatedItems: true } } } });
  if (kind === "reference") return tx.libraryReference.findUnique({ where: { id }, include: { translations: true, authorEntries: true } });
  return tx.historyMilestone.findUnique({ where: { id }, include: { translations: true, conceptLinks: true, referenceLinks: true, mathematicians: true } });
}

const bookkeeping = new Set(["id", "createdAt", "updatedAt", "lastEditedById", "createdById", "reviewedById", "reviewedAt", "submittedAt", "publishedAt", "reviewNote", "needsReviewAfterEdit", "status", "dedupeKey"]);
// Relations can be recreated with new row IDs, or returned in another DB order.
// Their target IDs and positions remain part of the comparison.
export function libraryContentFingerprint(value: unknown): string {
  function normalize(item: unknown): unknown {
    if (Array.isArray(item)) return item.map(normalize).sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    if (item && typeof item === "object") return Object.fromEntries(Object.entries(item)
      .filter(([key]) => !bookkeeping.has(key) && !key.endsWith("Html"))
      .sort(([a],[b]) => a.localeCompare(b)).map(([key, val]) => [key, normalize(val)]));
    return item;
  }
  return JSON.stringify(normalize(value));
}

export async function notifyLibraryEdit(tx: Prisma.TransactionClient, before: unknown, input: {
  kind: LibraryKind; id: number; actorId: number; actorName: string; creatorId: number | null; contentTitle: string; href: string;
}) {
  const after = await libraryEditSnapshot(tx, input.kind, input.id);
  if (!before || !after || libraryContentFingerprint(before) === libraryContentFingerprint(after)) return;
  await notifyContentEdit(tx, { ...input, entryStatus: after.status });
}
