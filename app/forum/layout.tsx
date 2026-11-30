import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { requireForumUser } from "@/lib/forum";
import { forumCopy } from "@/lib/forum-copy";
import { getInterfaceLocale } from "@/lib/i18n/server";
import "../styles/97-forum.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Forum | Math Woods", robots: { index: false, follow: false } };
export default async function ForumLayout({ children }: { children: ReactNode }) {
  await requireForumUser();
  const copy = forumCopy[await getInterfaceLocale()];
  return <section className="forum-shell">
    <div className="forum-context"><Link href={"/forum" as never}>Forum</Link><p>{copy.restricted}</p></div>
    {children}
  </section>;
}
