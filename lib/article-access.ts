import { notFound } from "next/navigation";
import { canAccessArticles } from "@/lib/articles";
import { getCurrentUser } from "@/lib/auth";

// Server components can be rendered independently of their parent layout.
// Apply the same gate before every article load, metadata read and mutation.
export async function requireArticleAccess() {
  const user = await getCurrentUser();
  if (!user || !canAccessArticles(user)) notFound();
  return user;
}
