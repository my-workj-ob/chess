package storage

import (
	"context"
	"math"
	"strings"
)

type AnalyticsEventInput struct {
	SessionID    string `json:"sessionId"`
	UserID       string `json:"userId,omitempty"`
	EventName    string `json:"eventName"`
	Source       string `json:"source,omitempty"`
	DeviceType   string `json:"deviceType,omitempty"`
	TrafficClass string `json:"trafficClass,omitempty"`
}

type FunnelStepStat struct {
	EventName      string  `json:"eventName"`
	UniqueSessions int     `json:"uniqueSessions"`
	ConversionPct  float64 `json:"conversionPct"`
	DropOffPct     float64 `json:"dropOffPct"`
}

type AdminAnalyticsReport struct {
	TotalEvents       int              `json:"totalEvents"`
	UniqueSessions    int              `json:"uniqueSessions"`
	VerifiedSessions  int              `json:"verifiedSessions"`
	LikelyHuman       int              `json:"likelyHuman"`
	SuspectedBots     int              `json:"suspectedBots"`
	VerifiedCrawlers  int              `json:"verifiedCrawlers"`
	TelegramSessions  int              `json:"telegramSessions"`
	WebsiteSessions   int              `json:"websiteSessions"`
	MobileSessions    int              `json:"mobileSessions"`
	DesktopSessions   int              `json:"desktopSessions"`
	TabletSessions    int              `json:"tabletSessions"`
	Funnel            []FunnelStepStat `json:"funnel"`
}

var allowedAnalyticsEvents = map[string]bool{
	"visitor_session_started": true,
	"onboarding_viewed":       true,
	"onboarding_completed":    true,
	"verification_passed":     true,
	"verification_failed":     true,
	"guest_session_created":   true,
	"game_started":            true,
	"game_restored":           true,
	"game_expired":            true,
	"game_exited":             true,
	"analysis_started":        true,
	"analysis_completed":      true,
	"registration_completed":  true,
	"telegram_start":          true,
	"telegram_website_opened": true,
}

var funnelEventOrder = []string{
	"visitor_session_started",
	"onboarding_viewed",
	"onboarding_completed",
	"verification_passed",
	"game_started",
	"analysis_started",
	"analysis_completed",
	"registration_completed",
}

func (s *Store) RecordAnalyticsEvent(ctx context.Context, in AnalyticsEventInput) (bool, error) {
	ev := strings.ToLower(strings.TrimSpace(in.EventName))
	if !allowedAnalyticsEvents[ev] {
		return false, nil
	}
	sessID := truncateRunes(strings.TrimSpace(in.SessionID), 96)
	if sessID == "" {
		return false, nil
	}
	source := strings.ToLower(strings.TrimSpace(in.Source))
	if source == "" {
		source = "website"
	}
	if source != "website" && source != "telegram" && !strings.HasPrefix(source, "ref_") {
		source = "website"
	}
	device := strings.ToLower(strings.TrimSpace(in.DeviceType))
	if device != "mobile" && device != "tablet" && device != "desktop" {
		device = "desktop"
	}
	traffic := strings.ToLower(strings.TrimSpace(in.TrafficClass))
	if traffic == "" {
		traffic = "likely_human"
	}

	dedupKey := sessID + ":" + ev
	id := "ev_" + randomHex(10)
	nowMs := s.now().UnixMilli()

	res, err := s.db.ExecContext(ctx,
		s.rebind(`INSERT INTO analytics_events(id, session_id, user_id, event_name, source, device_type, traffic_class, dedup_key, created_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(dedup_key) WHERE dedup_key <> '' DO NOTHING`),
		id, sessID, truncateRunes(strings.TrimSpace(in.UserID), 64),
		ev, source, device, traffic, dedupKey, nowMs,
	)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

func (s *Store) GetAdminAnalytics(ctx context.Context) (*AdminAnalyticsReport, error) {
	rep := &AdminAnalyticsReport{
		Funnel: make([]FunnelStepStat, 0, len(funnelEventOrder)),
	}

	_ = s.readDB.QueryRowContext(ctx, `
		SELECT
			COUNT(1),
			COUNT(DISTINCT session_id),
			COUNT(DISTINCT CASE WHEN traffic_class = 'verified_human' THEN session_id END),
			COUNT(DISTINCT CASE WHEN traffic_class = 'likely_human' THEN session_id END),
			COUNT(DISTINCT CASE WHEN traffic_class = 'suspected_bot' THEN session_id END),
			COUNT(DISTINCT CASE WHEN traffic_class = 'verified_crawler' THEN session_id END),
			COUNT(DISTINCT CASE WHEN source = 'telegram' THEN session_id END),
			COUNT(DISTINCT CASE WHEN source <> 'telegram' THEN session_id END),
			COUNT(DISTINCT CASE WHEN device_type = 'mobile' THEN session_id END),
			COUNT(DISTINCT CASE WHEN device_type = 'desktop' THEN session_id END),
			COUNT(DISTINCT CASE WHEN device_type = 'tablet' THEN session_id END)
		FROM analytics_events`,
	).Scan(
		&rep.TotalEvents,
		&rep.UniqueSessions,
		&rep.VerifiedSessions,
		&rep.LikelyHuman,
		&rep.SuspectedBots,
		&rep.VerifiedCrawlers,
		&rep.TelegramSessions,
		&rep.WebsiteSessions,
		&rep.MobileSessions,
		&rep.DesktopSessions,
		&rep.TabletSessions,
	)

	rows, err := s.readDB.QueryContext(ctx, `
		SELECT event_name, COUNT(DISTINCT session_id)
		FROM analytics_events
		GROUP BY event_name`,
	)
	if err != nil {
		return rep, err
	}
	defer rows.Close()

	counts := make(map[string]int)
	for rows.Next() {
		var name string
		var cnt int
		if rows.Scan(&name, &cnt) == nil {
			counts[name] = cnt
		}
	}

	baseSessions := counts["visitor_session_started"]
	if baseSessions == 0 {
		baseSessions = rep.UniqueSessions
	}
	prevCount := baseSessions

	for _, ev := range funnelEventOrder {
		c := counts[ev]
		convPct := 0.0
		if baseSessions > 0 {
			convPct = math.Round((float64(c)/float64(baseSessions))*1000) / 10
		}
		dropPct := 0.0
		if prevCount > 0 && prevCount >= c {
			dropPct = math.Round((float64(prevCount-c)/float64(prevCount))*1000) / 10
		}
		rep.Funnel = append(rep.Funnel, FunnelStepStat{
			EventName:      ev,
			UniqueSessions: c,
			ConversionPct:  convPct,
			DropOffPct:     dropPct,
		})
		if c > 0 {
			prevCount = c
		}
	}

	return rep, nil
}
