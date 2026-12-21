import { ConceptStatus, MathDomain, Prisma, ProblemStatus } from "@prisma/client";
import { domainCodeAliases } from "@/lib/domains";

// "Other" is the catch-all domain: no problem or concept should stay there. Everything classified
// under it (even next to a real domain) is listed for sorting and recalled daily. The scope matches
// the other content tasks: published listed problems and written concepts.

export const OTHER_DOMAIN_SORTING_HREF = "/contributing/tasks/other-domain";

const OTHER_DOMAIN_CODES = domainCodeAliases("other");

export function otherDomainProblemWhere(authorId?: number): Prisma.ProblemWhereInput {
  return {
    ...(authorId === undefined ? {} : { authorId }),
    listed: true,
    status: ProblemStatus.PUBLISHED,
    OR: [
      { domains: { some: { mscCode: { in: OTHER_DOMAIN_CODES } } } },
      // Legacy problems without domain rows are displayed under "Other".
      { domains: { none: {} }, domain: MathDomain.OTHER }
    ]
  };
}

export function otherDomainConceptWhere(createdById?: number): Prisma.ConceptWhereInput {
  return {
    ...(createdById === undefined ? {} : { createdById }),
    status: { not: ConceptStatus.MISSING },
    OR: [
      { domainCode: { in: OTHER_DOMAIN_CODES } },
      { domainCodes: { hasSome: OTHER_DOMAIN_CODES } }
    ]
  };
}

/** Problems and concepts of the "Other" domain, optionally limited to one contributor's. */
export async function otherDomainContributions(
  prisma: Prisma.TransactionClient,
  contributorId?: number
) {
  const [problems, concepts] = await Promise.all([
    prisma.problem.findMany({
      where: otherDomainProblemWhere(contributorId),
      select: {
        id: true, slug: true, title: true, language: true, createdAt: true,
        author: { select: { id: true, username: true, displayName: true } }
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }]
    }),
    prisma.concept.findMany({
      where: otherDomainConceptWhere(contributorId),
      select: {
        id: true, slug: true, title: true, language: true, createdAt: true,
        createdBy: { select: { id: true, username: true, displayName: true } }
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }]
    })
  ]);
  return { problems, concepts };
}
