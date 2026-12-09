"use client";
import Link from "next/link";
import { useRef } from "react";
import { RefreshCw } from "lucide-react";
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
  const {batch, pending, message, refresh, copy} = useRecommendationBatch(initial, "cards", locale);
  return <section data-tour-target="recommendations" aria-busy={pending}>
    <div className="mw-section-heading"><h2>{title}</h2><div className="recommendation-heading-actions">
      <button type="button" className="recommendation-renew" onClick={refresh} disabled={pending}><RefreshCw size={15} aria-hidden="true"/>{pending ? copy.refreshing : copy.refresh}</button>
      <Link href="/problems">{more}</Link>
    </div></div>
    <div className="home-recommendation-grid">{batch.items.map(item => <RecommendationCard key={item.id} item={item} batchId={batch.id}/>)}</div>
    {message && <p className="recommendation-renew-status" role="status">{message}</p>}
  </section>;
}
