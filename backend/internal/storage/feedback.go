package storage

import (
	"context"
	"errors"
	"strings"
)

type FeedbackRecord struct {
	ID          string `json:"id"`
	UserID      string `json:"userId,omitempty"`
	DisplayName string `json:"displayName"`
	Contact     string `json:"contact,omitempty"`
	Page        string `json:"page"`
	Message     string `json:"message"`
	CreatedAt   int64  `json:"createdAt"`
}

func (s *Store) CreateFeedback(ctx context.Context, userID, displayName, contact, page, message string) (*FeedbackRecord, error) {
	msg := strings.TrimSpace(message)
	if len([]rune(msg)) < 3 {
		return nil, errors.New("feedback message is too short")
	}
	if len([]rune(msg)) > 2000 {
		msg = truncateRunes(msg, 2000)
	}
	pg := strings.TrimSpace(page)
	if pg == "" {
		pg = "pricing"
	}
	rec := &FeedbackRecord{
		ID:          "fb_" + randomHex(10),
		UserID:      strings.TrimSpace(userID),
		DisplayName: truncateRunes(strings.TrimSpace(displayName), 64),
		Contact:     truncateRunes(strings.TrimSpace(contact), 120),
		Page:        truncateRunes(pg, 32),
		Message:     msg,
		CreatedAt:   s.now().UnixMilli(),
	}
	if _, err := s.db.ExecContext(ctx,
		s.rebind(`INSERT INTO user_feedback(id, user_id, display_name, contact, page, message, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)`),
		rec.ID, rec.UserID, rec.DisplayName, rec.Contact, rec.Page, rec.Message, rec.CreatedAt,
	); err != nil {
		return nil, err
	}
	return rec, nil
}

func (s *Store) ListFeedback(ctx context.Context, limit int) ([]FeedbackRecord, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	rows, err := s.readDB.QueryContext(ctx,
		s.rebind(`SELECT id, user_id, display_name, contact, page, message, created_at FROM user_feedback ORDER BY created_at DESC LIMIT ?`),
		limit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]FeedbackRecord, 0)
	for rows.Next() {
		var r FeedbackRecord
		if scanErr := rows.Scan(&r.ID, &r.UserID, &r.DisplayName, &r.Contact, &r.Page, &r.Message, &r.CreatedAt); scanErr == nil {
			items = append(items, r)
		}
	}
	return items, nil
}
