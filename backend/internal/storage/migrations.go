package storage

import (
	"database/sql"
	"fmt"
	"strings"
	"time"
)

type migration struct {
	version int
	sql     string
}

var migrations = []migration{
	{
		version: 1,
		sql: `
CREATE TABLE IF NOT EXISTS users (
	id TEXT PRIMARY KEY,
	auth_provider TEXT NOT NULL,
	external_id TEXT NOT NULL DEFAULT '',
	username TEXT NOT NULL DEFAULT '',
	display_name TEXT NOT NULL,
	password_hash TEXT NOT NULL DEFAULT '',
	plan_tier TEXT NOT NULL DEFAULT 'free',
	created_at BIGINT NOT NULL,
	updated_at BIGINT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_provider_external
	ON users(auth_provider, external_id)
	WHERE external_id <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username
	ON users(username)
	WHERE username <> '';

CREATE TABLE IF NOT EXISTS sessions (
	token_hash TEXT PRIMARY KEY,
	user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	expires_at BIGINT NOT NULL,
	created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS games (
	id TEXT PRIMARY KEY,
	owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	version BIGINT NOT NULL DEFAULT 1,
	title TEXT NOT NULL,
	white_player TEXT NOT NULL DEFAULT '',
	black_player TEXT NOT NULL DEFAULT '',
	white_rating INTEGER,
	black_rating INTEGER,
	result TEXT NOT NULL DEFAULT '*',
	game_date TEXT NOT NULL DEFAULT '',
	time_control TEXT NOT NULL DEFAULT '',
	tournament TEXT NOT NULL DEFAULT '',
	opening_name TEXT NOT NULL DEFAULT '',
	eco_code TEXT NOT NULL DEFAULT '',
	source TEXT NOT NULL DEFAULT 'manual',
	status TEXT NOT NULL DEFAULT 'in_progress',
	initial_fen TEXT NOT NULL,
	current_fen TEXT NOT NULL,
	preview_fen TEXT NOT NULL,
	ply_count INTEGER NOT NULL DEFAULT 0,
	last_viewed_node_id TEXT NOT NULL DEFAULT 'root',
	board_orientation TEXT NOT NULL DEFAULT 'w',
	is_favorite INTEGER NOT NULL DEFAULT 0,
	user_notes TEXT NOT NULL DEFAULT '',
	analysis_status TEXT NOT NULL DEFAULT 'none',
	analyzed_plies INTEGER NOT NULL DEFAULT 0,
	white_accuracy DOUBLE PRECISION,
	black_accuracy DOUBLE PRECISION,
	content_fingerprint TEXT NOT NULL DEFAULT '',
	tree_json BLOB NOT NULL,
	created_at BIGINT NOT NULL,
	updated_at BIGINT NOT NULL,
	last_opened_at BIGINT NOT NULL,
	deleted_at BIGINT
);

CREATE INDEX IF NOT EXISTS idx_games_owner_updated
	ON games(owner_id, deleted_at, updated_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_games_owner_opened
	ON games(owner_id, deleted_at, last_opened_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_games_owner_fav
	ON games(owner_id, deleted_at, is_favorite, updated_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_games_owner_analysis
	ON games(owner_id, deleted_at, analysis_status, updated_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_games_owner_source
	ON games(owner_id, deleted_at, source, updated_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_games_owner_fingerprint
	ON games(owner_id, deleted_at, content_fingerprint);

CREATE TABLE IF NOT EXISTS game_analyses (
	id TEXT PRIMARY KEY,
	game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
	owner_id TEXT NOT NULL,
	engine_name TEXT NOT NULL,
	engine_version TEXT NOT NULL,
	config_hash TEXT NOT NULL,
	target_depth INTEGER NOT NULL,
	status TEXT NOT NULL,
	analyzed_plies INTEGER NOT NULL DEFAULT 0,
	total_plies INTEGER NOT NULL DEFAULT 0,
	white_accuracy DOUBLE PRECISION,
	black_accuracy DOUBLE PRECISION,
	review_json BLOB NOT NULL,
	created_at BIGINT NOT NULL,
	updated_at BIGINT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_game_analyses_unique
	ON game_analyses(game_id, engine_name, config_hash);

CREATE INDEX IF NOT EXISTS idx_game_analyses_game_updated
	ON game_analyses(game_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS position_analysis_cache (
	cache_key TEXT PRIMARY KEY,
	normalized_fen TEXT NOT NULL,
	engine_name TEXT NOT NULL,
	engine_version TEXT NOT NULL,
	depth INTEGER NOT NULL,
	multi_pv INTEGER NOT NULL,
	frame_json BLOB NOT NULL,
	updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pos_cache_fen_depth
	ON position_analysis_cache(normalized_fen, depth DESC);

CREATE TABLE IF NOT EXISTS idempotency_keys (
	owner_id TEXT NOT NULL,
	idem_key TEXT NOT NULL,
	game_id TEXT NOT NULL,
	created_at BIGINT NOT NULL,
	PRIMARY KEY (owner_id, idem_key)
);

CREATE INDEX IF NOT EXISTS idx_idempotency_created ON idempotency_keys(created_at);
`,
	},
	{
		version: 2,
		sql: `
ALTER TABLE users ADD COLUMN elo INTEGER;
ALTER TABLE users ADD COLUMN games_played INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN wins INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN losses INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN draws INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user';
ALTER TABLE users ADD COLUMN is_banned INTEGER NOT NULL DEFAULT 0;
UPDATE users SET elo = 300 WHERE auth_provider IN ('local', 'telegram') AND elo IS NULL;
CREATE INDEX IF NOT EXISTS idx_users_elo ON users(elo DESC);
CREATE INDEX IF NOT EXISTS idx_users_provider ON users(auth_provider, created_at DESC);
`,
	},
	{
		version: 3,
		sql: `
ALTER TABLE users ADD COLUMN account_status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE users ADD COLUMN suspended_until BIGINT;
ALTER TABLE users ADD COLUMN restriction_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN internal_notes TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN analysis_limit_override INTEGER;
ALTER TABLE users ADD COLUMN storage_limit_override BIGINT;
ALTER TABLE users ADD COLUMN last_active_at BIGINT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT '';
UPDATE users SET account_status = 'guest' WHERE auth_provider = 'guest' AND account_status = 'active';
UPDATE users SET account_status = 'banned' WHERE is_banned = 1;

ALTER TABLE sessions ADD COLUMN device_info TEXT NOT NULL DEFAULT '';
ALTER TABLE sessions ADD COLUMN browser TEXT NOT NULL DEFAULT '';
ALTER TABLE sessions ADD COLUMN os_name TEXT NOT NULL DEFAULT '';
ALTER TABLE sessions ADD COLUMN country TEXT NOT NULL DEFAULT '';
ALTER TABLE sessions ADD COLUMN last_seen_at BIGINT NOT NULL DEFAULT 0;
ALTER TABLE sessions ADD COLUMN revoked_at BIGINT;

CREATE TABLE IF NOT EXISTS admin_audit_logs (
	id TEXT PRIMARY KEY,
	actor_id TEXT NOT NULL,
	action TEXT NOT NULL,
	target_user_id TEXT NOT NULL DEFAULT '',
	reason TEXT NOT NULL DEFAULT '',
	outcome TEXT NOT NULL DEFAULT 'ok',
	metadata_json TEXT NOT NULL DEFAULT '{}',
	created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS guest_games (
	id TEXT PRIMARY KEY,
	owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	game_json BLOB NOT NULL,
	analysis_json BLOB,
	last_activity_at BIGINT NOT NULL,
	expires_at BIGINT NOT NULL,
	created_at BIGINT NOT NULL,
	updated_at BIGINT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_guest_games_owner ON guest_games(owner_id);
CREATE INDEX IF NOT EXISTS idx_guest_games_expires ON guest_games(expires_at);

CREATE TABLE IF NOT EXISTS analytics_events (
	id TEXT PRIMARY KEY,
	session_id TEXT NOT NULL,
	user_id TEXT NOT NULL DEFAULT '',
	event_name TEXT NOT NULL,
	source TEXT NOT NULL DEFAULT 'website',
	device_type TEXT NOT NULL DEFAULT 'desktop',
	traffic_class TEXT NOT NULL DEFAULT 'likely_human',
	dedup_key TEXT NOT NULL DEFAULT '',
	created_at BIGINT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_analytics_dedup ON analytics_events(dedup_key) WHERE dedup_key <> '';
CREATE INDEX IF NOT EXISTS idx_analytics_event_time ON analytics_events(event_name, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_session ON analytics_events(session_id);
`,
	},
	{
		version: 4,
		sql: `
CREATE TABLE IF NOT EXISTS user_feedback (
	id TEXT PRIMARY KEY,
	user_id TEXT NOT NULL DEFAULT '',
	display_name TEXT NOT NULL DEFAULT '',
	contact TEXT NOT NULL DEFAULT '',
	page TEXT NOT NULL DEFAULT 'pricing',
	message TEXT NOT NULL,
	created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_feedback_created ON user_feedback(created_at DESC);
`,
	},
	{
		version: 5,
		sql: `
CREATE TABLE IF NOT EXISTS user_preferences (
	user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	value TEXT NOT NULL,
	PRIMARY KEY (user_id, name)
);
`,
	},
}

func adaptMigrationSQL(raw string, isPostgres bool) string {
	if !isPostgres {
		return raw
	}
	out := strings.ReplaceAll(raw, " BLOB ", " BYTEA ")
	out = strings.ReplaceAll(out, " BLOB,", " BYTEA,")
	out = strings.ReplaceAll(out, " BLOB\n", " BYTEA\n")
	return out
}

func runMigrations(db *sql.DB, isPostgres bool) error {
	if _, err := db.Exec(`
CREATE TABLE IF NOT EXISTS schema_migrations (
	version INTEGER PRIMARY KEY,
	applied_at BIGINT NOT NULL
);`); err != nil {
		return fmt.Errorf("create schema_migrations: %w", err)
	}

	for _, m := range migrations {
		var exists int
		err := db.QueryRow(rebindSQL(`SELECT COUNT(1) FROM schema_migrations WHERE version = ?`, isPostgres), m.version).Scan(&exists)
		if err != nil {
			return fmt.Errorf("check migration %d: %w", m.version, err)
		}
		if exists > 0 {
			continue
		}

		tx, err := db.Begin()
		if err != nil {
			return fmt.Errorf("begin migration %d: %w", m.version, err)
		}
		if _, err := tx.Exec(adaptMigrationSQL(m.sql, isPostgres)); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("exec migration %d: %w", m.version, err)
		}
		if _, err := tx.Exec(
			rebindSQL(`INSERT INTO schema_migrations(version, applied_at) VALUES(?, ?)`, isPostgres),
			m.version, time.Now().UnixMilli(),
		); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("record migration %d: %w", m.version, err)
		}
		if err := tx.Commit(); err != nil {
			return fmt.Errorf("commit migration %d: %w", m.version, err)
		}
	}
	return nil
}
