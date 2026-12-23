"use server";

import { ArticleDiscussion } from "./ArticleDiscussion";
import { articleUrl, publicArticle } from "@/lib/articles";
import { requireArticleAccess } from "@/lib/article-access";
import { prisma } from "@/lib/db";
import { getInterfaceLocale } from "@/lib/i18n/server";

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
