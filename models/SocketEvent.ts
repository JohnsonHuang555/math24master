export enum SocketEvent {
  // f2e emit
  ErrorMessage = 'error-message',
  JoinRoom = 'join-room',
  LeaveRoom = 'leave-room',
  ReadyGame = 'ready-game',
  StartGame = 'start-game',
  RoomUpdate = 'room-update',
  SearchRooms = 'search-rooms',
  SubscribeLobby = 'subscribe-lobby',
  UnsubscribeLobby = 'unsubscribe-lobby',
  SendMessage = 'send-message',
  RemovePlayer = 'remove-player',
  // only multiple mode
  EditRoomName = 'edit-room-name',
  EditRoomSettings = 'edit-room-settings',
  CheckRoomPassword = 'check-room-password',

  // game event
  PlayCard = 'play-card',
  DrawCard = 'draw-card',
  DiscardCard = 'discard-card',
  SkipHand = 'skip-hand',
  UpdateScore = 'update-score',
  SelectCard = 'select-card',
  ReselectCard = 'reselect-card',
  BackCard = 'back-card',

  // bot events (f2e emit)：搶答模式加入電腦玩家
  AddBotToRoom = 'add-bot-to-room',

  // b2e emit
  JoinRoomSuccess = 'join-room-success',
  GetPlayerId = 'get-player-id',
  PlayCardResponse = 'play-card-response',
  GetRoomsResponse = 'get-rooms-response',
  GetMessage = 'get-message',
  RemovePlayerResponse = 'remove-play-response',
  PlayerLeaveRoom = 'player-leave-room', // 玩家在遊戲中離開房間
  NeedRoomPassword = 'need-room-password',
  GameOver = 'game-over',
  GameAborted = 'game-aborted',
  CountdownTimeResponse = 'countdown-time-response',

  // 斷線重連相關
  GetReconnectToken = 'get-reconnect-token',
  PlayerReconnect = 'player-reconnect',
  PlayerReconnectSuccess = 'player-reconnect-success',
  PlayerReconnectFailed = 'player-reconnect-failed',

  // ── 搶答模式 (Buzzer Mode) ──────────────────────────────────────
  // S→C
  BuzzerRoundStart = 'buzzer-round-start',
  BuzzerCountdown = 'buzzer-countdown',
  BuzzerOpen = 'buzzer-open',
  BuzzerBuzzInSuccess = 'buzzer-buzz-in-success',
  BuzzerBuzzInFailed = 'buzzer-buzz-in-failed',
  BuzzerRoundTimerPaused = 'buzzer-round-timer-paused',
  BuzzerRoundTimerResumed = 'buzzer-round-timer-resumed',
  BuzzerAnswerResult = 'buzzer-answer-result',
  BuzzerPlayerLocked = 'buzzer-player-locked',
  BuzzerPlayerUnlocked = 'buzzer-player-unlocked',
  BuzzerNoSolutionVoteUpdate = 'buzzer-no-solution-vote-update',
  BuzzerNoSolutionPassed = 'buzzer-no-solution-passed',
  BuzzerRoundTimeout = 'buzzer-round-timeout',
  BuzzerGameOver = 'buzzer-game-over',
  // C→S (and relayed S→C)
  BuzzerBuzzIn = 'buzzer-buzz-in',
  BuzzerSubmitAnswer = 'buzzer-submit-answer',
  BuzzerVoteNoSolution = 'buzzer-vote-no-solution',
  BuzzerSelectionUpdate = 'buzzer-selection-update',
  // 搶答畫面載入後向伺服器要目前這一題的狀態（重新整理、重連後補齊）
  BuzzerSync = 'buzzer-sync',
  // 同一位玩家在別的分頁或裝置接手，這個連線不再代表他
  SessionReplaced = 'session-replaced',

  // ── 快速配對 ──
  // C→S：找一間正在配對的房間加入，沒有就開一間新的
  QuickMatch = 'quick-match',
  // C→S：不等了，立即用電腦補位開局
  QuickMatchStartNow = 'quick-match-start-now',
  // S→C：配對倒數剩餘秒數
  QuickMatchCountdown = 'quick-match-countdown',
}
