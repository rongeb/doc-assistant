-- :dims est remplacé par EMBEDDING_DIMS (npm run db:init, ou psql -v dims=1024 -f schema.sql)
CREATE EXTENSION IF NOT EXISTS vector;

-- Un document = un fichier Markdown du corpus
CREATE TABLE IF NOT EXISTS documents (
  id               TEXT PRIMARY KEY,                 -- ex. 'example/library-rules'
  title            TEXT NOT NULL,
  collection       TEXT NOT NULL,                    -- nom d'une catégorie (table collections)
  document_type    TEXT NOT NULL,                    -- libre : guide, faq, rules…
  tags             TEXT[] NOT NULL DEFAULT '{}',
  source_type      TEXT NOT NULL,                    -- pdf, html, docx, xlsx, md
  source_ref       TEXT NOT NULL,                    -- nom de fichier ou URL
  doc_version      TEXT,
  effective_date   DATE,
  expiry_date      DATE,                             -- NULL = toujours en vigueur
  status           TEXT NOT NULL CHECK (status IN ('draft', 'approved', 'archived')),
  approved_by      TEXT,
  approval_date    DATE,
  content_md       TEXT NOT NULL,
  meta             JSONB NOT NULL DEFAULT '{}',      -- en-tête complet, repris pour préparer une nouvelle version
  fingerprint      TEXT NOT NULL,                    -- contenu + métadonnées + modèle : évite de réindexer
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE documents ADD COLUMN IF NOT EXISTS meta JSONB NOT NULL DEFAULT '{}';

-- Un extrait = un passage retrouvable
CREATE TABLE IF NOT EXISTS chunks (
  id               TEXT PRIMARY KEY,                 -- '<document_id>#c007'
  document_id      TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  position         INT  NOT NULL,
  heading_path     TEXT NOT NULL,                    -- '2 Emprunter > 2.1 Durée du prêt'
  section          TEXT,                             -- '2.1'
  content          TEXT NOT NULL,                    -- texte affiché et envoyé au LLM
  indexed_content  TEXT NOT NULL,                    -- texte vectorisé (contexte et synonymes compris)
  token_count      INT  NOT NULL,
  embedding        vector(:dims) NOT NULL,
  embedding_model  TEXT NOT NULL,
  tsv              tsvector GENERATED ALWAYS AS (to_tsvector('french', indexed_content)) STORED,
  metadata         JSONB NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS chunks_embedding_idx ON chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS chunks_tsv_idx ON chunks USING gin (tsv);
CREATE INDEX IF NOT EXISTS chunks_section_idx ON chunks (document_id, section);

-- Traçabilité : ce qui a été demandé, fourni au LLM et répondu
CREATE TABLE IF NOT EXISTS exchanges (
  id               UUID PRIMARY KEY,
  session_id       UUID,
  locale           TEXT NOT NULL,
  question         TEXT NOT NULL,
  chunk_ids        TEXT[] NOT NULL,
  scores           JSONB NOT NULL DEFAULT '[]',
  alerts           TEXT[] NOT NULL DEFAULT '{}',
  answer           TEXT NOT NULL,
  prompt_version   TEXT NOT NULL,
  llm_model        TEXT NOT NULL,
  embedding_model  TEXT NOT NULL,
  tokens_in        INT,
  tokens_out       INT,
  latency_ms       INT NOT NULL,
  rating           SMALLINT CHECK (rating IN (-1, 1)),
  rating_comment   TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE exchanges ADD COLUMN IF NOT EXISTS collection TEXT;   -- catégorie choisie ; NULL = toutes
CREATE INDEX IF NOT EXISTS exchanges_session_idx ON exchanges (session_id, created_at);
CREATE INDEX IF NOT EXISTS exchanges_created_idx ON exchanges (created_at);

-- Comptes : créés par un administrateur, jamais en libre inscription
CREATE TABLE IF NOT EXISTS users (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email            TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  name             TEXT NOT NULL,
  role             TEXT NOT NULL CHECK (role IN ('contributor', 'admin')),
  password_hash    TEXT,                             -- Argon2id, sel compris ; NULL = pas de mot de passe
  disabled         BOOLEAN NOT NULL DEFAULT false,
  failed_logins    INT NOT NULL DEFAULT 0,
  locked_until     TIMESTAMPTZ,
  last_login_at    TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS auto_approve BOOLEAN NOT NULL DEFAULT false;   -- publie ses propres dépôts sans alerte

-- Comptes Google et Microsoft reliés : reconnus par leur identifiant stable, jamais par leur e-mail
CREATE TABLE IF NOT EXISTS identities (
  issuer           TEXT NOT NULL,
  subject          TEXT NOT NULL,
  provider         TEXT NOT NULL,
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (issuer, subject)
);

-- Sessions, liens et connexions en cours : seule l'empreinte du jeton est stockée, il est inutilisable si la base fuit
CREATE TABLE IF NOT EXISTS sessions (
  token_hash       TEXT PRIMARY KEY,
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at       TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

CREATE TABLE IF NOT EXISTS account_links (
  token_hash       TEXT PRIMARY KEY,
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose          TEXT NOT NULL CHECK (purpose IN ('invitation', 'reset')),
  expires_at       TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS oidc_flows (
  token_hash       TEXT PRIMARY KEY,
  provider         TEXT NOT NULL,
  state            TEXT NOT NULL,
  nonce            TEXT NOT NULL,
  code_verifier    TEXT NOT NULL,
  link_hash        TEXT,                             -- lien d'invitation à consommer ; NULL = simple connexion
  expires_at       TIMESTAMPTZ NOT NULL
);

-- Une version proposée d'un document, du dépôt à la validation
CREATE TABLE IF NOT EXISTS revisions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id      TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'draft'
                   CHECK (status IN ('draft', 'submitted', 'rejected', 'approved', 'superseded')),
  lock_version     INT NOT NULL DEFAULT 1,           -- change à chaque modification : on ne valide que ce qu'on a lu
  meta             JSONB NOT NULL,
  markdown         TEXT NOT NULL,
  alerts           JSONB NOT NULL DEFAULT '[]',
  source_name      TEXT,
  source_text      TEXT,                             -- texte brut du fichier d'origine, pour comparer
  source_file      BYTEA,
  created_by       UUID REFERENCES users(id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_at     TIMESTAMPTZ,
  reviewed_by      UUID REFERENCES users(id),
  reviewed_at      TIMESTAMPTZ,
  rejection_reason TEXT
);
CREATE INDEX IF NOT EXISTS revisions_document_idx ON revisions (document_id, status);
CREATE INDEX IF NOT EXISTS revisions_author_idx ON revisions (created_by);

-- Historique : connexions, comptes et documents
CREATE TABLE IF NOT EXISTS events (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id          UUID REFERENCES users(id),        -- NULL = connexion refusée ou commande lancée sur le serveur
  action           TEXT NOT NULL,
  target           TEXT,                             -- identifiant du document, de la version ou du compte
  detail           JSONB NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS events_target_idx ON events (target, at);

-- Contrôle qualité : questions dont on connaît la bonne réponse
CREATE TABLE IF NOT EXISTS reference_questions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  locale            TEXT NOT NULL,
  question          TEXT NOT NULL,
  expected_passages TEXT[] NOT NULL DEFAULT '{}',     -- '<document>#<section>' ou '<document>' ; vide = question hors sujet
  must_contain      TEXT[] NOT NULL DEFAULT '{}',
  must_not_contain  TEXT[] NOT NULL DEFAULT '{}',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE reference_questions ADD COLUMN IF NOT EXISTS collection TEXT;   -- catégorie choisie ; NULL = toutes

-- Catégories de documents, gérées par les administrateurs. « general » existe toujours.
CREATE TABLE IF NOT EXISTS collections (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name             TEXT NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS collections_name_idx ON collections (lower(name));
INSERT INTO collections (name) VALUES ('general') ON CONFLICT DO NOTHING;

-- Reprise des noms saisis librement avant l'existence de cette table, sans effet ensuite
CREATE TEMP TABLE used_collections AS
  SELECT trim(name) AS old, CASE WHEN lower(trim(name)) IN ('', 'uncategorized', 'general', 'général') THEN 'general' ELSE trim(name) END AS name
  FROM (SELECT collection AS name FROM documents
        UNION ALL SELECT meta->>'collection' FROM revisions
        UNION ALL SELECT collection FROM reference_questions WHERE collection IS NOT NULL) used
  WHERE name IS NOT NULL;
INSERT INTO collections (name) SELECT mode() WITHIN GROUP (ORDER BY name) FROM used_collections GROUP BY lower(name) ON CONFLICT DO NOTHING;
CREATE TEMP TABLE renamed_collections AS
  SELECT DISTINCT u.old, c.name FROM used_collections u JOIN collections c ON lower(c.name) = lower(u.name);
UPDATE documents d SET collection = r.name, meta = CASE WHEN d.meta ? 'collection' THEN jsonb_set(d.meta, '{collection}', to_jsonb(r.name)) ELSE d.meta END
  FROM renamed_collections r WHERE trim(d.collection) = r.old AND d.collection <> r.name;
UPDATE revisions v SET meta = jsonb_set(v.meta, '{collection}', to_jsonb(r.name))
  FROM renamed_collections r WHERE trim(v.meta->>'collection') = r.old AND v.meta->>'collection' <> r.name;
UPDATE reference_questions q SET collection = r.name FROM renamed_collections r WHERE trim(q.collection) = r.old AND q.collection <> r.name;
UPDATE exchanges e SET collection = r.name FROM renamed_collections r WHERE trim(e.collection) = r.old AND e.collection <> r.name;
DROP TABLE used_collections, renamed_collections;
-- Poser une question dans « general », c'est la poser partout
UPDATE reference_questions SET collection = NULL WHERE collection = 'general';
UPDATE exchanges SET collection = NULL WHERE collection = 'general';

CREATE TABLE IF NOT EXISTS quality_runs (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mode             TEXT NOT NULL CHECK (mode IN ('search', 'full')),
  status           TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'stopped', 'failed')),
  total            INT NOT NULL,
  results          JSONB NOT NULL DEFAULT '[]',
  started_by       UUID REFERENCES users(id),
  started_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()  -- avance à chaque question : un contrôle figé est repérable
);
-- Un seul contrôle à la fois, même avec plusieurs serveurs
CREATE UNIQUE INDEX IF NOT EXISTS quality_runs_single_idx ON quality_runs (status) WHERE status = 'running';
