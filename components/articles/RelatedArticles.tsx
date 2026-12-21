import Link from "next/link";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { articleLink, articleUrl, canAccessArticles, publicArticle } from "@/lib/articles";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { selectContentTranslationsByGroup } from "@/lib/translation-routing";

type Props = { language: string } & (
  { conceptGroup: string; problemGroup?: never } | { problemGroup: string; conceptGroup?: never }
);

export async function RelatedArticles({ language, conceptGroup, problemGroup }: Props) {
  if (!canAccessArticles(await getCurrentUser())) return null;
  const links = await prisma.explorationArticle.findMany({
    where: { ...publicArticle, ...(conceptGroup !== undefined
      ? { conceptGroups: { has: conceptGroup } } : { problemGroups: { has: problemGroup } }) },
    select: articleLink, take: 12, orderBy: { publishedAt: "desc" }
  });
  if (!links.length) return null;
  return <section className={conceptGroup ? "concept-rail-section" : "sidebar-section"}>
    <h2 className="mb-3 font-semibold">Explorations</h2>
    <div className="grid gap-2 text-sm">
      {selectContentTranslationsByGroup(links, language).slice(0, 6).map(item =>
        <Link key={item.id} href={articleUrl(item) as never} className="underline"><AsyncMarkdownInline markdown={item.title} /></Link>)}
    </div>
  </section>;
}
