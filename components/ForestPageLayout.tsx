import type { ReactElement, ReactNode } from "react";

type ForestPageLayoutProps = {
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  description?: ReactNode;
  eyebrow?: ReactNode;
  heroAlt?: string;
  heroImage?: string | ReactElement;
  meta?: ReactNode;
  sidebar?: ReactNode;
  title: ReactNode;
  titleBelowHero?: boolean;
  workspaceClassName?: string;
};

export function ForestPageLayout({
  actions,
  children,
  className,
  description,
  eyebrow,
  heroAlt = "Ivan Shishkin forest painting",
  heroImage = "/art/brook-in-the-forest.jpg",
  meta,
  sidebar,
  title,
  titleBelowHero = false,
  workspaceClassName
}: ForestPageLayoutProps) {
  const shellClassName = className ? `forest-page-shell ${className}` : "forest-page-shell";
  const workspaceClassNames = [
    "forest-page-workspace",
    sidebar ? "forest-page-workspace-with-sidebar" : null,
    workspaceClassName
  ]
    .filter(Boolean)
    .join(" ");

  const titleContent = (
    <div className="forest-page-hero-content">
      <div>
        {eyebrow && <p className="forest-page-hero-kicker">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="forest-page-hero-description">{description}</p>}
      </div>
      {(meta || actions) && (
        <div className="forest-page-hero-meta">
          {meta}
          {actions && <div className="forest-page-hero-actions">{actions}</div>}
        </div>
      )}
    </div>
  );

  return (
    <div className={shellClassName}>
      <section className={`forest-page-hero${titleBelowHero ? " forest-page-hero-compact" : ""}`}>
        {typeof heroImage === "string" ? <img src={heroImage} alt={heroAlt} /> : heroImage}
        <div className="forest-page-hero-overlay" />
        {!titleBelowHero && titleContent}
      </section>

      {titleBelowHero && <header className="forest-page-title-strip">{titleContent}</header>}

      <div className={workspaceClassNames}>
        <div className="forest-page-primary">{children}</div>
        {sidebar && <aside className="forest-page-sidebar">{sidebar}</aside>}
      </div>
    </div>
  );
}
