import { ContentHistorySection } from "@/components/ContentHistorySection";
import { visibleHistory, type ContentHistory as HistoryFields } from "@/lib/content-history";
import { renderMarkdownForContentLanguage } from "@/lib/translated-markdown";

export async function ContentHistory({ content, locale, kind }: { content: Partial<HistoryFields> & { language: string }; locale: string; kind?: "concept" | "problem" }) {
  if (!visibleHistory(content)) return null;
  const html = await renderMarkdownForContentLanguage(content.historyMarkdown!, content.language);
  return <ContentHistorySection remember kind={kind} html={html} spoiler={content.historySpoiler} locale={locale} />;
}
