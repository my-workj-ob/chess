package storage

import (
	"context"
	"encoding/json"
	"sort"
)

func (s *Store) ReadPreferences(ctx context.Context, userID string) (map[string]json.RawMessage, error) {
	rows, err := s.readDB.QueryContext(ctx, s.rebind(`SELECT name, value FROM user_preferences WHERE user_id = ?`), userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	values := make(map[string]json.RawMessage)
	for rows.Next() {
		var name, value string
		if err := rows.Scan(&name, &value); err != nil {
			return nil, err
		}
		values[name] = json.RawMessage(value)
	}
	return values, rows.Err()
}

func (s *Store) WritePreferences(ctx context.Context, userID string, changes map[string]json.RawMessage) error {
	names := make([]string, 0, len(changes))
	for name := range changes {
		names = append(names, name)
	}
	sort.Strings(names)

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, name := range names {
		if _, err := tx.ExecContext(ctx, s.rebind(`
			INSERT INTO user_preferences (user_id, name, value) VALUES (?, ?, ?)
			ON CONFLICT (user_id, name) DO UPDATE SET value = excluded.value
		`), userID, name, string(changes[name])); err != nil {
			return err
		}
	}
	return tx.Commit()
}
