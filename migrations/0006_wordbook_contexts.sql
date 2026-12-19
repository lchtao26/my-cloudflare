ALTER TABLE wordbook ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
UPDATE wordbook SET updated_at = created_at;
CREATE INDEX wordbook_updated ON wordbook(updated_at DESC, id DESC);

CREATE TABLE wordbook_contexts (
  id TEXT PRIMARY KEY NOT NULL,
  word_id TEXT NOT NULL REFERENCES wordbook(id) ON DELETE CASCADE,
  excerpt_number INTEGER NOT NULL,
  field TEXT NOT NULL,
  position INTEGER,
  sentence TEXT NOT NULL,
  details TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(word_id, excerpt_number, field, position, sentence)
);
CREATE INDEX wordbook_context_recent ON wordbook_contexts(word_id, created_at DESC, id DESC);

-- Older entries have no trustworthy article offset. Never infer new public text for them.
INSERT INTO wordbook_contexts (id, word_id, excerpt_number, field, sentence, details, created_at)
SELECT id, id, excerpt_number, field, sentence,
       json_object('word', word, 'before', '', 'after', '', 'title', '', 'author', '', 'source', '', 'chapter', ''),
       created_at
FROM wordbook;

CREATE TRIGGER wordbook_context_added AFTER INSERT ON wordbook_contexts
BEGIN
  UPDATE wordbook SET updated_at = MAX(updated_at, NEW.created_at) WHERE id = NEW.word_id;
END;
