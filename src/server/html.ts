import { EINK_STYLE } from "../reader/style.ts";

export function htmlText(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

export function einkDocument(title: string, body: string): string {
  return [
    "<!DOCTYPE html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8" />',
    '<meta name="color-scheme" content="light dark" />',
    '<meta name="application-name" content="Reader" />',
    '<meta name="apple-mobile-web-app-title" content="Reader" />',
    `<meta name="viewport" content="width=device-width, initial-scale=1" />`,
    '<link rel="icon" type="image/png" sizes="32x32" href="/favicon.png" />',
    '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />',
    '<link rel="manifest" href="/manifest.webmanifest" />',
    `<title>${htmlText(title)}</title>`,
    `<style>${EINK_STYLE}</style>`,
    "</head>",
    `<body>\n<main>\n${body}\n</main>\n</body>`,
    "</html>",
  ].join("\n");
}
