// Client-source guard for runtime APIs Chrome 73 does not have.
// Syntax such as ?. and ?? is left to the Vite client target and the dist scan.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export const POLYFILL_MODULES = ["core-js/modules/es.array.at.js", "core-js/modules/es.string.replace-all.js", "core-js/modules/es.object.has-own.js", "core-js/modules/es.aggregate-error.js", "core-js/modules/web.url-search-params.size.js"] as const;

const ARRAY_AT = POLYFILL_MODULES[0];
const REPLACE_ALL = POLYFILL_MODULES[1];
const HAS_OWN = POLYFILL_MODULES[2];
const AGGREGATE_ERROR = POLYFILL_MODULES[3];
const SEARCH_PARAMS_SIZE = POLYFILL_MODULES[4];

const SERVER_SOURCE_FILES = new Set(["src/index.ts", "src/worker.ts", "src/start.ts", "src/sentry.server.ts"]);

const POLYFILL_FILE = "src/client-polyfills.ts";

export type RuntimeViolation = { file: string; line: number; api: string };

type Live = "*" | Set<string>;
type FnRange = { start: number; end: number };
type Rule = { api: string; pattern: RegExp; guard: RegExp };

export function openClientDist(directory: string, requireDist: boolean): boolean {
  const exists = statSync(directory, { throwIfNoEntry: false })?.isDirectory() === true;
  if (exists) return true;
  if (requireDist) throw new Error(`缺少客户端产物 ${directory}，请先运行 npm run build`);
  return false;
}

export function formatRuntimeViolations(violations: RuntimeViolation[]): string[] {
  return violations.map(violation => `${violation.file}:${violation.line} ${violation.api}`).sort();
}

export function scanProject(root: string): RuntimeViolation[] {
  return findRuntimeViolations(readSourceFiles(root));
}

export function findRuntimeViolations(files: Map<string, string>): RuntimeViolation[] {
  const polyfills = enabledPolyfills(files.get(POLYFILL_FILE) ?? "");
  const live = reachableFiles(files);
  const violations: RuntimeViolation[] = [];
  for (const [file, names] of live) {
    if (SERVER_SOURCE_FILES.has(file) || file.startsWith("src/server/")) {
      violations.push({ file, line: 1, api: "server module reachable from client" });
      continue;
    }
    const source = files.get(file);
    if (source === undefined) continue;
    if (names !== "*" && pureStringExports(source, names)) continue;
    violations.push(...scanSource(file, source, polyfills));
  }
  return violations;
}

function readSourceFiles(root: string): Map<string, string> {
  const files = new Map<string, string>();
  const visit = (directory: string) => {
    for (const entry of readdirSync(directory)) {
      const full = path.join(directory, entry);
      if (statSync(full).isDirectory()) {
        visit(full);
        continue;
      }
      if (entry.endsWith(".d.ts") || !/\.(tsx?|jsx?)$/.test(entry)) continue;
      const relative = path.relative(root, full).split(path.sep).join("/");
      files.set(relative, readFileSync(full, "utf8"));
    }
  };
  visit(path.join(root, "src"));
  return files;
}

function enabledPolyfills(source: string): Set<string> {
  const found = new Set<string>();
  for (const specifier of POLYFILL_MODULES) {
    if (source.includes(`"${specifier}"`) || source.includes(`'${specifier}'`)) found.add(specifier);
  }
  return found;
}

function isClientEntry(file: string): boolean {
  return file === "src/client.tsx" || file === "src/router.tsx" || file.startsWith("src/routes/");
}

function reachableFiles(files: Map<string, string>): Map<string, Live> {
  const live = new Map<string, Live>();
  const queue: string[] = [];
  const mark = (file: string, names: Live) => {
    if (!files.has(file)) return;
    const current = live.get(file);
    if (current === "*") return;
    if (names === "*") {
      live.set(file, "*");
      queue.push(file);
      return;
    }
    const set = current ?? new Set<string>();
    let grew = current === undefined;
    for (const name of names) {
      if (!set.has(name)) {
        set.add(name);
        grew = true;
      }
    }
    if (!grew) return;
    live.set(file, set);
    queue.push(file);
  };

  for (const file of files.keys()) if (isClientEntry(file)) mark(file, "*");
  while (queue.length > 0) {
    const file = queue.shift();
    if (file === undefined) break;
    const source = files.get(file);
    if (source === undefined) continue;
    for (const edge of runtimeImports(blankComments(source), file, files)) mark(edge.file, edge.names);
  }
  return live;
}

type ImportEdge = { file: string; names: Live };

function runtimeImports(source: string, fromFile: string, files: Map<string, string>): ImportEdge[] {
  const edges: ImportEdge[] = [];
  const seen = new Set<string>();
  const add = (specifier: string, names: Live) => {
    const file = resolveImport(fromFile, specifier, files);
    if (file === null || seen.has(`${file}:${names === "*" ? "*" : [...names].join(",")}`)) return;
    seen.add(`${file}:${names === "*" ? "*" : [...names].join(",")}`);
    edges.push({ file, names });
  };

  for (const match of source.matchAll(/(?:^|\n)[ \t]*import\s+(['"])([^'"]+)\1/g)) add(match[2], "*");
  for (const match of source.matchAll(/(?:^|\n)[ \t]*import\s+([\s\S]*?)\s+from\s+(['"])([^'"]+)\2/g)) {
    const clause = match[1].trim();
    if (clause.startsWith("type ") || clause.startsWith("type\n")) continue;
    add(match[3], importNames(clause));
  }
  for (const match of source.matchAll(/\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g)) add(match[2], "*");
  for (const match of source.matchAll(/(?:^|\n)[ \t]*export\s+(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s+from\s+(['"])([^'"]+)\1/g)) add(match[2], "*");
  return edges;
}

function importNames(clause: string): Live {
  const trimmed = clause.trim();
  if (trimmed.startsWith("*")) return "*";
  const names = new Set<string>();
  const brace = trimmed.indexOf("{");
  const head = (brace === -1 ? trimmed : trimmed.slice(0, brace)).split(",")[0].trim();
  if (head && head !== "type" && !head.startsWith("*")) names.add("default");
  if (brace !== -1) {
    const body = trimmed.slice(brace + 1, trimmed.lastIndexOf("}"));
    for (const part of body.split(",")) {
      const item = part.trim();
      if (!item || item.startsWith("type ")) continue;
      const renamed = item.match(/^([A-Za-z_$][\w$]*)\s+as\s+[A-Za-z_$][\w$]*$/);
      names.add(renamed?.[1] ?? item);
    }
  }
  return names;
}

function resolveImport(fromFile: string, specifier: string, files: Map<string, string>): string | null {
  if (!specifier.startsWith(".")) return null;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), specifier));
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.jsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
    if (files.has(candidate)) return candidate;
  }
  return null;
}

function pureStringExports(source: string, names: Set<string>): boolean {
  if (names.size === 0) return false;
  for (const name of names) {
    if (name === "default") return false;
    const match = new RegExp(`export\\s+const\\s+${name}\\s*=\\s*(['"\`])`).exec(source);
    if (match === null) return false;
    if (match[1] === "`" && templateHasInterpolation(source, match.index + match[0].length)) return false;
  }
  return true;
}

function templateHasInterpolation(source: string, contentStart: number): boolean {
  for (let index = contentStart; index < source.length; index += 1) {
    if (source[index] === "\\") {
      index += 1;
      continue;
    }
    if (source[index] === "`") return false;
    if (source[index] === "$" && source[index + 1] === "{") return true;
  }
  return false;
}

function scanSource(file: string, source: string, polyfills: Set<string>): RuntimeViolation[] {
  const masked = maskCode(source);
  const ranges = functionRanges(masked);
  const found: RuntimeViolation[] = [];
  const seen = new Set<string>();
  const report = (index: number, api: string) => {
    const line = source.slice(0, index).split("\n").length;
    const key = `${line}:${api}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ file, line, api });
  };

  for (const rule of rules(polyfills)) {
    rule.pattern.lastIndex = 0;
    for (const match of masked.matchAll(rule.pattern)) {
      const index = match.index ?? 0;
      if (isGuarded(masked, index, ranges, rule.guard)) continue;
      report(index, rule.api);
    }
  }
  if (!polyfills.has(ARRAY_AT)) {
    for (const match of masked.matchAll(/\??\.\s*at\s*\(/g)) {
      const index = match.index ?? 0;
      if (isStringReceiver(masked, index) || isGuarded(masked, index, ranges, /typeof\s+[\w$.]*\.at\b/)) continue;
      report(index, "array.at");
    }
  }
  for (const match of masked.matchAll(/\??\.\s*at\s*\(/g)) {
    const index = match.index ?? 0;
    if (!isStringReceiver(masked, index) || isGuarded(masked, index, ranges, /typeof\s+[\w$.]*\.at\b/)) continue;
    report(index, "string.at");
  }
  if (!polyfills.has(SEARCH_PARAMS_SIZE)) reportSearchParamsSize(masked, ranges, report);
  return found;
}

function rules(polyfills: Set<string>): Rule[] {
  const list: Rule[] = [
    { api: "structuredClone", pattern: /\bstructuredClone\s*\??\s*\(/g, guard: /typeof\s+(?:(?:globalThis|window)\s*\.\s*)?structuredClone\b|["']structuredClone["']\s+in\b/ },
    { api: "Promise.any", pattern: /\bPromise\s*\.\s*any\s*\(/g, guard: /typeof\s+Promise\s*\.\s*any\b|["']any["']\s+in\s+Promise\b/ },
    { api: "findLastIndex", pattern: /\??\.\s*findLastIndex\s*\(/g, guard: /typeof\s+[\w$.]*\.findLastIndex\b/ },
    { api: "findLast", pattern: /\??\.\s*findLast(?!Index)\s*\(/g, guard: /typeof\s+[\w$.]*\.findLast(?!Index)\b/ },
    { api: "toSorted", pattern: /\??\.\s*toSorted\s*\(/g, guard: /typeof\s+[\w$.]*\.toSorted\b/ },
    { api: "toReversed", pattern: /\??\.\s*toReversed\s*\(/g, guard: /typeof\s+[\w$.]*\.toReversed\b/ },
    { api: "toSpliced", pattern: /\??\.\s*toSpliced\s*\(/g, guard: /typeof\s+[\w$.]*\.toSpliced\b/ },
    { api: "array.with", pattern: /\??\.\s*with\s*\(/g, guard: /typeof\s+[\w$.]*\.with\b/ },
    { api: "Object.groupBy", pattern: /\bObject\s*\.\s*groupBy\s*\(/g, guard: /typeof\s+Object\s*\.\s*groupBy\b/ },
    { api: "Map.groupBy", pattern: /\bMap\s*\.\s*groupBy\s*\(/g, guard: /typeof\s+Map\s*\.\s*groupBy\b/ },
    { api: "AbortSignal.timeout", pattern: /\bAbortSignal\s*\.\s*timeout\s*\(/g, guard: /typeof\s+AbortSignal\s*\.\s*timeout\b/ },
    { api: "AbortSignal.any", pattern: /\bAbortSignal\s*\.\s*any\s*\(/g, guard: /typeof\s+AbortSignal\s*\.\s*any\b/ },
    { api: "crypto.randomUUID", pattern: /\bcrypto\s*\??\.\s*randomUUID\s*\??\s*\(/g, guard: /typeof\s+crypto\s*\??\.\s*randomUUID\b|["']randomUUID["']\s+in\s+crypto\b/ },
    { api: "Intl.Segmenter", pattern: /\bnew\s+Intl\s*\.\s*Segmenter\b/g, guard: /typeof\s+Intl\s*\.\s*Segmenter\b|["']Segmenter["']\s+in\s+Intl\b/ },
    { api: "ResizeObserver", pattern: /\bnew\s+ResizeObserver\b/g, guard: /typeof\s+ResizeObserver\b|["']ResizeObserver["']\s+in\b/ },
    { api: "IntersectionObserver", pattern: /\bnew\s+IntersectionObserver\b/g, guard: /typeof\s+IntersectionObserver\b|["']IntersectionObserver["']\s+in\b/ },
  ];
  if (!polyfills.has(REPLACE_ALL)) list.push({ api: "replaceAll", pattern: /\??\.\s*replaceAll\s*\(/g, guard: /typeof\s+[\w$.]*\.replaceAll\b/ });
  if (!polyfills.has(HAS_OWN)) list.push({ api: "Object.hasOwn", pattern: /\bObject\s*\.\s*hasOwn\s*\(/g, guard: /typeof\s+Object\s*\.\s*hasOwn\b/ });
  if (!polyfills.has(AGGREGATE_ERROR)) list.push({ api: "AggregateError", pattern: /\bnew\s+AggregateError\b|\bAggregateError\s*\(/g, guard: /typeof\s+AggregateError\b/ });
  return list;
}

function reportSearchParamsSize(masked: string, ranges: FnRange[], report: (index: number, api: string) => void): void {
  const bodies = ranges.length > 0 ? ranges : [{ start: 0, end: masked.length }];
  for (const body of bodies) {
    const text = masked.slice(body.start, body.end);
    for (const match of text.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*new\s+URLSearchParams\b/g)) {
      const name = match[1];
      for (const size of text.matchAll(new RegExp(`\\b${name}\\s*\\??\\.\\s*size\\b`, "g"))) {
        report(body.start + (size.index ?? 0), "URLSearchParams.size");
      }
    }
    for (const match of text.matchAll(/new\s+URLSearchParams\s*\(\s*\)\s*\??\.\s*size\b/g)) report(body.start + (match.index ?? 0), "URLSearchParams.size");
  }
}

function isStringReceiver(masked: string, matchIndex: number): boolean {
  let index = matchIndex - 1;
  if (masked[index] === "?") index -= 1;
  while (index >= 0 && /\s/.test(masked[index])) index -= 1;
  return masked[index] === '"' || masked[index] === "'" || masked[index] === "`";
}

function isGuarded(masked: string, index: number, ranges: FnRange[], guard: RegExp): boolean {
  const containing = ranges.filter(range => range.start < index && index < range.end);
  const scopes = containing.length > 0 ? containing : [{ start: 0, end: index }];
  return scopes.some(range => {
    const slice = masked.slice(range.start, index);
    const nested = ranges.filter(inner => inner.start > range.start && inner.end <= index).map(inner => ({ start: inner.start - range.start, end: inner.end - range.start }));
    guard.lastIndex = 0;
    return guard.test(blankRanges(slice, nested));
  });
}

function blankRanges(source: string, ranges: FnRange[]): string {
  const chars = source.split("");
  for (const range of ranges) {
    for (let index = range.start; index <= range.end && index < chars.length; index += 1) chars[index] = " ";
  }
  return chars.join("");
}

function functionRanges(masked: string): FnRange[] {
  const ranges: FnRange[] = [];
  const stack: { start: number; isFunction: boolean }[] = [];
  for (let index = 0; index < masked.length; index += 1) {
    if (masked[index] === "{") stack.push({ start: index, isFunction: looksLikeFunction(masked, index) });
    else if (masked[index] === "}" && stack.length > 0) {
      const open = stack.pop();
      if (open?.isFunction) ranges.push({ start: open.start, end: index });
    }
  }
  return ranges;
}

function looksLikeFunction(masked: string, brace: number): boolean {
  const prefix = statementPrefix(masked, brace);
  if (/=>\s*$/.test(prefix)) return true;
  if (/\bfunction\b/.test(prefix)) return true;
  const head = prefix.trim();
  if (/^(?:export\s+)?(?:async\s+)?(?:if|for|while|switch|catch|with|do)\b/.test(head)) return false;
  return /^(?:export\s+)?(?:async\s+)?(?:get\s+|set\s+)?[A-Za-z_$][\w$]*\s*(?:<[^;{}]*>)?\([^;{}]*\)\s*(?::\s*[^;{}]+)?$/.test(head);
}

function statementPrefix(masked: string, brace: number): string {
  let index = brace - 1;
  let paren = 0;
  let bracket = 0;
  const chars: string[] = [];
  while (index >= 0) {
    const current = masked[index];
    if (paren === 0 && bracket === 0 && (current === ";" || current === "{" || current === "}")) break;
    if (current === ")") paren += 1;
    else if (current === "(") paren = Math.max(0, paren - 1);
    else if (current === "]") bracket += 1;
    else if (current === "[") bracket = Math.max(0, bracket - 1);
    chars.push(current);
    index -= 1;
  }
  return chars.reverse().join("");
}

function blankComments(code: string): string {
  let out = "";
  let index = 0;
  while (index < code.length) {
    const current = code[index];
    const next = code[index + 1];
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
    out += current;
    index += 1;
  }
  return out;
}

function maskCode(code: string): string {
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
      out += current;
      index += 1;
      while (index < code.length && code[index] !== "`") {
        if (code[index] === "\\") {
          out += "  ";
          index += 2;
          continue;
        }
        if (code[index] === "$" && code[index + 1] === "{") {
          out += code[index] + code[index + 1];
          index += 2;
          braceDepth += 1;
          templateDepths.push(braceDepth);
          break;
        }
        out += " ";
        index += 1;
      }
      if (code[index] === "`") {
        out += current;
        index += 1;
        regexAllowed = false;
      }
      continue;
    }
    if (current === "/" && next !== "=" && regexAllowed) {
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
      out += current;
      index += 1;
      while (index < code.length && code[index] !== "`") {
        if (code[index] === "\\") {
          out += "  ";
          index += 2;
          continue;
        }
        if (code[index] === "$" && code[index + 1] === "{") {
          out += code[index] + code[index + 1];
          index += 2;
          braceDepth += 1;
          templateDepths.push(braceDepth);
          break;
        }
        out += " ";
        index += 1;
      }
      if (code[index] === "`") {
        out += "`";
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
  const end = Math.min(code.length, index + (code[index] === quote ? 1 : 0));
  const chars = new Array<string>(end - start).fill(" ");
  chars[0] = quote;
  if (code[index] === quote) chars[chars.length - 1] = quote;
  return chars.join("");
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
    }
    if (code[index] === "\n") break;
    index += 1;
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
