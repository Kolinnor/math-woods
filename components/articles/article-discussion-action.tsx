"use server";

import Link from "next/link";
import { UserName } from "@/components/UserName";
import { ArticleDiscussion } from "./ArticleDiscussion";
import { articlePerson, articleUrl, publicArticle } from "@/lib/articles";
import { requireArticleAccess } from "@/lib/article-access";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";

// Fetch names only on demand. A stale list must not expose a hidden article.
export async function loadArticleLikes(id: number) {
  await requireArticleAccess();
  if (!Number.isSafeInteger(id)) return null;
  const entry = await prisma.explorationArticle.findFirst({
    where: { id, ...publicArticle },
    select: { likedBy: { where: { deletedAt: null }, select: articlePerson, orderBy: { username: "asc" } } }
  });
  return entry?.likedBy.length ? entry.likedBy.map(person =>
    <Link key={person.id} href={`/profile/${person.profileSlug}`}><UserName user={person} avatarSize="sm" /></Link>
  ) : null;
}

// The list of explorations only loads a discussion when it is opened.
export async function loadArticleDiscussion(id: number) {
  await requireArticleAccess();
  if (!Number.isSafeInteger(id)) return null;
  const [entry, locale] = await Promise.all([
    prisma.explorationArticle.findFirst({ where: { id, ...publicArticle }, select: { slug: true, language: true, revision: true } }),
    getInterfaceLocale()
  ]);
  return entry && <ArticleDiscussion id={id} revision={entry.revision} fr={locale === "fr"} href={articleUrl(entry)} general />;
}
