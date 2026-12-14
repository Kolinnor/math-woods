"use client";

import Image from "next/image";
import { useState } from "react";

export function LibraryHeroImage({ alt }: { alt: string }) {
  const [unavailable, setUnavailable] = useState(false);
  // Some WebKit builds accept neither AVIF nor WebP. Keep the existing
  // decorative forest background in JPEG on those browsers.
  if (unavailable) return <img src="/art/birch-grove.jpg" alt="" />;
  return <Image src="/art/history-forest-ruins.avif" fill sizes="100vw" priority
    alt={alt} onError={() => setUnavailable(true)} />;
}
