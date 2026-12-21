// Placeholder logo for the "Community" menu: small figures around a round table.
const SEATS = [0, 72, 144, 216, 288];

export function CommunityTableIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="3.6" />
      {SEATS.map((angle) => (
        <g key={angle} transform={`rotate(${angle} 12 12)`}>
          <circle cx="12" cy="2.6" r="1.6" fill="currentColor" stroke="none" />
          <path d="M9.4 7.2 Q12 4.6 14.6 7.2" />
        </g>
      ))}
    </svg>
  );
}
