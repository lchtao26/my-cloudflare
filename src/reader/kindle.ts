export function isKindleBrowser(userAgent: string): boolean {
  return /Kindle|Silk\//.test(userAgent);
}

// Some reader browsers report only an Android version and locale, with no
// Kindle/Silk token or Mobile Safari suffix. Limit this fallback to selection.
export function selectionMode(userAgent: string): "paragraph" | "native" {
  const reader = /\(Linux; Android [\d.]+; [a-z]{2}-[a-z]{2}\).*\bVersion\/4\.0 Chrome\/[\d.]+ Mobile$/i.test(userAgent);
  return isKindleBrowser(userAgent) || reader ? "paragraph" : "native";
}
