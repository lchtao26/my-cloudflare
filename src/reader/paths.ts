export const KINDLE_PREFIX = "/kindle";

export function readerPrefix(pathname: string) {
  return pathname === KINDLE_PREFIX || pathname.startsWith(KINDLE_PREFIX + "/") ? KINDLE_PREFIX : "";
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
