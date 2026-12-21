export function classificationCopy(locale: "fr" | "en") {
  return locale === "fr" ? {
    title: "Concepts à classer",
    classify: "Classer",
    cancel: "Annuler",
    save: "Enregistrer",
    invalid: "Choisissez au moins un domaine.",
    stale: "Cette fiche a été modifiée. Vérifiez son classement avant de réessayer."
  } : {
    title: "Concepts to classify",
    classify: "Classify",
    cancel: "Cancel",
    save: "Save",
    invalid: "Choose at least one domain.",
    stale: "This page has changed. Check its domains before trying again."
  };
}
