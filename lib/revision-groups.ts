type Revision = {
  pageType: string;
  pageId: number;
  editedById: number | null;
  createdAt: Date;
};

// Input is newest first. Only collapse consecutive edits within half an hour
// of the newest revision, never assume two deleted authors were the same user.
export function groupRevisions<T extends Revision>(revisions: T[]): T[][] {
  const groups: T[][] = [];
  for (const revision of revisions) {
    const group = groups.at(-1);
    const latest = group?.[0];
    if (group && latest && revision.editedById !== null &&
        revision.editedById === latest.editedById &&
        revision.pageType === latest.pageType && revision.pageId === latest.pageId &&
        latest.createdAt.getTime() - revision.createdAt.getTime() <= 30 * 60 * 1000) {
      group.push(revision);
    } else {
      groups.push([revision]);
    }
  }
  return groups;
}
