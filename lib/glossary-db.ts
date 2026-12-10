import { prisma } from "@/lib/db";
import { GLOSSARY_PUBLIC } from "@/lib/feature-flags";
import type { GlossaryEntryLike } from "@/lib/glossary";
import { canUseAdminTools, type PermissionUser } from "@/lib/permissions";

export function canViewGlossary(user: PermissionUser | null) {
  return GLOSSARY_PUBLIC || Boolean(user && canUseAdminTools(user));
}

export async function loadGlossaryEntries(): Promise<{ entries: GlossaryEntryLike[]; unavailable: boolean }> {
  try {
    const entries = await prisma.glossaryEntry.findMany({
      select: { id: true, latex: true, domainCode: true, meaningFr: true, meaningEn: true }
    });
    return { entries, unavailable: false };
  } catch (error) {
    // The table does not exist until the migration has run.
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2021") {
      return { entries: [], unavailable: true };
    }
    throw error;
  }
}

