package telegram

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"chessuz/backend/internal/analysis"
	"chessuz/backend/internal/chess"
	"chessuz/backend/internal/game"
	"chessuz/backend/internal/metrics"
)

type ExternalGame struct {
	White  string
	Black  string
	Result string
	PGN    string
}

type GameFetcher interface {
	FetchLatest(ctx context.Context, source, username string) (*ExternalGame, error)
}

const (
	telegramAPIBase   = "https://api.telegram.org"
	maxTelegramResp   = 2 << 20
	maxMessageLength  = 3900
)

type BotConfig struct {
	Token       string
	WebAppURL   string
	PollTimeout time.Duration
}

type Bot struct {
	cfg          BotConfig
	service      *analysis.Service
	rooms        *game.Manager
	fetcher      GameFetcher
	metrics      *metrics.Collector
	onStartEvent func(chatID int64, refSource string)
	httpClient   *http.Client
	pollClient   *http.Client
	username     string
	limiterMu    sync.Mutex
	chatLast     map[int64]time.Time
	chatLang     map[int64]string
	seenChats    map[int64]bool
}

type apiResponse struct {
	OK          bool            `json:"ok"`
	Description string          `json:"description,omitempty"`
	Result      json.RawMessage `json:"result,omitempty"`
}

type botProfile struct {
	ID        int64  `json:"id"`
	Username  string `json:"username"`
	FirstName string `json:"first_name"`
}

type updateItem struct {
	UpdateID      int64          `json:"update_id"`
	Message       *inboundMsg    `json:"message,omitempty"`
	CallbackQuery *callbackQuery `json:"callback_query,omitempty"`
}

type callbackQuery struct {
	ID      string      `json:"id"`
	Message *inboundMsg `json:"message,omitempty"`
	Data    string      `json:"data"`
}

type inboundMsg struct {
	MessageID int64    `json:"message_id"`
	Chat      chatInfo `json:"chat"`
	Text      string   `json:"text"`
}

type chatInfo struct {
	ID int64 `json:"id"`
}

type inlineKeyboardMarkup struct {
	InlineKeyboard [][]inlineKeyboardButton `json:"inline_keyboard"`
}

type inlineKeyboardButton struct {
	Text         string      `json:"text"`
	URL          string      `json:"url,omitempty"`
	CallbackData string      `json:"callback_data,omitempty"`
	WebApp       *webAppInfo `json:"web_app,omitempty"`
}

type webAppInfo struct {
	URL string `json:"url"`
}

func NewBot(cfg BotConfig, svc *analysis.Service, fetcher GameFetcher, collector *metrics.Collector) *Bot {
	if cfg.PollTimeout < 5*time.Second {
		cfg.PollTimeout = 25 * time.Second
	}
	return &Bot{
		cfg:     cfg,
		service: svc,
		fetcher: fetcher,
		metrics: collector,
		httpClient: &http.Client{
			Timeout: 12 * time.Second,
		},
		pollClient: &http.Client{
			Timeout: cfg.PollTimeout + 10*time.Second,
		},
		chatLast:  make(map[int64]time.Time),
		chatLang:  make(map[int64]string),
		seenChats: make(map[int64]bool),
	}
}

func (b *Bot) SetOnStartEvent(fn func(chatID int64, refSource string)) {
	b.onStartEvent = fn
}

func (b *Bot) SetRoomManager(rooms *game.Manager) {
	b.rooms = rooms
}

func (b *Bot) Username() string {
	return b.username
}

func (b *Bot) Verify(ctx context.Context) (string, error) {
	raw, err := b.callAPI(ctx, b.httpClient, "getMe", nil)
	if err != nil {
		return "", err
	}
	var profile botProfile
	if err := json.Unmarshal(raw, &profile); err != nil {
		return "", errors.New("invalid getMe payload")
	}
	b.username = profile.Username
	_ = b.registerCommands(ctx)
	if strings.HasPrefix(b.cfg.WebAppURL, "https://") {
		if menuErr := b.configureMenuButton(ctx); menuErr != nil {
			log.Printf("telegram setChatMenuButton error: %v", menuErr)
		} else {
			log.Printf("Telegram Mini App menu button configured: %s", b.cfg.WebAppURL)
		}
	}
	return profile.Username, nil
}

func (b *Bot) configureMenuButton(ctx context.Context) error {
	payload := map[string]any{
		"menu_button": map[string]any{
			"type": "web_app",
			"text": "MiraChess",
			"web_app": map[string]string{
				"url": b.cfg.WebAppURL,
			},
		},
	}
	_, err := b.callAPI(ctx, b.httpClient, "setChatMenuButton", payload)
	return err
}

func (b *Bot) Start(ctx context.Context) {
	if _, err := b.Verify(ctx); err != nil {
		log.Printf("telegram bot verification failed: %v", err)
		return
	}
	log.Printf("Telegram Bot connected: @%s (long-polling active)", b.username)

	var offset int64
	backoff := time.Second

	for {
		select {
		case <-ctx.Done():
			return
		default:
		}

		updates, err := b.getUpdates(ctx, offset)
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			log.Printf("telegram poll error (retrying in %v): %v", backoff, err)
			timer := time.NewTimer(backoff)
			select {
			case <-ctx.Done():
				timer.Stop()
				return
			case <-timer.C:
			}
			backoff *= 2
			if backoff > 15*time.Second {
				backoff = 15 * time.Second
			}
			continue
		}
		backoff = time.Second

		for _, upd := range updates {
			if upd.UpdateID >= offset {
				offset = upd.UpdateID + 1
			}
			if upd.CallbackQuery != nil {
				cb := upd.CallbackQuery
				go b.handleCallback(ctx, cb)
				continue
			}
			if upd.Message == nil || strings.TrimSpace(upd.Message.Text) == "" {
				continue
			}
			msg := upd.Message
			go b.handleMessage(ctx, msg.Chat.ID, strings.TrimSpace(msg.Text))
		}
	}
}

func (b *Bot) registerCommands(ctx context.Context) error {
	payload := map[string]any{
		"commands": []map[string]string{
			{"command": "start", "description": "Boshlash va MiraChess PWA doskasini ochish"},
			{"command": "play", "description": "Do'st bilan jonli o'yin xonasi yaratish"},
			{"command": "app", "description": "MiraChess interaktiv shaxmat ilovasini ochish"},
			{"command": "analyze", "description": "FEN pozitsiyani Stockfish 19 da tahlil qilish"},
			{"command": "review", "description": "PGN partiyani to'liq tahlil qilish"},
			{"command": "lichess", "description": "Lichess oxirgi partiyasini bepul tahlil qilish"},
			{"command": "chesscom", "description": "Chess.com oxirgi partiyasini bepul tahlil qilish"},
			{"command": "status", "description": "Stockfish 19 dvigatel holati"},
		},
	}
	_, err := b.callAPI(ctx, b.httpClient, "setMyCommands", payload)
	return err
}

func (b *Bot) allowChat(chatID int64) bool {
	b.limiterMu.Lock()
	defer b.limiterMu.Unlock()
	now := time.Now()
	if last, ok := b.chatLast[chatID]; ok && now.Sub(last) < 2*time.Second {
		return false
	}
	b.chatLast[chatID] = now
	if len(b.chatLast) > 4096 {
		for k, ts := range b.chatLast {
			if now.Sub(ts) > 10*time.Minute {
				delete(b.chatLast, k)
			}
		}
	}
	return true
}

func (b *Bot) handleMessage(ctx context.Context, chatID int64, text string) {
	if !b.allowChat(chatID) {
		return
	}

	cmd, arg := parseCommand(text)
	switch cmd {
	case "/start":
		if strings.HasPrefix(strings.ToLower(arg), "game_") {
			code := strings.ToUpper(strings.TrimSpace(arg[5:]))
			b.sendJoinInvite(ctx, chatID, code)
			return
		}
		refSource := "telegram"
		if strings.HasPrefix(strings.ToLower(arg), "ref_") {
			refSource = strings.ToLower(strings.TrimSpace(arg))
		}
		if b.onStartEvent != nil {
			b.onStartEvent(chatID, refSource)
		}
		b.sendWelcome(ctx, chatID)
	case "/help":
		b.sendHelp(ctx, chatID)
	case "/app":
		b.sendWelcome(ctx, chatID)
	case "/play":
		b.handlePlayCommand(ctx, chatID, arg)
	case "/status":
		b.sendStatus(ctx, chatID)
	case "/analyze":
		if arg == "" {
			b.sendText(ctx, chatID, "FEN kiriting. Misol:\n<code>/analyze 2rr3k/pp3pp1/1nnqbN1p/3pN3/2pP4/2P3Q1/PPB4P/R4RK1 w - - 0 1</code>")
			return
		}
		b.handleAnalyzeFEN(ctx, chatID, arg)
	case "/review":
		if arg == "" {
			b.sendText(ctx, chatID, "PGN matnini yuboring. Misol:\n<code>/review 1. e4 e5 2. Nf3 d6 3. d4 Bg4 ...</code>")
			return
		}
		b.handleReviewPGN(ctx, chatID, arg, "")
	case "/lichess":
		if arg == "" {
			b.sendText(ctx, chatID, "Lichess username kiriting. Misol: <code>/lichess DrNykterstein</code>")
			return
		}
		b.handleExternalImport(ctx, chatID, "lichess", strings.Fields(arg)[0])
	case "/chesscom":
		if arg == "" {
			b.sendText(ctx, chatID, "Chess.com username kiriting. Misol: <code>/chesscom MagnusCarlsen</code>")
			return
		}
		b.handleExternalImport(ctx, chatID, "chesscom", strings.Fields(arg)[0])
	default:
		if looksLikeFEN(text) {
			b.handleAnalyzeFEN(ctx, chatID, text)
			return
		}
		if looksLikePGN(text) {
			b.handleReviewPGN(ctx, chatID, text, "")
			return
		}
		b.sendWelcome(ctx, chatID)
	}
}

func (b *Bot) getLang(chatID int64) string {
	b.limiterMu.Lock()
	defer b.limiterMu.Unlock()
	if l, ok := b.chatLang[chatID]; ok && l == "en" {
		return "en"
	}
	return "uz"
}

func (b *Bot) toggleLang(chatID int64) string {
	b.limiterMu.Lock()
	defer b.limiterMu.Unlock()
	if b.chatLang[chatID] == "en" {
		b.chatLang[chatID] = "uz"
		return "uz"
	}
	b.chatLang[chatID] = "en"
	return "en"
}

func (b *Bot) markSeen(chatID int64) bool {
	b.limiterMu.Lock()
	defer b.limiterMu.Unlock()
	already := b.seenChats[chatID]
	b.seenChats[chatID] = true
	return already
}

func (b *Bot) welcomeKeyboard(lang string) *inlineKeyboardMarkup {
	base := strings.TrimRight(b.cfg.WebAppURL, "/")
	hasApp := strings.HasPrefix(base, "https://")

	rows := make([][]inlineKeyboardButton, 0, 3)
	if hasApp {
		startText := "♟ Tahlilni boshlash"
		myGamesText := "📚 O'yinlarim"
		if lang == "en" {
			startText = "♟ Start Analysis"
			myGamesText = "📚 My Games"
		}
		rows = append(rows, []inlineKeyboardButton{
			{Text: startText, WebApp: &webAppInfo{URL: base + "/?mode=analyze"}},
		})
		rows = append(rows, []inlineKeyboardButton{
			{Text: myGamesText, WebApp: &webAppInfo{URL: base + "/?mode=library"}},
			{Text: func() string {
				if lang == "en" {
					return "💡 Features"
				}
				return "💡 Imkoniyatlar"
			}(), CallbackData: "cb:features"},
		})
	} else {
		rows = append(rows, []inlineKeyboardButton{
			{Text: func() string {
				if lang == "en" {
					return "💡 Features"
				}
				return "💡 Imkoniyatlar"
			}(), CallbackData: "cb:features"},
		})
	}

	langBtn := "🌐 Til: O'zbek"
	helpBtn := "❓ Yordam"
	if lang == "en" {
		langBtn = "🌐 Language: EN"
		helpBtn = "❓ Help"
	}
	rows = append(rows, []inlineKeyboardButton{
		{Text: langBtn, CallbackData: "cb:lang"},
		{Text: helpBtn, CallbackData: "cb:help"},
	})
	return &inlineKeyboardMarkup{InlineKeyboard: rows}
}

func (b *Bot) welcomeText(lang string, returning bool) string {
	if returning {
		if lang == "en" {
			return "<b>♟ Welcome back to MiraChess</b>\n\nOpen the board to continue your analysis, review Chess.com / Lichess games, or challenge a friend with <code>/play 3+2</code>."
		}
		return "<b>♟ MiraChess'ga qaytganingizdan xursandmiz</b>\n\nTahlilni davom ettirish, Chess.com / Lichess o'yinlaringizni ko'rish yoki <code>/play 3+2</code> bilan do'stingizni chaqirish uchun pastdagi tugmani bosing."
	}

	if lang == "en" {
		return "<b>♟ Welcome to MiraChess</b>\n\n" +
			"Every move has a story. Discover what your games can teach you.\n\n" +
			"<b>🔍 Deep Chess Analysis</b>\nExplore positions and discover the strongest moves.\n\n" +
			"<b>🎯 Find Your Mistakes</b>\nIdentify missed opportunities and critical turning points.\n\n" +
			"<b>🧠 Understand Your Moves</b>\nExplore alternative variations and improve your decisions.\n\n" +
			"<b>📚 Personal Game Library</b>\nSave your games and continue your analysis whenever you want.\n\n" +
			"<b>⚡ Start Instantly</b>\nTry chess analysis without creating an account."
	}

	return "<b>♟ MiraChess'ga xush kelibsiz</b>\n\n" +
		"Har bir yurishning o'z sababi bor. O'yinlaringiz sizga nimani o'rgatishini kashf qiling.\n\n" +
		"<b>🔍 Chuqur shaxmat tahlili</b>\nPozitsiyalarni tahlil qiling va eng kuchli davomlarni toping.\n\n" +
		"<b>🎯 Xatolaringizni aniqlang</b>\nQo'ldan boy berilgan imkoniyatlar va hal qiluvchi lahzalarni ko'ring.\n\n" +
		"<b>🧠 Yurishlarni tushuning</b>\nMuqobil variantlarni sinab ko'ring va qarorlaringizni kuchaytiring.\n\n" +
		"<b>📚 Shaxsiy o'yinlar kutubxonasi</b>\nO'yinlaringizni saqlang va istalgan vaqt tahlilni davom ettiring.\n\n" +
		"<b>⚡ Darhol boshlang</b>\nRo'yxatdan o'tmasdan ham hoziroq sinab ko'rishingiz mumkin."
}

func (b *Bot) SendReviewReadyNotification(ctx context.Context, chatID int64, whiteName, blackName string, whiteAcc, blackAcc float64, blunders, brilliants int, gameID string) {
	if chatID <= 0 || strings.TrimSpace(b.cfg.Token) == "" {
		return
	}
	lang := b.getLang(chatID)
	wName := html.EscapeString(strings.TrimSpace(whiteName))
	if wName == "" {
		wName = "Oqlar"
	}
	bName := html.EscapeString(strings.TrimSpace(blackName))
	if bName == "" {
		bName = "Qoralar"
	}

	var msg string
	var btnLabel string
	if lang == "en" {
		msg = fmt.Sprintf(
			"<b>♟ Your MiraChess analysis is ready!</b>\n\n"+
				"• Match: <b>%s</b> vs <b>%s</b>\n"+
				"• Accuracy: White <code>%.1f%%</code> | Black <code>%.1f%%</code>\n"+
				"• Highlights: <code>%d</code> brilliant, <code>%d</code> blunders",
			wName, bName, whiteAcc, blackAcc, brilliants, blunders,
		)
		btnLabel = "📊 Open Analysis Report"
	} else {
		msg = fmt.Sprintf(
			"<b>♟ MiraChess tahlilingiz tayyor!</b>\n\n"+
				"• Partiya: <b>%s</b> — <b>%s</b>\n"+
				"• Aniqlik: Oqlar <code>%.1f%%</code> | Qoralar <code>%.1f%%</code>\n"+
				"• Muhim lahzalar: <code>%d</code> ajoyib, <code>%d</code> qo'pol xato",
			wName, bName, whiteAcc, blackAcc, brilliants, blunders,
		)
		btnLabel = "📊 Tahlil hisobotini ochish"
	}

	var markup *inlineKeyboardMarkup
	if strings.HasPrefix(b.cfg.WebAppURL, "https://") {
		targetURL := b.cfg.WebAppURL
		if strings.TrimSpace(gameID) != "" {
			sep := "?"
			if strings.Contains(targetURL, "?") {
				sep = "&"
			}
			targetURL = targetURL + sep + "saved=" + url.QueryEscape(strings.TrimSpace(gameID))
		}
		markup = &inlineKeyboardMarkup{
			InlineKeyboard: [][]inlineKeyboardButton{
				{{Text: btnLabel, WebApp: &webAppInfo{URL: targetURL}}},
			},
		}
	}
	b.sendTextWithMarkup(ctx, chatID, msg, markup)
}

func (b *Bot) sendWelcome(ctx context.Context, chatID int64) {
	lang := b.getLang(chatID)
	returning := b.markSeen(chatID)
	b.sendTextWithMarkup(ctx, chatID, b.welcomeText(lang, returning), b.welcomeKeyboard(lang))
}

func (b *Bot) sendHelp(ctx context.Context, chatID int64) {
	lang := b.getLang(chatID)
	msg := "<b>❓ MiraChess yordam</b>\n\n" +
		"• <code>/play 3+2</code> — Do'st bilan jonli o'yin ochish\n" +
		"• <code>/lichess &lt;username&gt;</code> — Lichess o'yiningizni tahlil qilish\n" +
		"• <code>/chesscom &lt;username&gt;</code> — Chess.com o'yiningizni tahlil qilish\n" +
		"• <code>/analyze &lt;FEN&gt;</code> — Pozitsiyani tahlil qilish\n" +
		"• <code>/review &lt;PGN&gt;</code> — Partiyani to'liq tahlil qilish"
	if lang == "en" {
		msg = "<b>❓ MiraChess Help</b>\n\n" +
			"• <code>/play 3+2</code> — Create a live game room\n" +
			"• <code>/lichess &lt;username&gt;</code> — Review your latest Lichess game\n" +
			"• <code>/chesscom &lt;username&gt;</code> — Review your latest Chess.com game\n" +
			"• <code>/analyze &lt;FEN&gt;</code> — Analyze any FEN position\n" +
			"• <code>/review &lt;PGN&gt;</code> — Full PGN game review"
	}
	b.sendTextWithMarkup(ctx, chatID, msg, b.welcomeKeyboard(lang))
}

func (b *Bot) handleCallback(ctx context.Context, cb *callbackQuery) {
	_, _ = b.callAPI(ctx, b.httpClient, "answerCallbackQuery", map[string]any{
		"callback_query_id": cb.ID,
	})
	if cb.Message == nil {
		return
	}
	chatID := cb.Message.Chat.ID
	switch cb.Data {
	case "cb:lang":
		nextLang := b.toggleLang(chatID)
		_, _ = b.callAPI(ctx, b.httpClient, "editMessageText", map[string]any{
			"chat_id":      chatID,
			"message_id":   cb.Message.MessageID,
			"text":         b.welcomeText(nextLang, false),
			"parse_mode":   "HTML",
			"reply_markup": b.welcomeKeyboard(nextLang),
		})
	case "cb:features":
		lang := b.getLang(chatID)
		msg := "<b>💡 MiraChess imkoniyatlari</b>\n\n" +
			"• Har bir yurish uchun o'zbekcha tushunarli murabbiy sharhi\n" +
			"• O'yin tugashi bilan avtomatik Umumiy baholar va aniqlik %\n" +
			"• Chess.com va Lichess o'yinlarini 1 bosishda yuklash\n" +
			"• Ro'yxatdan o'tganlarga 300 Elo reyting va jonli xonalar"
		if lang == "en" {
			msg = "<b>💡 MiraChess Features</b>\n\n" +
				"• Human-friendly move explanations grounded in engine lines\n" +
				"• Instant post-game Overall Summary and accuracy breakdown\n" +
				"• One-click Chess.com & Lichess game import\n" +
				"• 300 Elo starting rating for registered players and live rooms"
		}
		b.sendTextWithMarkup(ctx, chatID, msg, b.welcomeKeyboard(lang))
	case "cb:help":
		b.sendHelp(ctx, chatID)
	}
}

func (b *Bot) sendStatus(ctx context.Context, chatID int64) {
	ident := b.service.Identity()
	poolSize, poolBusy, poolHealthy := b.service.PoolStats()
	snap := b.metrics.Snapshot(poolSize, poolBusy, poolHealthy)

	msg := fmt.Sprintf(
		"<b>MiraChess Dvigatel Holati</b>\n"+
			"• Dvigatel: <code>%s</code>\n"+
			"• Workerlar: <code>%d/%d</code> (band: %d)\n"+
			"• Kesh samaradorligi: <code>%.0f%%</code>\n"+
			"• Birinchi javob: <code>%d ms</code>\n"+
			"• Pik tezlik: <code>%d NPS</code>\n"+
			"• Jami so'rovlar: <code>%d</code>",
		html.EscapeString(ident.Name),
		snap.PoolHealthy, snap.PoolSize, snap.PoolBusy,
		snap.CacheHitRate*100,
		snap.AvgFirstFrameMs,
		snap.PeakNPS,
		snap.RequestsTotal,
	)
	b.sendText(ctx, chatID, msg)
}

func (b *Bot) handleAnalyzeFEN(ctx context.Context, chatID int64, fen string) {
	b.sendTyping(ctx, chatID)
	reqCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	frame, err := b.service.AnalyzeStream(reqCtx, analysis.Request{
		FEN:        fen,
		Depth:      16,
		MultiPV:    3,
		MoveTimeMs: 2500,
	}, nil)
	if err != nil {
		b.sendText(ctx, chatID, fmt.Sprintf("FEN tahlil xatosi: <code>%s</code>", html.EscapeString(err.Error())))
		return
	}

	var markup *inlineKeyboardMarkup
	if strings.HasPrefix(b.cfg.WebAppURL, "https://") {
		deepURL := strings.TrimRight(b.cfg.WebAppURL, "/") + "/?fen=" + url.QueryEscape(frame.FEN)
		markup = &inlineKeyboardMarkup{
			InlineKeyboard: [][]inlineKeyboardButton{
				{{Text: "Doskada ochish (Stockfish 19)", WebApp: &webAppInfo{URL: deepURL}}},
			},
		}
	}
	b.sendTextWithMarkup(ctx, chatID, FormatFrameHTML(frame), markup)
}

func (b *Bot) handleReviewPGN(ctx context.Context, chatID int64, pgn, title string) {
	b.sendTyping(ctx, chatID)
	b.sendText(ctx, chatID, "Partiya Stockfish 19 orqali tahlil qilinmoqda, biroz kuting...")

	reqCtx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()

	rev, err := b.service.ReviewGame(reqCtx, analysis.ReviewRequest{
		PGN:     pgn,
		Depth:   13,
		MultiPV: 2,
	})
	if err != nil {
		b.sendText(ctx, chatID, fmt.Sprintf("Partiya tahlilida xatolik: <code>%s</code>", html.EscapeString(err.Error())))
		return
	}

	b.sendText(ctx, chatID, FormatReviewHTML(rev, title))
}

func (b *Bot) handleExternalImport(ctx context.Context, chatID int64, source, username string) {
	if b.fetcher == nil {
		b.sendText(ctx, chatID, "Tashqi import xizmati sozlanmagan.")
		return
	}
	b.sendTyping(ctx, chatID)
	fetchCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()

	latest, err := b.fetcher.FetchLatest(fetchCtx, source, username)
	if err != nil {
		b.sendText(ctx, chatID, fmt.Sprintf("Import xatosi: <code>%s</code>", html.EscapeString(err.Error())))
		return
	}
	if latest == nil {
		b.sendText(ctx, chatID, "Ushbu foydalanuvchida ochiq partiyalar topilmadi.")
		return
	}

	title := fmt.Sprintf("%s vs %s (%s)", latest.White, latest.Black, latest.Result)
	b.handleReviewPGN(ctx, chatID, latest.PGN, title)
}

func FormatFrameHTML(frame analysis.Frame) string {
	var sb strings.Builder
	evalStr := "#"
	if frame.Outcome != chess.OutcomeCheckmate && len(frame.Lines) > 0 {
		evalStr = analysis.FormatScore(frame.Lines[0].Score)
	}

	sb.WriteString(fmt.Sprintf("<b>Stockfish 19 Tahlili</b> (d%d)\n", frame.Depth))
	sb.WriteString(fmt.Sprintf("Baho: <code>%s</code> • Oqlar ehtimoli: <code>%.1f%%</code>\n", html.EscapeString(evalStr), frame.WhiteWinPct))

	if frame.Opening != nil {
		sb.WriteString(fmt.Sprintf("Debyut: <code>%s</code> %s\n", html.EscapeString(frame.Opening.ECO), html.EscapeString(frame.Opening.NameUZ)))
	}
	if frame.Tablebase != nil && frame.Tablebase.Available {
		sb.WriteString(fmt.Sprintf("Syzygy 7-dona: <code>%s</code>\n", html.EscapeString(frame.Tablebase.WhiteCategory)))
	}

	if len(frame.Lines) > 0 {
		sb.WriteString("\n<b>Eng kuchli variantlar:</b>\n")
		for _, line := range frame.Lines {
			pv := line.PVSAN
			if len(pv) == 0 {
				pv = line.PVUCI
			}
			if len(pv) > 6 {
				pv = pv[:6]
			}
			lineScore := analysis.FormatScore(line.Score)
			if frame.Outcome == chess.OutcomeCheckmate {
				lineScore = "#"
			}
			sb.WriteString(fmt.Sprintf("%d) <code>%s</code> — <code>%s</code>\n",
				line.Rank, html.EscapeString(lineScore), html.EscapeString(strings.Join(pv, " "))))
		}
	}

	if frame.Explanation.HeadlineUZ != "" {
		sb.WriteString(fmt.Sprintf("\n<b>%s</b>\n%s",
			html.EscapeString(frame.Explanation.HeadlineUZ),
			html.EscapeString(frame.Explanation.SummaryUZ)))
	}

	return truncateText(sb.String(), maxMessageLength)
}

func FormatReviewHTML(rev *analysis.ReviewResponse, title string) string {
	var sb strings.Builder
	if title == "" {
		wName := rev.Headers["White"]
		bName := rev.Headers["Black"]
		if wName != "" && bName != "" {
			title = fmt.Sprintf("%s — %s", wName, bName)
		} else {
			title = "Partiya hisoboti"
		}
	}

	sb.WriteString(fmt.Sprintf("<b>%s</b>\n", html.EscapeString(title)))
	if rev.Opening != nil {
		sb.WriteString(fmt.Sprintf("Debyut: <code>%s</code> %s\n", html.EscapeString(rev.Opening.ECO), html.EscapeString(rev.Opening.NameUZ)))
	}
	sb.WriteString(fmt.Sprintf(
		"\n<b>Aniqlik va ACPL:</b>\n"+
			"• Oqlar: <code>%.1f%%</code> (ACPL <code>%.0f</code>) | !! %d • ! %d • ? %d • ?? %d\n"+
			"• Qoralar: <code>%.1f%%</code> (ACPL <code>%.0f</code>) | !! %d • ! %d • ? %d • ?? %d\n",
		rev.White.Accuracy, rev.White.ACPL, rev.White.Counts.Brilliant, rev.White.Counts.Great, rev.White.Counts.Mistake, rev.White.Counts.Blunder,
		rev.Black.Accuracy, rev.Black.ACPL, rev.Black.Counts.Brilliant, rev.Black.Counts.Great, rev.Black.Counts.Mistake, rev.Black.Counts.Blunder,
	))

	if len(rev.CriticalMoments) > 0 {
		sb.WriteString("\n<b>Hal qiluvchi lahzalar:</b>\n")
		for _, cm := range rev.CriticalMoments {
			dots := "."
			if cm.Side == "b" {
				dots = "..."
			}
			badge := fmt.Sprintf("-%.1f%%", cm.SwingPct)
			if cm.IsPositive {
				badge = "Brilliant !!"
			}
			sb.WriteString(fmt.Sprintf("• <code>%d%s %s</code> (%s) — %s\n",
				cm.MoveNum, dots, html.EscapeString(cm.SAN), html.EscapeString(badge), html.EscapeString(cm.SummaryUZ)))
		}
	}

	sb.WriteString(fmt.Sprintf("\n<i>Tahlil vaqti: %.1fs (depth %d, %d yarim yurish)</i>",
		float64(rev.TotalTimeMs)/1000.0, rev.Depth, len(rev.Plies)))

	return truncateText(sb.String(), maxMessageLength)
}

func (b *Bot) getUpdates(ctx context.Context, offset int64) ([]updateItem, error) {
	payload := map[string]any{
		"offset":          offset,
		"timeout":         int(b.cfg.PollTimeout.Seconds()),
		"allowed_updates": []string{"message"},
	}
	raw, err := b.callAPI(ctx, b.pollClient, "getUpdates", payload)
	if err != nil {
		return nil, err
	}
	var updates []updateItem
	if err := json.Unmarshal(raw, &updates); err != nil {
		return nil, errors.New("failed decoding telegram updates")
	}
	return updates, nil
}

func (b *Bot) sendTyping(ctx context.Context, chatID int64) {
	_, _ = b.callAPI(ctx, b.httpClient, "sendChatAction", map[string]any{
		"chat_id": chatID,
		"action":  "typing",
	})
}

func (b *Bot) sendText(ctx context.Context, chatID int64, text string) {
	b.sendTextWithMarkup(ctx, chatID, text, nil)
}

func (b *Bot) sendTextWithMarkup(ctx context.Context, chatID int64, text string, markup *inlineKeyboardMarkup) {
	payload := map[string]any{
		"chat_id":                  chatID,
		"text":                     truncateText(text, maxMessageLength),
		"parse_mode":               "HTML",
		"disable_web_page_preview": true,
	}
	if markup != nil {
		payload["reply_markup"] = markup
	}
	if _, err := b.callAPI(ctx, b.httpClient, "sendMessage", payload); err != nil {
		log.Printf("telegram sendMessage error (chat=%s): %v", strconv.FormatInt(chatID, 10), err)
	}
}

func (b *Bot) callAPI(ctx context.Context, client *http.Client, method string, payload any) (json.RawMessage, error) {
	endpoint := fmt.Sprintf("%s/bot%s/%s", telegramAPIBase, b.cfg.Token, method)
	var bodyReader io.Reader
	if payload != nil {
		encoded, err := json.Marshal(payload)
		if err != nil {
			return nil, err
		}
		bodyReader = bytes.NewReader(encoded)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bodyReader)
	if err != nil {
		return nil, errors.New("failed creating telegram request")
	}
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("telegram %s network error", method)
	}
	defer resp.Body.Close()

	var parsed apiResponse
	if err := json.NewDecoder(io.LimitReader(resp.Body, maxTelegramResp)).Decode(&parsed); err != nil {
		return nil, fmt.Errorf("telegram %s decode error (status %d)", method, resp.StatusCode)
	}
	if !parsed.OK {
		return nil, fmt.Errorf("telegram %s rejected: %s", method, parsed.Description)
	}
	return parsed.Result, nil
}

func parseCommand(text string) (string, string) {
	if !strings.HasPrefix(text, "/") {
		return "", text
	}
	spaceIdx := strings.IndexAny(text, " \t\n\r")
	var rawCmd, arg string
	if spaceIdx == -1 {
		rawCmd = text
	} else {
		rawCmd = text[:spaceIdx]
		arg = strings.TrimSpace(text[spaceIdx+1:])
	}
	if atIdx := strings.IndexByte(rawCmd, '@'); atIdx != -1 {
		rawCmd = rawCmd[:atIdx]
	}
	return strings.ToLower(rawCmd), arg
}

func looksLikeFEN(text string) bool {
	fields := strings.Fields(text)
	if len(fields) < 4 || len(fields) > 6 {
		return false
	}
	return strings.Count(fields[0], "/") == 7 && (fields[1] == "w" || fields[1] == "b")
}

func looksLikePGN(text string) bool {
	return strings.Contains(text, "1.") && (strings.Contains(text, "2.") || strings.Contains(text, "[Event"))
}

func truncateText(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return s[:max-3] + "..."
}
