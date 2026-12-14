import { Info } from "lucide-react";

export function ImageCredit({
  credit,
  creditUrl,
  license,
  label
}: {
  credit?: string | null;
  creditUrl?: string | null;
  license?: string | null;
  label: string;
}) {
  if (!credit && !license && !creditUrl) return null;

  return (
    <details className="library-image-credit" data-image-info="" data-credit={credit} data-source={creditUrl} data-license={license}>
      <summary aria-label={label} title={label}><Info size={14} aria-hidden="true" /></summary>
      <p>
        {creditUrl && /^https?:\/\//i.test(creditUrl) ? <a href={creditUrl} rel="noreferrer">{credit || label}</a> : credit}
        {credit && license ? " · " : null}
        {license}
      </p>
    </details>
  );
}
