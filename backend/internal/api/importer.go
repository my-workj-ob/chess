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
	"strings"
	"time"
)

const (
	importerUserAgent    = "ChessUz-Analysis/1.0"
	maxExternalBodyBytes = 4 << 20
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
	Date        string `json:"date,omitempty"`
	PGN         string `json:"pgn"`
}

type ExternalImporter struct {
	client *http.Client
}

func NewExternalImporter() *ExternalImporter {
	return &ExternalImporter{
		client: &http.Client{
			Timeout: 10 * time.Second,
			CheckRedirect: func(req *http.Request, via []*http.Request) error {
				return errors.New("external redirects disabled")
			},
		},
	}
}

func (im *ExternalImporter) FetchLichess(ctx context.Context, username string, maxGames int) ([]ImportedGame, error) {
	if !validUsernamePattern.MatchString(username) {
		return nil, errors.New("invalid username format")
	}
	if maxGames < 1 || maxGames > 20 {
		maxGames = 10
	}

	endpoint := fmt.Sprintf("https://lichess.org/api/games/user/%s?max=%d&pgnInJson=true&clocks=false&evals=false&opening=true", url.PathEscape(username), maxGames)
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
		Players   struct {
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

	games := make([]ImportedGame, 0, maxGames)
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
			Date:        dateStr,
			PGN:         item.PGN,
		})
	}
	if err := scanner.Err(); err != nil && len(games) == 0 {
		return nil, errors.New("failed reading lichess games stream")
	}

	return games, nil
}

func (im *ExternalImporter) FetchChessCom(ctx context.Context, username string, maxGames int) ([]ImportedGame, error) {
	if !validUsernamePattern.MatchString(username) {
		return nil, errors.New("invalid username format")
	}
	if maxGames < 1 || maxGames > 20 {
		maxGames = 10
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
		return []ImportedGame{}, nil
	}

	games := make([]ImportedGame, 0, maxGames)
	checkedMonths := 0

	for idx := len(archivesPayload.Archives) - 1; idx >= 0 && len(games) < maxGames && checkedMonths < 3; idx-- {
		archiveURL := archivesPayload.Archives[idx]
		if !isAllowedChessComArchiveURL(archiveURL) {
			continue
		}
		checkedMonths++

		monthGames, err := im.fetchChessComMonth(ctx, archiveURL, maxGames-len(games))
		if err != nil {
			if len(games) == 0 {
				return nil, err
			}
			break
		}
		games = append(games, monthGames...)
	}

	return games, nil
}

func (im *ExternalImporter) fetchChessComMonth(ctx context.Context, archiveURL string, remaining int) ([]ImportedGame, error) {
	monthReq, err := http.NewRequestWithContext(ctx, http.MethodGet, archiveURL, nil)
	if err != nil {
		return nil, err
	}
	monthReq.Header.Set("User-Agent", importerUserAgent)

	monthResp, err := im.client.Do(monthReq)
	if err != nil {
		return nil, errors.New("unable to fetch Chess.com monthly games")
	}
	defer monthResp.Body.Close()

	if monthResp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("chess.com archive returned status %d", monthResp.StatusCode)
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
		return nil, errors.New("failed decoding Chess.com monthly games")
	}

	games := make([]ImportedGame, 0, remaining)
	for i := len(monthPayload.Games) - 1; i >= 0 && len(games) < remaining; i-- {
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
		games = append(games, ImportedGame{
			ID:          g.URL,
			Source:      "chesscom",
			White:       g.White.Username,
			Black:       g.Black.Username,
			WhiteRating: g.White.Rating,
			BlackRating: g.Black.Rating,
			Result:      result,
			TimeControl: g.TimeClass,
			Date:        dateStr,
			PGN:         g.PGN,
		})
	}
	return games, nil
}

func isAllowedChessComArchiveURL(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	return u.Scheme == "https" && strings.EqualFold(u.Hostname(), "api.chess.com") && strings.HasPrefix(u.Path, "/pub/player/")
}
