import { redirect } from "next/navigation";
import { requireModerator } from "@/lib/auth";
import { quoteEditorHref } from "@/lib/quote-links";

export default async function NewQuotePage({ searchParams }: { searchParams: Promise<{ translate?: string }> }) {
  await requireModerator();
  const { translate } = await searchParams;
  redirect(translate ? quoteEditorHref("translate", translate) : quoteEditorHref("add"));
}
