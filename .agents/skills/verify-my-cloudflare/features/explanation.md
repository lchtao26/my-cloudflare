# Explanation

Readers can request an AI explanation for a paragraph, selected text or a saved highlight.

## Sub-features

- `paragraph-explain` shows the exact excerpt and streams the explanation as Markdown when AI is configured.
- `explanation-retry` distinguishes unavailable configuration from interrupted generation and permits retry where offered.
- `explanation-save` saves an explicit selection when generation starts, without duplicating it on retry; default scopes and saved marks do not create new highlights.

## How to get to it (user POV)

In a normal article, sign in and open Zen with Enter on a focused paragraph or a Kindle or Silk long press. Choose 解释 with or without a selection. Alternatively tap a saved highlight and choose 解释. Close the full-screen view to return.

## Driving it with Orca

The helper omits AI keys even with local auth. For the unavailable outcome, choose 解释 on a focused sentence and on an explicit selection. Check the exact excerpt, HTTP 503, `解释暂不可用。` and 复制摘录 in place of 重试. Copy the excerpt and check the clipboard. A fresh highlight read must show neither attempt added a mark.

Streaming requires a separately authorized sandbox with AI credentials and incurs upstream calls. Choose 解释 before and after selecting text. Check the quote matches the scope, text arrives before completion and Markdown renders. Interrupt a stream and check the error and manual retry; retry must not duplicate a saved selection. Close during generation and check cancellation and retained chooser selection. Tap a saved highlight and explain it; check the exact excerpt, no duplicate and return to the article with its toolbar dismissed.

Compare fresh highlight reads before and after explaining a whole paragraph or focused sentence without an explicit selection. For an explicit selection check the mark saved when generation started; a later stream failure can leave it intact. Check favorite state remains unchanged throughout.

For offline coverage, run the test named `saving an explanation writes one highlight per range before calling the model` in `test/highlight.test.ts`. It checks counts after provider failure and a repeat request. In a browser fixture interrupt a selected-range stream after the first delta, retry, and compare only the two save flags (1 then 0). Report these separately from real model and D1 verification.

## Gotchas

A 503 proves the unavailable outcome only, not streaming, retry, cancellation or saving after the provider check. Keep AI configuration and direct-mode network bodies out of evidence. Shared pages have no paragraph tools.
