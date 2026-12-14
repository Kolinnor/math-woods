"use client";

import { useState } from "react";
import type { CatalogueImage } from "@/lib/library-images";

function attributionText(value?: string | null) {
  return value?.replace(/[\r\n|]+/g, " ").replace(/"/g, "”").trim() || "";
}

export function CopyIllustration({ image, fr }: { image: CatalogueImage; fr: boolean }) {
  const [result, setResult] = useState<"ready" | "copied" | "manual">("ready");
  const description = attributionText(image.imageAlt || image.title).replace(/[\[\]\\]/g, "");
  const url = image.src.replace(/[\s()<>"]/g, encode => "%" + encode.charCodeAt(0).toString(16));
  const fields = [image.imageCredit || image.details, image.imageLicense, image.imageCreditUrl].map(attributionText);
  const title = fields.some(Boolean) ? ' "' + fields.join(" | ") + '"' : "";
  const markdown = "![" + description + "](" + url + title + ")";
  const label = fr ? "Copier le Markdown" : "Copy Markdown";
  return <>
    <button className="secondary" type="button" onClick={async () => {
      try { await navigator.clipboard.writeText(markdown); setResult("copied"); }
      catch { setResult("manual"); }
    }}>{result === "copied" ? (fr ? "Copié" : "Copied") : label}</button>
    {result === "manual" && <textarea readOnly aria-label={label} value={markdown} onFocus={event => event.target.select()} />}
  </>;
}
