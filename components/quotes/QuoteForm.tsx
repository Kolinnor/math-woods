"use client";

import { useState } from "react";
import Link from "next/link";
import type { QuoteAttribution } from "@prisma/client";
import { ActionFeedbackForm } from "@/components/ActionFeedbackForm";
import { LibraryEntryPicker, type LibraryEntryOption } from "@/components/library/LibraryEntryPicker";
import { MarkdownEditor } from "@/components/markdown/MarkdownEditor";
import { QuoteFace } from "@/components/quotes/QuoteFace";
import { saveQuoteAction } from "@/lib/actions/quote-actions";

export type QuoteValues = {
  id: number; version: string; language: string; text: string; attribution: QuoteAttribution;
  attributedTo: string; provenance: string; passage: string; dateLabel: string; noteMarkdown: string;
  provenanceDetails: string; problemSlugs: string; conceptSlugs: string; homeEligible: boolean;
  person: LibraryEntryOption | null; reference: LibraryEntryOption | null;
};

export function QuoteForm({ locale, admin, initial, translating, filters }: {
  locale: "fr" | "en"; admin: boolean; initial: QuoteValues | null; translating: boolean; filters: string;
}) {
  const fr = locale === "fr";
  const editing = initial && !translating;
  const [language, setLanguage] = useState(translating ? (initial?.language === "fr" ? "en" : "fr") : initial?.language ?? locale);
  const [text, setText] = useState(editing ? initial.text : "");
  const [attribution, setAttribution] = useState<QuoteAttribution>(initial?.attribution ?? "ATTRIBUTED");
  const [person, setPerson] = useState(initial?.person ?? null);
  const [reference, setReference] = useState(initial?.reference ?? null);
  const [author, setAuthor] = useState(initial?.attributedTo ?? "");
  const [source, setSource] = useState(initial?.provenance ?? "");
  const [dateLabel, setDate] = useState(initial?.dateLabel ?? "");
  const [passage, setPassage] = useState(initial?.passage ?? "");
  const anonymous = attribution === "ANONYMOUS";
  const content = {
    text, language, attribution, attributedTo: anonymous ? null : person?.label ?? author,
    provenance: reference?.label ?? source, dateLabel, passage
  };
  return <ActionFeedbackForm className="mw-quote-form panel" action={saveQuoteAction.bind(null,
    editing ? initial.id : null, translating ? initial!.id : null, editing ? filters : ""
  )}>
    {editing && <input type="hidden" name="version" value={initial.version} />}
    {translating && initial && <div>
      <strong>{fr ? "Texte original" : "Original text"}</strong>
      <blockquote>{initial.text}</blockquote>
      {initial.noteMarkdown && <details><summary>{fr ? "Commentaire original" : "Original commentary"}</summary><p>{initial.noteMarkdown}</p></details>}
    </div>}
    <div className="mw-quote-pair">
      <label>{fr ? "Langue" : "Language"}
        {initial ? <><input type="hidden" name="language" value={language} /><strong>{language === "fr" ? "Français" : "English"}</strong></> :
          <select name="language" value={language} onChange={event => setLanguage(event.target.value)}>
            <option value="fr">Français</option><option value="en">English</option>
          </select>}
      </label>
      <label>{fr ? "Date ou période" : "Date or period"}<input name="dateLabel" value={dateLabel} maxLength={80}
        placeholder={fr ? "Vers 1900" : "Around 1900"} onChange={event => setDate(event.target.value)} /></label>
    </div>
    <label>{fr ? "Citation" : "Quote"}
      <textarea name="text" required rows={4} maxLength={1200} value={text}
        placeholder={fr ? "Sans guillemets. Formules entre $…$." : "Omit quotation marks. Put formulas inside $…$."}
        onChange={event => setText(event.target.value)} />
    </label>
    <div className="mw-quote-pair">
      <label>{fr ? "Attribution" : "Attribution"}
        <select name="attribution" value={attribution} onChange={event => setAttribution(event.target.value as QuoteAttribution)}>
          <option value="ATTESTED">{fr ? "Attestée" : "Verified"}</option>
          <option value="ATTRIBUTED">{fr ? "Attribuée à" : "Attributed to"}</option>
          <option value="UNCERTAIN">{fr ? "Incertaine" : "Uncertain"}</option>
          <option value="ANONYMOUS">{fr ? "Anonyme" : "Anonymous"}</option>
        </select>
      </label>
      {!anonymous && <div className="mw-quote-lookup">
        <LibraryEntryPicker name="mathematicianId" kind="mathematician" locale={language === "fr" ? "fr" : "en"}
          label={fr ? "Auteur dans la bibliothèque" : "Author in the library"} initial={person} onPick={setPerson} />
        {!person && <label>{fr ? "Ou nom libre" : "Or enter a name"}<input maxLength={160} name="attributedTo" value={author} onChange={event => setAuthor(event.target.value)} /></label>}
      </div>}
    </div>
    <div className="mw-quote-pair">
      <div className="mw-quote-lookup">
        <LibraryEntryPicker name="referenceId" kind="reference" locale={language === "fr" ? "fr" : "en"}
          label={fr ? "Référence de la bibliothèque" : "Library reference"} initial={reference} onPick={setReference} />
        {!reference && <label>{fr ? "Ou source libre" : "Or enter a source"}<input name="provenance" maxLength={240} value={source} onChange={event => setSource(event.target.value)} /></label>}
      </div>
      <label>{fr ? "Passage" : "Location"}<input name="passage" maxLength={240} value={passage}
        placeholder={fr ? "Chapitre III, p. 42" : "Chapter III, p. 42"} onChange={event => setPassage(event.target.value)} /></label>
    </div>
    <details open={Boolean(initial?.provenanceDetails || initial?.conceptSlugs || initial?.problemSlugs || initial?.noteMarkdown)}>
      <summary>{fr ? "Contexte et pages liées" : "Context and related pages"}</summary>
      <div className="mw-quote-extra">
        <label>{fr ? "Précisions sur la source" : "Source details"}<textarea name="provenanceDetails" rows={2} maxLength={4000} defaultValue={initial?.provenanceDetails} /></label>
        <div><strong>{fr ? "Commentaire" : "Commentary"}</strong>
          <MarkdownEditor name="noteMarkdown" ariaLabel={fr ? "Commentaire" : "Commentary"} initialValue={editing ? initial.noteMarkdown : ""}
            minHeight="7rem" maxLength={4000} localDrafts={false} />
        </div>
        <p className="muted">{fr ? "Collez les adresses ou les identifiants des pages, séparés par des espaces." : "Paste page addresses or slugs, separated by spaces."}</p>
        <div className="mw-quote-pair">
          <label>{fr ? "Problèmes liés" : "Related problems"}<textarea name="problemSlugs" rows={2} maxLength={4000} defaultValue={initial?.problemSlugs} /></label>
          <label>{fr ? "Concepts liés" : "Related concepts"}<textarea name="conceptSlugs" rows={2} maxLength={4000} defaultValue={initial?.conceptSlugs} /></label>
        </div>
      </div>
    </details>
    {admin ? <div className="mw-quote-choice">
      <label className="checkbox-field"><input type="checkbox" name="homeEligible" defaultChecked={Boolean(editing && initial.homeEligible)} />
        {fr ? "Peut apparaître comme citation du jour" : "May appear as the quote of the day"}</label>
      <small>{fr ? "La sélection change chaque jour à minuit, heure de Paris." : "The selection changes at midnight, Paris time."}</small>
    </div> : editing && initial.homeEligible && <p className="quality-banner quality-unreviewed">
      {fr ? "Modifier cette citation ou son commentaire la retirera de la sélection du jour jusqu’à validation." : "Changing this quote or its commentary removes it from the daily selection until approved."}
    </p>}
    {text.trim() && <div className="mw-quote-extra"><strong>{admin ? (fr ? "Aperçu sur l’accueil" : "Homepage preview") : (fr ? "Aperçu" : "Preview")}</strong>
      <QuoteFace daily={admin} locale={language === "fr" ? "fr" : "en"} quote={content} portrait={person} />
    </div>}
    <div className="mw-quote-tools">
      <button type="submit">{editing ? (fr ? "Enregistrer" : "Save") : (fr ? "Publier" : "Publish")}</button>
      <Link href={filters ? `/library/quotes?${filters}` : "/library/quotes"} className="button secondary">{fr ? "Annuler" : "Cancel"}</Link>
    </div>
  </ActionFeedbackForm>;
}
