"use client";
import Link from "next/link";
import { useRef } from "react";
import { Difficulty } from "@/components/Difficulty";
import { useRecommendationBatch } from "@/components/useRecommendationBatch";
import { useRecommendationImpression } from "@/components/useRecommendationImpression";
import { displayTypography } from "@/lib/display-typography";
import type { RecommendationBatchView, RecommendedProblemItem } from "@/lib/recommendation-view-types";

function RecommendationCard({item, batchId}: {item: RecommendedProblemItem; batchId: string}) {
  const ref = useRef<HTMLAnchorElement>(null);
  useRecommendationImpression(ref, batchId, item.id);
  return <Link ref={ref} href={`/problems/${item.slug}?recommended=1`}>
    <Difficulty value={item.difficulty} showBand />
    <span><strong dangerouslySetInnerHTML={{__html: displayTypography(item.titleHtml)}} /><small>{item.domain}</small></span>
  </Link>;
}
export function RecommendationBatchCards({initial, locale, title, more}: {
  initial: RecommendationBatchView; locale: string; title: string; more: string;
}) {
  const {batch, pending, message} = useRecommendationBatch(initial, "cards", locale);
  return <section data-tour-target="recommendations" aria-busy={pending}>
    <div className="mw-section-heading">
      <h2>
        <span className="home-label-full">{title}</span>
        <span className="home-label-short">{locale === "fr" ? "Pour vous" : "For you"}</span>
      </h2>
      <Link href={`/problems?recommendationSet=${batch.id}`}>
        <span className="home-label-full">{more}</span>
        <span className="home-label-short">{locale === "fr" ? "Tout voir" : "View all"} →</span>
      </Link>
    </div>
    <div className="home-recommendation-grid">{batch.items.map(item => <RecommendationCard key={item.id} item={item} batchId={batch.id}/>)}</div>
    {message && <p className="recommendation-renew-status" role="status">{message}</p>}
  </section>;
}
