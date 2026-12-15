export const CLIENT_BUNDLE_RELOAD_COOLDOWN_MS = 60_000;

export function chunkLoadErrorMessage(error: Error | null | undefined) {
  return [error?.name, error?.message, error?.stack].filter(Boolean).join("\n");
}

export function isChunkLoadError(error: Error | null | undefined) {
  // A production stack almost always includes a chunk URL, even for unrelated
  // render errors. Only the exception itself can indicate a failed download.
  const message = error?.message ?? "";
  return error?.name === "ChunkLoadError"
    || /\bChunkLoadError\b|Loading (?:CSS )?chunk \S+ failed/i.test(message)
    || (message.includes("/_next/static/chunks/") && /failed to fetch|error loading|failed to load/i.test(message));
}

export function isInterruptedPageLoad(error: Error) {
  // Retrying a failed Server Components stream needs a new request.
  return /^(?:Connection closed\.?|network error|Load failed|Failed to fetch|NetworkError when attempting to fetch resource\.?)$/i
    .test(error.message?.trim() ?? "");
}

export function chunkLoadErrorSignature(error: Error | null | undefined) {
  const message = chunkLoadErrorMessage(error);
  const chunkUrl = message.match(/https?:\/\/[^\s)]+\/_next\/static\/chunks\/[^\s)]+\.js/i)?.[0];
  const chunkId = message.match(/Loading (?:CSS )?chunk (\S+) failed/i)?.[1];
  return chunkUrl ?? (chunkId ? `chunk-${chunkId}` : "unknown-chunk");
}

export function isClientBundleError(error: Error | null | undefined) {
  if (isChunkLoadError(error)) return true;

  const message = error?.message ?? "";
  return /\b[a-z_$][\w$]*\[[a-z_$][\w$]*\] is not a function\b/i.test(message);
}

export function clientBundleErrorSignature(error: Error | null | undefined) {
  const chunkSignature = chunkLoadErrorSignature(error);
  return chunkSignature === "unknown-chunk" ? "module-runtime-mismatch" : chunkSignature;
}

export function shouldReloadForClientBundleError(
  error: Error | null | undefined,
  previousReloadedAt: string | null,
  now = Date.now()
) {
  if (!isClientBundleError(error)) return false;

  const previousTimestamp = Number(previousReloadedAt);
  return (
    !previousReloadedAt
    || !Number.isFinite(previousTimestamp)
    || now - previousTimestamp >= CLIENT_BUNDLE_RELOAD_COOLDOWN_MS
  );
}
