import { ArticleEditor } from "@/components/articles/ArticleEditor";

export default async function NewArticle({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return <ArticleEditor query={await searchParams} />;
}
