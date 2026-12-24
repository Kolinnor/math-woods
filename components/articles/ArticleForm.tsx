"use client";

import { ImagePlus, X } from "lucide-react";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { CONTENT_LIMITS } from "@/lib/content-limits";
import { saveArticleAction } from "@/lib/actions/article-actions";
import { ArticleCollaborators, type Collaborator } from "./ArticleCollaborators";

type Props = {
  id: number | null;
  creationKey: string;
  initialThumbnail: string | null;
  originalId: number | null;
  version: number;
  owner: boolean;
  direct: boolean;
  outdated: boolean;
  collaborators: Collaborator[];
  published: boolean;
  saved: boolean;
  fr: boolean;
  children: ReactNode;
};

export function ArticleForm({ id, initialThumbnail, creationKey, originalId, version, fr, children, saved, published, owner, direct, outdated, collaborators }: Props) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const [thumbnail, setThumbnail] = useState<{ url: string; file?: File } | null>(
    initialThumbnail ? { url: initialThumbnail } : null
  );
  const [imageError, setImageError] = useState("");
  useEffect(() => () => {
    if (thumbnail?.file) URL.revokeObjectURL(thumbnail.url);
  }, [thumbnail]);

  function chooseImage(file: File | null) {
    setError("");
    if (file && (!file.size || file.size > CONTENT_LIMITS.articleImageBytes || !/^image\/(jpeg|png|webp|avif)$/.test(file.type))) {
      setImageError(fr ? "Choisissez une image JPEG, PNG, WebP ou AVIF de 5 Mo maximum."
        : "Choose a JPEG, PNG, WebP or AVIF image up to 5 MB.");
      return;
    }
    setImageError("");
    setThumbnail(file ? { url: URL.createObjectURL(file), file } : null);
    setDirty(true);
  }

  return (
    <form method="post" className="essay-form" onInput={() => setDirty(true)} onChange={() => setDirty(true)} onSubmit={event => {
      event.preventDefault();
      if (pending) return;
      const data = new FormData(event.currentTarget);
      if (thumbnail?.file) data.set("thumbnailFile", thumbnail.file);
      if (initialThumbnail && !thumbnail) data.set("removeThumbnail", "1");
      if (String(data.get("editorSearch") ?? "").trim()) {
        setError(fr ? "Choisissez une personne dans la liste ou effacez votre recherche."
          : "Select someone from the list or clear your search.");
        return;
      }
      const submitter = (event.nativeEvent as SubmitEvent).submitter;
      data.set("intent", submitter?.getAttribute("value") || "draft");
      if (direct) data.set("direct", "1");
      if (process.env.MATH_WOODS_BUILD) data.set("editorBuild", process.env.MATH_WOODS_BUILD);
      setError("");
      start(async () => {
        try {
          const result = await saveArticleAction(id, version, creationKey, originalId, data);
          if (result && "reload" in result) {
            window.location.replace(result.reload);
          } else if (result?.error) setError(result.error);
        } catch {
          setError(fr ? "Échec de l’enregistrement. Réessayez." : "Could not save your work. Please retry.");
        }
      });
    }}>
      {children}
      <section className="essay-image-field">
        {thumbnail && <img className="essay-thumbnail" src={thumbnail.url} alt={fr ? "Aperçu de la vignette" : "Thumbnail preview"} />}
        <div>
          <strong>{fr ? "Image dans la liste des explorations" : "Image in the explorations list"}</strong>
          <p className="muted text-sm">{fr ? "Facultatif · JPEG, PNG, WebP ou AVIF · 5 Mo maximum" : "Optional · JPEG, PNG, WebP or AVIF · Up to 5 MB"}</p>
          <input ref={picker} hidden type="file" accept="image/jpeg,image/png,image/webp,image/avif"
            onChange={event => {
              const file = event.currentTarget.files?.[0];
              if (file) chooseImage(file);
              event.currentTarget.value = "";
            }} />
          <div className="essay-meta">
            <button type="button" className="secondary" disabled={pending} onClick={() => picker.current?.click()}>
              <ImagePlus size={16} aria-hidden="true" />{thumbnail ? (fr ? "Remplacer" : "Replace") : (fr ? "Ajouter une image" : "Add an image")}
            </button>
            {thumbnail && <button type="button" className="secondary" disabled={pending} onClick={() => chooseImage(null)}>
              <X size={16} aria-hidden="true" />{fr ? "Retirer" : "Remove"}
            </button>}
          </div>
          {imageError && <p role="alert">{imageError}</p>}
        </div>
      </section>
      {owner && <ArticleCollaborators candidates={collaborators} fr={fr} onChange={() => { setDirty(true); setError(""); }} />}
      {owner && outdated && <label className="essay-overwrite">
        <input type="checkbox" name="overwrite" />
        {fr ? "J’ai vérifié la dernière version et je souhaite la remplacer par ce brouillon."
          : "I have checked the latest version and want to replace it with this draft."}
      </label>}
      <footer className="essay-actions">
        {error && <span role="alert">{error}</span>}
        <span role="status">{pending ? "…" : !dirty && saved && !error ? (fr ? "Brouillon enregistré" : "Draft saved") : null}</span>
        {!direct && <>
          <button type="submit" className="secondary" value="draft" disabled={pending}>{fr ? "Enregistrer le brouillon" : "Save draft"}</button>
          <button type="submit" className="secondary" value="preview" disabled={pending}>{fr ? "Aperçu" : "Preview"}</button>
        </>}
        {(owner || direct) && <button type="submit" value="publish" disabled={pending}>{published
          ? (fr ? "Publier les modifications" : "Publish changes") : (fr ? "Publier" : "Publish")}</button>}
      </footer>
    </form>
  );
}
