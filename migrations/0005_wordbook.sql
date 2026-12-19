CREATE TABLE wordbook (
  id TEXT PRIMARY KEY NOT NULL,
  word_key TEXT NOT NULL UNIQUE,
  excerpt_number INTEGER NOT NULL,
  field TEXT NOT NULL CHECK (field IN ('original','translation','terms')),
  lang TEXT NOT NULL,
  head TEXT NOT NULL,
  word TEXT NOT NULL,
  reading TEXT NOT NULL,
  head_reading TEXT NOT NULL,
  pos TEXT NOT NULL,
  gloss TEXT NOT NULL,
  sentence TEXT NOT NULL,
  meaning TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX wordbook_recent ON wordbook(created_at DESC, id DESC);
