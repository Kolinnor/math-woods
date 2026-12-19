import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ELEMENTS_SLUG, connectPropositions, identifyPropositions } from "@/lib/euclid";
import { canUseModerationTools } from "@/lib/permissions";
import { assertRateLimit } from "@/lib/rate-limit";

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !canUseModerationTools(user)) return new Response(null, { status: 403 });
  try { await assertRateLimit(`euclid:${user.id}`, 30, 60_000); }
  catch { return new Response(null, { status: 429 }); }

  const [work, author] = await Promise.all([
    prisma.libraryReference.findFirst({
      where: { slug: ELEMENTS_SLUG, status: "PUBLISHED", searchable: true, mergedIntoId: null },
      select: { id: true, canonicalTitle: true }
    }),
    prisma.user.findUnique({ where: { profileSlug: "goldfinch", deletedAt: null }, select: { id: true } })
  ]);
  if (!author || !work) return new Response(null, { status: 404 });

  const published = { authorId: author.id, listed: true, status: "PUBLISHED", translatedFromProblemId: null } as const;
  const candidates = await prisma.problem.findMany({
    where: { ...published, libraryReferences: { some: { role: "SOURCE", spoiler: false } } },
    select: {
      id: true, slug: true, title: true, slugRedirects: { select: { sourceSlug: true } },
      libraryReferences: {
        where: { role: "SOURCE", spoiler: false },
        select: { referenceId: true, text: true, locator: true, note: true, page: { select: { key: true } } }
      }
    }
  });
  const entries = identifyPropositions(candidates, work);
  // Only original solutions by the same author. Never reveal links behind a verification gate.
  const proofs = await prisma.problemProof.findMany({
    where: {
      authorId: author.id, translatedFromProofId: null,
      problemId: { in: entries.map(entry => entry.problem.id) },
      problem: { ...published, verificationMode: "NONE" }
    },
    select: { problemId: true, bodyHtml: true }
  });
  return Response.json(connectPropositions(entries, proofs), { headers: { "Cache-Control": "private, no-store" } });
}
