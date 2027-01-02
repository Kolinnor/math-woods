import { MathDomain } from "@prisma/client";

export type DomainOption = {
  value: string;
  label: string;
  domain: MathDomain;
  color?: string;
  aliases?: string[];
  children?: DomainOption[];
};

function option(value: string, label: string, domain: MathDomain, aliases: string[] = []): DomainOption {
  return { value, label, domain, aliases };
}

function msc(code: string, label: string, domain: MathDomain): DomainOption {
  return option(`${code}-XX`, label, domain, [code]);
}

export const MATH_DOMAINS: DomainOption[] = [
  {
    value: MathDomain.LOGIC,
    label: "General, foundations, education",
    domain: MathDomain.LOGIC,
    children: [
      msc("00", "General and overarching topics; collections", MathDomain.OTHER),
      msc("01", "History and biography", MathDomain.OTHER),
      msc("03", "Mathematical logic and foundations", MathDomain.LOGIC),
      msc("97", "Mathematics education", MathDomain.OTHER)
    ]
  },
  {
    value: MathDomain.COMBINATORICS,
    label: "Discrete mathematics and computer science",
    domain: MathDomain.COMBINATORICS,
    children: [
      msc("05", "Combinatorics", MathDomain.COMBINATORICS),
      msc("68", "Computer science", MathDomain.COMBINATORICS),
      msc("90", "Operations research, mathematical programming", MathDomain.COMBINATORICS),
      msc("94", "Information and communication theory, circuits", MathDomain.COMBINATORICS)
    ]
  },
  {
    value: MathDomain.ALGEBRA,
    label: "Algebra and number theory",
    domain: MathDomain.ALGEBRA,
    children: [
      msc("06", "Order, lattices, ordered algebraic structures", MathDomain.ALGEBRA),
      msc("08", "General algebraic systems", MathDomain.ALGEBRA),
      msc("11", "Number theory", MathDomain.ARITHMETIC),
      msc("12", "Field theory and polynomials", MathDomain.ALGEBRA),
      msc("13", "Commutative algebra", MathDomain.ALGEBRA),
      msc("14", "Algebraic geometry", MathDomain.ALGEBRA),
      msc("15", "Linear and multilinear algebra; matrix theory", MathDomain.ALGEBRA),
      msc("16", "Associative rings and algebras", MathDomain.ALGEBRA),
      msc("17", "Nonassociative rings and algebras", MathDomain.ALGEBRA),
      msc("18", "Category theory; homological algebra", MathDomain.ALGEBRA),
      msc("19", "K-theory", MathDomain.ALGEBRA),
      msc("20", "Group theory and generalizations", MathDomain.ALGEBRA),
      msc("22", "Topological groups, Lie groups", MathDomain.ALGEBRA)
    ]
  },
  {
    value: MathDomain.ANALYSIS,
    label: "Analysis",
    domain: MathDomain.ANALYSIS,
    children: [
      msc("26", "Real functions", MathDomain.ANALYSIS),
      msc("28", "Measure and integration", MathDomain.ANALYSIS),
      msc("30", "Functions of a complex variable", MathDomain.ANALYSIS),
      msc("31", "Potential theory", MathDomain.ANALYSIS),
      msc("32", "Several complex variables and analytic spaces", MathDomain.ANALYSIS),
      msc("33", "Special functions", MathDomain.ANALYSIS),
      msc("34", "Ordinary differential equations", MathDomain.ANALYSIS),
      msc("35", "Partial differential equations", MathDomain.ANALYSIS),
      msc("37", "Dynamical systems and ergodic theory", MathDomain.ANALYSIS),
      msc("39", "Difference and functional equations", MathDomain.ANALYSIS),
      msc("40", "Sequences, series, summability", MathDomain.ANALYSIS),
      msc("41", "Approximations and expansions", MathDomain.ANALYSIS),
      msc("42", "Harmonic analysis on Euclidean spaces", MathDomain.ANALYSIS),
      msc("43", "Abstract harmonic analysis", MathDomain.ANALYSIS),
      msc("44", "Integral transforms, operational calculus", MathDomain.ANALYSIS),
      msc("45", "Integral equations", MathDomain.ANALYSIS),
      msc("46", "Functional analysis", MathDomain.ANALYSIS),
      msc("47", "Operator theory", MathDomain.ANALYSIS),
      msc("49", "Calculus of variations and optimal control; optimization", MathDomain.ANALYSIS)
    ]
  },
  {
    value: MathDomain.GEOMETRY,
    label: "Geometry and topology",
    domain: MathDomain.GEOMETRY,
    children: [
      msc("51", "Geometry", MathDomain.GEOMETRY),
      msc("52", "Convex and discrete geometry", MathDomain.GEOMETRY),
      msc("53", "Differential geometry", MathDomain.GEOMETRY),
      msc("54", "General topology", MathDomain.TOPOLOGY),
      msc("55", "Algebraic topology", MathDomain.TOPOLOGY),
      msc("57", "Manifolds and cell complexes", MathDomain.TOPOLOGY),
      msc("58", "Global analysis, analysis on manifolds", MathDomain.GEOMETRY)
    ]
  },
  {
    value: MathDomain.PROBABILITY,
    label: "Probability and statistics",
    domain: MathDomain.PROBABILITY,
    children: [
      msc("60", "Probability theory and stochastic processes", MathDomain.PROBABILITY),
      msc("62", "Statistics", MathDomain.PROBABILITY)
    ]
  },
  {
    value: MathDomain.OTHER,
    label: "Applied and other mathematics",
    domain: MathDomain.OTHER,
    children: [
      msc("65", "Numerical analysis", MathDomain.OTHER),
      msc("70", "Mechanics of particles and systems", MathDomain.OTHER),
      msc("74", "Mechanics of deformable solids", MathDomain.OTHER),
      msc("76", "Fluid mechanics", MathDomain.OTHER),
      msc("78", "Optics, electromagnetic theory", MathDomain.OTHER),
      msc("80", "Classical thermodynamics, heat transfer", MathDomain.OTHER),
      msc("81", "Quantum theory", MathDomain.OTHER),
      msc("82", "Statistical mechanics, structure of matter", MathDomain.OTHER),
      msc("83", "Relativity and gravitational theory", MathDomain.OTHER),
      msc("85", "Astronomy and astrophysics", MathDomain.OTHER),
      msc("86", "Geophysics", MathDomain.OTHER),
      msc("91", "Game theory, economics, finance, and other social and behavioral sciences", MathDomain.OTHER),
      msc("92", "Biology and other natural sciences", MathDomain.OTHER),
      msc("93", "Systems theory; control", MathDomain.OTHER)
    ]
  }
];

export const FLAT_DOMAIN_OPTIONS = MATH_DOMAINS.flatMap((domain) => [domain, ...(domain.children ?? [])]);

export type ProblemDomainFamily = "found" | "geom" | "ana" | "prob" | "app" | "other";

export type ProblemDomainOption = DomainOption & {
  glyph: string;
  color: string;
  family: ProblemDomainFamily;
  /** Relative sorting weight, not a problem difficulty score. */
  diff: number;
  year: number;
};

export const PROBLEM_DOMAIN_FAMILIES: Record<ProblemDomainFamily, { label: string; color: string; order: number }> = {
  found: { label: "Foundations & algebra", color: "#3f6b45", order: 0 },
  geom: { label: "Geometry & topology", color: "#a87f2e", order: 1 },
  ana: { label: "Analysis", color: "#2f6f6a", order: 2 },
  prob: { label: "Probability & discrete math", color: "#3d5f7a", order: 3 },
  app: { label: "Applied mathematics", color: "#a13a3a", order: 4 },
  other: { label: "Other", color: "#1f1f1f", order: 5 }
};

// Stable domain identities: filtering or reordering never assigns a new colour.
// Family colours describe groups; individual domains use this shared palette
// in the map, its legend and the domain selectors.
const PROBLEM_DOMAIN_COLORS: Record<string, string> = {
  "logic": "#526473",
  "category-theory": "#a42a83",
  "algebra": "#7c3fb3",
  "linear-algebra": "#4058c5",
  "arithmetic": "#ba3d43",
  "algebraic-geometry": "#79395c",
  "geometry": "#9b6900",
  "differential-geometry": "#677900",
  "general-topology": "#087d77",
  "algebraic-topology": "#267346",
  "real-analysis": "#1263a3",
  "functional-analysis": "#7661a8",
  "complex-analysis": "#b33c79",
  "several-variable-functions": "#087991",
  "differential-equations": "#b35716",
  "probability-statistics": "#37813f",
  "graphs-discrete-math": "#4e4388",
  "computation": "#bb4a2b",
  "history-of-mathematics": "#745b42",
  "applied-mathematics": "#005460",
  "enigma": "#7b7131",
  "other": "#636569"
};

function problemDomain(
  value: string,
  label: string,
  domain: MathDomain,
  glyph: string,
  family: ProblemDomainFamily,
  diff: number,
  year: number,
  aliases: string[] = []
): ProblemDomainOption {
  return { ...option(value, label, domain, aliases), color: PROBLEM_DOMAIN_COLORS[value] ?? PROBLEM_DOMAIN_COLORS.other, glyph, family, diff, year };
}

function withSubdomains(
  domain: ProblemDomainOption,
  entries: Array<[value: string, label: string, aliases?: string[]]>
): ProblemDomainOption {
  const children = entries
    .map(([value, label, aliases = []]) => option(value, label, domain.domain, aliases))
    .sort((left, right) => left.label.localeCompare(right.label, "en"));

  return { ...domain, children };
}

export const PROBLEM_DOMAINS: ProblemDomainOption[] = [
  withSubdomains(
    problemDomain("logic", "Logic and foundations", MathDomain.LOGIC, "ℵ", "found", 2, 1847, [
      MathDomain.LOGIC, "03", "03-XX", "Mathematical formalism", "Formalisme mathématique",
      // Retired subdomains: content already filed under them now belongs to the domain itself.
      "logic-computability", "03D", "03Dxx", "Computability", "Calculabilité",
      "logic-mathematical-logic", "03B", "03Bxx", "General logic", "Logique générale",
      "Mathematical logic", "Logique mathématique"
    ]),
    [
      ["logic-descriptive-set-theory", "Descriptive set theory", ["03E15"]],
      ["logic-model-theory", "Model theory", ["03C", "03Cxx"]],
      ["logic-ordinals-cardinals", "Ordinals and cardinals", ["03E10"]],
      ["logic-proof-theory", "Proof theory", ["03F", "03Fxx", "03F03"]],
      ["logic-set-theory", "Set theory", ["03E", "03Exx"]]
    ]
  ),
  problemDomain("category-theory", "Category theory", MathDomain.ALGEBRA, "→", "found", 4, 1945, ["18", "18-XX", "category-theory-categories"]),
  withSubdomains(
    problemDomain("algebra", "General algebra", MathDomain.ALGEBRA, "x", "found", 2, 820, [MathDomain.ALGEBRA, "06", "06-XX", "08", "08-XX", "12", "12-XX", "13", "13-XX", "16", "16-XX", "17", "17-XX", "19", "19-XX", "22", "22-XX"]),
    [
      ["algebra-group-actions", "Group actions", ["Group action"]],
      ["algebra-fields", "Fields", ["Field"]],
      ["algebra-galois-theory", "Galois theory"],
      ["algebra-groups", "Groups", ["Group"]],
      ["algebra-modules", "Modules", ["Module"]],
      ["algebra-permutations", "Permutations", ["Permutation"]],
      ["algebra-rings", "Rings", ["Ring"]],
      ["representation-theory", "Representation theory", ["20", "20-XX"]]
    ]
  ),
  withSubdomains(
    problemDomain("linear-algebra", "Linear algebra", MathDomain.ALGEBRA, "▦", "found", 2, 1850, ["15", "15-XX"]),
    [
      ["linear-algebra-euclidean-spaces", "Euclidean vector spaces", ["Euclidean vector space"]],
      ["linear-algebra-hilbert-spaces", "Pre-Hilbert and Hilbert spaces", ["Hilbert and pre-Hilbert space"]],
      ["linear-algebra-lie-algebras", "Lie algebras", ["Lie algebra"]],
      ["linear-algebra-endomorphism-reduction", "Reduction of endomorphisms", ["Reduction of endomorphism"]],
      ["linear-algebra-polynomial", "Polynomials", ["Polynomial"]],
      ["linear-algebra-representations-characters", "Representations and characters", ["Representation and character"]]
    ]
  ),
  withSubdomains(
    problemDomain("arithmetic", "Arithmetic", MathDomain.ARITHMETIC, "ℤ", "found", 3, -300, [MathDomain.ARITHMETIC]),
    [["number-theory", "Number theory", [MathDomain.ARITHMETIC, "11", "11-XX"]]]
  ),
  problemDomain("algebraic-geometry", "Algebraic geometry", MathDomain.ALGEBRA, "⊙", "geom", 4, 1900, ["14", "14-XX"]),
  withSubdomains(
    problemDomain("geometry", "Geometry", MathDomain.GEOMETRY, "△", "geom", 2, -300, [MathDomain.GEOMETRY, "51", "51-XX", "52", "52-XX", "linear-algebra-geometry"]),
    [["geometry-non-euclidean-geometry", "Non-euclidean geometry"]]
  ),
  withSubdomains(
    problemDomain("differential-geometry", "Differential geometry", MathDomain.GEOMETRY, "∂", "geom", 4, 1827, ["53", "53-XX", "58", "58-XX", "topology-differential-geometry"]),
    [
      ["differential-geometry-de-rham-cohomology", "de Rham cohomology", ["De Rham cohomology"]],
      ["differential-geometry-manifolds", "Differentiable manifolds", ["Differentiable manifold", "Variétés différentielles"]]
    ]
  ),
  withSubdomains(
    problemDomain("general-topology", "Topology", MathDomain.TOPOLOGY, "∞", "geom", 3, 1895, [MathDomain.TOPOLOGY, "54", "54-XX", "57", "57-XX", "topology-general-topology"]),
    [
      ["topology-compact-sets", "Compactness", ["Compact set"]],
      ["topology-connectedness", "Connectedness"],
      ["algebraic-topology-knot-theory", "Knot theory"],
      ["topology-metric-spaces", "Metric spaces", ["Metric space"]],
      ["topology-normed-vector-spaces", "Normed vector spaces", ["Normed vector space"]]
    ]
  ),
  {
    ...problemDomain("algebraic-topology", "Algebraic topology", MathDomain.TOPOLOGY, "π₁", "geom", 4, 1895, ["topology-algebraic-topology", "55", "55-XX"]),
    children: [
      option("algebraic-topology-fundamental-group", "Fundamental groups", MathDomain.TOPOLOGY, ["Fundamental group"]),
      option("algebraic-topology-homology-cohomology", "Homology and cohomology", MathDomain.TOPOLOGY, ["Homology/Cohomology"]),
      option("topology-riemann-surfaces", "Riemann surfaces", MathDomain.TOPOLOGY, ["Riemann surface"])
    ]
  },
  withSubdomains(
    problemDomain("real-analysis", "Real analysis", MathDomain.ANALYSIS, "ℝ", "ana", 3, 1700, [MathDomain.ANALYSIS, "26", "26-XX", "28", "28-XX", "40", "40-XX"]),
    [
      ["real-analysis-continuity", "Continuity and uniform continuity"],
      ["real-analysis-differentiation", "Differentiation"],
      ["real-analysis-power-series", "Power series"],
      ["real-analysis-real-functions", "Real functions", ["Real function"]],
      ["real-analysis-riemann-integration", "Riemann integration"],
      ["real-analysis-sequences-series", "Sequences and series", ["Sequence and series"]],
      ["real-analysis-sequences-series-functions", "Sequences and series of functions", ["Sequence and series of function"]]
    ]
  ),
  withSubdomains(
    problemDomain("functional-analysis", "Functional analysis", MathDomain.ANALYSIS, "ƒ", "ana", 4, 1900, ["46", "46-XX", "47", "47-XX", "multivariable-analysis-functional-analysis"]),
    [
      ["functional-analysis-convexity", "Convexity", ["Convexité"]],
      ["multivariable-analysis-distributions", "Distributions", ["Distribution"]],
      ["multivariable-analysis-lebesgue-integration", "Lebesgue integration"],
      ["multivariable-analysis-measure-theory", "Measure theory"]
    ]
  ),
  withSubdomains(
    problemDomain("complex-analysis", "Complex analysis", MathDomain.ANALYSIS, "ℂ", "ana", 3, 1825, ["30", "30-XX", "31", "31-XX", "32", "32-XX"]),
    [
      ["complex-analysis-holomorphism", "Holomorphism"],
      ["real-analysis-fourier-series", "Fourier series"]
    ]
  ),
  withSubdomains(
    problemDomain("several-variable-functions", "Functions of several variables", MathDomain.ANALYSIS, "ℝᵈ", "ana", 3, 1800, ["Function of several variables"]),
    [
      ["multivariable-analysis-differentiation", "Differential calculus", ["Differential"]],
      ["multivariable-analysis-fourier-integration", "Fourier transform"]
    ]
  ),
  withSubdomains(
    problemDomain("differential-equations", "Differential equations", MathDomain.ANALYSIS, "∇", "ana", 3, 1690, ["Differential equation", "34", "34-XX", "35", "35-XX", "37", "37-XX", "39", "39-XX"]),
    [
      ["differential-equations-ordinary", "Ordinary differential equations", ["Ordinary differential equation", "real-analysis-ordinary-differential-equations"]],
      ["differential-equations-partial", "Partial differential equations", ["Partial differential equation"]]
    ]
  ),
  withSubdomains(
    problemDomain("probability-statistics", "Probability and statistics", MathDomain.PROBABILITY, "ℙ", "prob", 2, 1654, [MathDomain.PROBABILITY, "60", "60-XX", "62", "62-XX"]),
    [
      ["probability-finite-spaces", "Probability on finite sample spaces", ["Probability on finite space"]],
      ["probability-game-theory", "Game theory"],
      ["probability-random-variables", "Random variables", ["Random variable"]],
      ["probability-statistical-methods", "Statistics"],
      ["probability-stochastic-processes", "Stochastic processes", ["Stochastic process"]]
    ]
  ),
  {
    ...problemDomain("graphs-discrete-math", "Discrete mathematics", MathDomain.COMBINATORICS, "Σ", "prob", 2, 1736, [MathDomain.COMBINATORICS, "68", "68-XX", "90", "90-XX", "94", "94-XX"]),
    children: [
      option("combinatorics", "Combinatorics", MathDomain.COMBINATORICS, [MathDomain.COMBINATORICS, "05", "05-XX", "discrete-mathematics-combinatorics"]),
      option("discrete-mathematics-discrete-analysis", "Discrete analysis", MathDomain.COMBINATORICS),
      option("discrete-mathematics-graph-theory", "Graph theory", MathDomain.COMBINATORICS)
    ]
  },
  withSubdomains(
    problemDomain("computation", "Computation", MathDomain.ALGEBRA, "√", "app", 0.5, 1000),
    [
      ["computation-numerical-calculation", "Numerical calculation"],
      ["computation-algebraic-manipulation", "Algebraic manipulation"],
      ["computation-proportionality-percentages", "Proportionality and percentages"],
      ["computation-asymptotics", "Asymptotic analysis"],
      ["computation-equation-solving", "Equation solving"],
      ["computation-inequalities", "Inequalities and inequality solving", ["Inequality"]]
    ]
  ),
  problemDomain("history-of-mathematics", "History of mathematics", MathDomain.OTHER, "𓀞", "app", 1, -600, ["01", "01-XX"]),
  withSubdomains(
    problemDomain("applied-mathematics", "Applied mathematics", MathDomain.OTHER, "💻", "app", 1, 9999),
    [
      ["other-biology", "Biology"],
      ["other-chemistry", "Chemistry"],
      ["other-computing", "Computing"],
      ["other-economics-finance", "Economics and finance"],
      ["other-physics", "Physics"],
      ["other-real-world-problem", "Everyday life problems", ["Real-world problem"]],
      ["scientific-computing", "Scientific computing", ["65", "65-XX"]],
      ["mathematical-physics", "Mathematical physics", ["70", "70-XX", "74", "74-XX", "76", "76-XX", "78", "78-XX", "80", "80-XX", "81", "81-XX", "82", "82-XX", "83", "83-XX"]]
    ]
  ),
  problemDomain("enigma", "Puzzles", MathDomain.OTHER, "?", "other", 0, 9999, ["Enigma"]),
  // Keep the persisted default code distinct from applied mathematics.
  problemDomain("other", "Other", MathDomain.OTHER, "⋯", "other", 1, 9999, [MathDomain.OTHER, "misc", "00", "00-XX", "33", "33-XX", "41", "41-XX", "42", "42-XX", "43", "43-XX", "44", "44-XX", "45", "45-XX", "49", "49-XX", "85", "85-XX", "86", "86-XX", "91", "91-XX", "92", "92-XX", "93", "93-XX", "97", "97-XX"])
];

/**
 * Domains offered for problems. "other" stays a stored fallback, used by concepts
 * and by problems filed before it was retired, but it can no longer be chosen.
 */
export const SELECTABLE_PROBLEM_DOMAINS = PROBLEM_DOMAINS.filter((domain) => domain.value !== "other");

export const FLAT_PROBLEM_DOMAIN_OPTIONS = PROBLEM_DOMAINS.flatMap((domain) => [domain, ...(domain.children ?? [])]);

const DOMAIN_DESCRIPTIONS: Partial<Record<string, string>> = {
  [MathDomain.COMBINATORICS]:
    "Problems about finite and discrete structures, including counting, configurations, graphs, algorithms, and information-theoretic viewpoints.",
  "combinatorics":
    "Combinatorics studies discrete arrangements and finite structures: counting, extremal questions, graphs, designs, and related configurations.",
  [MathDomain.ALGEBRA]:
    "Problems about algebraic structures and number-theoretic objects, from equations and matrices to groups, rings, fields, and categories.",
  "linear-algebra":
    "Linear and multilinear algebra focuses on vector spaces, linear maps, matrices, determinants, eigenvalues, and tensor-like constructions."
};

export function findDomainOption(value: string | MathDomain | null | undefined) {
  if (!value) return undefined;
  const raw = String(value).trim();
  const normalized = raw.toUpperCase().replace(/\s+/g, "_");
  const options = [...FLAT_PROBLEM_DOMAIN_OPTIONS, ...FLAT_DOMAIN_OPTIONS];

  // A parent's broad enum alias must not shadow a child's canonical code
  // (for example COMBINATORICS on graphs-discrete-math versus combinatorics).
  const exactMatch = FLAT_PROBLEM_DOMAIN_OPTIONS.find((item) => item.value.toUpperCase() === normalized);
  if (exactMatch) return exactMatch;

  const codeMatch = options.find((item) => {
    const itemValue = item.value.toUpperCase();
    const aliases = item.aliases?.map((alias) => alias.toUpperCase()) ?? [];
    return itemValue === normalized || aliases.includes(normalized) || aliases.includes(raw.toUpperCase());
  });
  if (codeMatch) return codeMatch;

  return options.find((item) => item.label.toLowerCase() === raw.toLowerCase());
}

export function domainLabel(domain: MathDomain | string) {
  return findDomainOption(domain)?.label ?? "Other";
}

export function parentProblemDomainForCode(value: string | MathDomain | null | undefined) {
  const option = findDomainOption(value);
  if (!option) return undefined;

  return PROBLEM_DOMAINS.find(
    (domain) => domain.value === option.value || domain.children?.some((child) => child.value === option.value)
  );
}

export function translatedDomainLabel(
  domain: MathDomain | string,
  labels: Partial<Record<string, string>>
) {
  const option = findDomainOption(domain);
  if (!option) return labels[MathDomain.OTHER] ?? "Other";
  const parent = parentProblemDomainForCode(option.value);
  if (parent && parent.value !== option.value) {
    return labels[option.value] ?? option.label;
  }
  return labels[option.value] ?? labels[option.domain] ?? option.label;
}

/** Alphabetical order by displayed label, with the catch-all "other" domain last. */
export function compareDomainOptions(left: DomainOption, right: DomainOption) {
  const leftIsOther = left.value === "other";
  const rightIsOther = right.value === "other";
  if (leftIsOther !== rightIsOther) return leftIsOther ? 1 : -1;
  return left.label.localeCompare(right.label, undefined, { sensitivity: "base" });
}

export function translatedDomainOptions<T extends DomainOption>(
  domains: readonly T[],
  labels: Partial<Record<string, string>>
): T[] {
  return (domains.map((domain) => ({
    ...domain,
    label: translatedDomainLabel(domain.value, labels),
    ...(domain.children
      ? { children: translatedDomainOptions(domain.children, labels) }
      : {})
  })) as T[]).sort(compareDomainOptions);
}

export function domainDescription(domain: MathDomain | string | null | undefined) {
  const option = findDomainOption(domain);
  if (!option) return null;
  return DOMAIN_DESCRIPTIONS[option.value] ?? `Problems in ${option.label.toLowerCase()}.`;
}

export function coarseDomainForCode(value: string | MathDomain | null | undefined): MathDomain {
  const option = findDomainOption(value);
  if (option) return option.domain;

  const input = String(value ?? "").toUpperCase() as MathDomain;
  return Object.values(MathDomain).includes(input) ? input : MathDomain.OTHER;
}

export function parseMathDomain(value: FormDataEntryValue | null): MathDomain {
  return coarseDomainForCode(String(value ?? ""));
}

export function parseDomainCode(value: FormDataEntryValue | string | null | undefined): string {
  const raw = String(value ?? "").trim();
  if (!raw) return findDomainOption(MathDomain.OTHER)?.value ?? MathDomain.OTHER;
  return findDomainOption(raw)?.value ?? findDomainOption(MathDomain.OTHER)?.value ?? MathDomain.OTHER;
}

export function domainCodeAliases(value: string | MathDomain | null | undefined): string[] {
  const option = findDomainOption(value);
  return option
    ? [
        option.value,
        ...(option.aliases ?? []),
        // The picker has two levels. Broaden the filter without merging the stored codes.
        ...(option.value === "logic-set-theory"
          ? [...domainCodeAliases("logic-descriptive-set-theory"), ...domainCodeAliases("logic-ordinals-cardinals")]
          : []),
        ...(option.children?.flatMap((child) => [child.value, ...(child.aliases ?? [])]) ?? [])
      ]
    : [String(value ?? "")].filter(Boolean);
}
