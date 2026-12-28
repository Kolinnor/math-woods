import { requireModerator } from "@/lib/auth";
import { canUseAdminTools } from "@/lib/permissions";
import { QuoteEditor } from "@/components/quotes/QuoteEditor";

export default async function EditQuotePage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireModerator();
  return <QuoteEditor admin={canUseAdminTools(user)} slug={(await params).slug} />;
}
