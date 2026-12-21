"use client";

import { ListOrdered } from "lucide-react";
import { useState } from "react";
import { FieldHelp } from "@/components/FieldHelp";
import { GuidedExerciseFields } from "@/components/GuidedExerciseFields";
import { GUIDED_EXERCISE_TOGGLE_FIELD } from "@/lib/guided-exercise-fields";

const LABELS = {
  fr: {
    toggle: "Ajouter un exercice guidé",
    help:
      "Le problème sera accompagné d'un encadré « Sous forme d'exercice guidé » qui détaille la démonstration en questions intermédiaires. Les sections Indications et Solutions ne seront pas affichées. Ce choix ne peut être fait qu'à la création."
  },
  en: {
    toggle: "Add a guided exercise",
    help:
      "The problem will come with an “As a guided exercise” box detailing the proof as intermediate questions. The Hints and Solutions sections will not be shown. This can only be chosen when creating the problem."
  }
};

export function GuidedExerciseCreateToggle({ locale }: { locale: string }) {
  const t = locale.startsWith("fr") ? LABELS.fr : LABELS.en;
  const [enabled, setEnabled] = useState(false);

  return (
    <section className={`problem-compose-card guided-create${enabled ? " enabled" : ""}`}>
      <label className="checkbox-field">
        <input
          name={GUIDED_EXERCISE_TOGGLE_FIELD}
          type="checkbox"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
        />
        <div className="field-label-with-help">
          <strong>
            <ListOrdered size={17} aria-hidden="true" /> {t.toggle}
          </strong>
          <FieldHelp text={t.help} />
        </div>
      </label>
      {enabled && <GuidedExerciseFields locale={locale} />}
    </section>
  );
}
