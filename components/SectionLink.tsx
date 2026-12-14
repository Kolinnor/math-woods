"use client";

import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export function SectionLink({ href, children, ...attributes }: { href: Route; children: ReactNode }) {
  const path = usePathname();
  const current = path === href ? "page" : path.startsWith(href + "/") ? "location" : undefined;
  return <Link {...attributes} href={href} aria-current={current}>{children}</Link>;
}
