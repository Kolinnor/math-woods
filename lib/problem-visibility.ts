import { Prisma, QualityStatus } from "@prisma/client";
import { hasTrustedPrivileges, type PermissionUser } from "./permissions.ts";

export function defaultProblemQualityWhere(user: PermissionUser | null): Prisma.ProblemWhereInput | undefined {
  if (user && hasTrustedPrivileges(user.role)) return undefined;
  const reviewed = { qualityStatus: QualityStatus.REVIEWED };
  return user ? { OR: [reviewed, { authorId: user.id }] } : reviewed;
}

type ProblemVisibilityTarget = {
  authorId: number;
  qualityStatus: QualityStatus;
};

export function canViewProblem(
  _user: PermissionUser | null | undefined,
  _problem: ProblemVisibilityTarget
) {
  return true;
}

export function visibleProblemWhere(
  _user: PermissionUser | null | undefined
): Prisma.ProblemWhereInput {
  return {};
}
