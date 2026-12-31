package api

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const (
	importerUserAgent    = "MiraChess-Analysis/1.0 (https://mirachess.online)"
	maxExternalBodyBytes = 16 << 20
)

var validUsernamePattern = regexp.MustCompile(`^[A-Za-z0-9_-]{2,40}$`)

type ImportedGame struct {
	ID          string `json:"id"`
	Source      string `json:"source"`
	White       string `json:"white"`
	Black       string `json:"black"`
	WhiteRating int    `json:"whiteRating,omitempty"`
	BlackRating int    `json:"blackRating,omitempty"`
	Result      string `json:"result"`
	TimeControl string `json:"timeControl,omitempty"`
	Opening     string `json:"opening,omitempty"`
	Date        string `json:"date,omitempty"`
	CreatedAtMs int64  `json:"createdAtMs,omitempty"`
	PGN         string `json:"pgn"`
}

type ImportedGamesPage struct {
	Games      []ImportedGame `json:"games"`
	HasMore    bool           `json:"hasMore"`
	NextCursor string         `json:"nextCursor,omitempty"`
}

type ExternalImporter struct {
	client *http.Client
}

func NewExternalImporter() *ExternalImporter {
	return &ExternalImporter{
		client: &http.Client{
			Timeout: 20 * time.Second,
			CheckRedirect: func(req *http.Request, via []*http.Request) error {
				return errors.New("external redirects disabled")
			},
		},
	}
}

func (im *ExternalImporter) FetchLichess(ctx context.Context, username string, maxGames int) ([]ImportedGame, error) {
	page, err := im.FetchLichessPage(ctx, username, maxGames, "")
	if err != nil {
		return nil, err
	}
	return page.Games, nil
}

func (im *ExternalImporter) FetchLichessPage(ctx context.Context, username string, maxGames int, cursor string) (*ImportedGamesPage, error) {
	if !validUsernamePattern.MatchString(username) {
		return nil, errors.New("invalid username format")
	}
	if maxGames < 1 {
		maxGames = 50
	}
	if maxGames > 100 {
		maxGames = 100
	}

	requestCount := maxGames + 1
	endpoint := fmt.Sprintf(
		"https://lichess.org/api/games/user/%s?max=%d&pgnInJson=true&clocks=false&evals=false&opening=true",
		url.PathEscape(username),
		requestCount,
	)
	if untilMs, err := strconv.ParseInt(strings.TrimSpace(cursor), 10, 64); err == nil && untilMs > 0 {
		endpoint += fmt.Sprintf("&until=%d", untilMs)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/x-ndjson")
	req.Header.Set("User-Agent", importerUserAgent)

	resp, err := im.client.Do(req)
	if err != nil {
		return nil, errors.New("unable to reach Lichess API")
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotFound {
		return nil, errors.New("lichess user not found")
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("lichess returned status %d", resp.StatusCode)
	}

	type lichessGame struct {
		ID        string `json:"id"`
		Speed     string `json:"speed"`
		CreatedAt int64  `json:"createdAt"`
		Winner    string `json:"winner"`
		PGN       string `json:"pgn"`
		Opening   struct {
			Name string `json:"name"`
		} `json:"opening"`
		Players struct {
			White struct {
				Rating int `json:"rating"`
				User   struct {
					Name string `json:"name"`
				} `json:"user"`
			} `json:"white"`
			Black struct {
				Rating int `json:"rating"`
				User   struct {
					Name string `json:"name"`
				} `json:"user"`
			} `json:"black"`
		} `json:"players"`
	}

	games := make([]ImportedGame, 0, requestCount)
	limited := io.LimitReader(resp.Body, maxExternalBodyBytes)
	scanner := bufio.NewScanner(limited)
	scanner.Buffer(make([]byte, 0, 64*1024), 512*1024)

	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var item lichessGame
		if err := json.Unmarshal([]byte(line), &item); err != nil {
			continue
		}
		if strings.TrimSpace(item.PGN) == "" {
			continue
		}
		result := "1/2-1/2"
		if item.Winner == "white" {
			result = "1-0"
		} else if item.Winner == "black" {
			result = "0-1"
		}
		whiteName := item.Players.White.User.Name
		if whiteName == "" {
			whiteName = "Anonymous"
		}
		blackName := item.Players.Black.User.Name
		if blackName == "" {
			blackName = "Anonymous"
		}
		dateStr := ""
		if item.CreatedAt > 0 {
			dateStr = time.UnixMilli(item.CreatedAt).UTC().Format("2006-01-02")
		}
		games = append(games, ImportedGame{
			ID:          item.ID,
			Source:      "lichess",
			White:       whiteName,
			Black:       blackName,
			WhiteRating: item.Players.White.Rating,
			BlackRating: item.Players.Black.Rating,
			Result:      result,
			TimeControl: item.Speed,
			Opening:     strings.TrimSpace(item.Opening.Name),
			Date:        dateStr,
			CreatedAtMs: item.CreatedAt,
			PGN:         item.PGN,
		})
	}
	if err := scanner.Err(); err != nil && len(games) == 0 {
		return nil, errors.New("failed reading lichess games stream")
	}

	hasMore := false
	nextCursor := ""
	if len(games) > maxGames {
		hasMore = true
		games = games[:maxGames]
		lastTs := games[len(games)-1].CreatedAtMs
		if lastTs > 1 {
			nextCursor = strconv.FormatInt(lastTs-1, 10)
		}
	}

	return &ImportedGamesPage{
		Games:      games,
		HasMore:    hasMore,
		NextCursor: nextCursor,
	}, nil
}

func (im *ExternalImporter) FetchChessCom(ctx context.Context, username string, maxGames int) ([]ImportedGame, error) {
	page, err := im.FetchChessComPage(ctx, username, maxGames, "")
	if err != nil {
		return nil, err
	}
	return page.Games, nil
}

func (im *ExternalImporter) FetchChessComPage(ctx context.Context, username string, maxGames int, cursor string) (*ImportedGamesPage, error) {
	if !validUsernamePattern.MatchString(username) {
		return nil, errors.New("invalid username format")
	}
	if maxGames < 1 {
		maxGames = 50
	}
	if maxGames > 100 {
		maxGames = 100
	}

	archivesURL := fmt.Sprintf("https://api.chess.com/pub/player/%s/games/archives", url.PathEscape(strings.ToLower(username)))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, archivesURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", importerUserAgent)

	resp, err := im.client.Do(req)
	if err != nil {
		return nil, errors.New("unable to reach Chess.com API")
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotFound {
		return nil, errors.New("chess.com user not found")
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("chess.com returned status %d", resp.StatusCode)
	}

	var archivesPayload struct {
		Archives []string `json:"archives"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 512*1024)).Decode(&archivesPayload); err != nil {
		return nil, errors.New("invalid Chess.com archive response")
	}
	if len(archivesPayload.Archives) == 0 {
		return &ImportedGamesPage{Games: []ImportedGame{}}, nil
	}

	startArchiveIdx := len(archivesPayload.Archives) - 1
	startGameSkip := 0
	if trimmed := strings.TrimSpace(cursor); trimmed != "" {
		parts := strings.Split(trimmed, ":")
		if idxVal, err := strconv.Atoi(parts[0]); err == nil && idxVal >= 0 && idxVal < len(archivesPayload.Archives) {
			startArchiveIdx = idxVal
		}
		if len(parts) > 1 {
			if skipVal, err := strconv.Atoi(parts[1]); err == nil && skipVal >= 0 {
				startGameSkip = skipVal
			}
		}
	}

	games := make([]ImportedGame, 0, maxGames)
	checkedMonths := 0
	hasMore := false
	nextCursor := ""

	for idx := startArchiveIdx; idx >= 0 && len(games) < maxGames && checkedMonths < 8; idx-- {
		archiveURL := archivesPayload.Archives[idx]
		if !isAllowedChessComArchiveURL(archiveURL) {
			startGameSkip = 0
			continue
		}
		checkedMonths++

		monthGames, totalValid, err := im.fetchChessComMonth(ctx, archiveURL, startGameSkip, maxGames-len(games))
		if err != nil {
			if len(games) == 0 {
				return nil, err
			}
			break
		}
		games = append(games, monthGames...)

		consumedInMonth := startGameSkip + len(monthGames)
		if consumedInMonth < totalValid {
			hasMore = true
			nextCursor = fmt.Sprintf("%d:%d", idx, consumedInMonth)
			break
		}
		startGameSkip = 0
		if len(games) >= maxGames && idx > 0 {
			hasMore = true
			nextCursor = fmt.Sprintf("%d:0", idx-1)
			break
		}
		if checkedMonths >= 8 && idx > 0 {
			hasMore = true
			nextCursor = fmt.Sprintf("%d:0", idx-1)
			break
		}
	}

	return &ImportedGamesPage{
		Games:      games,
		HasMore:    hasMore,
		NextCursor: nextCursor,
	}, nil
}

func (im *ExternalImporter) fetchChessComMonth(ctx context.Context, archiveURL string, skip, remaining int) ([]ImportedGame, int, error) {
	monthReq, err := http.NewRequestWithContext(ctx, http.MethodGet, archiveURL, nil)
	if err != nil {
		return nil, 0, err
	}
	monthReq.Header.Set("User-Agent", importerUserAgent)

	monthResp, err := im.client.Do(monthReq)
	if err != nil {
		return nil, 0, errors.New("unable to fetch Chess.com monthly games")
	}
	defer monthResp.Body.Close()

	if monthResp.StatusCode != http.StatusOK {
		return nil, 0, fmt.Errorf("chess.com archive returned status %d", monthResp.StatusCode)
	}

	var monthPayload struct {
		Games []struct {
			URL       string `json:"url"`
			PGN       string `json:"pgn"`
			TimeClass string `json:"time_class"`
			EndTime   int64  `json:"end_time"`
			White     struct {
				Username string `json:"username"`
				Rating   int    `json:"rating"`
				Result   string `json:"result"`
			} `json:"white"`
			Black struct {
				Username string `json:"username"`
				Rating   int    `json:"rating"`
				Result   string `json:"result"`
			} `json:"black"`
		} `json:"games"`
	}
	if err := json.NewDecoder(io.LimitReader(monthResp.Body, maxExternalBodyBytes)).Decode(&monthPayload); err != nil {
		return nil, 0, errors.New("failed decoding Chess.com monthly games")
	}

	valid := make([]ImportedGame, 0, len(monthPayload.Games))
	for i := len(monthPayload.Games) - 1; i >= 0; i-- {
		g := monthPayload.Games[i]
		if strings.TrimSpace(g.PGN) == "" {
			continue
		}
		result := "1/2-1/2"
		if g.White.Result == "win" {
			result = "1-0"
		} else if g.Black.Result == "win" {
			result = "0-1"
		}
		dateStr := ""
		if g.EndTime > 0 {
			dateStr = time.Unix(g.EndTime, 0).UTC().Format("2006-01-02")
		}
		valid = append(valid, ImportedGame{
			ID:          g.URL,
			Source:      "chesscom",
			White:       g.White.Username,
			Black:       g.Black.Username,
			WhiteRating: g.White.Rating,
			BlackRating: g.Black.Rating,
			Result:      result,
			TimeControl: g.TimeClass,
			Opening:     extractChessComOpening(g.PGN),
			Date:        dateStr,
			CreatedAtMs: g.EndTime * 1000,
			PGN:         g.PGN,
		})
	}

	totalValid := len(valid)
	if skip >= totalValid {
		return []ImportedGame{}, totalValid, nil
	}
	end := skip + remaining
	if end > totalValid {
		end = totalValid
	}
	return valid[skip:end], totalValid, nil
}

func extractChessComOpening(pgn string) string {
	for _, line := range strings.Split(pgn, "\n") {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "[ECOUrl ") {
			start := strings.Index(trimmed, "\"")
			end := strings.LastIndex(trimmed, "\"")
			if start >= 0 && end > start {
				rawURL := trimmed[start+1 : end]
				if idx := strings.Index(rawURL, "/openings/"); idx >= 0 {
					slug := rawURL[idx+len("/openings/"):]
					slug = strings.Split(slug, "?")[0]
					slug = strings.ReplaceAll(slug, "-", " ")
					if len(slug) > 56 {
						slug = slug[:56]
					}
					return strings.TrimSpace(slug)
				}
			}
		}
	}
	return ""
}

func isAllowedChessComArchiveURL(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	return u.Scheme == "https" && strings.EqualFold(u.Hostname(), "api.chess.com") && strings.HasPrefix(u.Path, "/pub/player/")
}
