import { LibraryHeroImage } from "@/components/library/LibraryHeroImage";
import type { ComponentProps } from "react";
import { ForestPageLayout } from "@/components/ForestPageLayout";

type LibraryPageLayoutProps = Omit<ComponentProps<typeof ForestPageLayout>, "heroImage" | "heroAlt"> & {
  locale: "fr" | "en";
  byline?: string;
};

export function LibraryPageLayout({ locale, byline, ...props }: LibraryPageLayoutProps) {
  return (
    <ForestPageLayout
      {...props}
      description={byline}
      heroImage={
        <LibraryHeroImage
          alt={locale === "fr" ? "Ruines de pierre au milieu de collines boisées" : "Stone ruins among forested hills"} />
      }
    />
  );
}
