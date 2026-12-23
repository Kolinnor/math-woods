import { ArticleEditor } from "@/components/articles/ArticleEditor";

export default async function EditArticle({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ saved?: string; page?: string; published?: string }>;
}) {
  return <ArticleEditor slug={(await params).slug} query={await searchParams} />;
}
