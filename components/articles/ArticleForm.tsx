"use client";

import { useState, useTransition, type ReactNode } from "react";
import { saveArticleAction } from "@/lib/actions/article-actions";

type Props = {
  id: number | null;
  creationKey: string;
  originalId: number | null;
  version: number;
  owner: boolean;
  published: boolean;
  saved: boolean;
  fr: boolean;
  children: ReactNode;
};

export function ArticleForm({ id, creationKey, originalId, version, fr, children, saved, published, owner }: Props) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  return (
    <form method="post" className="essay-form" onChange={() => setDirty(true)} onSubmit={event => {
      event.preventDefault();
      if (pending) return;
      const data = new FormData(event.currentTarget);
      const submitter = (event.nativeEvent as SubmitEvent).submitter;
      data.set("intent", submitter?.getAttribute("value") || "draft");
      setError("");
      start(async () => {
        try {
          const result = await saveArticleAction(id, version, creationKey, originalId, data);
          if (result?.error) setError(result.error);
        } catch {
          setError(fr ? "Échec de l’enregistrement. Réessayez." : "Could not save your work. Please retry.");
        }
      });
    }}>
      {children}
      <footer className="essay-actions">
        {error && <span role="alert">{error}</span>}
        <span role="status">{pending ? "…" : !dirty && saved && !error ? (fr ? "Brouillon enregistré" : "Draft saved") : null}</span>
        <button type="submit" className="secondary" value="draft" disabled={pending}>{fr ? "Enregistrer le brouillon" : "Save draft"}</button>
        <button type="submit" className="secondary" value="preview" disabled={pending}>{fr ? "Aperçu" : "Preview"}</button>
        {owner && <button type="submit" value="publish" disabled={pending}>{published
          ? (fr ? "Publier les modifications" : "Publish changes") : (fr ? "Publier" : "Publish")}</button>}
      </footer>
    </form>
  );
}
