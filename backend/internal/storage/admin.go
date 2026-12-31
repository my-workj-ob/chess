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
	}

	args = append(args, userID)
	query := fmt.Sprintf("UPDATE users SET %s WHERE id = ?", strings.Join(sets, ", "))
	if _, err := s.db.ExecContext(ctx, s.rebind(query), args...); err != nil {
		return nil, err
	}
	s.invalidateUserSessions(userID)
	return s.GetUserByID(ctx, userID)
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
