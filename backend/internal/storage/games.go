package storage

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

const (
	defaultPageSize = 20
	maxPageSize     = 100
)

func (s *Store) SaveGame(ctx context.Context, ownerID string, in SaveGameInput) (*GameRecord, bool, error) {
	if strings.TrimSpace(ownerID) == "" {
		return nil, false, ErrForbidden
	}
	if len(in.TreeJSON) == 0 {
		return nil, false, errors.New("tree payload is required")
	}
	if len(in.TreeJSON) > 2*1024*1024 {
		return nil, false, errors.New("tree payload exceeds size limit")
	}

	now := time.Now().UnixMilli()
	compressedTree, err := compressBytes(in.TreeJSON)
	if err != nil {
		return nil, false, err
	}

	title := strings.TrimSpace(in.Title)
	if title == "" {
		title = buildDefaultTitle(in.WhitePlayer, in.BlackPlayer)
	}
	title = truncateRunes(title, 120)

	initialFEN := strings.TrimSpace(in.InitialFEN)
	if initialFEN == "" {
		initialFEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
	}
	currentFEN := strings.TrimSpace(in.CurrentFEN)
	if currentFEN == "" {
		currentFEN = initialFEN
	}
	previewFEN := strings.TrimSpace(in.PreviewFEN)
	if previewFEN == "" {
		previewFEN = currentFEN
	}
	lastNode := strings.TrimSpace(in.LastViewedNodeID)
	if lastNode == "" {
		lastNode = "root"
	}
	orientation := in.BoardOrientation
	if orientation != "b" {
		orientation = "w"
	}
	source := normalizeSource(in.Source)
	status := normalizeStatus(in.Status)
	result := strings.TrimSpace(in.Result)
	if result == "" {
		result = "*"
	}

	if in.ID == "" {
		if idem := strings.TrimSpace(in.IdempotencyKey); idem != "" {
			var existingID string
			idemErr := s.readDB.QueryRowContext(ctx,
				s.rebind(`SELECT game_id FROM idempotency_keys WHERE owner_id = ? AND idem_key = ?`),
				ownerID, idem,
			).Scan(&existingID)
			if idemErr == nil && existingID != "" {
				rec, getErr := s.GetGame(ctx, ownerID, existingID, false)
				if getErr == nil {
					return rec, false, nil
				}
			}
		}

		if !in.AllowDuplicate && strings.TrimSpace(in.ContentFingerprint) != "" {
			existing, dupErr := s.findByFingerprint(ctx, ownerID, in.ContentFingerprint)
			if dupErr == nil && existing != nil {
				return nil, false, &DuplicateError{ExistingID: existing.ID, Game: existing}
			}
		}

		newID := "gm_" + randomHex(12)
		tx, err := s.db.BeginTx(ctx, nil)
		if err != nil {
			return nil, false, err
		}
		if _, err := tx.ExecContext(ctx,
			s.rebind(`INSERT INTO games(
				id, owner_id, version, title, white_player, black_player, white_rating, black_rating,
				result, game_date, time_control, tournament, opening_name, eco_code, source, status,
				initial_fen, current_fen, preview_fen, ply_count, last_viewed_node_id, board_orientation,
				is_favorite, user_notes, analysis_status, analyzed_plies, content_fingerprint, tree_json,
				created_at, updated_at, last_opened_at
			) VALUES(?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'none', 0, ?, ?, ?, ?, ?)`),
			newID, ownerID, title,
			truncateRunes(strings.TrimSpace(in.WhitePlayer), 64),
			truncateRunes(strings.TrimSpace(in.BlackPlayer), 64),
			nullableInt(in.WhiteRating),
			nullableInt(in.BlackRating),
			truncateRunes(result, 16),
			truncateRunes(strings.TrimSpace(in.GameDate), 24),
			truncateRunes(strings.TrimSpace(in.TimeControl), 24),
			truncateRunes(strings.TrimSpace(in.Tournament), 80),
			truncateRunes(strings.TrimSpace(in.OpeningName), 96),
			truncateRunes(strings.TrimSpace(in.ECOCode), 12),
			source, status,
			initialFEN, currentFEN, previewFEN, maxInt(0, in.PlyCount),
			truncateRunes(lastNode, 64), orientation, boolToInt(in.IsFavorite),
			truncateRunes(in.UserNotes, 4000),
			truncateRunes(strings.TrimSpace(in.ContentFingerprint), 128),
			compressedTree, now, now, now,
		); err != nil {
			_ = tx.Rollback()
			return nil, false, err
		}

		if idem := strings.TrimSpace(in.IdempotencyKey); idem != "" {
			_, _ = tx.ExecContext(ctx,
				s.rebind(`INSERT INTO idempotency_keys(owner_id, idem_key, game_id, created_at) VALUES(?, ?, ?, ?)
				 ON CONFLICT(owner_id, idem_key) DO UPDATE SET game_id = excluded.game_id, created_at = excluded.created_at`),
				ownerID, truncateRunes(idem, 96), newID, now,
			)
		}
		if err := tx.Commit(); err != nil {
			return nil, false, err
		}

		rec, err := s.GetGame(ctx, ownerID, newID, false)
		return rec, true, err
	}

	var curOwner string
	var curVersion int64
	var deletedAt sql.NullInt64
	err = s.readDB.QueryRowContext(ctx,
		s.rebind(`SELECT owner_id, version, deleted_at FROM games WHERE id = ?`),
		in.ID,
	).Scan(&curOwner, &curVersion, &deletedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, false, ErrNotFound
	}
	if err != nil {
		return nil, false, err
	}
	if curOwner != ownerID {
		return nil, false, ErrForbidden
	}
	if deletedAt.Valid {
		return nil, false, ErrNotFound
	}

	if in.ExpectedVersion != nil && !in.ForceOverwrite && *in.ExpectedVersion != curVersion {
		serverRec, _ := s.GetGame(ctx, ownerID, in.ID, false)
		return nil, false, &ConflictError{
			CurrentVersion: curVersion,
			ServerGame:     serverRec,
		}
	}

	nextVersion := curVersion + 1
	res, err := s.db.ExecContext(ctx,
		s.rebind(`UPDATE games SET
			version = ?, title = ?, white_player = ?, black_player = ?, white_rating = ?, black_rating = ?,
			result = ?, game_date = ?, time_control = ?, tournament = ?, opening_name = ?, eco_code = ?,
			source = ?, status = ?, initial_fen = ?, current_fen = ?, preview_fen = ?, ply_count = ?,
			last_viewed_node_id = ?, board_orientation = ?, is_favorite = ?, user_notes = ?,
			content_fingerprint = ?, tree_json = ?, updated_at = ?, last_opened_at = ?
		 WHERE id = ? AND owner_id = ? AND version = ?`),
		nextVersion, title,
		truncateRunes(strings.TrimSpace(in.WhitePlayer), 64),
		truncateRunes(strings.TrimSpace(in.BlackPlayer), 64),
		nullableInt(in.WhiteRating),
		nullableInt(in.BlackRating),
		truncateRunes(result, 16),
		truncateRunes(strings.TrimSpace(in.GameDate), 24),
		truncateRunes(strings.TrimSpace(in.TimeControl), 24),
		truncateRunes(strings.TrimSpace(in.Tournament), 80),
		truncateRunes(strings.TrimSpace(in.OpeningName), 96),
		truncateRunes(strings.TrimSpace(in.ECOCode), 12),
		source, status,
		initialFEN, currentFEN, previewFEN, maxInt(0, in.PlyCount),
		truncateRunes(lastNode, 64), orientation, boolToInt(in.IsFavorite),
		truncateRunes(in.UserNotes, 4000),
		truncateRunes(strings.TrimSpace(in.ContentFingerprint), 128),
		compressedTree, now, now,
		in.ID, ownerID, curVersion,
	)
	if err != nil {
		return nil, false, err
	}
	if affected, _ := res.RowsAffected(); affected == 0 {
		serverRec, _ := s.GetGame(ctx, ownerID, in.ID, false)
		return nil, false, &ConflictError{
			CurrentVersion: curVersion + 1,
			ServerGame:     serverRec,
		}
	}

	rec, err := s.GetGame(ctx, ownerID, in.ID, false)
	return rec, false, err
}

func (s *Store) PatchGame(ctx context.Context, ownerID, gameID string, patch PatchGameInput) (*GameSummary, error) {
	var curOwner string
	var curVersion int64
	var deletedAt sql.NullInt64
	err := s.readDB.QueryRowContext(ctx,
		s.rebind(`SELECT owner_id, version, deleted_at FROM games WHERE id = ?`),
		gameID,
	).Scan(&curOwner, &curVersion, &deletedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if curOwner != ownerID {
		return nil, ErrForbidden
	}
	if deletedAt.Valid {
		return nil, ErrNotFound
	}
	if patch.ExpectedVersion != nil && *patch.ExpectedVersion != curVersion {
		serverRec, _ := s.GetGame(ctx, ownerID, gameID, false)
		return nil, &ConflictError{CurrentVersion: curVersion, ServerGame: serverRec}
	}

	sets := []string{"version = ?", "updated_at = ?"}
	args := []any{curVersion + 1, time.Now().UnixMilli()}

	if patch.Title != nil {
		title := truncateRunes(strings.TrimSpace(*patch.Title), 120)
		if title != "" {
			sets = append(sets, "title = ?")
			args = append(args, title)
		}
	}
	if patch.IsFavorite != nil {
		sets = append(sets, "is_favorite = ?")
		args = append(args, boolToInt(*patch.IsFavorite))
	}
	if patch.UserNotes != nil {
		sets = append(sets, "user_notes = ?")
		args = append(args, truncateRunes(*patch.UserNotes, 4000))
	}
	if patch.LastViewedNodeID != nil {
		sets = append(sets, "last_viewed_node_id = ?")
		args = append(args, truncateRunes(strings.TrimSpace(*patch.LastViewedNodeID), 64))
	}
	if patch.BoardOrientation != nil && (*patch.BoardOrientation == "w" || *patch.BoardOrientation == "b") {
		sets = append(sets, "board_orientation = ?")
		args = append(args, *patch.BoardOrientation)
	}

	args = append(args, gameID, ownerID, curVersion)
	query := fmt.Sprintf("UPDATE games SET %s WHERE id = ? AND owner_id = ? AND version = ?", strings.Join(sets, ", "))
	if _, err := s.db.ExecContext(ctx, s.rebind(query), args...); err != nil {
		return nil, err
	}

	rec, err := s.GetGame(ctx, ownerID, gameID, false)
	if err != nil {
		return nil, err
	}
	return &rec.GameSummary, nil
}

func (s *Store) GetGame(ctx context.Context, ownerID, gameID string, touchOpened bool) (*GameRecord, error) {
	var rec GameRecord
	var wRat, bRat sql.NullInt64
	var wAcc, bAcc sql.NullFloat64
	var isFav int
	var deletedAt sql.NullInt64
	var treeBlob []byte

	err := s.readDB.QueryRowContext(ctx,
		s.rebind(`SELECT id, owner_id, version, title, white_player, black_player, white_rating, black_rating,
		        result, game_date, time_control, tournament, opening_name, eco_code, source, status,
		        initial_fen, current_fen, preview_fen, ply_count, last_viewed_node_id, board_orientation,
		        is_favorite, user_notes, analysis_status, analyzed_plies, white_accuracy, black_accuracy,
		        content_fingerprint, tree_json, created_at, updated_at, last_opened_at, deleted_at
		 FROM games WHERE id = ?`),
		gameID,
	).Scan(
		&rec.ID, &rec.OwnerID, &rec.Version, &rec.Title, &rec.WhitePlayer, &rec.BlackPlayer,
		&wRat, &bRat, &rec.Result, &rec.GameDate, &rec.TimeControl, &rec.Tournament,
		&rec.OpeningName, &rec.ECOCode, &rec.Source, &rec.Status,
		&rec.InitialFEN, &rec.CurrentFEN, &rec.PreviewFEN, &rec.PlyCount, &rec.LastViewedNodeID,
		&rec.BoardOrientation, &isFav, &rec.UserNotes, &rec.AnalysisStatus, &rec.AnalyzedPlies,
		&wAcc, &bAcc, &rec.ContentFingerprint, &treeBlob,
		&rec.CreatedAt, &rec.UpdatedAt, &rec.LastOpenedAt, &deletedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if rec.OwnerID != ownerID {
		return nil, ErrForbidden
	}

	rawTree, err := decompressBytes(treeBlob)
	if err != nil {
		return nil, err
	}
	rec.TreeJSON = json.RawMessage(rawTree)
	rec.IsFavorite = isFav != 0
	if wRat.Valid {
		v := int(wRat.Int64)
		rec.WhiteRating = &v
	}
	if bRat.Valid {
		v := int(bRat.Int64)
		rec.BlackRating = &v
	}
	if wAcc.Valid {
		v := wAcc.Float64
		rec.WhiteAccuracy = &v
	}
	if bAcc.Valid {
		v := bAcc.Float64
		rec.BlackAccuracy = &v
	}
	if deletedAt.Valid {
		v := deletedAt.Int64
		rec.DeletedAt = &v
	}

	if touchOpened && !deletedAt.Valid {
		now := time.Now().UnixMilli()
		rec.LastOpenedAt = now
		_, _ = s.db.ExecContext(ctx, s.rebind(`UPDATE games SET last_opened_at = ? WHERE id = ? AND owner_id = ?`), now, gameID, ownerID)
	}

	if analysisRec, aErr := s.GetLatestGameAnalysis(ctx, ownerID, gameID); aErr == nil {
		rec.LatestAnalysis = analysisRec
	}

	return &rec, nil
}

func (s *Store) ListGames(ctx context.Context, q ListGamesQuery) (*ListGamesResult, error) {
	if strings.TrimSpace(q.OwnerID) == "" {
		return nil, ErrForbidden
	}
	limit := q.Limit
	if limit <= 0 {
		limit = defaultPageSize
	}
	if limit > maxPageSize {
		limit = maxPageSize
	}

	where := []string{"owner_id = ?"}
	args := []any{q.OwnerID}

	if q.IncludeDeleted || q.Filter == "trash" {
		where = append(where, "deleted_at IS NOT NULL")
	} else {
		where = append(where, "deleted_at IS NULL")
	}

	switch q.Filter {
	case "favorites":
		where = append(where, "is_favorite = 1")
	case "analyzed":
		where = append(where, "analysis_status = 'complete'")
	case "unfinished":
		where = append(where, "analysis_status = 'partial'")
	case "imported":
		where = append(where, "source IN ('pgn_import', 'lichess', 'chesscom')")
	case "live":
		where = append(where, "source = 'live'")
	}

	terms := strings.Fields(strings.ToLower(truncateRunes(q.Search, 160)))
	escape := strings.NewReplacer("!", "!!", "%", "!%", "_", "!_")
	for _, term := range terms {
		like := "%" + escape.Replace(term) + "%"
		where = append(where, `(
			LOWER(title) LIKE ? ESCAPE '!' OR LOWER(white_player) LIKE ? ESCAPE '!' OR
			LOWER(black_player) LIKE ? ESCAPE '!' OR LOWER(opening_name) LIKE ? ESCAPE '!' OR
			LOWER(eco_code) LIKE ? ESCAPE '!' OR LOWER(user_notes) LIKE ? ESCAPE '!'
		)`)
		args = append(args, like, like, like, like, like, like)
	}

	countQuery := fmt.Sprintf("SELECT COUNT(1) FROM games WHERE %s", strings.Join(where, " AND "))
	var totalCount int
	if err := s.readDB.QueryRowContext(ctx, s.rebind(countQuery), args...).Scan(&totalCount); err != nil {
		return nil, err
	}

	sortCol := "last_opened_at"
	isIntSort := true
	switch q.Sort {
	case "updated":
		sortCol = "updated_at"
	case "created":
		sortCol = "created_at"
	case "accuracy":
		sortCol = "COALESCE(white_accuracy, black_accuracy, -1)"
		isIntSort = false
	}

	cursorWhere := append([]string(nil), where...)
	cursorArgs := append([]any(nil), args...)

	if cVal, cID, ok := decodeCursor(q.Cursor); ok {
		cursorWhere = append(cursorWhere, fmt.Sprintf("(%s < ? OR (%s = ? AND id < ?))", sortCol, sortCol))
		var bound any = cVal
		if isIntSort {
			bound = int64(cVal)
		}
		cursorArgs = append(cursorArgs, bound, bound, cID)
	}

	listQuery := fmt.Sprintf(
		`SELECT id, owner_id, version, title, white_player, black_player, white_rating, black_rating,
		        result, game_date, time_control, tournament, opening_name, eco_code, source, status,
		        preview_fen, ply_count, last_viewed_node_id, board_orientation, is_favorite,
		        analysis_status, analyzed_plies, white_accuracy, black_accuracy,
		        created_at, updated_at, last_opened_at, deleted_at, CAST(%s AS DOUBLE PRECISION) AS sort_key
		 FROM games
		 WHERE %s
		 ORDER BY sort_key DESC, id DESC
		 LIMIT ?`,
		sortCol,
		strings.Join(cursorWhere, " AND "),
	)
	cursorArgs = append(cursorArgs, limit+1)

	rows, err := s.readDB.QueryContext(ctx, s.rebind(listQuery), cursorArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]GameSummary, 0, limit)
	var lastSortVal float64
	var lastID string

	for rows.Next() {
		var item GameSummary
		var wRat, bRat sql.NullInt64
		var wAcc, bAcc sql.NullFloat64
		var isFav int
		var deletedAt sql.NullInt64
		var sortKey float64

		if err := rows.Scan(
			&item.ID, &item.OwnerID, &item.Version, &item.Title, &item.WhitePlayer, &item.BlackPlayer,
			&wRat, &bRat, &item.Result, &item.GameDate, &item.TimeControl, &item.Tournament,
			&item.OpeningName, &item.ECOCode, &item.Source, &item.Status,
			&item.PreviewFEN, &item.PlyCount, &item.LastViewedNodeID, &item.BoardOrientation, &isFav,
			&item.AnalysisStatus, &item.AnalyzedPlies, &wAcc, &bAcc,
			&item.CreatedAt, &item.UpdatedAt, &item.LastOpenedAt, &deletedAt, &sortKey,
		); err != nil {
			return nil, err
		}
		item.IsFavorite = isFav != 0
		if wRat.Valid {
			v := int(wRat.Int64)
			item.WhiteRating = &v
		}
		if bRat.Valid {
			v := int(bRat.Int64)
			item.BlackRating = &v
		}
		if wAcc.Valid {
			v := wAcc.Float64
			item.WhiteAccuracy = &v
		}
		if bAcc.Valid {
			v := bAcc.Float64
			item.BlackAccuracy = &v
		}
		if deletedAt.Valid {
			v := deletedAt.Int64
			item.DeletedAt = &v
		}

		if len(items) < limit {
			items = append(items, item)
			lastSortVal = sortKey
			lastID = item.ID
		} else {
			return &ListGamesResult{
				Items:      items,
				NextCursor: encodeCursor(lastSortVal, lastID),
				HasMore:    true,
				TotalCount: totalCount,
			}, nil
		}
	}

	return &ListGamesResult{
		Items:      items,
		HasMore:    false,
		TotalCount: totalCount,
	}, nil
}

func (s *Store) SoftDeleteGame(ctx context.Context, ownerID, gameID string) error {
	now := time.Now().UnixMilli()
	var curOwner string
	err := s.readDB.QueryRowContext(ctx, s.rebind(`SELECT owner_id FROM games WHERE id = ?`), gameID).Scan(&curOwner)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	if curOwner != ownerID {
		return ErrForbidden
	}
	_, err = s.db.ExecContext(ctx,
		s.rebind(`UPDATE games SET deleted_at = ?, updated_at = ? WHERE id = ? AND owner_id = ?`),
		now, now, gameID, ownerID,
	)
	return err
}

func (s *Store) RestoreGame(ctx context.Context, ownerID, gameID string) (*GameSummary, error) {
	now := time.Now().UnixMilli()
	var curOwner string
	err := s.readDB.QueryRowContext(ctx, s.rebind(`SELECT owner_id FROM games WHERE id = ?`), gameID).Scan(&curOwner)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if curOwner != ownerID {
		return nil, ErrForbidden
	}
	if _, err := s.db.ExecContext(ctx,
		s.rebind(`UPDATE games SET deleted_at = NULL, updated_at = ? WHERE id = ? AND owner_id = ?`),
		now, gameID, ownerID,
	); err != nil {
		return nil, err
	}
	rec, err := s.GetGame(ctx, ownerID, gameID, false)
	if err != nil {
		return nil, err
	}
	return &rec.GameSummary, nil
}

func (s *Store) SaveGameAnalysis(ctx context.Context, in SaveAnalysisInput) (*GameAnalysisRecord, error) {
	var curOwner string
	err := s.readDB.QueryRowContext(ctx, s.rebind(`SELECT owner_id FROM games WHERE id = ?`), in.GameID).Scan(&curOwner)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if curOwner != in.OwnerID {
		return nil, ErrForbidden
	}

	compressed, err := compressBytes(in.ReviewJSON)
	if err != nil {
		return nil, err
	}

	now := time.Now().UnixMilli()
	status := "partial"
	if in.Status == "complete" || (in.TotalPlies > 0 && in.AnalyzedPlies >= in.TotalPlies) {
		status = "complete"
	}

	var existingID string
	var existingDepth int
	var existingPlies int
	var existingStatus string
	err = s.readDB.QueryRowContext(ctx,
		s.rebind(`SELECT id, target_depth, analyzed_plies, status FROM game_analyses
		 WHERE game_id = ? AND engine_name = ? AND config_hash = ?`),
		in.GameID, in.EngineName, in.ConfigHash,
	).Scan(&existingID, &existingDepth, &existingPlies, &existingStatus)

	tx, errTx := s.db.BeginTx(ctx, nil)
	if errTx != nil {
		return nil, errTx
	}

	analysisID := existingID
	if errors.Is(err, sql.ErrNoRows) {
		analysisID = "an_" + randomHex(12)
		if _, insErr := tx.ExecContext(ctx,
			s.rebind(`INSERT INTO game_analyses(
				id, game_id, owner_id, engine_name, engine_version, config_hash, target_depth,
				status, analyzed_plies, total_plies, white_accuracy, black_accuracy, review_json, created_at, updated_at
			) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
			analysisID, in.GameID, in.OwnerID, in.EngineName, in.EngineVersion, in.ConfigHash,
			in.TargetDepth, status, in.AnalyzedPlies, in.TotalPlies,
			nullableFloat(in.WhiteAccuracy), nullableFloat(in.BlackAccuracy),
			compressed, now, now,
		); insErr != nil {
			_ = tx.Rollback()
			return nil, insErr
		}
	} else if err != nil {
		_ = tx.Rollback()
		return nil, err
	} else {
		shouldSkipDowngrade := existingStatus == "complete" && status != "complete" && in.AnalyzedPlies < existingPlies && in.TargetDepth <= existingDepth
		if !shouldSkipDowngrade {
			if _, updErr := tx.ExecContext(ctx,
				s.rebind(`UPDATE game_analyses SET
					engine_version = ?, target_depth = ?, status = ?, analyzed_plies = ?, total_plies = ?,
					white_accuracy = ?, black_accuracy = ?, review_json = ?, updated_at = ?
				 WHERE id = ?`),
				in.EngineVersion, maxInt(existingDepth, in.TargetDepth), status,
				in.AnalyzedPlies, in.TotalPlies,
				nullableFloat(in.WhiteAccuracy), nullableFloat(in.BlackAccuracy),
				compressed, now, analysisID,
			); updErr != nil {
				_ = tx.Rollback()
				return nil, updErr
			}
		}
	}

	if _, updGameErr := tx.ExecContext(ctx,
		s.rebind(`UPDATE games SET analysis_status = ?, analyzed_plies = ?, white_accuracy = ?, black_accuracy = ?, updated_at = ?
		 WHERE id = ? AND owner_id = ?`),
		status, in.AnalyzedPlies, nullableFloat(in.WhiteAccuracy), nullableFloat(in.BlackAccuracy),
		now, in.GameID, in.OwnerID,
	); updGameErr != nil {
		_ = tx.Rollback()
		return nil, updGameErr
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetLatestGameAnalysis(ctx, in.OwnerID, in.GameID)
}

func (s *Store) GetLatestGameAnalysis(ctx context.Context, ownerID, gameID string) (*GameAnalysisRecord, error) {
	var rec GameAnalysisRecord
	var wAcc, bAcc sql.NullFloat64
	var blob []byte
	err := s.readDB.QueryRowContext(ctx,
		s.rebind(`SELECT id, game_id, owner_id, engine_name, engine_version, config_hash, target_depth,
		        status, analyzed_plies, total_plies, white_accuracy, black_accuracy, review_json, created_at, updated_at
		 FROM game_analyses
		 WHERE game_id = ? AND owner_id = ?
		 ORDER BY (CASE WHEN status = 'complete' THEN 1 ELSE 0 END) DESC, target_depth DESC, analyzed_plies DESC, updated_at DESC
		 LIMIT 1`),
		gameID, ownerID,
	).Scan(
		&rec.ID, &rec.GameID, &rec.OwnerID, &rec.EngineName, &rec.EngineVersion, &rec.ConfigHash,
		&rec.TargetDepth, &rec.Status, &rec.AnalyzedPlies, &rec.TotalPlies,
		&wAcc, &bAcc, &blob, &rec.CreatedAt, &rec.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	raw, err := decompressBytes(blob)
	if err != nil {
		return nil, err
	}
	rec.ReviewJSON = json.RawMessage(raw)
	if wAcc.Valid {
		v := wAcc.Float64
		rec.WhiteAccuracy = &v
	}
	if bAcc.Valid {
		v := bAcc.Float64
		rec.BlackAccuracy = &v
	}
	return &rec, nil
}

func (s *Store) GetPositionCache(ctx context.Context, cacheKey string, minDepth int) ([]byte, int, bool) {
	var blob []byte
	var depth int
	err := s.readDB.QueryRowContext(ctx,
		s.rebind(`SELECT frame_json, depth FROM position_analysis_cache WHERE cache_key = ? AND depth >= ?`),
		cacheKey, minDepth,
	).Scan(&blob, &depth)
	if err != nil {
		return nil, 0, false
	}
	raw, decErr := decompressBytes(blob)
	if decErr != nil {
		return nil, 0, false
	}
	return raw, depth, true
}

func (s *Store) GetPositionCacheBatch(ctx context.Context, cacheKeys []string, minDepth int) map[string][]byte {
	result := make(map[string][]byte)
	if len(cacheKeys) == 0 {
		return result
	}
	unique := make([]string, 0, len(cacheKeys))
	seen := make(map[string]struct{}, len(cacheKeys))
	for _, k := range cacheKeys {
		if k == "" {
			continue
		}
		if _, ok := seen[k]; !ok {
			seen[k] = struct{}{}
			unique = append(unique, k)
		}
	}
	if len(unique) == 0 {
		return result
	}

	placeholders := make([]string, len(unique))
	args := make([]any, 0, len(unique)+1)
	for i, k := range unique {
		placeholders[i] = "?"
		args = append(args, k)
	}
	args = append(args, minDepth)

	query := fmt.Sprintf(
		`SELECT cache_key, frame_json FROM position_analysis_cache WHERE cache_key IN (%s) AND depth >= ?`,
		strings.Join(placeholders, ","),
	)
	rows, err := s.readDB.QueryContext(ctx, s.rebind(query), args...)
	if err != nil {
		return result
	}
	defer rows.Close()

	for rows.Next() {
		var key string
		var blob []byte
		if scanErr := rows.Scan(&key, &blob); scanErr != nil {
			continue
		}
		if raw, decErr := decompressBytes(blob); decErr == nil {
			result[key] = raw
		}
	}
	return result
}

func (s *Store) PutPositionCacheRaw(
	ctx context.Context,
	cacheKey, normalizedFEN, engineName, engineVersion string,
	depth, multiPV int,
	frameJSON []byte,
) error {
	return s.PutPositionCache(ctx, PositionCacheEntry{
		CacheKey:      cacheKey,
		NormalizedFEN: normalizedFEN,
		EngineName:    engineName,
		EngineVersion: engineVersion,
		Depth:         depth,
		MultiPV:       multiPV,
		FrameJSON:     frameJSON,
	})
}

func (s *Store) PutPositionCache(ctx context.Context, entry PositionCacheEntry) error {
	if strings.TrimSpace(entry.CacheKey) == "" || len(entry.FrameJSON) == 0 {
		return nil
	}
	compressed, err := compressBytes(entry.FrameJSON)
	if err != nil {
		return err
	}
	now := time.Now().UnixMilli()
	_, err = s.db.ExecContext(ctx,
		s.rebind(`INSERT INTO position_analysis_cache(cache_key, normalized_fen, engine_name, engine_version, depth, multi_pv, frame_json, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(cache_key) DO UPDATE SET
			depth = excluded.depth,
			multi_pv = excluded.multi_pv,
			frame_json = excluded.frame_json,
			updated_at = excluded.updated_at
		 WHERE excluded.depth >= position_analysis_cache.depth`),
		entry.CacheKey, entry.NormalizedFEN, entry.EngineName, entry.EngineVersion,
		entry.Depth, entry.MultiPV, compressed, now,
	)
	return err
}

func (s *Store) findByFingerprint(ctx context.Context, ownerID, fp string) (*GameSummary, error) {
	var item GameSummary
	var isFav int
	err := s.readDB.QueryRowContext(ctx,
		s.rebind(`SELECT id, owner_id, version, title, white_player, black_player, result, game_date,
		        opening_name, eco_code, source, status, preview_fen, ply_count, last_viewed_node_id,
		        board_orientation, is_favorite, analysis_status, analyzed_plies, created_at, updated_at, last_opened_at
		 FROM games
		 WHERE owner_id = ? AND deleted_at IS NULL AND content_fingerprint = ?
		 LIMIT 1`),
		ownerID, fp,
	).Scan(
		&item.ID, &item.OwnerID, &item.Version, &item.Title, &item.WhitePlayer, &item.BlackPlayer,
		&item.Result, &item.GameDate, &item.OpeningName, &item.ECOCode, &item.Source, &item.Status,
		&item.PreviewFEN, &item.PlyCount, &item.LastViewedNodeID, &item.BoardOrientation, &isFav,
		&item.AnalysisStatus, &item.AnalyzedPlies, &item.CreatedAt, &item.UpdatedAt, &item.LastOpenedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	item.IsFavorite = isFav != 0
	return &item, nil
}

func buildDefaultTitle(white, black string) string {
	w := strings.TrimSpace(white)
	b := strings.TrimSpace(black)
	if w != "" && b != "" {
		return w + " — " + b
	}
	if w != "" {
		return w
	}
	if b != "" {
		return b
	}
	return "Yangi shaxmat o'yini"
}

func normalizeSource(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "live", "pgn_import", "lichess", "chesscom", "manual":
		return strings.ToLower(strings.TrimSpace(raw))
	default:
		return "manual"
	}
}

func normalizeStatus(raw string) string {
	if strings.EqualFold(strings.TrimSpace(raw), "completed") {
		return "completed"
	}
	return "in_progress"
}

func encodeCursor(sortVal float64, id string) string {
	raw := fmt.Sprintf("%.4f|%s", sortVal, id)
	return base64.RawURLEncoding.EncodeToString([]byte(raw))
}

func decodeCursor(cursor string) (float64, string, bool) {
	if strings.TrimSpace(cursor) == "" {
		return 0, "", false
	}
	raw, err := base64.RawURLEncoding.DecodeString(cursor)
	if err != nil {
		return 0, "", false
	}
	parts := strings.SplitN(string(raw), "|", 2)
	if len(parts) != 2 || parts[1] == "" {
		return 0, "", false
	}
	val, err := strconv.ParseFloat(parts[0], 64)
	if err != nil {
		return 0, "", false
	}
	return val, parts[1], true
}

func boolToInt(v bool) int {
	if v {
		return 1
	}
	return 0
}

func nullableInt(v *int) any {
	if v == nil {
		return nil
	}
	return *v
}

func nullableFloat(v *float64) any {
	if v == nil {
		return nil
	}
	return *v
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}
