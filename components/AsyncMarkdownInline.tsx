import { MarkdownInline } from "@/components/MarkdownInline";
import { renderInlineMarkdown, withoutLinks } from "@/lib/markdown";

export async function AsyncMarkdownInline({
  markdown,
  className,
  links = true
}: {
  markdown: string;
  className?: string;
  // False when the text itself is inside a link.
  links?: boolean;
}) {
  const html = await renderInlineMarkdown(markdown);

  return <MarkdownInline html={links ? html : withoutLinks(html)} className={className} />;
}
