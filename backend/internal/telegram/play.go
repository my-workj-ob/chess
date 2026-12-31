package telegram

import (
	"context"
	"fmt"
	"html"
	"net/url"
	"strconv"
	"strings"

	"chessuz/backend/internal/game"
)

func (b *Bot) handlePlayCommand(ctx context.Context, chatID int64, arg string) {
	if b.rooms == nil {
		b.sendText(ctx, chatID, "O'yin xonasi xizmati hozircha faol emas.")
		return
	}

	initMs, incMs, label := parseTimeControl(arg)
	created, err := b.rooms.CreateRoom(game.CreateRoomRequest{
		InitialMs:   initMs,
		IncrementMs: incMs,
		Color:       "random",
	})
	if err != nil {
		b.sendText(ctx, chatID, fmt.Sprintf("O'yin xonasi yaratilmadi: %s", html.EscapeString(err.Error())))
		return
	}

	var botLink string
	if b.username != "" {
		botLink = fmt.Sprintf("https://t.me/%s?start=game_%s", b.username, created.Code)
	}

	msg := fmt.Sprintf(
		"<b>Jonli Shaxmat Xonasi Tayyor</b>\n"+
			"Kod: <code>%s</code> | Vaqt: <b>%s</b>\n\n"+
			"1. O'zingiz quyidagi tugma orqali xonaga kiring.\n"+
			"2. Do'stingizga taklif havolasini yuboring:\n<code>%s</code>",
		html.EscapeString(created.Code),
		html.EscapeString(label),
		html.EscapeString(botLink),
	)

	var markup *inlineKeyboardMarkup
	if strings.HasPrefix(b.cfg.WebAppURL, "https://") {
		appURL := buildGameURL(b.cfg.WebAppURL, created.Code, created.PlayerToken)
		rows := [][]inlineKeyboardButton{
			{{Text: "O'yinga kirish (" + created.Code + ")", WebApp: &webAppInfo{URL: appURL}}},
		}
		if botLink != "" {
			shareURL := fmt.Sprintf(
				"https://t.me/share/url?url=%s&text=%s",
				url.QueryEscape(botLink),
				url.QueryEscape(fmt.Sprintf("MiraChess'da %s shaxmat o'ynaymiz! Kod: %s", label, created.Code)),
			)
			rows = append(rows, []inlineKeyboardButton{
				{Text: "Do'stga Telegramda yuborish", URL: shareURL},
			})
		}
		markup = &inlineKeyboardMarkup{InlineKeyboard: rows}
	}

	b.sendTextWithMarkup(ctx, chatID, msg, markup)
}

func (b *Bot) sendJoinInvite(ctx context.Context, chatID int64, code string) {
	cleanCode := strings.ToUpper(strings.TrimSpace(code))
	if cleanCode == "" {
		b.sendWelcome(ctx, chatID)
		return
	}

	if b.rooms != nil {
		if _, err := b.rooms.GetRoomSnapshot(cleanCode); err != nil {
			b.sendText(ctx, chatID, fmt.Sprintf("<code>%s</code> xonasi topilmadi yoki tugagan. Yangi o'yin uchun <code>/play</code> yuboring.", html.EscapeString(cleanCode)))
			return
		}
	}

	msg := fmt.Sprintf(
		"<b>Shaxmat O'yiniga Taklif!</b>\n"+
			"Xona kodi: <code>%s</code>\n\n"+
			"O'yinni darhol boshlash uchun quyidagi tugmani bosing.",
		html.EscapeString(cleanCode),
	)

	var markup *inlineKeyboardMarkup
	if strings.HasPrefix(b.cfg.WebAppURL, "https://") {
		joinURL := buildGameURL(b.cfg.WebAppURL, cleanCode, "")
		markup = &inlineKeyboardMarkup{
			InlineKeyboard: [][]inlineKeyboardButton{
				{{Text: "O'yinga qo'shilish (" + cleanCode + ")", WebApp: &webAppInfo{URL: joinURL}}},
			},
		}
	}
	b.sendTextWithMarkup(ctx, chatID, msg, markup)
}

func buildGameURL(baseURL, code, token string) string {
	trimmed := strings.TrimRight(baseURL, "/")
	q := url.Values{}
	q.Set("game", code)
	if token != "" {
		q.Set("token", token)
	}
	return trimmed + "/?" + q.Encode()
}

func parseTimeControl(raw string) (int64, int64, string) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return 180000, 2000, "3+2"
	}
	if strings.EqualFold(trimmed, "unlimited") || trimmed == "0" {
		return 0, 0, "Vaqtsiz"
	}
	parts := strings.Split(trimmed, "+")
	mins, err := strconv.Atoi(strings.TrimSpace(parts[0]))
	if err != nil || mins < 1 || mins > 60 {
		return 180000, 2000, "3+2"
	}
	inc := 0
	if len(parts) > 1 {
		if parsedInc, incErr := strconv.Atoi(strings.TrimSpace(parts[1])); incErr == nil && parsedInc >= 0 && parsedInc <= 60 {
			inc = parsedInc
		}
	}
	return int64(mins) * 60 * 1000, int64(inc) * 1000, fmt.Sprintf("%d+%d", mins, inc)
}
