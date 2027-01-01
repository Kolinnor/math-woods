import { displayNameForUser } from "@/lib/user-display";

type HintSolutionFieldProps = {
  locale: "fr" | "en";
  proofs: {
    translationGroupId: string;
    author: { username: string; displayName: string | null };
  }[];
  showAuthors: boolean;
  value?: string | null;
  fixed?: boolean;
};

export function HintSolutionField({ locale, proofs, showAuthors, value, fixed }: HintSolutionFieldProps) {
  if (!proofs.length) return null;
  const fr = locale === "fr";
  return (
    <label className="problem-hint-target grid gap-2">
      <span className="text-sm font-medium">{fr ? "Solution associée" : "Related solution"}</span>
      <select name="solutionGroupId" defaultValue={value ?? ""} disabled={fixed}>
        <option value="">{fr ? "Indication générale" : "General hint"}</option>
        {proofs.map((proof, index) => (
          <option key={proof.translationGroupId} value={proof.translationGroupId}>
            {["Solution " + (index + 1), showAuthors && displayNameForUser(proof.author)].filter(Boolean).join(" · ")}
          </option>
        ))}
      </select>
    </label>
  );
}
