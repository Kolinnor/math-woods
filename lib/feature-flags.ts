export const EXPLORATIONS_ENABLED = false;

export function assertExplorationsEnabled() {
  if (!EXPLORATIONS_ENABLED) {
    throw new Error("Explorations are temporarily unavailable.");
  }
}

// The notation glossary is admin-only while it is being tested; set to true to open it to everyone.
export const GLOSSARY_PUBLIC = false;
