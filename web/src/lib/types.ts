export type Language = "uz" | "en";

export type ScoreKind = "cp" | "mate";

export interface EngineScore {
  kind: ScoreKind;
  value: number;
}

export interface WDL {
  whiteWin: number;
  draw: number;
  blackWin: number;
}

export interface EngineLine {
  rank: number;
  depth: number;
  selDepth: number;
  score: EngineScore;
  wdl?: WDL;
  nodes: number;
  nps: number;
  timeMs: number;
  tbHits: number;
  pvUci: string[];
  pvSan?: string[];
}

export interface OpeningMatch {
  eco: string;
  name: string;
  nameUz: string;
  movesSan: string;
  plyDepth: number;
}

export interface TablebaseMove {
  uci: string;
  san: string;
  category: string;
  dtm?: number;
  dtz?: number;
}

export interface TablebaseResult {
  available: boolean;
  source: string;
  category: string;
  whiteCategory: string;
  dtm?: number;
  dtz?: number;
  checkmate: boolean;
  stalemate: boolean;
  bestMoves?: TablebaseMove[];
}

export interface TacticalMotif {
  type: string;
  labelEn: string;
  labelUz: string;
  squares?: string[];
}

export type MoveCategory =
  | "book"
  | "forced"
  | "brilliant"
  | "great"
  | "best"
  | "excellent"
  | "good"
  | "inaccuracy"
  | "mistake"
  | "blunder";

export interface MoveClassification {
  category: MoveCategory;
  symbol: string;
  winPercentBefore: number;
  winPercentAfter: number;
  winPercentLoss: number;
  evalDeltaCp: number;
  centipawnLoss: number;
  moveAccuracy: number;
  bestMoveUci?: string;
  bestMoveSan?: string;
}

export interface Explanation {
  headlineEn: string;
  headlineUz: string;
  summaryEn: string;
  summaryUz: string;
  pointsEn?: string[];
  pointsUz?: string[];
}

export interface AnalysisFrame {
  fen: string;
  sideToMove: "w" | "b";
  phase: "opening" | "middlegame" | "endgame";
  outcome: "ongoing" | "checkmate" | "stalemate" | "draw";
  winner?: "w" | "b";
  claimableDraw?: boolean;
  drawReason?: string;
  pieceCount: number;
  materialDiffCp: number;
  depth: number;
  selDepth: number;
  nodes: number;
  nps: number;
  timeMs: number;
  hashFull: number;
  tbHits: number;
  bestMoveUci?: string;
  bestMoveSan?: string;
  whiteWinPct: number;
  lines: EngineLine[];
  opening?: OpeningMatch;
  tablebase?: TablebaseResult;
  motifs?: TacticalMotif[];
  classification?: MoveClassification;
  explanation: Explanation;
  cached: boolean;
  deduplicated: boolean;
  final: boolean;
}

export interface CategoryCounts {
  book: number;
  forced: number;
  brilliant: number;
  great: number;
  best: number;
  excellent: number;
  good: number;
  inaccuracy: number;
  mistake: number;
  blunder: number;
}

export interface SideSummary {
  accuracy: number;
  acpl: number;
  counts: CategoryCounts;
}

export interface ReviewedPly {
  ply: number;
  moveNum: number;
  side: "w" | "b";
  uci: string;
  san: string;
  beforeFen: string;
  afterFen: string;
  phase: "opening" | "middlegame" | "endgame";
  outcome: "ongoing" | "checkmate" | "stalemate" | "draw";
  score: EngineScore;
  whiteWinPct: number;
  bestMoveUci?: string;
  bestMoveSan?: string;
  bestLineSan?: string[];
  replyMoveUci?: string;
  replyMoveSan?: string;
  classification: MoveClassification;
  motifs?: TacticalMotif[];
  explanation: Explanation;
}

export interface CriticalMoment {
  ply: number;
  moveNum: number;
  side: "w" | "b";
  san: string;
  category: MoveCategory;
  isPositive: boolean;
  swingPct: number;
  bestMove: string;
  summaryEn: string;
  summaryUz: string;
}

export interface ReviewResponse {
  headers: Record<string, string>;
  startFen: string;
  opening?: OpeningMatch;
  white: SideSummary;
  black: SideSummary;
  plies: ReviewedPly[];
  criticalMoments: CriticalMoment[];
  totalTimeMs: number;
  depth: number;
}

export interface ReviewStreamEvent {
  type: "start" | "ply" | "complete" | "error";
  headers?: Record<string, string>;
  startFen?: string;
  opening?: OpeningMatch;
  totalPlies?: number;
  completedPlies?: number;
  ply?: ReviewedPly;
  moment?: CriticalMoment;
  white?: SideSummary;
  black?: SideSummary;
  review?: ReviewResponse;
  error?: string;
}

export interface LiveReviewProgress {
  totalPlies: number;
  completedPlies: number;
  startFen: string;
  opening?: OpeningMatch;
  plies: ReviewedPly[];
  moments: CriticalMoment[];
  white: SideSummary | null;
  black: SideSummary | null;
  latestPly: ReviewedPly | null;
}

export interface ImportedGame {
  id: string;
  source: string;
  white: string;
  black: string;
  whiteRating?: number;
  blackRating?: number;
  result: string;
  timeControl?: string;
  opening?: string;
  date?: string;
  createdAtMs?: number;
  pgn: string;
}

export interface ImportedGamesPage {
  games: ImportedGame[];
  hasMore: boolean;
  nextCursor?: string;
}

export interface HealthResponse {
  status: string;
  engine: {
    name: string;
    author: string;
    threads: number;
    hashMb: number;
  };
  poolSize: number;
  poolBusy: number;
  poolHealthy: number;
  remoteTablebase: boolean;
  telegramBot?: string;
  serverTimeMs: number;
}

export interface GameSeat {
  name: string;
  elo?: number;
  connected: boolean;
}

export interface LobbyRoomEntry {
  code: string;
  creatorName: string;
  creatorUserId?: string;
  creatorElo?: number;
  creatorSide: "white" | "black";
  initialMs: number;
  incrementMs: number;
  timeLabel: string;
  createdAtMs: number;
}

export interface GameMoveRecord {
  ply: number;
  uci: string;
  san: string;
  from: string;
  to: string;
  fen: string;
}

export type GameStatus = "waiting" | "playing" | "finished";

export interface GameRoomSnapshot {
  code: string;
  status: GameStatus;
  fen: string;
  pgn: string;
  turn: "w" | "b";
  moves: GameMoveRecord[];
  initialMs: number;
  incrementMs: number;
  whiteTimeMs: number;
  blackTimeMs: number;
  clockRunning: boolean;
  white?: GameSeat;
  black?: GameSeat;
  result: string;
  winner?: "w" | "b";
  endReason?: string;
  drawOfferBy?: string;
  rematchBy?: string;
  spectatorCount: number;
  yourRole?: "white" | "black" | "spectator";
  serverTimeMs: number;
}

export interface CreateGameResponse {
  code: string;
  playerToken: string;
  role: "white" | "black";
  state: GameRoomSnapshot;
}

export interface JoinGameResponse {
  code: string;
  playerToken: string;
  role: "white" | "black" | "spectator";
  state: GameRoomSnapshot;
}

export interface MetricsSnapshot {
  uptimeSeconds: number;
  requestsTotal: number;
  activeAnalyses: number;
  cacheHits: number;
  cacheMisses: number;
  cacheHitRate: number;
  dedupHits: number;
  tablebaseHits: number;
  avgFirstFrameMs: number;
  avgCompletionMs: number;
  peakNps: number;
  poolSize: number;
  poolBusy: number;
  poolHealthy: number;
  engineRestarts: number;
  memoryAllocBytes: number;
  memorySysBytes: number;
  goroutines: number;
}

export interface MoveNode {
  ply: number;
  moveNum: number;
  side: "w" | "b";
  san: string;
  uci: string;
  from: string;
  to: string;
  beforeFen: string;
  afterFen: string;
}
