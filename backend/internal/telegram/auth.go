package telegram

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"
)

type WebAppUser struct {
	ID           int64  `json:"id"`
	FirstName    string `json:"first_name"`
	LastName     string `json:"last_name,omitempty"`
	Username     string `json:"username,omitempty"`
	LanguageCode string `json:"language_code,omitempty"`
}

func ValidateInitData(initData, botToken string, maxAge time.Duration) (*WebAppUser, error) {
	if strings.TrimSpace(botToken) == "" {
		return nil, errors.New("telegram bot token not configured")
	}
	values, err := url.ParseQuery(initData)
	if err != nil {
		return nil, errors.New("invalid initData query string")
	}

	receivedHash := values.Get("hash")
	if receivedHash == "" {
		return nil, errors.New("missing initData hash")
	}

	if maxAge > 0 {
		authDateStr := values.Get("auth_date")
		authUnix, parseErr := strconv.ParseInt(authDateStr, 10, 64)
		if parseErr != nil || authUnix <= 0 {
			return nil, errors.New("invalid auth_date")
		}
		if time.Since(time.Unix(authUnix, 0)) > maxAge {
			return nil, errors.New("initData expired")
		}
	}

	keys := make([]string, 0, len(values))
	for k := range values {
		if k == "hash" {
			continue
		}
		keys = append(keys, k)
	}
	sort.Strings(keys)

	lines := make([]string, 0, len(keys))
	for _, k := range keys {
		lines = append(lines, k+"="+values.Get(k))
	}
	dataCheckString := strings.Join(lines, "\n")

	secretMAC := hmac.New(sha256.New, []byte("WebAppData"))
	secretMAC.Write([]byte(botToken))
	secretKey := secretMAC.Sum(nil)

	checkMAC := hmac.New(sha256.New, secretKey)
	checkMAC.Write([]byte(dataCheckString))
	expectedHex := hex.EncodeToString(checkMAC.Sum(nil))

	if !hmac.Equal([]byte(strings.ToLower(receivedHash)), []byte(strings.ToLower(expectedHex))) {
		return nil, errors.New("invalid initData signature")
	}

	userRaw := values.Get("user")
	if userRaw == "" {
		return &WebAppUser{}, nil
	}

	var user WebAppUser
	if err := json.Unmarshal([]byte(userRaw), &user); err != nil {
		return nil, errors.New("invalid user payload in initData")
	}
	return &user, nil
}
