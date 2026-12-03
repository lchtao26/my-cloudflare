import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

test("the client restores Chrome 80 APIs and preserves category and page requests", () => {
  const output = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
        import assert from "node:assert/strict";
        delete Array.prototype.at;
        delete String.prototype.replaceAll;
        delete Object.hasOwn;
        delete globalThis.AggregateError;
        delete URLSearchParams.prototype.size;

        await import(${JSON.stringify(new URL("../src/client-polyfills.ts", import.meta.url).href)});
        assert.equal(["first", "last"].at(-1), "last");
        assert.equal("/reader/page".replaceAll("/", "#"), "#reader#page");
        assert.equal(Object.hasOwn({ code: "abc123" }, "code"), true);
        assert.equal(Object.hasOwn(Object.create({ code: "abc123" }), "code"), false);
        const error = new Error("failed");
        assert.deepEqual(new AggregateError([error], "request failed").errors, [error]);
        assert.equal(new URLSearchParams("tab=reading&page=2").size, 2);

        const { QueryClient } = await import("@tanstack/react-query");
        const { listQuery } = await import(${JSON.stringify(new URL("../src/reader/queries.ts", import.meta.url).href)});
        const requests = [];
        globalThis.fetch = async input => {
          requests.push(String(input));
          return Response.json({ items: [] });
        };
        const client = new QueryClient();
        await client.fetchQuery(listQuery("reading", 2));
        await client.fetchQuery(listQuery("all", 1));
        assert.deepEqual(requests, ["/api/read?tab=reading&page=2", "/api/read"]);
        client.clear();
        console.log("Chrome 80 runtime compatibility passed");
      `,
    ],
    { encoding: "utf8" },
  );
  assert.match(output, /Chrome 80 runtime compatibility passed/);
});
