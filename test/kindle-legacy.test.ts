import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { KINDLE_BOOT_SCRIPT } from "../src/reader/kindle-boot.ts";
import { isPrivateReaderPath, readerPrefix, readerPath } from "../src/reader/paths.ts";
import { EINK_STYLE } from "../src/reader/style.ts";
import { openClientDist } from "./client-runtime-guard.ts";

test("only a complete Kindle path segment selects the reader edition", () => {
  assert.equal(readerPrefix("/e-reader"), "/e-reader");
  assert.equal(readerPrefix("/e-reader/settings"), "/e-reader");
  assert.equal(readerPrefix("/e-readers/reader"), "");
  assert.equal(readerPath("/e-reader"), "/reader");
  assert.ok(isPrivateReaderPath("/e-reader"));
  assert.equal(isPrivateReaderPath("/"), false);
  assert.equal(readerPath("/e-reader/r/abc123"), "/r/abc123");
  assert.ok(isPrivateReaderPath("/reader"));
  for (const path of ["/settings/", "/r/abc123"]) {
    assert.ok(isPrivateReaderPath(path));
    assert.ok(isPrivateReaderPath("/e-reader" + path));
  }
  for (const path of ["/e-reader/reader", "/e-reader/reader/", "/e-reader/other", "/e-reader//reader", "/e-reader/../reader", "/e-reader/e-reader/reader", "/e-reader/api/read", "/e-reader/s/abc123"]) {
    assert.equal(isPrivateReaderPath(path), false);
  }
});

test("the Kindle boot script is ES5 and names the syntax probes", () => {
  assert.deepEqual(unsupportedSyntax(KINDLE_BOOT_SCRIPT), []);
  assert.match(KINDLE_BOOT_SCRIPT, /a\?\.b/);
  assert.match(KINDLE_BOOT_SCRIPT, /a\?\?1/);
  assert.match(KINDLE_BOOT_SCRIPT, /kindle-boot/);
  const visible = maskNonCode(KINDLE_BOOT_SCRIPT);
  assert.doesNotMatch(visible, /=>|`|\bconst\b|\blet\b|\bclass\b|\basync\b|\bawait\b/);
  new Function(KINDLE_BOOT_SCRIPT);
});

test("keyboard-only controls hide without :focus-visible", () => {
  const hide =
    "position:absolute!important;width:1px!important;height:1px!important;min-width:0!important;min-height:0!important;min-inline-size:0!important;min-block-size:0!important;padding:0!important;margin:-1px!important;overflow:hidden;clip:rect(0,0,0,0);clip-path:inset(50%);white-space:nowrap;border:0!important;pointer-events:none";
  assert.ok(EINK_STYLE.includes(`.keyboard-only:not(:focus){${hide}}`));
  const modern = EINK_STYLE.match(/@supports selector\(:focus-visible\)\{([^}]*)\}/);
  assert.ok(modern, "mouse focus stays hidden only where :focus-visible exists");
  assert.ok(modern[1].includes(`.keyboard-only:not(:focus-visible){${hide}`));
  const legacy = EINK_STYLE.replace(/@supports selector\(:focus-visible\)\{[^}]*\}/g, "");
  assert.doesNotMatch(legacy, /:not\(:focus-visible\)/);
  assert.match(EINK_STYLE, /\.visually-hidden\{[^}]*clip:rect\(0,0,0,0\)/);
  assert.doesNotMatch(EINK_STYLE, /\.visually-hidden[^{]*:focus-visible|:where\(/);
});

test("Kindle keeps the light palette when the device prefers dark", () => {
  assert.match(EINK_STYLE, /html\.kindle-scribe\{color-scheme:only light;background-color:#fff;color:#000;\}/);
  assert.match(EINK_STYLE, /@media \(prefers-color-scheme:dark\)\{html\.kindle-scribe,html\.kindle-scribe body\{color:#000;background-color:#fff;\}/);
  assert.match(EINK_STYLE, /#zen-dialog\s*\{[^}]*--zen-ink:\s*#111;[^}]*--zen-paper:\s*#fff;/);
  assert.match(EINK_STYLE, /html:not\(\.kindle-scribe\) #zen-dialog\s*\{[^}]*--zen-ink:\s*#eee;/);
});

test("reader CSS stays on syntax Silk 80 can parse", () => {
  assert.doesNotMatch(EINK_STYLE, /(?:^|[^-\w])inset\s*:/);
  assert.doesNotMatch(EINK_STYLE, /:is\(/);
  assert.doesNotMatch(EINK_STYLE, /:has\(/);
  assert.doesNotMatch(EINK_STYLE, /(?:^|[^-\w])(?:margin|padding)-inline\s*:/i, "Use margin-left, margin-right, padding-left and padding-right for Chrome 73 and Silk 80.");
  const flexWithGap = EINK_STYLE.split("}").filter(rule => /display\s*:\s*flex/.test(rule) && /gap\s*:/.test(rule));
  assert.deepEqual(flexWithGap, []);
  assert.match(EINK_STYLE, /\.categories\{[^}]*display:grid;[^}]*gap:0\.2rem/);
  assert.match(EINK_STYLE, /--list-header-height:\s*calc\(\d+px \+ env\(safe-area-inset-top,0px\)\)/);
  assert.match(EINK_STYLE, /html\.reader-list\{[^}]*scroll-padding-top:var\(--list-header-height\)/);
  assert.match(EINK_STYLE, /\.reader-surface\.reader-list\{[^}]*padding-top:var\(--list-header-height\)/);
  assert.match(EINK_STYLE, /\.article-dock-wrap~\.reader-toast/);
  const article = readFileSync(new URL("../src/reader/article.tsx", import.meta.url), "utf8");
  const list = readFileSync(new URL("../src/reader/category-list.tsx", import.meta.url), "utf8");
  const dock = readFileSync(new URL("../src/reader/article-menu.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(article + dock, /inset-block-start/);
  assert.match(list, /reader-surface reader-list/);
  assert.match(list, /classList\.add\("reader-list"\)/);
});

test("the client target stays below optional chaining", () => {
  const config = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
  assert.match(config, /target:\s*\[[^\]]*chrome73/);
  assert.doesNotMatch(config, /target:\s*\[[^\]]*chrome8\d/);
});

test("syntax scanner flags ES2020 tokens and ignores strings and regexes", () => {
  assert.deepEqual(unsupportedSyntax(`value = input?.name; other = value ?? fallback; other ??= 1; bits ||= flag; bits &&= flag;`), ["optional-chaining", "nullish-assign", "nullish", "or-assign", "and-assign"]);
  assert.deepEqual(unsupportedSyntax(`const label = "a?.b ?? c"; const n = cond ? .5 : 1; const re = /a?.b??c/; const klass = /[?.]/;`), []);
  assert.deepEqual(unsupportedSyntax("function silk(ua){return/Silk\\//.test(ua)}const css = `body{}\n#zen-dialog {}`;class Item { #id = 1 }"), ["private-identifier"]);
  assert.deepEqual(unsupportedSyntax("function silk(ua){return/Silk\\//.test(ua)}const css = `body{}\n#zen-dialog {}`;"), []);
  assert.deepEqual(unsupportedSyntax(`const amount = 1_000; class Item { #id = 1 }`), ["numeric-separator", "private-identifier"]);
});

test("production client chunks omit syntax Chrome 73 cannot parse", () => {
  const directory = path.join(process.cwd(), "dist/client");
  if (!openClientDist(directory, process.env.REQUIRE_DIST_CLIENT === "1")) return;
  const files = walkJs(directory);
  assert.ok(files.length > 0, "dist/client has no JavaScript");
  const hits = files.flatMap(file => unsupportedSyntax(readFileSync(file, "utf8")).map(kind => `${path.relative(directory, file)} ${kind}`));
  assert.deepEqual(hits, []);
});

test("production client leaves AI endpoints, key names and service selection to the Worker", () => {
  const directory = path.join(process.cwd(), "dist/client");
  if (!openClientDist(directory, process.env.REQUIRE_DIST_CLIENT === "1")) return;
  const files = walkJs(directory);
  assert.ok(files.length > 0);
  const serverOnly = /api\.(?:openai\.com|302ai\.cn|302\.ai)|OPENAI_API_KEY|AI302_API_KEY|reader-ai-provider/;
  const hits = files.filter(file => serverOnly.test(readFileSync(file, "utf8")));
  assert.deepEqual(
    hits.map(file => path.relative(directory, file)),
    [],
  );
});

function walkJs(directory: string): string[] {
  return readdirSync(directory).flatMap(entry => {
    const file = path.join(directory, entry);
    if (statSync(file).isDirectory()) return walkJs(file);
    return file.endsWith(".js") ? [file] : [];
  });
}

function unsupportedSyntax(code: string): string[] {
  const visible = maskNonCode(code);
  const hits: string[] = [];
  if (/\?\.(?!\d)/.test(visible)) hits.push("optional-chaining");
  if (/\?\?=/.test(visible)) hits.push("nullish-assign");
  if (/\?\?(?!=)/.test(visible)) hits.push("nullish");
  if (/\|\|=/.test(visible)) hits.push("or-assign");
  if (/&&=/.test(visible)) hits.push("and-assign");
  if (/\d_\d/.test(visible)) hits.push("numeric-separator");
  if (/(^|[^A-Za-z0-9_$])#(?=[A-Za-z_$])/.test(visible)) hits.push("private-identifier");
  return hits;
}

function maskNonCode(code: string): string {
  let out = "";
  let index = 0;
  let regexAllowed = true;
  const templateDepths: number[] = [];
  let braceDepth = 0;
  while (index < code.length) {
    const current = code[index];
    const next = code[index + 1];
    if (current === " " || current === "\n" || current === "\r" || current === "\t") {
      out += current;
      index += 1;
      continue;
    }
    if (current === "/" && next === "/") {
      const start = index;
      index += 2;
      while (index < code.length && code[index] !== "\n") index += 1;
      out += " ".repeat(index - start);
      continue;
    }
    if (current === "/" && next === "*") {
      const start = index;
      index += 2;
      while (index < code.length && !(code[index] === "*" && code[index + 1] === "/")) index += 1;
      index = Math.min(code.length, index + 2);
      out += " ".repeat(index - start);
      continue;
    }
    if (current === "'" || current === '"') {
      const masked = maskQuoted(code, index, current);
      out += masked;
      index += masked.length;
      regexAllowed = false;
      continue;
    }
    if (current === "`") {
      out += " ";
      index += 1;
      while (index < code.length && code[index] !== "`") {
        if (code[index] === "\\") {
          out += "  ";
          index += 2;
          continue;
        }
        if (code[index] === "$" && code[index + 1] === "{") {
          out += "  ";
          index += 2;
          braceDepth += 1;
          templateDepths.push(braceDepth);
          break;
        }
        out += " ";
        index += 1;
      }
      if (code[index] === "`") {
        out += " ";
        index += 1;
        regexAllowed = false;
      }
      continue;
    }
    if (current === "/" && next !== "=" && (regexAllowed || /\breturn$/.test(code.slice(index - 7, index)))) {
      const masked = maskRegex(code, index);
      out += masked;
      index += masked.length;
      regexAllowed = false;
      continue;
    }
    if (current === "{") braceDepth += 1;
    if (current === "}" && templateDepths.length > 0 && braceDepth === templateDepths[templateDepths.length - 1]) {
      templateDepths.pop();
      braceDepth -= 1;
      out += " ";
      index += 1;
      while (index < code.length && code[index] !== "`") {
        if (code[index] === "\\") {
          out += "  ";
          index += 2;
          continue;
        }
        if (code[index] === "$" && code[index + 1] === "{") {
          out += "  ";
          index += 2;
          braceDepth += 1;
          templateDepths.push(braceDepth);
          break;
        }
        out += " ";
        index += 1;
      }
      if (code[index] === "`") {
        out += " ";
        index += 1;
        regexAllowed = false;
      }
      continue;
    }
    if (current === "}") braceDepth = Math.max(0, braceDepth - 1);
    out += current;
    regexAllowed = allowsRegex(code, index, current);
    index += 1;
  }
  return out;
}

function maskQuoted(code: string, start: number, quote: string): string {
  let index = start + 1;
  while (index < code.length && code[index] !== quote) index += code[index] === "\\" ? 2 : 1;
  return " ".repeat(Math.min(code.length, index + 1) - start);
}

function maskRegex(code: string, start: number): string {
  let index = start + 1;
  let inClass = false;
  while (index < code.length) {
    if (code[index] === "\\") {
      index += 2;
      continue;
    }
    if (code[index] === "[") {
      inClass = true;
      index += 1;
      continue;
    }
    if (code[index] === "]") {
      inClass = false;
      index += 1;
      continue;
    }
    if (code[index] === "/" && !inClass) {
      index += 1;
      break;
    } else if (code[index] === "\n") break;
    else index += 1;
  }
  while (index < code.length && /[a-z]/i.test(code[index])) index += 1;
  return " ".repeat(index - start);
}

function allowsRegex(code: string, index: number, current: string): boolean {
  if (current === "+" || current === "-") {
    if (code[index - 1] === current && /[A-Za-z0-9_$)\]}]/.test(code[index - 2] ?? "")) return false;
    return true;
  }
  if ("([{=,:;?&|^!~<>*%".includes(current)) return true;
  if (current === "{" || current === "}") return current === "{";
  return false;
}
