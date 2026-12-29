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
      "Décomposez le problème en questions intermédiaires. Vous pouvez ajouter une indication et une réponse à chaque question. La section Solutions reste disponible pour les démonstrations complètes. Ce choix se fait uniquement à la création du problème."
  },
  en: {
    toggle: "Add a guided exercise",
    help:
      "Break the problem into intermediate questions. You can add a hint and an answer to each question. The Solutions section remains available for full proofs. You can only enable this option when creating the problem."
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
