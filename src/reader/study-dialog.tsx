import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ReaderArticle } from "./data.ts";
import type { StudyDetail } from "./study-detail.ts";
import { requestStudyDetail } from "./study-request.ts";
import { SaveWordButton, WordbookDialog, WordbookProvider } from "./wordbook-dialog.tsx";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { studyIcon } from "./body-actions.tsx";
import { copyText } from "./clipboard.ts";
import { AiFailure, type ExcerptDialogProps } from "./explanation-dialog.tsx";
import { ReaderDialog } from "./dialog.tsx";
import { findStudyWord, japaneseMora, parseStudy, type StudyEntry, type StudyLesson, type StudySentence } from "./study.ts";

const arrow = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m9 5 7 7-7 7" />
  </svg>
);

function languageRoot(lang: string) {
  return lang.toLowerCase().split(/[-_]/)[0];
}

function useSpeech(lang: string) {
  const current = useRef<SpeechSynthesisUtterance | null>(null);
  const timeout = useRef(0);
  const [speaking, setSpeaking] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    function cancel() {
      window.clearTimeout(timeout.current);
      if (!current.current) return;
      current.current = null;
      window.speechSynthesis.cancel();
    }
    if (window.speechSynthesis) window.speechSynthesis.getVoices();
    window.addEventListener("pagehide", cancel);
    return () => {
      window.removeEventListener("pagehide", cancel);
      cancel();
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function play(id: string, text: string) {
    window.clearTimeout(timeout.current);
    if (current.current) {
      current.current = null;
      window.speechSynthesis.cancel();
    }
    setSpeaking("");
    setNotice("");
    if (speaking === id) return;

    const synthesis = window.speechSynthesis;
    if (!synthesis || typeof SpeechSynthesisUtterance !== "function") {
      setNotice("当前浏览器不支持朗读。");
      return;
    }
    const voices = synthesis.getVoices().filter(voice => voice.localService && languageRoot(voice.lang) === languageRoot(lang));
    const voice = voices.find(candidate => candidate.lang.toLowerCase() === lang.toLowerCase()) || voices[0];
    if (!voice) {
      setNotice("没有可用的本机朗读语音。");
      return;
    }

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = voice.lang;
    utterance.voice = voice;
    utterance.rate = 0.92;
    current.current = utterance;
    setSpeaking(id);

    function finish(failed = false) {
      if (current.current !== utterance) return;
      window.clearTimeout(timeout.current);
      current.current = null;
      setSpeaking("");
      if (failed) setNotice("这段朗读没有播出，请再试一次。");
    }

    utterance.onend = () => finish();
    utterance.onerror = () => finish(true);
    try {
      timeout.current = window.setTimeout(() => {
        if (!synthesis.speaking) finish(true);
      }, 3200);
      synthesis.speak(utterance);
    } catch {
      finish(true);
    }
  }

  return { speaking, notice, play };
}

type Speech = ReturnType<typeof useSpeech>;

function Speak({ id, label, text, speech }: { id: string; label: string; text: string; speech: Speech }) {
  const playing = speech.speaking === id;
  const title = playing ? "停止朗读" : `朗读${label}`;
  return (
    <button className="study-audio" type="button" aria-label={title} aria-pressed={playing} title={title} onClick={() => speech.play(id, text)}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {playing ? <rect x="6" y="6" width="12" height="12" rx="1" fill="currentColor" stroke="none" /> : <path d="M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14" />}
      </svg>
    </button>
  );
}

function readingLabel(reading: string, lang: string) {
  return languageRoot(lang) === "en" && reading.charAt(0) !== "/" && reading.charAt(0) !== "[" ? `/${reading}/` : reading;
}

function Ruby({ text, reading, lang, show }: { text: string; reading?: string; lang: string; show: boolean }) {
  return show && reading && reading !== text ? (
    <ruby>
      {text}
      <rp>（</rp>
      <rt>{readingLabel(reading, lang)}</rt>
      <rp>）</rp>
    </ruby>
  ) : (
    <>{text}</>
  );
}

function exampleText({ example, word, reading }: StudyEntry, lang: string, show: boolean) {
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (let start = findStudyWord(example, word, lang, 0); start >= 0; start = findStudyWord(example, word, lang, cursor)) {
    const end = start + word.length;
    parts.push(
      example.slice(cursor, start),
      <strong key={start}>
        <Ruby text={example.slice(start, end)} reading={reading} lang={lang} show={show} />
      </strong>,
    );
    cursor = end;
  }
  parts.push(example.slice(cursor));
  return parts;
}

type WordLink = { selected: string; show: boolean; lang: string; source: boolean; jump: (id: string, keyboard: boolean) => void };

function sentenceText(sentence: StudySentence, index: number, link: WordLink) {
  const parts: ReactNode[] = [];
  let end = 0;
  for (const entry of sentence.entries) {
    parts.push(sentence.text.slice(end, entry.start));
    const id = `${index}-${entry.start}`;
    parts.push(
      <button id={link.source ? `study-source-${id}` : undefined} className="study-word" data-selected={link.selected === id || undefined} aria-label={`查看 ${entry.word} 的词条`} key={id} type="button" onClick={event => link.jump(id, event.detail === 0)}>
        <Ruby text={entry.word} reading={entry.reading} lang={link.lang} show={link.show} />
      </button>,
    );
    end = entry.end;
  }
  parts.push(sentence.text.slice(end));
  return parts;
}

function excerptText(quote: string, lesson: StudyLesson, link: WordLink) {
  const parts: ReactNode[] = [];
  let end = 0;
  lesson.sentences.forEach((sentence, index) => {
    const start = quote.indexOf(sentence.text, end);
    if (start < 0) return;
    parts.push(quote.slice(end, start), ...sentenceText(sentence, index, link));
    end = start + sentence.text.length;
  });
  parts.push(quote.slice(end));
  return parts;
}

const pitchNumbers = "⓪①②③④⑤⑥⑦⑧⑨⑩";

function Pitch({ accent, reading, id }: { accent: number; reading: string; id: string }) {
  const mora = japaneseMora(reading);
  return (
    <div id={id} className="study-tone">
      <strong>AI 参考音调</strong> · {accent ? `第 ${accent} 拍后下降` : "平板型，后接助词时也不下降"}
      <div className="study-pitch-graph" lang="ja" aria-hidden="true">
        {mora.concat("が").map((syllable, index) => {
          const high = accent === 1 ? index === 0 : index > 0 && (accent === 0 || index < accent);
          return (
            <span className={high ? "high" : "low"} key={index}>
              {syllable}
            </span>
          );
        })}
      </div>
      上横线表示高音，下横线表示低音。灰色的 が 用来对照词尾的音高。
    </div>
  );
}

type LoadDetail = (sentence: number, word: string) => Promise<StudyDetail>;

type EntryProps = {
  sentence: StudySentence;
  sentenceIndex: number;
  loadDetail: LoadDetail;
  id: string;
  entry: StudyEntry;
  lang: string;
  show: boolean;
  open: boolean;
  selected: boolean;
  speech: Speech;
  locate: (id: string, keyboard: boolean) => void;
  toggle: (id: string) => void;
  pin: (element: HTMLButtonElement, fraction: number) => void;
};

function Entry({ id, entry, sentence, sentenceIndex, loadDetail, lang, show, open, selected, speech, locate, toggle, pin }: EntryProps) {
  const detail = useMutation({ retry: false, mutationFn: () => loadDetail(sentenceIndex, entry.word) });
  const [pitchOpen, setPitchOpen] = useState(false);
  const [questionsOpen, setQuestionsOpen] = useState(false);
  const [answerOpen, setAnswerOpen] = useState(false);
  const japanese = languageRoot(lang) === "ja";
  const pitch = show && japanese && entry.reading ? entry.pitch : undefined;
  const head = open ? entry.head : entry.word;
  const headReading = head === entry.word ? entry.reading : entry.headReading;
  const spokenHead = japanese && headReading ? headReading : head;
  const domId = `study-entry-${id}`;

  return (
    <section id={domId} tabIndex={-1} className={entry.brief ? "study-entry study-brief" : "study-entry"} data-selected={selected || undefined}>
      <div className="study-entry-row">
        <button
          id={`${domId}-head`}
          className="study-head"
          type="button"
          aria-expanded={entry.brief ? open : undefined}
          aria-controls={entry.brief ? `${domId}-body` : undefined}
          title={entry.brief ? undefined : "回到原文中的位置"}
          onClick={event => {
            if (!entry.brief) {
              locate(id, event.detail === 0);
              return;
            }
            if (!open) pin(event.currentTarget, 0.15);
            toggle(id);
          }}
        >
          <span className="study-headword" lang={lang}>
            <Ruby text={head} reading={headReading} lang={lang} show={show} />
          </span>
          <span className="study-part">{open ? entry.pos : entry.gloss}</span>
          {entry.brief && <span className="study-entry-chevron">{arrow}</span>}
        </button>
        <Speak id={`head-${id}`} label={head} text={spokenHead} speech={speech} />
      </div>
      {open && (
        <div id={`${domId}-body`}>
          {entry.head !== entry.word && (
            <div className="study-source-form">
              原文
              <span lang={lang}>
                <Ruby text={entry.word} reading={entry.reading} lang={lang} show={show} />
              </span>
            </div>
          )}
          <p className="study-gloss">{entry.gloss}</p>
          {entry.example && <Example entry={entry} lang={lang} show={show} id={id} speech={speech} />}
          <div className="study-entry-tools">
            <button type="button" onClick={event => locate(id, event.detail === 0)}>
              看原文
            </button>
            <SaveWordButton entry={entry} lang={lang} sentence={sentence} index={sentenceIndex} noticeId={`${domId}-notice`} />
            {pitch !== undefined && (
              <button
                id={`${domId}-pitch-toggle`}
                type="button"
                aria-expanded={pitchOpen}
                aria-controls={`${domId}-pitch`}
                onClick={event => {
                  if (!pitchOpen) pin(event.currentTarget, 0.41);
                  setPitchOpen(!pitchOpen);
                }}
              >
                音调 {pitchNumbers.charAt(pitch) || pitch}
              </button>
            )}
            <button
              id={`${domId}-question-toggle`}
              className="study-deeper"
              type="button"
              aria-expanded={questionsOpen}
              aria-controls={`${domId}-question`}
              onClick={event => {
                if (!questionsOpen) {
                  pin(event.currentTarget, 0.41);
                  if (!entry.example && !detail.data && !detail.isPending) detail.mutate();
                }
                setQuestionsOpen(!questionsOpen);
              }}
            >
              {questionsOpen ? "收起" : "深入了解"}
              {arrow}
            </button>
          </div>
          {pitch !== undefined && pitchOpen && <Pitch accent={pitch} reading={entry.reading} id={`${domId}-pitch`} />}
          {questionsOpen && (
            <div id={`${domId}-question`} className="study-question">
              {detail.isPending && <p role="status">正在生成例句和问答…</p>}
              {detail.error && (
                <>
                  <p role="alert">{detail.error.message}</p>
                  <button type="button" onClick={() => detail.mutate()}>
                    重试
                  </button>
                </>
              )}
              {detail.data && <Example entry={{ ...entry, ...detail.data }} lang={lang} show={show} id={id} speech={speech} />}
              {(entry.question || detail.data) && (
                <button
                  id={`${domId}-answer-toggle`}
                  type="button"
                  aria-expanded={answerOpen}
                  aria-controls={`${domId}-answer`}
                  onClick={event => {
                    if (!answerOpen) pin(event.currentTarget, 0.55);
                    setAnswerOpen(!answerOpen);
                  }}
                >
                  {detail.data?.question || entry.question}
                  {arrow}
                </button>
              )}
              {answerOpen && <p id={`${domId}-answer`}>{detail.data?.answer || entry.answer}</p>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Example({ entry, lang, show, id, speech }: Pick<EntryProps, "entry" | "lang" | "show" | "id" | "speech">) {
  return (
    <div className="study-example">
      <div className="study-example-row">
        <div lang={lang}>{exampleText(entry, lang, show)}</div>
        <Speak id={`example-${id}`} label="例句" text={entry.example} speech={speech} />
      </div>
      <div className="study-translation">{entry.translation}</div>
    </div>
  );
}

type ScrollAnchor = { id: string; offset: number };
type ScrollRequest = ScrollAnchor & { focus?: boolean; source?: boolean };

function StudyContent({ quote, lang, lesson, loadDetail, openWordbook, pending, error, unavailable, alternative, retry }: Omit<ExcerptDialogProps, "session" | "result" | "dismiss"> & { quote: string; lesson?: StudyLesson; loadDetail: LoadDetail; openWordbook: () => void }) {
  const pane = useRef<HTMLDivElement>(null);
  const dictionary = useRef<HTMLDivElement>(null);
  const dictionaryAnchor = useRef<ScrollAnchor>({ id: "study-dictionary", offset: 0 });
  const [show, setShow] = useState(true);
  const [selected, setSelected] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [request, setRequest] = useState<ScrollRequest>();
  const [navigation, setNavigation] = useState({ inDictionary: false, sentence: 0 });
  const [copy, setCopy] = useState("复制摘录");
  const language = lesson?.lang || lang || "";
  const speech = useSpeech(language);
  const count = lesson?.sentences.length || 0;
  const readingName = languageRoot(language) === "ja" ? "假名" : languageRoot(language) === "en" ? "音标" : "注音";
  const hasReading = lesson?.sentences.some(sentence => sentence.entries.some(entry => entry.reading !== entry.word || entry.headReading));

  function measure() {
    const scroller = pane.current;
    const dict = dictionary.current;
    if (!scroller || !dict) return;
    const top = scroller.getBoundingClientRect().top;
    const inDictionary = dict.getBoundingClientRect().top - top <= 24 && scroller.scrollTop > 0;
    let sentence = 0;
    if (inDictionary) {
      const anchors = dict.querySelectorAll<HTMLElement>(".study-sentence, .study-entry");
      let anchor: HTMLElement = dict;
      for (let index = 0; index < anchors.length; index++) {
        const item = anchors[index]!;
        if (item.getBoundingClientRect().top - top > 24) break;
        anchor = item;
        if (item.classList.contains("study-sentence")) sentence = Number(item.dataset.sentence);
      }
      dictionaryAnchor.current = { id: anchor.id, offset: anchor.getBoundingClientRect().top - top };
    }
    setNavigation(current => (current.inDictionary === inDictionary && current.sentence === sentence ? current : { inDictionary, sentence }));
  }

  useLayoutEffect(() => {
    const scroller = pane.current;
    if (!request || !scroller) return;
    if (request.source) scroller.scrollTop = 0;
    const target = document.getElementById(request.id);
    if (!target) return;
    if (request.focus) target.focus({ preventScroll: true });
    const offset = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    if (!request.source || offset > scroller.clientHeight - 50) scroller.scrollTop += offset - request.offset;
    measure();
  }, [request]);

  useEffect(() => {
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  function jump(id: string, keyboard: boolean) {
    setSelected(id);
    setExpanded(current => (current.has(id) ? current : new Set(current).add(id)));
    setRequest({ id: `study-entry-${id}`, offset: 0, focus: keyboard });
  }

  function locate(id: string, keyboard: boolean) {
    setSelected(id);
    setRequest({ id: `study-source-${id}`, offset: 60, focus: keyboard, source: true });
  }

  function toggle(id: string) {
    setExpanded(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function pin(element: HTMLButtonElement, fraction: number) {
    const scroller = pane.current;
    if (!scroller) return;
    const offset = element.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    setRequest({ id: element.id, offset: Math.min(offset, scroller.clientHeight * fraction) });
  }

  function goToSentence(index: number) {
    setSelected("");
    setRequest({ id: `study-sentence-${index}`, offset: 0 });
  }

  const link = { selected, show, lang: language, source: true, jump };
  const currentSentence = !navigation.inDictionary && selected ? Number(selected.split("-")[0]) : navigation.sentence;
  const recovery = error && (
    <button className="study-retry" type="button" aria-live={unavailable ? "polite" : undefined} onClick={unavailable ? async () => setCopy((await copyText(quote)) ? "已复制" : "复制失败，请重试") : () => retry()}>
      {unavailable ? copy : "重试"}
    </button>
  );
  return (
    <>
      <div className="study-scroll" ref={pane} tabIndex={0} onScroll={measure}>
        <div className="study-page reader-column" id="study-original">
          <blockquote className="study-quote">
            <div className="zen-quote-mark" aria-hidden="true" />
            <p lang={language || undefined} className={show && hasReading ? "study-annotated" : undefined}>
              {lesson ? excerptText(quote, lesson, link) : quote}
            </p>
          </blockquote>
          <div className="study-heading">
            {studyIcon}学习
            <span role="status">{pending ? (lesson ? "选词中…" : "正在翻译…") : ""}</span>
            <div className="study-heading-tools">
              <button type="button" aria-haspopup="dialog" onClick={openWordbook}>
                单词本
              </button>
              {lesson && (
                <>
                  <Speak id="quote" label="当前选文" text={quote} speech={speech} />
                  {hasReading && (
                    <button
                      type="button"
                      aria-pressed={show}
                      onClick={() => {
                        measure();
                        if (navigation.inDictionary) setRequest({ ...dictionaryAnchor.current });
                        setShow(!show);
                      }}
                    >
                      {show ? "隐藏" : "显示"}
                      {readingName}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
          <div className="study-summary" aria-busy={pending}>
            {lesson?.meaning && <p>{lesson.meaning}</p>}
            {lesson?.note && <p>{lesson.note}</p>}
          </div>
          <AiFailure error={error} alternative={alternative} retry={retry} />
          {count > 0 && lesson && (
            <div className="study-dictionary" id="study-dictionary" ref={dictionary}>
              {lesson.sentences.map((sentence, index) => (
                <section className="study-sentence" id={`study-sentence-${index}`} data-sentence={index} key={index}>
                  {count > 1 && (
                    <div className="study-line-head">
                      <div className="study-line-tools">
                        <h2>第 {index + 1} 句</h2>
                        <Speak id={`sentence-${index}`} label={`第 ${index + 1} 句`} text={sentence.text} speech={speech} />
                      </div>
                      <div lang={language} className={show && hasReading ? "study-line study-annotated" : "study-line"}>
                        {sentenceText(sentence, index, { ...link, source: false })}
                      </div>
                      {sentence.meaning && <div className="study-line-meaning">{sentence.meaning}</div>}
                    </div>
                  )}
                  {sentence.entries.map(entry => {
                    const id = `${index}-${entry.start}`;
                    return <Entry id={id} entry={entry} sentence={sentence} sentenceIndex={index} loadDetail={loadDetail} lang={language} show={show} open={!entry.brief || expanded.has(id)} selected={selected === id} speech={speech} locate={locate} toggle={toggle} pin={pin} key={id + entry.word} />;
                  })}
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
      {recovery && count > 0 && <div className="study-dock-recovery">{recovery}</div>}
      <div className="study-dock">
        {count > 0 && (
          <div className={count > 1 ? "study-navigation" : "study-navigation study-single"}>
            <div className="study-links" role="group" aria-label="学习位置">
              <button
                type="button"
                aria-current={!navigation.inDictionary}
                onClick={() => {
                  setSelected("");
                  setRequest({ id: "study-original", offset: 0, source: true });
                }}
              >
                原文
              </button>
              <button type="button" aria-current={navigation.inDictionary} onClick={() => setRequest({ ...dictionaryAnchor.current })}>
                词典
              </button>
            </div>
            {count > 1 && (
              <div className="study-pager" role="group" aria-label="切换句子">
                <button type="button" aria-label="上一句" disabled={currentSentence === 0} onClick={() => goToSentence(currentSentence - 1)}>
                  {arrow}
                </button>
                <span>
                  {currentSentence + 1} / {count}
                </span>
                <button type="button" aria-label="下一句" disabled={currentSentence >= count - 1} onClick={() => goToSentence(currentSentence + 1)}>
                  {arrow}
                </button>
              </div>
            )}
          </div>
        )}
        {count === 0 && recovery}
        <button className="study-exit" type="button" aria-label="关闭学习" onClick={event => event.currentTarget.closest("dialog")?.close()}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <div className="study-notice" role="status">
        {speech.notice && <span>{speech.notice}</span>}
      </div>
    </>
  );
}

export function StudyDialog({ session, result, dismiss, article, ...props }: ExcerptDialogProps & { article: ReaderArticle }) {
  const client = useQueryClient();
  const [wordbookOpen, setWordbookOpen] = useState(false);
  function loadDetail(index: number, word: string) {
    return requestStudyDetail(client, article, session, index, word);
  }
  const [partial, setPartial] = useState("");
  const quote = session.action.quote;
  useLayoutEffect(() => session.subscribe(text => setPartial(text.slice(0, text.lastIndexOf("\n") + 1))), [session]);
  const text = result?.explanation || partial;
  const lesson = useMemo(() => (text ? parseStudy(quote, text) : undefined), [quote, text]);
  const error = props.error || (result && !props.pending && !lesson ? "未能生成学习内容，请重试。" : undefined);

  return (
    <>
      <ReaderDialog id="study-dialog" label="学习" dismiss={dismiss} dismissOutside={false}>
        <WordbookProvider code={article.item.code} selection={session.action.data} lesson={props.pending ? undefined : lesson}>
          <StudyContent key={quote + session.action.data.provider} quote={quote} lesson={lesson} loadDetail={loadDetail} openWordbook={() => setWordbookOpen(true)} {...props} error={error} />
        </WordbookProvider>
      </ReaderDialog>
      {wordbookOpen && <WordbookDialog dismiss={() => setWordbookOpen(false)} />}
    </>
  );
}
