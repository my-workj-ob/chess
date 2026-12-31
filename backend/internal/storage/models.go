package storage

import (
	"encoding/json"
	"errors"
	"time"
)

var (
	ErrNotFound         = errors.New("record not found")
	ErrForbidden        = errors.New("access denied")
	ErrConflict         = errors.New("version conflict")
	ErrDuplicateGame    = errors.New("duplicate game")
	ErrUsernameTaken    = errors.New("username already exists")
	ErrInvalidCreds     = errors.New("invalid credentials")
)

type ConflictError struct {
	CurrentVersion int64
	ServerGame     *GameRecord
}

func (e *ConflictError) Error() string {
	return ErrConflict.Error()
}

func (e *ConflictError) Unwrap() error {
	return ErrConflict
}

type DuplicateError struct {
	ExistingID string
	Game       *GameSummary
}

func (e *DuplicateError) Error() string {
	return ErrDuplicateGame.Error()
}

func (e *DuplicateError) Unwrap() error {
	return ErrDuplicateGame
}

type User struct {
	ID                    string `json:"id"`
	AuthProvider          string `json:"authProvider"`
	ExternalID            string `json:"externalId,omitempty"`
	Username              string `json:"username,omitempty"`
	Email                 string `json:"email,omitempty"`
	DisplayName           string `json:"displayName"`
	PlanTier              string `json:"planTier"`
	Elo                   *int   `json:"elo,omitempty"`
	GamesPlayed           int    `json:"gamesPlayed"`
	Wins                  int    `json:"wins"`
	Losses                int    `json:"losses"`
	Draws                 int    `json:"draws"`
	Role                  string `json:"role"`
	AccountStatus         string `json:"accountStatus"`
	SuspendedUntil        *int64 `json:"suspendedUntil,omitempty"`
	RestrictionReason     string `json:"restrictionReason,omitempty"`
	InternalNotes         string `json:"internalNotes,omitempty"`
	AnalysisLimitOverride *int   `json:"analysisLimitOverride,omitempty"`
	StorageLimitOverride  *int64 `json:"storageLimitOverride,omitempty"`
	LastActiveAt          int64  `json:"lastActiveAt"`
	IsBanned              bool   `json:"isBanned"`
	CreatedAt             int64  `json:"createdAt"`
	UpdatedAt             int64  `json:"updatedAt"`
}

type SessionDeviceRow struct {
	TokenPrefix string `json:"tokenPrefix"`
	DeviceInfo  string `json:"deviceInfo"`
	Browser     string `json:"browser"`
	OSName      string `json:"osName"`
	Country     string `json:"country"`
	LastSeenAt  int64  `json:"lastSeenAt"`
	ExpiresAt   int64  `json:"expiresAt"`
	CreatedAt   int64  `json:"createdAt"`
}

type AdminAuditLogRow struct {
	ID           string `json:"id"`
	ActorID      string `json:"actorId"`
	Action       string `json:"action"`
	TargetUserID string `json:"targetUserId,omitempty"`
	Reason       string `json:"reason,omitempty"`
	Outcome      string `json:"outcome"`
	CreatedAt    int64  `json:"createdAt"`
}

type AuthSession struct {
	Token     string `json:"token"`
	User      User   `json:"user"`
	ExpiresAt int64  `json:"expiresAt"`
}

type PlanLimits struct {
	Tier                 string `json:"tier"`
	MaxSavedGames        int    `json:"maxSavedGames"`
	MaxStorageBytes      int64  `json:"maxStorageBytes"`
	MaxAnalysisDepth     int    `json:"maxAnalysisDepth"`
	MaxMonthlyAnalyses   int    `json:"maxMonthlyAnalyses"`
	MaxPGNImportBytes    int64  `json:"maxPgnImportBytes"`
	AdvancedStatsEnabled bool   `json:"advancedStatsEnabled"`
	AIAnalysisEnabled    bool   `json:"aiAnalysisEnabled"`
}

type GameSummary struct {
	ID               string   `json:"id"`
	OwnerID          string   `json:"ownerId"`
	Version          int64    `json:"version"`
	Title            string   `json:"title"`
	WhitePlayer      string   `json:"whitePlayer"`
	BlackPlayer      string   `json:"blackPlayer"`
	WhiteRating      *int     `json:"whiteRating,omitempty"`
	BlackRating      *int     `json:"blackRating,omitempty"`
	Result           string   `json:"result"`
	GameDate         string   `json:"gameDate"`
	TimeControl      string   `json:"timeControl"`
	Tournament       string   `json:"tournament"`
	OpeningName      string   `json:"openingName"`
	ECOCode          string   `json:"ecoCode"`
	Source           string   `json:"source"`
	Status           string   `json:"status"`
	PreviewFEN       string   `json:"previewFen"`
	PlyCount         int      `json:"plyCount"`
	LastViewedNodeID string   `json:"lastViewedNodeId"`
	BoardOrientation string   `json:"boardOrientation"`
	IsFavorite       bool     `json:"isFavorite"`
	AnalysisStatus   string   `json:"analysisStatus"`
	AnalyzedPlies    int      `json:"analyzedPlies"`
	WhiteAccuracy    *float64 `json:"whiteAccuracy,omitempty"`
	BlackAccuracy    *float64 `json:"blackAccuracy,omitempty"`
	CreatedAt        int64    `json:"createdAt"`
	UpdatedAt        int64    `json:"updatedAt"`
	LastOpenedAt     int64    `json:"lastOpenedAt"`
	DeletedAt        *int64   `json:"deletedAt,omitempty"`
}

type GameRecord struct {
	GameSummary
	InitialFEN         string              `json:"initialFen"`
	CurrentFEN         string              `json:"currentFen"`
	UserNotes          string              `json:"userNotes"`
	ContentFingerprint string              `json:"contentFingerprint"`
	TreeJSON           json.RawMessage     `json:"tree"`
	LatestAnalysis     *GameAnalysisRecord `json:"latestAnalysis,omitempty"`
}

type GameAnalysisRecord struct {
	ID            string          `json:"id"`
	GameID        string          `json:"gameId"`
	OwnerID       string          `json:"ownerId"`
	EngineName    string          `json:"engineName"`
	EngineVersion string          `json:"engineVersion"`
	ConfigHash    string          `json:"configHash"`
	TargetDepth   int             `json:"targetDepth"`
	Status        string          `json:"status"`
	AnalyzedPlies int             `json:"analyzedPlies"`
	TotalPlies    int             `json:"totalPlies"`
	WhiteAccuracy *float64        `json:"whiteAccuracy,omitempty"`
	BlackAccuracy *float64        `json:"blackAccuracy,omitempty"`
	ReviewJSON    json.RawMessage `json:"review"`
	CreatedAt     int64           `json:"createdAt"`
	UpdatedAt     int64           `json:"updatedAt"`
}

type SaveGameInput struct {
	ID                 string          `json:"id,omitempty"`
	ExpectedVersion    *int64          `json:"expectedVersion,omitempty"`
	ForceOverwrite     bool            `json:"forceOverwrite,omitempty"`
	AllowDuplicate     bool            `json:"allowDuplicate,omitempty"`
	IdempotencyKey     string          `json:"idempotencyKey,omitempty"`
	Title              string          `json:"title"`
	WhitePlayer        string          `json:"whitePlayer"`
	BlackPlayer        string          `json:"blackPlayer"`
	WhiteRating        *int            `json:"whiteRating,omitempty"`
	BlackRating        *int            `json:"blackRating,omitempty"`
	Result             string          `json:"result"`
	GameDate           string          `json:"gameDate"`
	TimeControl        string          `json:"timeControl"`
	Tournament         string          `json:"tournament"`
	OpeningName        string          `json:"openingName"`
	ECOCode            string          `json:"ecoCode"`
	Source             string          `json:"source"`
	Status             string          `json:"status"`
	InitialFEN         string          `json:"initialFen"`
	CurrentFEN         string          `json:"currentFen"`
	PreviewFEN         string          `json:"previewFen"`
	PlyCount           int             `json:"plyCount"`
	LastViewedNodeID   string          `json:"lastViewedNodeId"`
	BoardOrientation   string          `json:"boardOrientation"`
	IsFavorite         bool            `json:"isFavorite"`
	UserNotes          string          `json:"userNotes"`
	ContentFingerprint string          `json:"contentFingerprint"`
	TreeJSON           json.RawMessage `json:"tree"`
}

type PatchGameInput struct {
	ExpectedVersion  *int64  `json:"expectedVersion,omitempty"`
	Title            *string `json:"title,omitempty"`
	IsFavorite       *bool   `json:"isFavorite,omitempty"`
	UserNotes        *string `json:"userNotes,omitempty"`
	LastViewedNodeID *string `json:"lastViewedNodeId,omitempty"`
	BoardOrientation *string `json:"boardOrientation,omitempty"`
}

type ListGamesQuery struct {
	OwnerID        string
	Search         string
	Filter         string
	Sort           string
	Limit          int
	Cursor         string
	IncludeDeleted bool
}

type ListGamesResult struct {
	Items      []GameSummary `json:"items"`
	NextCursor string        `json:"nextCursor,omitempty"`
	HasMore    bool          `json:"hasMore"`
	TotalCount int           `json:"totalCount"`
}

type SaveAnalysisInput struct {
	GameID        string
	OwnerID       string
	EngineName    string
	EngineVersion string
	ConfigHash    string
	TargetDepth   int
	Status        string
	AnalyzedPlies int
	TotalPlies    int
	WhiteAccuracy *float64
	BlackAccuracy *float64
	ReviewJSON    json.RawMessage
}

type PositionCacheEntry struct {
	CacheKey      string
	NormalizedFEN string
	EngineName    string
	EngineVersion string
	Depth         int
	MultiPV       int
	FrameJSON     []byte
	UpdatedAt     time.Time
}

type AdminOverviewStats struct {
	TotalUsers        int     `json:"totalUsers"`
	RegisteredUsers   int     `json:"registeredUsers"`
	TelegramUsers     int     `json:"telegramUsers"`
	GuestUsers        int     `json:"guestUsers"`
	BannedUsers       int     `json:"bannedUsers"`
	AverageElo        float64 `json:"averageElo"`
	TopElo            int     `json:"topElo"`
	TotalGames        int     `json:"totalGames"`
	AnalyzedGames     int     `json:"analyzedGames"`
	CachedPositions   int     `json:"cachedPositions"`
	UsersLast24h      int     `json:"usersLast24h"`
	GamesLast24h      int     `json:"gamesLast24h"`
}

type AdminUserRow struct {
	User
	SavedGames int `json:"savedGames"`
}

type AdminUserListResult struct {
	Items      []AdminUserRow `json:"items"`
	TotalCount int            `json:"totalCount"`
}

type AdminGameRow struct {
	GameSummary
	OwnerName string `json:"ownerName"`
}

type AdminGameListResult struct {
	Items      []AdminGameRow `json:"items"`
	TotalCount int            `json:"totalCount"`
}

type AdminUpdateUserInput struct {
	Elo                   *int    `json:"elo,omitempty"`
	PlanTier              *string `json:"planTier,omitempty"`
	Role                  *string `json:"role,omitempty"`
	IsBanned              *bool   `json:"isBanned,omitempty"`
	AccountStatus         *string `json:"accountStatus,omitempty"`
	SuspendedUntil        *int64  `json:"suspendedUntil,omitempty"`
	RestrictionReason     *string `json:"restrictionReason,omitempty"`
	InternalNotes         *string `json:"internalNotes,omitempty"`
	AnalysisLimitOverride *int    `json:"analysisLimitOverride,omitempty"`
	StorageLimitOverride  *int64  `json:"storageLimitOverride,omitempty"`
	Reason                string  `json:"reason,omitempty"`
}
