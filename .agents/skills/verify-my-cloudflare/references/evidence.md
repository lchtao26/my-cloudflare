# Evidence and coverage

Use one row per claim. A feature can have several rows. Identify the feature file, sub-feature, entry point, precondition, action, expected result, observation, evidence path and any remaining gap. Track the Worker source digest or client build, time, browser profile and fixture provenance once per run. Keep snapshots and screenshots local.

| Result     | Minimum evidence                                                                                   |
| ---------- | -------------------------------------------------------------------------------------------------- |
| live       | Action and observed result on the real app, including any required fresh read or side-effect check |
| simulated  | Reproduced on a build with a fixture or mocked boundary. Identify the substitution                 |
| failed     | Expected and observed outcomes differ. Include the failing action and diagnostics                  |
| unverified | Name the attempted path, missing prerequisite or missing evidence and the affected behavior        |

A real 503 can pass the unavailable-service check. Record successful generation separately. A blocked path with a specific observed prerequisite may be noted as `verified-unreachable` under unverified. A missing seed required by an attempted test is a failed precondition, never a passing result. A simulated success cannot replace a failed live result.

## Keep the sequence

Use ordered filenames within each journey. For a mutation pair the before, waiting, completion and fresh-read frames with the request method, path, status and a minimal state comparison. Keep failure and retry frames in the same group. For HTTP-only cases use sanitized transcripts, response shapes and decoded dimensions. Never collect secrets, PIN values, raw cookies, authorization headers or direct model configuration. Treat collection URLs, keys, cursors and clipboard contents as secrets. Omit the entire query, issuance payload, browser traces and manual-copy frames. Keep only the route, status, counts and comparison results. Explain any omitted frames.

When presenting an album, label each frame by journey and source. Preserve distinct steps even if they look identical. Report gaps alongside passes. Inspect the rendered album and check referenced files again after cleanup.

## Album input

Save a JSON array as `claims.json` in the evidence directory. Each object uses an `id` from a feature's Sub-features, a `status` from the table, and a nonempty `detail` describing scope and observations. Provide a `proof` file path or ordered `frames` with PNG `path`, `title` and optional `action`. Use paths relative to that directory. Separate simulated and live rows. For example, after a signed-out run:

```json
[
  { "id": "list-categories", "status": "live", "detail": "Opened the default category and checked its active tab.", "proof": "before.json", "frames": [{ "path": "home.png", "title": "全部", "action": "Open /reader" }] },
  { "id": "wordbook-speech", "status": "unverified", "detail": "No local voice was available on the device." }
]
```

This fragment illustrates the format. Record every ID before building a full report. The helper rejects unknown or missing IDs, invalid results, missing proof and broken local links. Split a check across several claims to retain partial results. The generated `report.html` embeds the PNGs and displays transcript filenames. Retain original files separately. Keep historical run results out of the map.
