import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Spinner } from "./loading.tsx";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ReaderDialog } from "./dialog.tsx";
import { ReaderIcon } from "./icons.tsx";
import { Speak, useSpeech, type Speech } from "./speech.tsx";
import { bookKey, type WordContext, type SavedWord } from "./wordbook.ts";
import { submitReaderAction, type ReaderActionResult } from "./submit-action.ts";
import { readSessionQuery, readWordbook } from "./queries.ts";
import { ReaderError } from "./request.ts";

function writeError(error: Error) {
  return error instanceof ReaderError && error.requiresPin ? "登录已过期，请重新登录。" : error.message;
}

// Match wordbookPage's SQLite lower() and field order.
function fold(text: string) {
  return text.replace(/[A-Z]+/g, letters => letters.toLowerCase());
}

function contextText(c: WordContext) {
  return fold([c.text, c.before, c.after, c.title, c.author, c.source, c.chapter].join("\n"));
}

function searchableText(item: SavedWord) {
  const word = fold([item.head, item.word, item.reading, item.headReading, item.gloss, item.text, item.meaning].join("\n"));
  return [word, ...item.contexts.map(contextText)].join("\n");
}

function Context({ context, lang }: { context: WordContext; lang: string }) {
  const { offset, text, word, before, after, title, source, author, chapter, shareUrl } = context;
  return (
    <div className="word-context">
      <blockquote lang={lang}>
        {before && <p className="word-adjacent">{before}</p>}
        <p>
          {offset === null ? (
            text
          ) : (
            <>
              {text.slice(0, offset)}
              <strong>{word}</strong>
              {text.slice(offset + word.length)}
            </>
          )}
        </p>
        {after && <p className="word-adjacent">{after}</p>}
      </blockquote>
      <a href={shareUrl} target="_blank" rel="noopener noreferrer">
        <span>
          <span>{title || "查看出处"}</span>
          {(author || source || chapter) && <span>{[author, source, chapter].filter(Boolean).join(" · ")}</span>}
        </span>
        <ReaderIcon name="external" size={15} />
      </a>
    </div>
  );
}

function WordDetail({ item, speech, expanded, hidden, needle, toggle, children }: { item: SavedWord; speech: Speech; expanded: boolean; hidden: boolean; needle: string; toggle: () => void; children: ReactNode }) {
  const reading = item.headReading || (item.head === item.word && item.reading);
  const match = needle && item.contexts.find(context => contextText(context).includes(needle));
  const contexts = match ? [match, ...item.contexts.filter(context => context !== match)] : item.contexts;
  const source = match && [match.title, match.author, match.source, match.chapter].find(value => value && fold(value).includes(needle));
  const preview = source || (!hidden && (contexts[0]?.text || item.text));
  return (
    <li>
      <div className="wordbook-row">
        <button type="button" className="word-summary" aria-expanded={expanded} onClick={toggle}>
          <span className="word-label">
            <strong lang={item.lang}>{item.head}</strong>
            {item.contexts.length > 1 && <span>{item.contexts.length} 处</span>}
          </span>
          {!expanded && preview && <span className="word-preview">{preview}</span>}
          <ReaderIcon name="next" size={15} />
        </button>
        <Speak id={item.id} label={item.head} text={item.lang === "ja" && reading ? reading : item.head} lang={item.lang} speech={speech} />
        {expanded && children}
      </div>
      {expanded && (
        <>
          {item.gloss && <p className="word-definition">{[reading, item.pos, item.gloss].filter(Boolean).join(" · ")}</p>}
          {contexts.map(context => (
            <Context key={context.id} context={context} lang={item.lang} />
          ))}
          {item.meaning && <p className="word-definition">{item.meaning}</p>}
        </>
      )}
    </li>
  );
}

export function WordbookDialog({ dismiss, saving = false, saved }: { dismiss: () => void; saving?: boolean; saved?: ReaderActionResult }) {
  const client = useQueryClient();
  const speech = useSpeech();
  const session = useQuery(readSessionQuery());
  const signedIn = session.data?.authenticated === true;
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [composing, setComposing] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [deleting, setDeleting] = useState("");
  const list = useInfiniteQuery({
    enabled: !saving,
    queryKey: [...bookKey, "list", query],
    initialPageParam: "",
    queryFn: ({ signal, pageParam }) => readWordbook(new URLSearchParams({ q: query, cursor: pageParam }), signal),
    getNextPageParam: last => last.nextCursor || undefined,
  });
  const complete = !query && !!list.data && !list.hasNextPage;
  useEffect(() => {
    if (complete || composing || search === query) return;
    const timer = window.setTimeout(() => setQuery(search), 65);
    return () => window.clearTimeout(timer);
  }, [complete, composing, search, query]);

  const items = useMemo(() => list.data?.pages.flatMap(page => page.items) || [], [list.data]);
  const index = useMemo(() => (complete ? items.map(searchableText) : []), [complete, items]);
  const waiting = !complete && search !== query;
  const needle = fold(search);
  const words = waiting ? [] : complete && needle ? items.filter((_, i) => index[i].includes(needle)) : items;
  const count = list.hasNextPage ? `已显示 ${words.length} 个词` : `${words.length} 个词`;
  const lookingUp = waiting || (list.isPending && !list.isPaused);
  const savedIds = saved?.wordIds;
  const savedWord = savedIds?.length === 1 && items.find(item => item.id === savedIds[0]);

  function updateSearch(input: HTMLInputElement) {
    const value = input.value.trim();
    if (value === search) return;
    setSearch(value);
    if (!value) setQuery("");
    setExpanded({});
    setDeleting("");
    input.closest("dialog")?.scrollTo(0, 0);
  }
  const remove = useMutation({
    retry: false,
    mutationFn: (item: SavedWord) => submitReaderAction(item.code, { type: "delete-word", data: { id: item.id } }),
    onSuccess: async () => {
      setDeleting("");
      await client.invalidateQueries({ queryKey: bookKey });
    },
  });
  return (
    <ReaderDialog id="wordbook-dialog" label="生词本" dismiss={dismiss}>
      <div className="wordbook-shell reader-column">
        <header className="wordbook-header">
          <div className="wordbook-title">
            <h1>生词本</h1>
            <span role="status">{saving ? <Spinner label="正在收录…" /> : !lookingUp && list.data ? count : ""}</span>
            <button type="button" onClick={event => event.currentTarget.closest("dialog")?.close()} aria-label="关闭生词本">
              <ReaderIcon name="close" />
            </button>
          </div>
          <div className="wordbook-controls">
            <label className="wordbook-search">
              <ReaderIcon name="search" size={18} />
              <input
                aria-label="搜索生词本"
                type="search"
                maxLength={200}
                autoComplete="off"
                onCompositionStart={() => setComposing(true)}
                onCompositionEnd={event => {
                  setComposing(false);
                  updateSearch(event.currentTarget);
                }}
                onChange={event => {
                  if (!composing) updateSearch(event.currentTarget);
                }}
                placeholder="生词、原句或出处"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setHidden(!hidden);
                setExpanded({});
                setDeleting("");
              }}
            >
              {hidden ? "显示原句" : "仅看生词"}
            </button>
          </div>
        </header>
        {!waiting && list.isPaused && !complete && <p role="status">当前离线，联网后自动重试。</p>}
        {!waiting && list.error && !list.isFetchNextPageError && (
          <div role="alert">
            {list.error.message}{" "}
            <button type="button" onClick={() => void list.refetch()}>
              重试
            </button>
          </div>
        )}
        {saved?.added !== undefined && !remove.isSuccess && !search && (
          <p className="wordbook-hint" role="status">
            {saved.added ? `本次新增 ${saved.added} 处语境` : "该语境已收录"}
            {savedWord && `，共 ${savedWord.contexts.length} 处`}
          </p>
        )}
        {remove.error && <p role="alert">{writeError(remove.error)}</p>}
        {saving ? (
          <p className="wordbook-empty">关闭后仍会继续收录。</p>
        ) : lookingUp ? (
          <p className="wordbook-empty" role="status">
            <Spinner label="正在查找…" />
          </p>
        ) : words.length ? (
          <ul className="wordbook-list">
            {words.map(item => {
              const open = expanded[item.id] ?? (!hidden && (Boolean(savedIds?.includes(item.id)) || (words.length === 1 && !list.hasNextPage)));
              return (
                <WordDetail
                  key={item.id}
                  item={item}
                  speech={speech}
                  expanded={open}
                  hidden={hidden}
                  needle={needle}
                  toggle={() => {
                    setExpanded({ ...expanded, [item.id]: !open });
                    setDeleting("");
                  }}
                >
                  {signedIn &&
                    (deleting === item.id ? (
                      <div className="wordbook-delete">
                        <span>
                          移除「{item.head}」的全部 {item.contexts.length} 处语境？
                        </span>
                        <div>
                          <button type="button" disabled={remove.isPending} onClick={() => setDeleting("")}>
                            取消
                          </button>
                          <button type="button" disabled={remove.isPending} aria-busy={remove.isPending} onClick={() => remove.mutate(item)}>
                            {remove.isPending ? <Spinner label="移除中…" /> : "确认移除"}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button className="wordbook-remove" type="button" disabled={remove.isPending} aria-label={`从生词本移除 ${item.head}`} onClick={() => setDeleting(item.id)}>
                        移除
                      </button>
                    ))}
                </WordDetail>
              );
            })}
          </ul>
        ) : (
          list.isSuccess && <p className="wordbook-empty">{search ? "没有找到匹配的词。" : "在正文选中词语，点「生词」即可收录。"}</p>
        )}
        <div className="wordbook-notice" role="status">
          {speech.notice && <span>{speech.notice}</span>}
        </div>
        {!saving && !waiting && list.hasNextPage && (
          <button className="wordbook-more btn" aria-busy={list.isFetchingNextPage} type="button" disabled={list.isFetching || list.isPaused} onClick={() => void list.fetchNextPage()}>
            {list.isFetchingNextPage ? <Spinner label="加载中…" /> : list.isFetchNextPageError ? "加载失败，重试" : "加载更多"}
          </button>
        )}
      </div>
    </ReaderDialog>
  );
}
