import { requireModerator } from "@/lib/auth";
import { canUseAdminTools } from "@/lib/permissions";
import { QuoteEditor } from "@/components/quotes/QuoteEditor";

export default async function NewQuotePage({ searchParams }: { searchParams: Promise<{ translate?: string }> }) {
  const { translate } = await searchParams;
  const user = await requireModerator();
  return <QuoteEditor admin={canUseAdminTools(user)} slug={translate} translate={Boolean(translate)} />;
}
