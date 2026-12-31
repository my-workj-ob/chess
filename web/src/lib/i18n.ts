import type { Language, MoveCategory } from "./types";

interface Labels {
  opening: string;
  middlegame: string;
  endgame: string;
  importBtn: string;
  reviewGameBtn: string;
  reviewing: string;
  engineRunning: string;
  enginePaused: string;
  connected: string;
  reconnecting: string;
  cached: string;
  dedup: string;
  tablebase: string;
  movesTab: string;
  reviewTab: string;
  criticalMoments: string;
  whiteAccuracy: string;
  blackAccuracy: string;
  acplLabel: string;
  categoryCol: string;
  whiteCol: string;
  blackCol: string;
  noMovesYet: string;
  playOrImportHint: string;
  flipBoard: string;
  resetBoard: string;
  copied: string;
  telemetryTitle: string;
  settingsTitle: string;
  targetDepth: string;
  multiPvCount: string;
  importModalTitle: string;
  pgnTab: string;
  fenTab: string;
  externalTab: string;
  presetsTab: string;
  loadPosition: string;
  loadGame: string;
  fetchGames: string;
  fetching: string;
  usernamePlaceholder: string;
  pgnPlaceholder: string;
  fenPlaceholder: string;
  showArrows: string;
  bestMove: string;
  poolWorkers: string;
  cacheHitRate: string;
  avgFirstFrame: string;
  peakNps: string;
  activeTasks: string;
  memoryUsage: string;
  threadsLabel: string;
  hashLabel: string;
  wShort: string;
  dShort: string;
  bShort: string;
  backToMainline: string;
  exploringVariation: string;
  invalidFenErr: string;
  invalidPgnErr: string;
  noGamesFound: string;
  cancel: string;
  close: string;
  firstMove: string;
  prevMove: string;
  nextMove: string;
  lastMove: string;
  toggleLang: string;
  evalGraphAria: string;
  modeAnalyze: string;
  modePlay: string;
  playFriendTitle: string;
  playFriendDesc: string;
  timeControlLabel: string;
  unlimitedTime: string;
  sideLabel: string;
  sideWhite: string;
  sideRandom: string;
  sideBlack: string;
  yourNamePlaceholder: string;
  createRoomBtn: string;
  creatingRoom: string;
  joinByCodeLabel: string;
  codePlaceholder: string;
  joinRoomBtn: string;
  waitingOpponent: string;
  shareTelegramBtn: string;
  copyInviteBtn: string;
  roomCodeLabel: string;
  resignBtn: string;
  confirmResignBtn: string;
  offerDrawBtn: string;
  drawOfferedLabel: string;
  acceptDrawBtn: string;
  declineDrawBtn: string;
  rematchBtn: string;
  rematchWaiting: string;
  rematchAccept: string;
  analyzeGameBtn: string;
  leaveRoomBtn: string;
  spectatorLabel: string;
  yourTurn: string;
  opponentTurn: string;
  roomNotFound: string;
  retryMoveBtn: string;
  coachTitle: string;
  winChanceLabel: string;
  accuracyDeltaLabel: string;
  gameOverTitle: string;
  youWonTitle: string;
  youLostTitle: string;
  drawTitle: string;
  analyzePromptQuestion: string;
  analyzeConfirmBtn: string;
  viewBoardBtn: string;
  movesShort: string;
  endReasons: Record<string, string>;
  categories: Record<MoveCategory, string>;
  tbVerdicts: Record<string, string>;
}

export const DICTIONARY: Record<Language, Labels> = {
  uz: {
    opening: "Ochilish",
    middlegame: "O'rta o'yin",
    endgame: "Yakuniy qism",
    importBtn: "Yuklash",
    reviewGameBtn: "To'liq tahlil",
    reviewing: "Ko'rib chiqilmoqda...",
    engineRunning: "Murabbiy",
    enginePaused: "O'chiq",
    connected: "Onlayn",
    reconnecting: "Ulanmoqda...",
    cached: "Tayyor",
    dedup: "Tayyor",
    tablebase: "Yakuniy natija",
    movesTab: "Yurishlar",
    reviewTab: "O'yin hisoboti",
    criticalMoments: "Muhim lahzalar",
    whiteAccuracy: "Oqlar aniqligi",
    blackAccuracy: "Qoralar aniqligi",
    acplLabel: "Xato",
    categoryCol: "Baho",
    whiteCol: "Oqlar",
    blackCol: "Qoralar",
    noMovesYet: "Hali yurish qilinmadi",
    playOrImportHint: "Doskada bemalol yurish qiling yoki Lichess / Chess.com o'yiningizni yuklang.",
    flipBoard: "Doskani aylantirish",
    resetBoard: "Doskani tozalash",
    copied: "Nusxalandi",
    telemetryTitle: "Murabbiy haqida",
    settingsTitle: "Sozlamalar",
    targetDepth: "Tahlil aniqligi",
    multiPvCount: "Tavsiya etiladigan variantlar soni",
    importModalTitle: "O'yin yoki holat yuklash",
    pgnTab: "O'yin matni",
    fenTab: "Doska holati",
    externalTab: "Lichess / Chess.com",
    presetsTab: "Mashhur o'yinlar",
    loadPosition: "Holatni ochish",
    loadGame: "O'yinni ochish",
    fetchGames: "O'yinlarni topish",
    fetching: "Qidirilmoqda...",
    usernamePlaceholder: "Foydalanuvchi nomi (masalan, MagnusCarlsen)",
    pgnPlaceholder: "O'yin matnini shu yerga qo'ying...",
    fenPlaceholder: "Doska kodini shu yerga kiriting...",
    showArrows: "Doskada yo'nalish strelkalarini ko'rsatish",
    bestMove: "Eng yaxshisi",
    poolWorkers: "Holat",
    cacheHitRate: "Tezlik",
    avgFirstFrame: "Javob vaqti",
    peakNps: "Quvvat",
    activeTasks: "Jarayon",
    memoryUsage: "Xotira",
    threadsLabel: "Oqim",
    hashLabel: "Xotira",
    wShort: "Oqlar",
    dShort: "Durang",
    bShort: "Qoralar",
    backToMainline: "Asosiy o'yinga qaytish",
    exploringVariation: "Boshqa variant sinab ko'rilmoqda",
    invalidFenErr: "Doska holati noto'g'ri kiritilgan",
    invalidPgnErr: "O'yin matni noto'g'ri formatda",
    noGamesFound: "Ochiq o'yinlar topilmadi",
    cancel: "Bekor qilish",
    close: "Yopish",
    firstMove: "Boshiga",
    prevMove: "Oldingi yurish",
    nextMove: "Keyingi yurish",
    lastMove: "Oxiriga",
    toggleLang: "Tilni almashtirish",
    evalGraphAria: "O'yin borishi grafigi",
    modeAnalyze: "Tahlil",
    modePlay: "O'ynash",
    playFriendTitle: "Do'st bilan jonli o'yin",
    playFriendDesc: "Xona yarating va havolani Telegramda do'stingizga yuboring — o'yin darhol boshlanadi.",
    timeControlLabel: "Vaqt",
    unlimitedTime: "Vaqtsiz",
    sideLabel: "Qaysi tomonda o'ynaysiz?",
    sideWhite: "Oqlar",
    sideRandom: "Tasodifiy",
    sideBlack: "Qoralar",
    yourNamePlaceholder: "Ismingiz (ixtiyoriy)",
    createRoomBtn: "O'yin xonasi ochish",
    creatingRoom: "Ochilmoqda...",
    joinByCodeLabel: "Do'stingiz bergan kod bilan kirish",
    codePlaceholder: "XONA KODI (M7K4Q2)",
    joinRoomBtn: "Kirish",
    waitingOpponent: "Do'stingiz kutilmoqda...",
    shareTelegramBtn: "Telegramda yuborish",
    copyInviteBtn: "Havola",
    roomCodeLabel: "Kod",
    resignBtn: "Taslim",
    confirmResignBtn: "Ishonchingiz komilmi?",
    offerDrawBtn: "Durang",
    drawOfferedLabel: "Raqib durang taklif qildi",
    acceptDrawBtn: "Roziman",
    declineDrawBtn: "Yo'q",
    rematchBtn: "Yana o'ynash",
    rematchWaiting: "Javob kutilmoqda...",
    rematchAccept: "Yana o'ynaymiz",
    analyzeGameBtn: "O'yinni tahlil qilish",
    leaveRoomBtn: "Chiqish",
    spectatorLabel: "Tomoshabin",
    yourTurn: "Sizning navbatingiz",
    opponentTurn: "Raqib o'ylamoqda",
    roomNotFound: "Bunday xona topilmadi yoki o'yin tugagan",
    retryMoveBtn: "Qayta urinib ko'rish",
    coachTitle: "Murabbiy izohi",
    winChanceLabel: "g'alaba imkoniyati",
    accuracyDeltaLabel: "Yo'qotish",
    gameOverTitle: "O'yin yakunlandi",
    youWonTitle: "Tabriklaymiz, yutdingiz!",
    youLostTitle: "Keyingi safar albatta yutasiz!",
    drawTitle: "Teng kurash — durang!",
    analyzePromptQuestion: "O'yiningizni birga ko'rib chiqib, kuchli yurishlar va xatolaringizni sodda qilib tushuntirib beraymi?",
    analyzeConfirmBtn: "Ha, tahlil qilish",
    viewBoardBtn: "Doskani ko'rish",
    movesShort: "yurish",
    endReasons: {
      checkmate: "Mat",
      stalemate: "Pat (durang)",
      timeout: "Vaqt tugadi",
      resign: "Taslim bo'ldi",
      draw_agreement: "Kelishuv asosida durang",
      repetition: "3 marta takrorlanish",
      fifty_move: "50 yurish qoidasi",
      insufficient_material: "Donalar yetarli emas",
      draw: "Durang",
    },
    categories: {
      book: "Nazariya",
      forced: "Majburiy",
      brilliant: "Ajoyib",
      great: "Yagona",
      best: "Eng yaxshi",
      excellent: "A'lo",
      good: "Yaxshi",
      inaccuracy: "Noaniqlik",
      mistake: "Xato",
      blunder: "Qo'pol xato",
    },
    tbVerdicts: {
      white_win: "Oqlar yutuqi",
      black_win: "Qoralar yutuqi",
      draw: "Durang",
    },
  },
  en: {
    opening: "Opening",
    middlegame: "Middlegame",
    endgame: "Endgame",
    importBtn: "Import",
    reviewGameBtn: "Full Review",
    reviewing: "Reviewing game...",
    engineRunning: "Coach",
    enginePaused: "Off",
    connected: "Online",
    reconnecting: "Connecting...",
    cached: "Ready",
    dedup: "Ready",
    tablebase: "Endgame",
    movesTab: "Moves",
    reviewTab: "Game Report",
    criticalMoments: "Key Moments",
    whiteAccuracy: "White Accuracy",
    blackAccuracy: "Black Accuracy",
    acplLabel: "Loss",
    categoryCol: "Rating",
    whiteCol: "White",
    blackCol: "Black",
    noMovesYet: "No moves played yet",
    playOrImportHint: "Make moves on the board or load your game from Lichess or Chess.com.",
    flipBoard: "Flip board",
    resetBoard: "Clear board",
    copied: "Copied",
    telemetryTitle: "About Coach",
    settingsTitle: "Settings",
    targetDepth: "Analysis precision",
    multiPvCount: "Suggested lines shown",
    importModalTitle: "Load Game or Position",
    pgnTab: "Game Text",
    fenTab: "Position",
    externalTab: "Lichess / Chess.com",
    presetsTab: "Famous Games",
    loadPosition: "Open Position",
    loadGame: "Open Game",
    fetchGames: "Find Games",
    fetching: "Searching...",
    usernamePlaceholder: "Username (e.g. DrNykterstein)",
    pgnPlaceholder: "Paste game moves here...",
    fenPlaceholder: "Paste position code here...",
    showArrows: "Show move arrows on board",
    bestMove: "Best move",
    poolWorkers: "Status",
    cacheHitRate: "Speed",
    avgFirstFrame: "Response",
    peakNps: "Strength",
    activeTasks: "Active",
    memoryUsage: "Memory",
    threadsLabel: "Threads",
    hashLabel: "Memory",
    wShort: "White",
    dShort: "Draw",
    bShort: "Black",
    backToMainline: "Back to Game",
    exploringVariation: "Trying another line",
    invalidFenErr: "Position code looks invalid",
    invalidPgnErr: "Game text format looks invalid",
    noGamesFound: "No public games found",
    cancel: "Cancel",
    close: "Close",
    firstMove: "Start",
    prevMove: "Previous move",
    nextMove: "Next move",
    lastMove: "End",
    toggleLang: "Toggle language",
    evalGraphAria: "Game flow graph",
    modeAnalyze: "Review",
    modePlay: "Play",
    playFriendTitle: "Play Live with a Friend",
    playFriendDesc: "Create a room and send the link on Telegram — start playing in seconds.",
    timeControlLabel: "Time",
    unlimitedTime: "Unlimited",
    sideLabel: "Choose your side",
    sideWhite: "White",
    sideRandom: "Random",
    sideBlack: "Black",
    yourNamePlaceholder: "Your name (optional)",
    createRoomBtn: "Create Game Room",
    creatingRoom: "Creating...",
    joinByCodeLabel: "Join with friend's code",
    codePlaceholder: "ROOM CODE (M7K4Q2)",
    joinRoomBtn: "Join",
    waitingOpponent: "Waiting for friend...",
    shareTelegramBtn: "Share in Telegram",
    copyInviteBtn: "Copy Link",
    roomCodeLabel: "Code",
    resignBtn: "Resign",
    confirmResignBtn: "Are you sure?",
    offerDrawBtn: "Draw",
    drawOfferedLabel: "Opponent offered a draw",
    acceptDrawBtn: "Accept",
    declineDrawBtn: "Decline",
    rematchBtn: "Play Again",
    rematchWaiting: "Waiting...",
    rematchAccept: "Play Again",
    analyzeGameBtn: "Review Game",
    leaveRoomBtn: "Leave",
    spectatorLabel: "Spectator",
    yourTurn: "Your turn",
    opponentTurn: "Opponent thinking",
    roomNotFound: "Room not found or already ended",
    retryMoveBtn: "Try Again",
    coachTitle: "Coach Note",
    winChanceLabel: "win chance",
    accuracyDeltaLabel: "Loss",
    gameOverTitle: "Game Over",
    youWonTitle: "Great win!",
    youLostTitle: "Good game — try again!",
    drawTitle: "Close match — draw!",
    analyzePromptQuestion: "Want to walk through your game together and see your best moves and mistakes simply explained?",
    analyzeConfirmBtn: "Yes, Review Game",
    viewBoardBtn: "View Board",
    movesShort: "moves",
    endReasons: {
      checkmate: "Checkmate",
      stalemate: "Stalemate",
      timeout: "Time out",
      resign: "Resignation",
      draw_agreement: "Draw by agreement",
      repetition: "Threefold repetition",
      fifty_move: "Fifty-move rule",
      insufficient_material: "Insufficient material",
      draw: "Draw",
    },
    categories: {
      book: "Book",
      forced: "Forced",
      brilliant: "Brilliant",
      great: "Great",
      best: "Best",
      excellent: "Excellent",
      good: "Good",
      inaccuracy: "Inaccuracy",
      mistake: "Mistake",
      blunder: "Blunder",
    },
    tbVerdicts: {
      white_win: "White wins",
      black_win: "Black wins",
      draw: "Draw",
    },
  },
};

export interface PresetItem {
  id: string;
  titleUz: string;
  titleEn: string;
  tagUz: string;
  tagEn: string;
  fen?: string;
  pgn?: string;
}

export const PRESET_ITEMS: PresetItem[] = [
  {
    id: "kasparov-topalov",
    titleUz: "Kasparov — Topalov (1999) — Asr partiyasi",
    titleEn: "Kasparov vs Topalov (1999) — Immortal",
    tagUz: "GM Partiya",
    tagEn: "GM Game",
    pgn: `[Event "Hoogovens Group A"]
[White "Garry Kasparov"]
[Black "Veselin Topalov"]
[Result "1-0"]

1. e4 d6 2. d4 Nf6 3. Nc3 g6 4. Be3 Bg7 5. Qd2 c6 6. f3 b5 7. Nge2 Nbd7 8. Bh6 Bxh6 9. Qxh6 Bb7 10. a3 e5 11. O-O-O Qe7 12. Kb1 a6 13. Nc1 O-O-O 14. Nb3 exd4 15. Rxd4 c5 16. Rd1 Nb6 17. g3 Kb8 18. Na5 Ba8 19. Bh3 d5 20. Qf4+ Ka7 21. Rhe1 d4 22. Nd5 Nbxd5 23. exd5 Qd6 24. Rxd4 cxd4 25. Re7+ Kb6 26. Qxd4+ Kxa5 27. b4+ Ka4 28. Qc3 Qxd5 29. Ra7 Bb7 30. Rxb7 Qc4 31. Qxf6 Kxa3 32. Qxa6+ Kxb4 33. c3+ Kxc3 34. Qa1+ Kd2 35. Qb2+ Kd1 36. Bf1 Rd2 37. Rd7 Rxd7 38. Bxc4 bxc4 39. Qxh8 Rd3 40. Qa8 c3 41. Qa4+ Ke1 42. f4 f5 43. Kc1 Rd2 44. Qa7 1-0`,
  },
  {
    id: "opera-game",
    titleUz: "Pol Morfi — Opera partiyasi (1858)",
    titleEn: "Paul Morphy — The Opera Game (1858)",
    tagUz: "Klassika",
    tagEn: "Classic",
    pgn: `[Event "Paris Opera"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`,
  },
  {
    id: "wac-001",
    titleUz: "Taktik zarba: Farzin qurbonligi (WAC #1)",
    titleEn: "Tactical Sacrifice: Queen Strike (WAC #1)",
    tagUz: "Taktika",
    tagEn: "Tactics",
    fen: "2rr3k/pp3pp1/1nnqbN1p/3pN3/2pP4/2P3Q1/PPB4P/R4RK1 w - - 0 1",
  },
  {
    id: "syzygy-endgame",
    titleUz: "Endshpil: Syzygy 7-donalik aniq baza",
    titleEn: "Endgame: Exact 7-Piece Syzygy Tablebase",
    tagUz: "Syzygy",
    tagEn: "Syzygy",
    fen: "8/1P6/8/8/8/7k/r7/1R4K1 w - - 0 1",
  },
];
