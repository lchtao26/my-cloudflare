import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { editionPrefix } from "./edition.ts";
import { ReaderDialog } from "./dialog.tsx";
import type { StudyEntry, StudyLesson, StudySentence } from "./study.ts";
import type { PublicCursorPage } from "./data.ts";
import { publicWordbookPath, wordKey, type SavedWord } from "./wordbook.ts";
import { submitReaderAction } from "./submit-action.ts";
import { readSessionQuery, readWordbook } from "./queries.ts";
import { ReaderError } from "./request.ts";

const bookKey = ["reader", "wordbook"];
type Source = { code: string; selection: Record<string, string> };
const WordbookContext = createContext<(Source & { saved: string[]; lookupPending: boolean; unavailable: boolean }) | null>(null);

export function WordbookProvider({ code, selection, lesson, children }: Source & { lesson?: StudyLesson; children: ReactNode }) {
  const keys = lesson ? lesson.sentences.flatMap(sentence => sentence.entries.map(entry => wordKey(lesson.lang, entry.head))) : [];
  const matches = useQuery({
    queryKey: [...bookKey, "matches", keys],
    enabled: keys.length > 0,
    queryFn: ({ signal }) => {
      const body = new URLSearchParams();
      for (const key of keys) body.append("key", key);
      return readWordbook<string[]>(body, signal);
    },
    staleTime: 60_000,
  });
  return <WordbookContext.Provider value={{ code, selection, saved: matches.data || [], lookupPending: matches.isPending, unavailable: matches.isError }}>{children}</WordbookContext.Provider>;
}

function writeError(error: Error) {
  return error instanceof ReaderError && error.requiresPin ? "登录已过期，请重新登录。" : error.message;
}

export function SaveWordButton({ entry, lang, sentence, index, noticeId }: { entry: StudyEntry; lang: string; sentence: StudySentence; index: number; noticeId: string }) {
  const book = useContext(WordbookContext);
  const client = useQueryClient();
  const save = useMutation({
    retry: false,
    mutationFn: async () => {
      if (!book) throw new Error("选区无效。");
      const { field, ranges } = book.selection;
      const { head, word, reading, headReading, pos, gloss } = entry;
      await submitReaderAction(book.code, { type: "save-word", data: { field, ranges, sentence: String(index), lang, head, word, reading, headReading: headReading || "", pos, gloss, meaning: sentence.meaning } });
    },
    onSuccess: async () => {
      await client.cancelQueries({ queryKey: [...bookKey, "matches"] });
      await client.invalidateQueries({ queryKey: bookKey });
    },
  });
  const saved = book?.saved.includes(wordKey(lang, entry.head)) || (save.isSuccess && (book?.lookupPending || book?.unavailable));
  return (
    <>
      <button className="wordbook-save" type="button" aria-describedby={noticeId} disabled={saved || !book || save.isPending} onClick={() => save.mutate()}>
        {saved ? "已加入单词本" : save.isPending ? "保存中…" : "加入单词本"}
      </button>
      <span id={noticeId} className="wordbook-notice">
        {saved ? "该词已在公开单词本中。" : "加入后，词条、原句和译文将公开。"}
      </span>
      {save.error && (
        <span className="wordbook-save-error" role="alert">
          {writeError(save.error)}
        </span>
      )}
      {save.isSuccess && book?.unavailable && (
        <span className="wordbook-save-error" role="status">
          已保存，暂时无法刷新。
        </span>
      )}
    </>
  );
}

function WordDetail({ item }: { item: SavedWord }) {
  return (
    <>
      <div className="wordbook-word">
        <strong lang={item.lang}>{item.head}</strong>
        {(item.headReading || (item.head === item.word && item.reading)) && <span>{item.headReading || item.reading}</span>}
      </div>
      {item.head !== item.word && (
        <div className="wordbook-form">
          原文：<span lang={item.lang}>{item.word}</span>
          {item.reading && ` · ${item.reading}`}
        </div>
      )}
      <p className="wordbook-gloss">
        <span className="wordbook-form">{item.pos} </span>
        {item.gloss}
      </p>
      <blockquote>
        <p lang={item.lang}>{item.text}</p>
        <p>{item.meaning}</p>
      </blockquote>
    </>
  );
}

export function WordbookDialog({ dismiss }: { dismiss: () => void }) {
  const prefix = editionPrefix();
  const client = useQueryClient();
  const session = useQuery(readSessionQuery());
  const signedIn = session.data?.authenticated === true;
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [deleting, setDeleting] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  const list = useInfiniteQuery({
    queryKey: [...bookKey, "list", query],
    initialPageParam: "",
    queryFn: ({ signal, pageParam }) => readWordbook<PublicCursorPage<SavedWord>>(new URLSearchParams({ q: query, cursor: pageParam }), signal),
    getNextPageParam: last => last.nextCursor || undefined,
  });
  const words = list.data?.pages.flatMap(page => page.items) || [];
  const remove = useMutation({
    retry: false,
    mutationFn: (item: SavedWord) => submitReaderAction(item.code, { type: "delete-word", data: { id: item.id } }),
    onSuccess: async () => {
      setDeleting("");
      await client.invalidateQueries({ queryKey: bookKey });
    },
  });
  return (
    <ReaderDialog id="wordbook-dialog" label="单词本" dismiss={dismiss}>
      <div className="wordbook-shell reader-column">
        <header className="wordbook-header">
          <h1>单词本</h1>
          <button type="button" onClick={event => event.currentTarget.closest("dialog")?.close()} aria-label="关闭单词本">
            关闭
          </button>
        </header>
        <div className="wordbook-controls">
          <input
            aria-label="搜索单词本"
            type="search"
            maxLength={200}
            value={search}
            onChange={event => {
              setSearch(event.currentTarget.value);
              setDeleting("");
            }}
            placeholder="搜索单词、释义或原句"
          />
          <div className="wordbook-count">
            <span role="status">{list.isPending || search.trim() !== query ? "正在查找…" : list.hasNextPage ? `已显示 ${words.length} 个词` : `${words.length} 个词`}</span>
            <a href={publicWordbookPath} target="_blank" rel="noopener noreferrer">
              公开 JSON
            </a>
          </div>
        </div>
        {list.error && (
          <div role="alert">
            {list.error.message}{" "}
            <button type="button" onClick={() => void list.refetch()}>
              重试
            </button>
          </div>
        )}
        {remove.error && <p role="alert">{writeError(remove.error)}</p>}
        {words.length ? (
          <ul className="wordbook-list">
            {words.map(item => (
              <li key={item.id}>
                <WordDetail item={item} />
                <div className="wordbook-actions">
                  <a href={prefix ? prefix + "/s/" + item.code : item.shareUrl} target="_blank" rel="noopener noreferrer">
                    查看出处
                  </a>
                  {signedIn &&
                    (deleting === item.id ? (
                      <div className="wordbook-delete">
                        <button type="button" disabled={remove.isPending} onClick={() => setDeleting("")}>
                          取消
                        </button>
                        <button type="button" disabled={remove.isPending} onClick={() => remove.mutate(item)}>
                          确认移除
                        </button>
                      </div>
                    ) : (
                      <button className="wordbook-remove" type="button" disabled={remove.isPending} aria-label={`从单词本移除 ${item.head}`} onClick={() => setDeleting(item.id)}>
                        移除
                      </button>
                    ))}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          list.isSuccess && <p className="wordbook-empty">{query ? "没有找到匹配的词。" : signedIn ? "选中正文，点「学习」，再从词条中选择「加入单词本」。" : "还没有公开的词条。"}</p>
        )}
        {list.hasNextPage && (
          <button type="button" disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
            加载更多
          </button>
        )}
      </div>
    </ReaderDialog>
  );
}
