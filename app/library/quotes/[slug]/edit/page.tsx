import { redirect } from "next/navigation";
import { requireModerator } from "@/lib/auth";
import { quoteEditorHref } from "@/lib/quote-links";

export default async function EditQuotePage({ params }: { params: Promise<{ slug: string }> }) {
  await requireModerator();
  redirect(quoteEditorHref("edit", (await params).slug));
}
