import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { POLYFILL_MODULES, findRuntimeViolations, formatRuntimeViolations, openClientDist, scanProject } from "./client-runtime-guard.ts";

const POLYFILLS = POLYFILL_MODULES.map(specifier => `import "${specifier}";`).join("\n");

test("client source has no unguarded Chrome 73 runtime APIs and keeps the five polyfills", () => {
  assert.deepEqual(formatRuntimeViolations(scanProject(process.cwd())), []);
  const source = readFileSync(new URL("../src/client-polyfills.ts", import.meta.url), "utf8");
  for (const specifier of POLYFILL_MODULES) assert.equal(source.includes(specifier), true, specifier);
});

test("client entries reject bare Chrome 73 runtime APIs", () => {
  assert.deepEqual(check({ "src/routes/app.tsx": "export function App() { structuredClone({ id: 1 }); }" }), ["src/routes/app.tsx:1 structuredClone"]);
  assert.deepEqual(check({ "src/routes/app.tsx": "export function App() { Promise.any([Promise.resolve(1)]); }" }), ["src/routes/app.tsx:1 Promise.any"]);
  assert.deepEqual(check({ "src/routes/app.tsx": "export function App() { pages.findLast(Boolean); }" }), ["src/routes/app.tsx:1 findLast"]);
  assert.deepEqual(check({ "src/routes/app.tsx": "export function App() { pages.findLastIndex(Boolean); }" }), ["src/routes/app.tsx:1 findLastIndex"]);
  assert.deepEqual(check({ "src/routes/app.tsx": "export function App() { pages.toSorted(); pages.toReversed(); pages.toSpliced(0, 0); pages.with(0, 1); }" }), ["src/routes/app.tsx:1 array.with", "src/routes/app.tsx:1 toReversed", "src/routes/app.tsx:1 toSorted", "src/routes/app.tsx:1 toSpliced"]);
  assert.deepEqual(check({ "src/routes/app.tsx": 'export function App() { Object.groupBy([], () => ""); Map.groupBy([], () => ""); }' }), ["src/routes/app.tsx:1 Map.groupBy", "src/routes/app.tsx:1 Object.groupBy"]);
  assert.deepEqual(check({ "src/routes/app.tsx": "export function App() { AbortSignal.timeout(1); AbortSignal.any([]); crypto.randomUUID(); }" }), ["src/routes/app.tsx:1 AbortSignal.any", "src/routes/app.tsx:1 AbortSignal.timeout", "src/routes/app.tsx:1 crypto.randomUUID"]);
  assert.deepEqual(check({ "src/routes/app.tsx": "export function App() { return new Intl.Segmenter(); }" }), ["src/routes/app.tsx:1 Intl.Segmenter"]);
  assert.deepEqual(check({ "src/routes/app.tsx": "export function App() { return new ResizeObserver(() => {}); }" }), ["src/routes/app.tsx:1 ResizeObserver"]);
  assert.deepEqual(check({ "src/routes/app.tsx": "export function App() { return new IntersectionObserver(() => {}); }" }), ["src/routes/app.tsx:1 IntersectionObserver"]);
});

test("transpiled syntax and feature checks are allowed", () => {
  assert.deepEqual(check({ "src/routes/app.tsx": 'export function App(input?: { name?: string }) { const value = input?.name ?? ""; return value ?? input; }' }), []);
  assert.deepEqual(
    check({
      "src/routes/app.tsx": `export function App() {
        if (typeof Intl.Segmenter !== "function") return null;
        return new Intl.Segmenter(undefined, { granularity: "word" });
      }`,
    }),
    [],
  );
  assert.deepEqual(
    check({
      "src/routes/app.tsx": `export function App() {
        if (typeof IntersectionObserver === "undefined") return;
        return new IntersectionObserver(() => {});
      }`,
    }),
    [],
  );
  assert.deepEqual(check({ "src/routes/app.tsx": 'export function App() { const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {}); return resize; }' }), []);
  assert.deepEqual(
    check({
      "src/routes/app.tsx": `export function guarded() {
        if (typeof structuredClone === "function") return structuredClone({});
      }
      export function bare() { return structuredClone({}); }`,
    }),
    ["src/routes/app.tsx:4 structuredClone"],
  );
});

test("polyfilled APIs stay allowed until the matching client-polyfills import is removed", () => {
  const usePolyfills = `export function App() {
    pages.at(-1);
    value.replaceAll("/", "#");
    Object.hasOwn({}, "code");
    new AggregateError([], "failed");
    const params = new URLSearchParams();
    return params.size;
  }`;
  assert.deepEqual(check({ "src/routes/app.tsx": usePolyfills }), []);
  assert.deepEqual(check({ "src/routes/app.tsx": 'export function App() { return "title".at(0); }' }), ["src/routes/app.tsx:1 string.at"]);
  assert.deepEqual(check({ "src/routes/app.tsx": usePolyfills }, withoutPolyfill(POLYFILL_MODULES[0])), ["src/routes/app.tsx:2 array.at"]);
  assert.deepEqual(check({ "src/routes/app.tsx": usePolyfills }, withoutPolyfill(POLYFILL_MODULES[1])), ["src/routes/app.tsx:3 replaceAll"]);
  assert.deepEqual(check({ "src/routes/app.tsx": usePolyfills }, withoutPolyfill(POLYFILL_MODULES[2])), ["src/routes/app.tsx:4 Object.hasOwn"]);
  assert.deepEqual(check({ "src/routes/app.tsx": usePolyfills }, withoutPolyfill(POLYFILL_MODULES[3])), ["src/routes/app.tsx:5 AggregateError"]);
  assert.deepEqual(check({ "src/routes/app.tsx": usePolyfills }, withoutPolyfill(POLYFILL_MODULES[4])), ["src/routes/app.tsx:7 URLSearchParams.size"]);
});

test("client imports cannot reach server modules through direct imports, re-exports or lazy routes", () => {
  assert.deepEqual(
    check({
      "src/routes/app.tsx": 'import { load } from "../index.ts";\nexport function App() { return load(); }',
      "src/index.ts": "export function load() { AbortSignal.timeout(1); crypto.randomUUID(); }",
    }),
    ["src/index.ts:1 server module reachable from client"],
  );
  assert.deepEqual(
    check({
      "src/routes/app.tsx": 'export const open = () => import("../reader/panel.ts");',
      "src/reader/panel.ts": 'export { login } from "../server/auth.ts";',
      "src/server/auth.ts": "export function login() {}",
    }),
    ["src/server/auth.ts:1 server module reachable from client"],
  );
  assert.deepEqual(
    check({
      "src/routes/app.tsx": 'export const open = () => import("../reader/panel.ts");',
      "src/reader/panel.ts": "export const copy = () => structuredClone({});",
    }),
    ["src/reader/panel.ts:1 structuredClone"],
  );
});

test("string-only client imports are outside the runtime denylist", () => {
  assert.deepEqual(
    check({
      "src/routes/app.tsx": 'import { LABEL } from "../reader/labels.ts";\nexport function App() { return LABEL; }',
      "src/reader/labels.ts": 'export const LABEL = "ok";\nexport function serverOnly() { crypto.randomUUID(); }',
    }),
    [],
  );
  assert.deepEqual(
    check({
      "src/routes/app.tsx": 'import { serverOnly } from "../reader/labels.ts";\nexport function App() { return serverOnly(); }',
      "src/reader/labels.ts": 'export const LABEL = "ok";\nexport function serverOnly() { crypto.randomUUID(); }',
    }),
    ["src/reader/labels.ts:2 crypto.randomUUID"],
  );
  assert.deepEqual(check({ "src/routes/app.tsx": 'export function App() { const label = "structuredClone("; const re = /new ResizeObserver/; return label ?? re; }' }), []);
});

test("REQUIRE_DIST_CLIENT fails when dist/client is missing and npm test can skip it", () => {
  const missing = path.join(mkdtempSync(path.join(tmpdir(), "client-dist-")), "dist", "client");
  assert.equal(openClientDist(missing, false), false);
  assert.throws(() => openClientDist(missing, true), /缺少客户端产物/);
});

function check(sourceFiles: Record<string, string>, polyfills = POLYFILLS): string[] {
  const files = new Map<string, string>(Object.entries(sourceFiles));
  files.set("src/client-polyfills.ts", polyfills);
  return formatRuntimeViolations(findRuntimeViolations(files));
}

function withoutPolyfill(specifier: string): string {
  return POLYFILLS.split("\n")
    .filter(line => !line.includes(specifier))
    .join("\n");
}
