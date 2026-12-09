// Wording of a catalogue reference when problems and concepts cite it. Each
// message can be customised per language on the reference; empty means default.

export type CitationPresentationTexts = {
  citationLinkPrompt?: string | null;
  citationLinkLabel?: string | null;
  aboutLabel?: string | null;
};

type Locale = "fr" | "en";

function custom(value: string | null | undefined) {
  const text = value?.trim();
  return text ? text : null;
}

export function citationLinkPromptText(locale: Locale, title: string, texts?: CitationPresentationTexts | null) {
  return custom(texts?.citationLinkPrompt) ?? (locale === "fr"
    ? `Ce problème est tiré d’une vidéo de ${title} ? Ajoutez le lien de la vidéo originale.`
    : `Does this problem come from a video by ${title}? Add the link to the original video.`);
}

export function citationLinkLabelText(locale: Locale, texts?: CitationPresentationTexts | null) {
  return custom(texts?.citationLinkLabel) ?? (locale === "fr"
    ? "pour voir la vidéo originale d’où est tiré le problème."
    : "to watch the original video this problem comes from.");
}

export function aboutLabelText(locale: Locale, title: string, texts?: CitationPresentationTexts | null) {
  return custom(texts?.aboutLabel) ?? (locale === "fr" ? `Qui est ${title} ?` : `Who is ${title}?`);
}

// The translation of the reader's language, else none (default wording).
export function citationTextsFor<T extends { language: string }>(translations: readonly T[] | undefined, locale: Locale) {
  return translations?.find(translation => translation.language === locale) ?? null;
}
