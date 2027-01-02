package storage

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	_ "modernc.org/sqlite"
)

const (
	sessionTTL           = 30 * 24 * time.Hour
	sessionCacheTTL      = 3 * time.Minute
	maxSessionCache      = 10000
	passwordIterCount    = 120000
	DefaultRegisteredElo = 300
)

type cachedSession struct {
	user      User
	expiresAt int64
	cachedAt  time.Time
}

type Store struct {
	db           *sql.DB
	readDB       *sql.DB
	isPostgres   bool
	driver       string
	clockMu      sync.RWMutex
	clockFn      func() time.Time
	sessionMu    sync.RWMutex
	sessionCache map[string]cachedSession
}

func (s *Store) SetClock(fn func() time.Time) {
	s.clockMu.Lock()
	s.clockFn = fn
	s.clockMu.Unlock()
}

func (s *Store) now() time.Time {
	s.clockMu.RLock()
	fn := s.clockFn
	s.clockMu.RUnlock()
	if fn != nil {
		return fn()
	}
	return time.Now()
}

func (s *Store) Driver() string {
	if s == nil || s.driver == "" {
		return "sqlite"
	}
	return s.driver
}

func (s *Store) rebind(query string) string {
	return rebindSQL(query, s.isPostgres)
}

func rebindSQL(query string, isPostgres bool) string {
	if !isPostgres {
		return query
	}
	var b strings.Builder
	b.Grow(len(query) + 32)
	inSingle := false
	idx := 1
	for i := 0; i < len(query); i++ {
		ch := query[i]
		if ch == '\'' {
			inSingle = !inSingle
			b.WriteByte(ch)
			continue
		}
		if ch == '?' && !inSingle {
			b.WriteByte('$')
			b.WriteString(strconv.Itoa(idx))
			idx++
			continue
		}
		b.WriteByte(ch)
	}
	return b.String()
}

func Open(dbPath string) (*Store, error) {
	clean := strings.TrimSpace(dbPath)
	if clean == "" {
		clean = filepath.Join("data", "chessuz.db")
	}

	lower := strings.ToLower(clean)
	if strings.HasPrefix(lower, "postgres://") || strings.HasPrefix(lower, "postgresql://") {
		pgxCfg, err := pgx.ParseConfig(clean)
		if err != nil {
			return nil, fmt.Errorf("parse postgres config: %w", err)
		}
		pgxCfg.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol
		dialer := &net.Dialer{Timeout: 6 * time.Second, KeepAlive: 30 * time.Second}
		pgxCfg.DialFunc = func(ctx context.Context, network, addr string) (net.Conn, error) {
			return dialer.DialContext(ctx, "tcp4", addr)
		}
		db := stdlib.OpenDB(*pgxCfg)
		db.SetMaxOpenConns(20)
		db.SetMaxIdleConns(5)
		db.SetConnMaxLifetime(5 * time.Minute)
		db.SetConnMaxIdleTime(2 * time.Minute)

		pingCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		err = db.PingContext(pingCtx)
		cancel()
		if err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("ping postgres: %w", err)
		}
		if err := runMigrations(db, true); err != nil {
			_ = db.Close()
			return nil, err
		}
		return &Store{
			db:           db,
			readDB:       db,
			isPostgres:   true,
			driver:       "postgres",
			sessionCache: make(map[string]cachedSession, 256),
		}, nil
	}

	if clean != ":memory:" && !strings.HasPrefix(clean, "file:") {
		if dir := filepath.Dir(clean); dir != "" && dir != "." {
			if err := os.MkdirAll(dir, 0o755); err != nil {
				return nil, fmt.Errorf("create db directory: %w", err)
			}
		}
	}

	dsn := clean
	if clean != ":memory:" && !strings.Contains(clean, "?") {
		dsn = clean + "?_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(ON)&_pragma=busy_timeout(5000)&_pragma=cache_size(-16000)"
	}

	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	db.SetConnMaxLifetime(0)

	if err := db.Ping(); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("ping sqlite: %w", err)
	}
	if _, err := db.Exec(`PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;`); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("apply pragmas: %w", err)
	}
	if err := runMigrations(db, false); err != nil {
		_ = db.Close()
		return nil, err
	}

	readDB := db
	if clean != ":memory:" && !strings.HasPrefix(clean, "file::memory:") {
		readDSN := clean
		if !strings.Contains(clean, "?") {
			readDSN = clean + "?_pragma=journal_mode(WAL)&_pragma=query_only(ON)&_pragma=busy_timeout(5000)&_pragma=cache_size(-16000)"
		}
		if rdb, rErr := sql.Open("sqlite", readDSN); rErr == nil {
			rdb.SetMaxOpenConns(16)
			rdb.SetMaxIdleConns(8)
			rdb.SetConnMaxLifetime(0)
			if pErr := rdb.Ping(); pErr == nil {
				readDB = rdb
			} else {
				_ = rdb.Close()
			}
		}
	}

	return &Store{
		db:           db,
		readDB:       readDB,
		isPostgres:   false,
		driver:       "sqlite",
		sessionCache: make(map[string]cachedSession, 256),
	}, nil
}

func (s *Store) Close() error {
	if s == nil {
		return nil
	}
	if s.readDB != nil && s.readDB != s.db {
		_ = s.readDB.Close()
	}
	if s.db == nil {
		return nil
	}
	return s.db.Close()
}

func (s *Store) invalidateUserSessions(userID string) {
	s.sessionMu.Lock()
	for k, v := range s.sessionCache {
		if v.user.ID == userID {
			delete(s.sessionCache, k)
		}
	}
	s.sessionMu.Unlock()
}

func (s *Store) CreateGuestSession(ctx context.Context, displayName string) (*AuthSession, error) {
	now := time.Now().UnixMilli()
	name := strings.TrimSpace(displayName)
	if name == "" {
		name = "Mehmon"
	}
	u := User{
		ID:           "usr_" + randomHex(12),
		AuthProvider: "guest",
		DisplayName:  truncateRunes(name, 48),
		PlanTier:     "free",
		Role:         "user",
		CreatedAt:    now,
		UpdatedAt:    now,
	}
	if _, err := s.db.ExecContext(ctx,
		s.rebind(`INSERT INTO users(id, auth_provider, external_id, username, display_name, password_hash, plan_tier, elo, role, is_banned, created_at, updated_at)
		 VALUES(?, ?, '', '', ?, '', ?, NULL, 'user', 0, ?, ?)`),
		u.ID, u.AuthProvider, u.DisplayName, u.PlanTier, u.CreatedAt, u.UpdatedAt,
	); err != nil {
		return nil, err
	}
	return s.issueSession(ctx, u)
}

func (s *Store) UpsertTelegramSession(ctx context.Context, telegramID int64, displayName, username string) (*AuthSession, error) {
	if telegramID <= 0 {
		return nil, errors.New("invalid telegram id")
	}
	extID := fmt.Sprintf("%d", telegramID)
	name := strings.TrimSpace(displayName)
	if name == "" {
		name = strings.TrimSpace(username)
	}
	if name == "" {
		name = "Telegram"
	}
	name = truncateRunes(name, 48)
	now := time.Now().UnixMilli()

	var u User
	var eloVal sql.NullInt64
	var bannedInt int
	var statusVal string
	err := s.readDB.QueryRowContext(ctx,
		s.rebind(`SELECT id, auth_provider, external_id, username, display_name, plan_tier, elo, games_played, wins, losses, draws, role, is_banned, COALESCE(account_status, 'active'), created_at, updated_at
		 FROM users WHERE auth_provider = 'telegram' AND external_id = ?`),
		extID,
	).Scan(&u.ID, &u.AuthProvider, &u.ExternalID, &u.Username, &u.DisplayName, &u.PlanTier, &eloVal, &u.GamesPlayed, &u.Wins, &u.Losses, &u.Draws, &u.Role, &bannedInt, &statusVal, &u.CreatedAt, &u.UpdatedAt)

	if errors.Is(err, sql.ErrNoRows) {
		startElo := DefaultRegisteredElo
		u = User{
			ID:           "usr_" + randomHex(12),
			AuthProvider: "telegram",
			ExternalID:   extID,
			DisplayName:  name,
			PlanTier:     "free",
			Elo:          &startElo,
			Role:         "user",
			CreatedAt:    now,
			UpdatedAt:    now,
		}
		if _, insErr := s.db.ExecContext(ctx,
			s.rebind(`INSERT INTO users(id, auth_provider, external_id, username, display_name, password_hash, plan_tier, elo, role, is_banned, created_at, updated_at)
			 VALUES(?, 'telegram', ?, '', ?, '', 'free', ?, 'user', 0, ?, ?)`),
			u.ID, u.ExternalID, u.DisplayName, startElo, u.CreatedAt, u.UpdatedAt,
		); insErr != nil {
			return nil, insErr
		}
	} else if err != nil {
		return nil, err
	} else {
		u.IsBanned = bannedInt != 0
		if u.IsBanned || statusVal == "banned" || statusVal == "suspended" || statusVal == "deactivated" || statusVal == "deleted" {
			return nil, ErrForbidden
		}
		if eloVal.Valid {
			v := int(eloVal.Int64)
			u.Elo = &v
		} else {
			startElo := DefaultRegisteredElo
			u.Elo = &startElo
			_, _ = s.db.ExecContext(ctx, s.rebind(`UPDATE users SET elo = ?, updated_at = ? WHERE id = ?`), startElo, now, u.ID)
		}
		if u.DisplayName != name {
			u.DisplayName = name
			u.UpdatedAt = now
			_, _ = s.db.ExecContext(ctx, s.rebind(`UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?`), name, now, u.ID)
		}
	}

	return s.issueSession(ctx, u)
}

func (s *Store) RegisterLocalUser(ctx context.Context, username, password, displayName, upgradeGuestID string) (*AuthSession, error) {
	normUser := normalizeUsername(username)
	if len(normUser) < 3 || len(normUser) > 32 {
		return nil, errors.New("username must be 3-32 characters")
	}
	if len(password) < 6 || len(password) > 128 {
		return nil, errors.New("password must be 6-128 characters")
	}
	name := strings.TrimSpace(displayName)
	if name == "" {
		name = normUser
	}
	name = truncateRunes(name, 48)
	hash := hashPassword(password)
	now := time.Now().UnixMilli()

	var existing int
	if err := s.readDB.QueryRowContext(ctx, s.rebind(`SELECT COUNT(1) FROM users WHERE username = ?`), normUser).Scan(&existing); err != nil {
		return nil, err
	}
	if existing > 0 {
		return nil, ErrUsernameTaken
	}

	startElo := DefaultRegisteredElo

	if upgradeGuestID != "" {
		tx, err := s.db.BeginTx(ctx, nil)
		if err != nil {
			return nil, err
		}
		defer tx.Rollback()
		result, err := tx.ExecContext(ctx, s.rebind(`
			UPDATE users SET auth_provider = 'local', account_status = 'active',
				username = ?, display_name = ?, password_hash = ?, elo = COALESCE(elo, ?), updated_at = ?
			WHERE id = ? AND auth_provider = 'guest'
		`), normUser, name, hash, startElo, now, upgradeGuestID)
		if err != nil {
			message := strings.ToLower(err.Error())
			if strings.Contains(message, "unique") || strings.Contains(message, "duplicate key") {
				return nil, ErrUsernameTaken
			}
			return nil, err
		}
		count, err := result.RowsAffected()
		if err != nil {
			return nil, err
		}
		if count != 1 {
			return nil, ErrForbidden
		}
		if _, err := tx.ExecContext(ctx, s.rebind(`DELETE FROM sessions WHERE user_id = ?`), upgradeGuestID); err != nil {
			return nil, err
		}
		if err := tx.Commit(); err != nil {
			return nil, err
		}
		s.invalidateUserSessions(upgradeGuestID)
		u, err := s.GetUserByID(ctx, upgradeGuestID)
		if err != nil {
			return nil, err
		}
		return s.issueSession(ctx, *u)
	}

	u := User{
		ID:           "usr_" + randomHex(12),
		AuthProvider: "local",
		Username:     normUser,
		DisplayName:  name,
		PlanTier:     "free",
		Elo:          &startElo,
		Role:         "user",
		CreatedAt:    now,
		UpdatedAt:    now,
	}
	if _, err := s.db.ExecContext(ctx,
		s.rebind(`INSERT INTO users(id, auth_provider, external_id, username, display_name, password_hash, plan_tier, elo, role, is_banned, created_at, updated_at)
		 VALUES(?, 'local', '', ?, ?, ?, 'free', ?, 'user', 0, ?, ?)`),
		u.ID, u.Username, u.DisplayName, hash, startElo, u.CreatedAt, u.UpdatedAt,
	); err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") || strings.Contains(strings.ToLower(err.Error()), "duplicate key") {
			return nil, ErrUsernameTaken
		}
		return nil, err
	}
	return s.issueSession(ctx, u)
}

func (s *Store) LoginLocalUser(ctx context.Context, username, password string) (*AuthSession, error) {
	normUser := normalizeUsername(username)
	var u User
	var passHash string
	var eloVal sql.NullInt64
	var bannedInt int
	err := s.readDB.QueryRowContext(ctx,
		s.rebind(`SELECT id, auth_provider, external_id, username, display_name, password_hash, plan_tier, elo, games_played, wins, losses, draws, role, is_banned, created_at, updated_at
		 FROM users WHERE username = ? AND auth_provider = 'local'`),
		normUser,
	).Scan(&u.ID, &u.AuthProvider, &u.ExternalID, &u.Username, &u.DisplayName, &passHash, &u.PlanTier, &eloVal, &u.GamesPlayed, &u.Wins, &u.Losses, &u.Draws, &u.Role, &bannedInt, &u.CreatedAt, &u.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrInvalidCreds
	}
	if err != nil {
		return nil, err
	}
	if bannedInt != 0 {
		return nil, ErrForbidden
	}
	if !verifyPassword(password, passHash) {
		return nil, ErrInvalidCreds
	}
	if eloVal.Valid {
		v := int(eloVal.Int64)
		u.Elo = &v
	}
	return s.issueSession(ctx, u)
}

func (s *Store) GetUserByID(ctx context.Context, id string) (*User, error) {
	var u User
	var eloVal sql.NullInt64
	var bannedInt int
	err := s.readDB.QueryRowContext(ctx,
		s.rebind(`SELECT id, auth_provider, external_id, username, display_name, plan_tier, elo, games_played, wins, losses, draws, role, is_banned, created_at, updated_at
		 FROM users WHERE id = ?`),
		id,
	).Scan(&u.ID, &u.AuthProvider, &u.ExternalID, &u.Username, &u.DisplayName, &u.PlanTier, &eloVal, &u.GamesPlayed, &u.Wins, &u.Losses, &u.Draws, &u.Role, &bannedInt, &u.CreatedAt, &u.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if eloVal.Valid {
		v := int(eloVal.Int64)
		u.Elo = &v
	}
	u.IsBanned = bannedInt != 0
	return &u, nil
}

func (s *Store) ResolveSession(ctx context.Context, rawToken string) (*User, error) {
	tok := strings.TrimSpace(rawToken)
	if tok == "" {
		return nil, ErrNotFound
	}
	hash := sha256Hex(tok)
	now := time.Now()
	nowMs := now.UnixMilli()

	s.sessionMu.RLock()
	if entry, ok := s.sessionCache[hash]; ok {
		s.sessionMu.RUnlock()
		if entry.expiresAt > nowMs && now.Sub(entry.cachedAt) < sessionCacheTTL {
			uCopy := entry.user
			return &uCopy, nil
		}
		s.sessionMu.Lock()
		delete(s.sessionCache, hash)
		s.sessionMu.Unlock()
	} else {
		s.sessionMu.RUnlock()
	}

	var u User
	var eloVal sql.NullInt64
	var bannedInt int
	var accStatus string
	var suspUntil sql.NullInt64
	var expiresAt int64
	var revokedAt sql.NullInt64
	err := s.readDB.QueryRowContext(ctx,
		s.rebind(`SELECT u.id, u.auth_provider, u.external_id, u.username, u.display_name, u.plan_tier, u.elo, u.games_played, u.wins, u.losses, u.draws, u.role, u.is_banned, u.account_status, u.suspended_until, u.created_at, u.updated_at, s.expires_at, s.revoked_at
		 FROM sessions s
		 JOIN users u ON u.id = s.user_id
		 WHERE s.token_hash = ?`),
		hash,
	).Scan(&u.ID, &u.AuthProvider, &u.ExternalID, &u.Username, &u.DisplayName, &u.PlanTier, &eloVal, &u.GamesPlayed, &u.Wins, &u.Losses, &u.Draws, &u.Role, &bannedInt, &accStatus, &suspUntil, &u.CreatedAt, &u.UpdatedAt, &expiresAt, &revokedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if revokedAt.Valid {
		return nil, ErrNotFound
	}
	u.AccountStatus = accStatus
	u.IsBanned = bannedInt != 0 || accStatus == "banned"
	if u.IsBanned || accStatus == "deactivated" || accStatus == "deleted" {
		return nil, ErrForbidden
	}
	if accStatus == "suspended" {
		if !suspUntil.Valid || suspUntil.Int64 > nowMs {
			return nil, ErrForbidden
		}
	}
	if suspUntil.Valid {
		v := suspUntil.Int64
		u.SuspendedUntil = &v
	}
	if eloVal.Valid {
		v := int(eloVal.Int64)
		u.Elo = &v
	}
	if expiresAt <= nowMs {
		_, _ = s.db.ExecContext(ctx, s.rebind(`DELETE FROM sessions WHERE token_hash = ?`), hash)
		return nil, ErrNotFound
	}

	s.sessionMu.Lock()
	if len(s.sessionCache) >= maxSessionCache {
		for k := range s.sessionCache {
			delete(s.sessionCache, k)
			if len(s.sessionCache) < maxSessionCache/2 {
				break
			}
		}
	}
	s.sessionCache[hash] = cachedSession{
		user:      u,
		expiresAt: expiresAt,
		cachedAt:  now,
	}
	s.sessionMu.Unlock()

	return &u, nil
}

func (s *Store) AttachSessionMetadata(ctx context.Context, rawToken, device, browser, osName, country string) {
	tok := strings.TrimSpace(rawToken)
	if tok == "" {
		return
	}
	nowMs := s.now().UnixMilli()
	_, _ = s.db.ExecContext(ctx,
		s.rebind(`UPDATE sessions SET device_info = ?, browser = ?, os_name = ?, country = ?, last_seen_at = ? WHERE token_hash = ?`),
		truncateRunes(device, 32),
		truncateRunes(browser, 32),
		truncateRunes(osName, 32),
		truncateRunes(country, 8),
		nowMs,
		sha256Hex(tok),
	)
}

func (s *Store) DeleteSession(ctx context.Context, rawToken string) error {
	tok := strings.TrimSpace(rawToken)
	if tok == "" {
		return nil
	}
	hash := sha256Hex(tok)
	s.sessionMu.Lock()
	delete(s.sessionCache, hash)
	s.sessionMu.Unlock()
	_, err := s.db.ExecContext(ctx, s.rebind(`DELETE FROM sessions WHERE token_hash = ?`), hash)
	return err
}

func (s *Store) issueSession(ctx context.Context, u User) (*AuthSession, error) {
	rawToken := randomHex(32)
	now := time.Now()
	expiresAt := now.Add(sessionTTL).UnixMilli()
	if _, err := s.db.ExecContext(ctx,
		s.rebind(`INSERT INTO sessions(token_hash, user_id, expires_at, created_at) VALUES(?, ?, ?, ?)`),
		sha256Hex(rawToken), u.ID, expiresAt, now.UnixMilli(),
	); err != nil {
		return nil, err
	}
	return &AuthSession{
		Token:     rawToken,
		User:      u,
		ExpiresAt: expiresAt,
	}, nil
}

func compressBytes(raw []byte) ([]byte, error) {
	var buf bytes.Buffer
	zw, err := gzip.NewWriterLevel(&buf, gzip.BestSpeed)
	if err != nil {
		return nil, err
	}
	if _, err := zw.Write(raw); err != nil {
		_ = zw.Close()
		return nil, err
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func decompressBytes(data []byte) ([]byte, error) {
	if len(data) >= 2 && data[0] == 0x1f && data[1] == 0x8b {
		zr, err := gzip.NewReader(bytes.NewReader(data))
		if err != nil {
			return nil, err
		}
		defer zr.Close()
		return io.ReadAll(io.LimitReader(zr, 16*1024*1024))
	}
	return data, nil
}

func hashPassword(password string) string {
	salt := make([]byte, 16)
	_, _ = rand.Read(salt)
	derived := derivePasswordKey(password, salt, passwordIterCount)
	return fmt.Sprintf("v1$%d$%s$%s", passwordIterCount, hex.EncodeToString(salt), hex.EncodeToString(derived))
}

func verifyPassword(password, encoded string) bool {
	parts := strings.Split(encoded, "$")
	if len(parts) != 4 || parts[0] != "v1" {
		return false
	}
	salt, err := hex.DecodeString(parts[2])
	if err != nil {
		return false
	}
	expected, err := hex.DecodeString(parts[3])
	if err != nil {
		return false
	}
	derived := derivePasswordKey(password, salt, passwordIterCount)
	return hmac.Equal(derived, expected)
}

func derivePasswordKey(password string, salt []byte, iterations int) []byte {
	mac := hmac.New(sha256.New, []byte(password))
	mac.Write(salt)
	mac.Write([]byte{0, 0, 0, 1})
	u := mac.Sum(nil)
	out := make([]byte, len(u))
	copy(out, u)
	for i := 1; i < iterations; i++ {
		m := hmac.New(sha256.New, []byte(password))
		m.Write(u)
		u = m.Sum(nil)
		for j := range out {
			out[j] ^= u[j]
		}
	}
	return out
}

func sha256Hex(v string) string {
	sum := sha256.Sum256([]byte(v))
	return hex.EncodeToString(sum[:])
}

func randomHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func normalizeUsername(raw string) string {
	trimmed := strings.ToLower(strings.TrimSpace(raw))
	var b strings.Builder
	for _, r := range trimmed {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '_' || r == '-' || r == '.' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func truncateRunes(s string, max int) string {
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return string(r[:max])
}
