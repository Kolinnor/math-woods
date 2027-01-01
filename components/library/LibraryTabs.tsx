import Link from "next/link";
import { BookOpen, Clock3, Images, LibraryBig, Quote, UsersRound } from "lucide-react";
import { LibraryNavTrack } from "@/components/library/LibraryNavTrack";
import type { Role } from "@prisma/client";
import { libraryCopy } from "@/lib/library-copy";
import { canUseOwnerTools } from "@/lib/permissions";

type LibrarySection = "overview" | "history" | "mathematicians" | "quotes" | "references" | "images" | "contribute";

/** The sections of the library, as a segmented control (same family as the Map/List switch). */
export function LibraryTabs({ active, locale, role }: { active?: LibrarySection; locale: "en" | "fr"; role?: Role }) {
  const copy = libraryCopy[locale];
  const showImages = role && canUseOwnerTools(role);
  const tabs = [
    { key: "overview", href: "/library", label: copy.overview, icon: LibraryBig },
    { key: "history", href: "/library/history", label: copy.history, icon: Clock3 },
    { key: "mathematicians", href: "/library/mathematicians", label: copy.mathematicians, icon: UsersRound },
    { key: "quotes", href: "/library/quotes", label: locale === "fr" ? "Citations" : "Quotes", icon: Quote },
    { key: "references", href: "/library/references", label: copy.references, icon: BookOpen },
    { key: "images", href: "/library/images", label: "Images", icon: Images }
  ] as const;

  return (
    <nav className="library-nav" aria-label={copy.title}>
      <LibraryNavTrack>
        {tabs.filter(tab => tab.key !== "images" || showImages).map(({ key, href, label, icon: Icon }) => (
          <Link key={key} href={href as never} scroll={false} className="library-nav-link" data-section={key} aria-current={active === key ? "page" : undefined}>
            <Icon size={16} aria-hidden="true" />
            <span>{label}</span>
          </Link>
        ))}
      </LibraryNavTrack>
    </nav>
  );
}
