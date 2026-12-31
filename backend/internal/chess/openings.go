package chess

import (
	"strings"

	nc "github.com/notnil/chess"
)

type OpeningMatch struct {
	ECO      string `json:"eco"`
	Name     string `json:"name"`
	NameUZ   string `json:"nameUz"`
	MovesSAN string `json:"movesSan"`
	PlyDepth int    `json:"plyDepth"`
}

type openingEntry struct {
	eco    string
	name   string
	nameUZ string
	moves  []string
	fenKey string
}

var openingCatalog []openingEntry

func init() {
	rawEntries := []struct {
		eco    string
		name   string
		nameUZ string
		moves  string
	}{
		{"A00", "Grob's Attack", "Grob hujumi", "g4"},
		{"A04", "Reti Opening", "Reti debyuti", "Nf3"},
		{"A10", "English Opening", "Inglizcha boshlang'ich", "c4"},
		{"A20", "English Opening: Reversed Sicilian", "Inglizcha: Teskari Sitsiliya", "c4 e5"},
		{"A30", "English Opening: Symmetrical", "Inglizcha: Simmetrik variant", "c4 c5"},
		{"A40", "Queen's Pawn Game", "Farzin piyodasi yurishi", "d4"},
		{"A45", "Trompowsky Attack", "Trompovskiy hujumi", "d4 Nf6 Bg5"},
		{"A46", "London System", "London tizimi", "d4 Nf6 Nf3 d5 Bf4"},
		{"A56", "Benoni Defense", "Benoni himoyasi", "d4 Nf6 c4 c5 d5"},
		{"A57", "Benko Gambit", "Benko gambiti", "d4 Nf6 c4 c5 d5 b5"},
		{"A80", "Dutch Defense", "Gollandcha himoya", "d4 f5"},
		{"B00", "King's Pawn Game", "Shoh piyodasi yurishi", "e4"},
		{"B01", "Scandinavian Defense", "Skandinavcha himoya", "e4 d5"},
		{"B02", "Alekhine's Defense", "Alyoxin himoyasi", "e4 Nf6"},
		{"B06", "Modern Defense", "Zamonaviy himoya", "e4 g6"},
		{"B07", "Pirc Defense", "Pirs-Ufimtsev himoyasi", "e4 d6 d4 Nf6 Nc3 g6"},
		{"B10", "Caro-Kann Defense", "Karo-Kann himoyasi", "e4 c6"},
		{"B12", "Caro-Kann: Advance Variation", "Karo-Kann: Yopiq variant", "e4 c6 d4 d5 e5"},
		{"B13", "Caro-Kann: Exchange Variation", "Karo-Kann: Almashinuv varianti", "e4 c6 d4 d5 exd5 cxd5"},
		{"B18", "Caro-Kann: Classical Variation", "Karo-Kann: Klassik variant", "e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5"},
		{"B20", "Sicilian Defense", "Sitsiliya himoyasi", "e4 c5"},
		{"B22", "Sicilian: Alapin Variation", "Sitsiliya: Alapin varianti", "e4 c5 c3"},
		{"B23", "Sicilian: Closed Variation", "Sitsiliya: Yopiq variant", "e4 c5 Nc3"},
		{"B30", "Sicilian: Rossolimo Variation", "Sitsiliya: Rossolimo varianti", "e4 c5 Nf3 Nc6 Bb5"},
		{"B32", "Sicilian: Open", "Ochiq Sitsiliya", "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4"},
		{"B33", "Sicilian: Sveshnikov Variation", "Sitsiliya: Sveshnikov varianti", "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5"},
		{"B35", "Sicilian: Accelerated Dragon", "Sitsiliya: Tezlashtirilgan Ajdarho", "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6"},
		{"B56", "Sicilian: Classical Setup", "Sitsiliya: Klassik tuzilma", "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3"},
		{"B70", "Sicilian: Dragon Variation", "Sitsiliya: Ajdarho varianti", "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6"},
		{"B90", "Sicilian: Najdorf Variation", "Sitsiliya: Naydorf varianti", "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6"},
		{"C00", "French Defense", "Fransuzcha himoya", "e4 e6"},
		{"C02", "French: Advance Variation", "Fransuzcha: Yopiq variant", "e4 e6 d4 d5 e5"},
		{"C03", "French: Tarrasch Variation", "Fransuzcha: Tarrash varianti", "e4 e6 d4 d5 Nd2"},
		{"C11", "French: Classical Variation", "Fransuzcha: Klassik variant", "e4 e6 d4 d5 Nc3 Nf6"},
		{"C15", "French: Winawer Variation", "Fransuzcha: Vinaver varianti", "e4 e6 d4 d5 Nc3 Bb4"},
		{"C20", "King's Pawn: Open Game", "Ochiq debyutlar", "e4 e5"},
		{"C23", "Bishop's Opening", "Fil debyuti", "e4 e5 Bc4"},
		{"C25", "Vienna Game", "Vena partiyasi", "e4 e5 Nc3"},
		{"C29", "Vienna Gambit", "Vena gambiti", "e4 e5 Nc3 Nf6 f4"},
		{"C30", "King's Gambit", "Shoh gambiti", "e4 e5 f4"},
		{"C41", "Philidor Defense", "Filidor himoyasi", "e4 e5 Nf3 d6"},
		{"C42", "Petrov's Defense", "Rus partiyasi (Petrov)", "e4 e5 Nf3 Nf6"},
		{"C44", "Scotch Game", "Shotlandcha partiya", "e4 e5 Nf3 Nc6 d4"},
		{"C45", "Scotch Game: Main Line", "Shotlandcha partiya: Asosiy yo'l", "e4 e5 Nf3 Nc6 d4 exd4 Nxd4"},
		{"C47", "Four Knights Game", "To'rt ot debyuti", "e4 e5 Nf3 Nc6 Nc3 Nf6"},
		{"C50", "Italian Game", "Italyancha partiya", "e4 e5 Nf3 Nc6 Bc4"},
		{"C51", "Evans Gambit", "Evans gambiti", "e4 e5 Nf3 Nc6 Bc4 Bc5 b4"},
		{"C53", "Italian: Giuoco Piano", "Italyancha: Sokin o'yin", "e4 e5 Nf3 Nc6 Bc4 Bc5 c3"},
		{"C55", "Two Knights Defense", "Ikki ot himoyasi", "e4 e5 Nf3 Nc6 Bc4 Nf6"},
		{"C60", "Ruy Lopez (Spanish Game)", "Ispancha partiya (Ruy Lopez)", "e4 e5 Nf3 Nc6 Bb5"},
		{"C65", "Ruy Lopez: Berlin Defense", "Ispancha: Berlin himoyasi", "e4 e5 Nf3 Nc6 Bb5 Nf6"},
		{"C78", "Ruy Lopez: Morphy Defense", "Ispancha: Morfi himoyasi", "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O"},
		{"C88", "Ruy Lopez: Closed", "Ispancha: Yopiq variant", "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3"},
		{"D00", "London System", "London tizimi", "d4 d5 Bf4"},
		{"D06", "Queen's Gambit", "Farzin gambiti", "d4 d5 c4"},
		{"D10", "Slav Defense", "Slavyancha himoya", "d4 d5 c4 c6"},
		{"D20", "Queen's Gambit Accepted", "Qabul qilingan Farzin gambiti", "d4 d5 c4 dxc4"},
		{"D30", "Queen's Gambit Declined", "Rad etilgan Farzin gambiti", "d4 d5 c4 e6"},
		{"D37", "Queen's Gambit Declined: Classical", "Rad etilgan Farzin gambiti: Klassik", "d4 d5 c4 e6 Nc3 Nf6 Nf3"},
		{"D43", "Semi-Slav Defense", "Yarim Slavyancha himoya", "d4 d5 c4 c6 Nf3 Nf6 Nc3 e6"},
		{"D80", "Grunfeld Defense", "Gryunfeld himoyasi", "d4 Nf6 c4 g6 Nc3 d5"},
		{"E00", "Catalan Opening", "Kataloncha boshlang'ich", "d4 Nf6 c4 e6 g3"},
		{"E12", "Queen's Indian Defense", "Yangi Hindcha himoya", "d4 Nf6 c4 e6 Nf3 b6"},
		{"E20", "Nimzo-Indian Defense", "Nimtsovich himoyasi", "d4 Nf6 c4 e6 Nc3 Bb4"},
		{"E60", "King's Indian Defense", "Qadimgi Hindcha himoya", "d4 Nf6 c4 g6"},
		{"E90", "King's Indian: Classical", "Qadimgi Hindcha: Klassik", "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5"},
	}

	openingCatalog = make([]openingEntry, 0, len(rawEntries))
	sanNotation := nc.AlgebraicNotation{}
	for _, item := range rawEntries {
		tokens := strings.Fields(item.moves)
		g := nc.NewGame()
		valid := true
		for _, tok := range tokens {
			mv, err := sanNotation.Decode(g.Position(), tok)
			if err != nil {
				valid = false
				break
			}
			if err := g.Move(mv); err != nil {
				valid = false
				break
			}
		}
		if valid {
			openingCatalog = append(openingCatalog, openingEntry{
				eco:    item.eco,
				name:   item.name,
				nameUZ: item.nameUZ,
				moves:  tokens,
				fenKey: openingPositionKey(g.Position().String()),
			})
		}
	}
}

func openingPositionKey(fen string) string {
	fields := strings.Fields(strings.TrimSpace(fen))
	if len(fields) < 3 {
		return strings.TrimSpace(fen)
	}
	return strings.Join(fields[:3], " ")
}

func MatchOpeningByFEN(fen string) *OpeningMatch {
	key := openingPositionKey(fen)
	var best *openingEntry
	for i := range openingCatalog {
		if openingCatalog[i].fenKey == key {
			if best == nil || len(openingCatalog[i].moves) > len(best.moves) {
				best = &openingCatalog[i]
			}
		}
	}
	if best == nil {
		return nil
	}
	return &OpeningMatch{
		ECO:      best.eco,
		Name:     best.name,
		NameUZ:   best.nameUZ,
		MovesSAN: strings.Join(best.moves, " "),
		PlyDepth: len(best.moves),
	}
}

func MatchOpeningByMoves(sanMoves []string) *OpeningMatch {
	var best *openingEntry
	for i := range openingCatalog {
		entry := &openingCatalog[i]
		if len(entry.moves) > len(sanMoves) {
			continue
		}
		matched := true
		for j, m := range entry.moves {
			if sanMoves[j] != m {
				matched = false
				break
			}
		}
		if matched && (best == nil || len(entry.moves) > len(best.moves)) {
			best = entry
		}
	}
	if best == nil {
		return nil
	}
	return &OpeningMatch{
		ECO:      best.eco,
		Name:     best.name,
		NameUZ:   best.nameUZ,
		MovesSAN: strings.Join(best.moves, " "),
		PlyDepth: len(best.moves),
	}
}
