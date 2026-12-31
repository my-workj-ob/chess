package storage

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"
)

func (s *Store) ApplyRatedMatchResult(ctx context.Context, whiteUserID, blackUserID, result string) (int, int, error) {
	if strings.TrimSpace(whiteUserID) == "" || strings.TrimSpace(blackUserID) == "" || whiteUserID == blackUserID {
		return 0, 0, nil
	}
	var whiteScore, blackScore float64
	var wWin, wLoss, wDraw, bWin, bLoss, bDraw int
	switch result {
	case "1-0":
		whiteScore, blackScore = 1.0, 0.0
		wWin, bLoss = 1, 1
	case "0-1":
		whiteScore, blackScore = 0.0, 1.0
		wLoss, bWin = 1, 1
	case "1/2-1/2":
		whiteScore, blackScore = 0.5, 0.5
		wDraw, bDraw = 1, 1
	default:
		return 0, 0, nil
	}

	wUser, err := s.GetUserByID(ctx, whiteUserID)
	if err != nil || wUser.Elo == nil {
		return 0, 0, nil
	}
	bUser, err := s.GetUserByID(ctx, blackUserID)
	if err != nil || bUser.Elo == nil {
		return 0, 0, nil
	}

	wElo := *wUser.Elo
	bElo := *bUser.Elo
	expectedW := 1.0 / (1.0 + math.Pow(10, float64(bElo-wElo)/400.0))
	expectedB := 1.0 - expectedW
	const kFactor = 32.0

	newW := int(math.Round(float64(wElo) + kFactor*(whiteScore-expectedW)))
	newB := int(math.Round(float64(bElo) + kFactor*(blackScore-expectedB)))
	if newW < 100 {
		newW = 100
	}
	if newB < 100 {
		newB = 100
	}

	now := time.Now().UnixMilli()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, 0, err
	}
	if _, err := tx.ExecContext(ctx,
		s.rebind(`UPDATE users SET elo = ?, games_played = games_played + 1, wins = wins + ?, losses = losses + ?, draws = draws + ?, updated_at = ? WHERE id = ?`),
		newW, wWin, wLoss, wDraw, now, whiteUserID,
	); err != nil {
		_ = tx.Rollback()
		return 0, 0, err
	}
	if _, err := tx.ExecContext(ctx,
		s.rebind(`UPDATE users SET elo = ?, games_played = games_played + 1, wins = wins + ?, losses = losses + ?, draws = draws + ?, updated_at = ? WHERE id = ?`),
		newB, bWin, bLoss, bDraw, now, blackUserID,
	); err != nil {
		_ = tx.Rollback()
		return 0, 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, 0, err
	}
	s.invalidateUserSessions(whiteUserID)
	s.invalidateUserSessions(blackUserID)
	return newW, newB, nil
}

func (s *Store) GetAdminOverview(ctx context.Context) (*AdminOverviewStats, error) {
	stats := &AdminOverviewStats{}
	cutoff24h := time.Now().Add(-24 * time.Hour).UnixMilli()

	var avgElo sql.NullFloat64
	var topElo sql.NullInt64
	err := s.readDB.QueryRowContext(ctx, s.rebind(`
		SELECT
			COUNT(1),
			COALESCE(SUM(CASE WHEN auth_provider IN ('local','telegram') THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN auth_provider = 'telegram' THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN auth_provider = 'guest' THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN is_banned = 1 THEN 1 ELSE 0 END), 0),
			AVG(CASE WHEN elo IS NOT NULL THEN CAST(elo AS DOUBLE PRECISION) ELSE NULL END),
			MAX(elo),
			COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0)
		FROM users`),
		cutoff24h,
	).Scan(
		&stats.TotalUsers,
		&stats.RegisteredUsers,
		&stats.TelegramUsers,
		&stats.GuestUsers,
		&stats.BannedUsers,
		&avgElo,
		&topElo,
		&stats.UsersLast24h,
	)
	if err != nil {
		return nil, err
	}
	if avgElo.Valid {
		stats.AverageElo = math.Round(avgElo.Float64*10) / 10
	}
	if topElo.Valid {
		stats.TopElo = int(topElo.Int64)
	}

	_ = s.readDB.QueryRowContext(ctx, s.rebind(`
		SELECT
			COUNT(1),
			COALESCE(SUM(CASE WHEN analysis_status = 'complete' THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0)
		FROM games WHERE deleted_at IS NULL`),
		cutoff24h,
	).Scan(&stats.TotalGames, &stats.AnalyzedGames, &stats.GamesLast24h)

	_ = s.readDB.QueryRowContext(ctx, `SELECT COUNT(1) FROM position_analysis_cache`).Scan(&stats.CachedPositions)

	return stats, nil
}

func (s *Store) AdminListUsers(ctx context.Context, search, filter string, limit, offset int) (*AdminUserListResult, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	if offset < 0 {
		offset = 0
	}

	where := []string{"1=1"}
	args := make([]any, 0, 8)

	switch strings.ToLower(strings.TrimSpace(filter)) {
	case "registered":
		where = append(where, "u.auth_provider IN ('local', 'telegram')")
	case "telegram":
		where = append(where, "u.auth_provider = 'telegram'")
	case "local":
		where = append(where, "u.auth_provider = 'local'")
	case "guests":
		where = append(where, "u.auth_provider = 'guest'")
	case "banned":
		where = append(where, "u.is_banned = 1")
	}

	if q := strings.TrimSpace(search); q != "" {
		like := "%" + strings.ToLower(q) + "%"
		where = append(where, "(LOWER(u.display_name) LIKE ? OR LOWER(u.username) LIKE ? OR LOWER(u.id) LIKE ?)")
		args = append(args, like, like, like)
	}

	whereSQL := strings.Join(where, " AND ")
	var total int
	if err := s.readDB.QueryRowContext(ctx, s.rebind(fmt.Sprintf("SELECT COUNT(1) FROM users u WHERE %s", whereSQL)), args...).Scan(&total); err != nil {
		return nil, err
	}

	listSQL := fmt.Sprintf(`
		SELECT u.id, u.auth_provider, u.external_id, u.username, u.display_name, u.plan_tier,
		       u.elo, u.games_played, u.wins, u.losses, u.draws, u.role, u.is_banned,
		       u.created_at, u.updated_at,
		       (SELECT COUNT(1) FROM games g WHERE g.owner_id = u.id AND g.deleted_at IS NULL) AS saved_games
		FROM users u
		WHERE %s
		ORDER BY COALESCE(u.elo, 0) DESC, u.created_at DESC
		LIMIT ? OFFSET ?`, whereSQL)

	listArgs := append(append([]any(nil), args...), limit, offset)
	rows, err := s.readDB.QueryContext(ctx, s.rebind(listSQL), listArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]AdminUserRow, 0, limit)
	for rows.Next() {
		var row AdminUserRow
		var eloVal sql.NullInt64
		var bannedInt int
		if err := rows.Scan(
			&row.ID, &row.AuthProvider, &row.ExternalID, &row.Username, &row.DisplayName, &row.PlanTier,
			&eloVal, &row.GamesPlayed, &row.Wins, &row.Losses, &row.Draws, &row.Role, &bannedInt,
			&row.CreatedAt, &row.UpdatedAt, &row.SavedGames,
		); err != nil {
			return nil, err
		}
		if eloVal.Valid {
			v := int(eloVal.Int64)
			row.Elo = &v
		}
		row.IsBanned = bannedInt != 0
		items = append(items, row)
	}

	return &AdminUserListResult{Items: items, TotalCount: total}, nil
}

func (s *Store) AdminUpdateUser(ctx context.Context, userID string, in AdminUpdateUserInput) (*User, error) {
	if _, err := s.GetUserByID(ctx, userID); err != nil {
		return nil, err
	}

	sets := []string{"updated_at = ?"}
	args := []any{time.Now().UnixMilli()}

	if in.Elo != nil {
		val := *in.Elo
		if val < 100 {
			val = 100
		}
		if val > 3500 {
			val = 3500
		}
		sets = append(sets, "elo = ?")
		args = append(args, val)
	}
	if in.PlanTier != nil {
		tier := strings.ToLower(strings.TrimSpace(*in.PlanTier))
		if tier == "free" || tier == "pro" || tier == "premium" {
			sets = append(sets, "plan_tier = ?")
			args = append(args, tier)
		}
	}
	if in.Role != nil {
		role := strings.ToLower(strings.TrimSpace(*in.Role))
		if role == "user" || role == "admin" {
			sets = append(sets, "role = ?")
			args = append(args, role)
		}
	}
	if in.IsBanned != nil {
		sets = append(sets, "is_banned = ?")
		args = append(args, boolToInt(*in.IsBanned))
		if *in.IsBanned {
			sets = append(sets, "account_status = 'banned'")
		} else {
			sets = append(sets, "account_status = 'active'")
		}
	}
	if in.AccountStatus != nil {
		st := strings.ToLower(strings.TrimSpace(*in.AccountStatus))
		switch st {
		case "active", "guest", "restricted", "suspended", "banned", "pending_verification", "deactivated", "deleted":
			sets = append(sets, "account_status = ?")
			args = append(args, st)
			if st == "banned" {
				sets = append(sets, "is_banned = 1")
			} else if st == "active" {
				sets = append(sets, "is_banned = 0")
			}
		}
	}
	if in.SuspendedUntil != nil {
		sets = append(sets, "suspended_until = ?")
		args = append(args, *in.SuspendedUntil)
	}
	if in.RestrictionReason != nil {
		sets = append(sets, "restriction_reason = ?")
		args = append(args, truncateRunes(*in.RestrictionReason, 240))
	}
	if in.InternalNotes != nil {
		sets = append(sets, "internal_notes = ?")
		args = append(args, truncateRunes(*in.InternalNotes, 2000))
	}
	if in.AnalysisLimitOverride != nil {
		sets = append(sets, "analysis_limit_override = ?")
		args = append(args, *in.AnalysisLimitOverride)
	}
	if in.StorageLimitOverride != nil {
		sets = append(sets, "storage_limit_override = ?")
		args = append(args, *in.StorageLimitOverride)
	}

	args = append(args, userID)
	query := fmt.Sprintf("UPDATE users SET %s WHERE id = ?", strings.Join(sets, ", "))
	if _, err := s.db.ExecContext(ctx, s.rebind(query), args...); err != nil {
		return nil, err
	}
	if (in.IsBanned != nil && *in.IsBanned) || (in.AccountStatus != nil && (*in.AccountStatus == "banned" || *in.AccountStatus == "suspended" || *in.AccountStatus == "deactivated" || *in.AccountStatus == "deleted")) {
		_, _ = s.RevokeAllUserSessions(ctx, userID)
	} else {
		s.invalidateUserSessions(userID)
	}
	return s.GetUserByID(ctx, userID)
}

func (s *Store) RevokeAllUserSessions(ctx context.Context, userID string) (int64, error) {
	nowMs := s.now().UnixMilli()
	res, err := s.db.ExecContext(ctx,
		s.rebind(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`),
		nowMs, userID,
	)
	s.invalidateUserSessions(userID)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	return n, nil
}

func (s *Store) RevokeSingleSession(ctx context.Context, userID, tokenPrefix string) (bool, error) {
	prefix := strings.TrimSpace(tokenPrefix)
	if len(prefix) < 8 {
		return false, errors.New("invalid session prefix")
	}
	nowMs := s.now().UnixMilli()
	res, err := s.db.ExecContext(ctx,
		s.rebind(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND token_hash LIKE ? AND revoked_at IS NULL`),
		nowMs, userID, prefix+"%",
	)
	s.invalidateUserSessions(userID)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

func (s *Store) ListUserSessions(ctx context.Context, userID string) ([]SessionDeviceRow, error) {
	nowMs := s.now().UnixMilli()
	rows, err := s.readDB.QueryContext(ctx,
		s.rebind(`SELECT token_hash, device_info, browser, os_name, country, last_seen_at, expires_at, created_at
		 FROM sessions
		 WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
		 ORDER BY created_at DESC LIMIT 25`),
		userID, nowMs,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]SessionDeviceRow, 0)
	for rows.Next() {
		var fullHash string
		var item SessionDeviceRow
		if err := rows.Scan(&fullHash, &item.DeviceInfo, &item.Browser, &item.OSName, &item.Country, &item.LastSeenAt, &item.ExpiresAt, &item.CreatedAt); err != nil {
			return nil, err
		}
		if len(fullHash) > 12 {
			item.TokenPrefix = fullHash[:12]
		} else {
			item.TokenPrefix = fullHash
		}
		out = append(out, item)
	}
	return out, nil
}

func (s *Store) RecordAdminAudit(ctx context.Context, actorID, action, targetUserID, reason, outcome string) {
	_, _ = s.db.ExecContext(ctx,
		s.rebind(`INSERT INTO admin_audit_logs(id, actor_id, action, target_user_id, reason, outcome, metadata_json, created_at)
		 VALUES(?, ?, ?, ?, ?, ?, '{}', ?)`),
		"aud_"+randomHex(10),
		truncateRunes(actorID, 64),
		truncateRunes(action, 64),
		truncateRunes(targetUserID, 64),
		truncateRunes(reason, 240),
		truncateRunes(outcome, 32),
		s.now().UnixMilli(),
	)
}

func (s *Store) ListAdminAuditLogs(ctx context.Context, limit int) ([]AdminAuditLogRow, error) {
	if limit <= 0 || limit > 100 {
		limit = 40
	}
	rows, err := s.readDB.QueryContext(ctx,
		s.rebind(`SELECT id, actor_id, action, target_user_id, reason, outcome, created_at
		 FROM admin_audit_logs ORDER BY created_at DESC LIMIT ?`),
		limit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]AdminAuditLogRow, 0, limit)
	for rows.Next() {
		var row AdminAuditLogRow
		if err := rows.Scan(&row.ID, &row.ActorID, &row.Action, &row.TargetUserID, &row.Reason, &row.Outcome, &row.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, row)
	}
	return out, nil
}

func (s *Store) AdminListGames(ctx context.Context, search, filter string, limit, offset int) (*AdminGameListResult, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	if offset < 0 {
		offset = 0
	}

	where := []string{"g.deleted_at IS NULL"}
	args := make([]any, 0, 8)

	switch strings.ToLower(strings.TrimSpace(filter)) {
	case "analyzed":
		where = append(where, "g.analysis_status = 'complete'")
	case "live":
		where = append(where, "g.source = 'live'")
	case "imported":
		where = append(where, "g.source IN ('pgn_import', 'lichess', 'chesscom')")
	}

	if q := strings.TrimSpace(search); q != "" {
		like := "%" + strings.ToLower(q) + "%"
		where = append(where, "(LOWER(g.title) LIKE ? OR LOWER(g.white_player) LIKE ? OR LOWER(g.black_player) LIKE ? OR LOWER(u.display_name) LIKE ?)")
		args = append(args, like, like, like, like)
	}

	whereSQL := strings.Join(where, " AND ")
	var total int
	countSQL := fmt.Sprintf("SELECT COUNT(1) FROM games g LEFT JOIN users u ON u.id = g.owner_id WHERE %s", whereSQL)
	if err := s.readDB.QueryRowContext(ctx, s.rebind(countSQL), args...).Scan(&total); err != nil {
		return nil, err
	}

	listSQL := fmt.Sprintf(`
		SELECT g.id, g.owner_id, g.version, g.title, g.white_player, g.black_player,
		       g.result, g.game_date, g.time_control, g.opening_name, g.eco_code,
		       g.source, g.status, g.preview_fen, g.ply_count, g.analysis_status,
		       g.analyzed_plies, g.white_accuracy, g.black_accuracy,
		       g.created_at, g.updated_at, g.last_opened_at,
		       COALESCE(u.display_name, 'Mehmon')
		FROM games g
		LEFT JOIN users u ON u.id = g.owner_id
		WHERE %s
		ORDER BY g.updated_at DESC
		LIMIT ? OFFSET ?`, whereSQL)

	listArgs := append(append([]any(nil), args...), limit, offset)
	rows, err := s.readDB.QueryContext(ctx, s.rebind(listSQL), listArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]AdminGameRow, 0, limit)
	for rows.Next() {
		var row AdminGameRow
		var wAcc, bAcc sql.NullFloat64
		if err := rows.Scan(
			&row.ID, &row.OwnerID, &row.Version, &row.Title, &row.WhitePlayer, &row.BlackPlayer,
			&row.Result, &row.GameDate, &row.TimeControl, &row.OpeningName, &row.ECOCode,
			&row.Source, &row.Status, &row.PreviewFEN, &row.PlyCount, &row.AnalysisStatus,
			&row.AnalyzedPlies, &wAcc, &bAcc,
			&row.CreatedAt, &row.UpdatedAt, &row.LastOpenedAt,
			&row.OwnerName,
		); err != nil {
			return nil, err
		}
		if wAcc.Valid {
			v := wAcc.Float64
			row.WhiteAccuracy = &v
		}
		if bAcc.Valid {
			v := bAcc.Float64
			row.BlackAccuracy = &v
		}
		items = append(items, row)
	}

	return &AdminGameListResult{Items: items, TotalCount: total}, nil
}

func IsBannedErr(err error) bool {
	return errors.Is(err, ErrForbidden)
}
