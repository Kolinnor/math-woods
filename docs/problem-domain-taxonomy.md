# Problem domain taxonomy — 2026-09-05

Based on Thomas Lejeune's PR #7, commit `d3d6117d8b1746dae06bb707c1bbc391c1c614ca`.
This integration covers domains only; concept usefulness votes and concept content
templates are not included.

## Compatibility

- Existing stored codes remain selectable or resolve through aliases. No data
  migration is needed: filters expand aliases and form parsing normalizes them
  when a contributor saves an edit. Spoiler flags follow the normalized code.
- Representation theory remains a subdomain of algebra. Scientific computing and
  mathematical physics remain distinct subdomains of applied mathematics.
- Algebraic geometry remains a top-level domain.
- `other` remains the default Other category. Applied mathematics uses the new
  `applied-mathematics` code; `misc` is an alias of `other`.
- The old category-theory, general-topology and differential-geometry subdomain
  codes become aliases of their corresponding parent. The old ordinary differential
  equations code aliases `differential-equations-ordinary`.
- `topology-algebraic-topology` and `discrete-mathematics-combinatorics` alias
  `algebraic-topology` and `combinatorics`. MSC 01 moves to history of mathematics.
- Domain tile progress and problem/exercise counts aggregate under the current
  parent so categories moved into subdomains remain counted.
- Hero images reuse existing assets; see `domain-hero-art.md`.

`tests/fixtures/problem-domains-before-pr7.json` records the previous codes and
aliases independently of the new implementation. Core tests check their parsing,
filter inclusion, editable spoiler flags, visible parents and translated labels.

## Logic and foundations · 2026-12-21

The shared picker for problems and concepts uses **Logic and foundations**
(*Logique et fondements*) for `logic` and **General logic** (*Logique générale*)
for `logic-mathematical-logic`. Existing codes, the ⊢ symbol and previous labels
remain supported. Category theory and puzzles keep their own domains.

The six options are general logic, model theory, set theory, descriptive set
theory, proof theory (*Théorie de la démonstration*) and computability
(*Calculabilité*). The last two cover the study of formal proofs and of what
algorithms can compute. A problem asking for a proof or a numerical calculation
does not automatically belong to either. The existing computation domain is
unchanged. The picker accepts the corresponding MSC group codes as aliases.

**Descriptive set theory** (*Théorie descriptive des ensembles*, MSC 03E15)
has its own code, `logic-descriptive-set-theory`. The two-level picker shows
it alongside set theory. The set theory filter also matches descriptive set
theory, so a contributor only needs one slot for both. The reverse filter
stays specific. Topology can be selected independently when relevant.

Existing content keeps its original codes. An editor can add the new domain
where definability or the complexity of sets and relations is central to the
problem. Merely using a Polish space does not determine the subject.

## Convexity and differentiable manifolds · 2026-12-23

Functional analysis gains **Convexity** (*Convexité*), `functional-analysis-convexity`.
Its former subdomain with the same name as the domain is removed: the code
`multivariable-analysis-functional-analysis` becomes an alias of
`functional-analysis`, so existing content stays in the domain without a data migration.
MSC 52 (convex and discrete geometry) still belongs to geometry.

Differential geometry gains **Differentiable manifolds** (*Variétés différentielles*),
`differential-geometry-manifolds`.
