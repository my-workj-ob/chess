package storage

import "strings"

var defaultPlans = map[string]PlanLimits{
	"free": {
		Tier:                 "free",
		MaxSavedGames:        50000,
		MaxStorageBytes:      512 * 1024 * 1024,
		MaxAnalysisDepth:     26,
		MaxMonthlyAnalyses:   10000,
		MaxPGNImportBytes:    256 * 1024,
		AdvancedStatsEnabled: true,
		AIAnalysisEnabled:    true,
	},
	"pro": {
		Tier:                 "pro",
		MaxSavedGames:        250000,
		MaxStorageBytes:      2 * 1024 * 1024 * 1024,
		MaxAnalysisDepth:     30,
		MaxMonthlyAnalyses:   100000,
		MaxPGNImportBytes:    1024 * 1024,
		AdvancedStatsEnabled: true,
		AIAnalysisEnabled:    true,
	},
	"premium": {
		Tier:                 "premium",
		MaxSavedGames:        1000000,
		MaxStorageBytes:      10 * 1024 * 1024 * 1024,
		MaxAnalysisDepth:     36,
		MaxMonthlyAnalyses:   1000000,
		MaxPGNImportBytes:    4 * 1024 * 1024,
		AdvancedStatsEnabled: true,
		AIAnalysisEnabled:    true,
	},
}

func ResolvePlanLimits(tier string) PlanLimits {
	if limits, ok := defaultPlans[strings.ToLower(strings.TrimSpace(tier))]; ok {
		return limits
	}
	return defaultPlans["free"]
}
