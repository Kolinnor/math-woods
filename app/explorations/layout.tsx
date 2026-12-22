import type { ReactNode } from "react";
import { requireArticleAccess } from "@/lib/article-access";
import "./articles.css";
import "./previews.css";

export const metadata = { robots: { index: false, follow: false } };

export default async function ExplorationsLayout({ children }: { children: ReactNode }) {
  await requireArticleAccess();
  return children;
}
