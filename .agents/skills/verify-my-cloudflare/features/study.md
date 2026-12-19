# Language study

Readers can request a structured language lesson for the current excerpt without saving it as a highlight.

## Sub-features

- `paragraph-study` streams a structured lesson for the exact paragraph, focused sentence or selection without automatically saving a highlight.
- `study-navigation` offers 原文 and 词典 jumps, sentence navigation, word details, 深入了解 and 看原文.
- `study-speech` plays available device-local speech and exposes an unavailable voice state.
- `study-retry` distinguishes unavailable AI from an interrupted lesson and allows retry where offered.

## How to get to it (user POV)

Sign in on a normal article. Open Zen with Enter on a focused paragraph or a Kindle or Silk long press, select text if desired, and choose 学习. A saved highlight's toolbar also offers 学习. Close to return to the chooser or article.

## Driving it with Orca

With local auth and the helper's omitted AI credentials, choose 学习 for a focused sentence and an explicit selection. Check the excerpt, HTTP 503, `学习暂不可用。` and 复制摘录. Copy and check the clipboard. Close and check the Zen selection survives. Compare fresh highlight reads and favorite state before and after; neither changes.

A separately authorized AI sandbox is required for generation and incurs upstream calls. Check partial content appears before completion, then exercise 原文 and 词典 jumps, sentence navigation, word details, 深入了解 and 看原文. Where available check Japanese readings and pitch, English pronunciation and device-local speech. Test the unavailable voice state independently. Interrupt generation and check the error and retry; close during generation or playback and check both stop. Verify retry and completed study leave highlights and favorites unchanged.

## Gotchas

The helper's 503 does not prove streaming, retry, lesson navigation or speech. Voice availability depends on the device. Keep AI configuration and direct-mode network bodies out of evidence.
