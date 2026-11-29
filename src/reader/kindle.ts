export function isKindleBrowser(userAgent: string): boolean {
  return /Kindle|Silk\//.test(userAgent);
}
