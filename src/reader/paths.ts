export const E_READER_PREFIX = "/e-reader";

export function readerPrefix(pathname: string) {
  return pathname === E_READER_PREFIX || pathname.startsWith(E_READER_PREFIX + "/") ? E_READER_PREFIX : "";
}

export function readerPath(pathname: string) {
  return pathname.slice(readerPrefix(pathname).length);
}

export function isPrivateReaderPath(pathname: string) {
  return /^\/(?:reader|settings|r\/[A-Za-z0-9]{6})\/?$/.test(readerPath(pathname));
}

export function loginHref(prefix: string, next: string) {
  return prefix + "/auth?next=" + encodeURIComponent(next);
}

// Keep bookmarks and return URLs created before the prefix was renamed.
export function legacyReaderTarget(pathname: string) {
  if (pathname === "/kindle" || pathname === "/kindle/") return E_READER_PREFIX + "/reader";
  if (!pathname.startsWith("/kindle/")) return null;
  const target = E_READER_PREFIX + pathname.slice("/kindle".length);
  return isPrivateReaderPath(target) || /^\/(?:s\/[A-Za-z0-9]{6}\/?|auth|logout\/?)$/.test(readerPath(target)) ? target : null;
}
