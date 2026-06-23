const state = {
  sessionId: "",
  questionCount: 0,
  progress: 0,
  busy: false,
  authRequired: false,
  currentMysteryType: null,
  currentTitle: "",
  currentSurface: "",
  pendingAskJobId: "",
  builtinSoups: [],
  mode: "single",
  roomCode: "",
  playerId: "",
  playerToken: "",
  playerName: "",
  playerRole: "",
  roomId: "",
  roomStatus: "offline",
  roomPlayers: [],
  roomPlayerMap: new Map(),
  ws: null,
  wsReconnectTimer: null,
  supabaseUrl: "",
  supabaseAnonKey: "",
  supabaseClient: null,
  supabaseChannel: null,
  roomPollTimer: null,
  renderedMessageIds: new Set(),
  activeThinkingJobId: "",
  deepseekApiKey: localStorage.getItem("turtleSoupDeepSeekApiKey") || "",
  serverHasApiKey: false,
  importModel: "deepseek-v4-pro",
  askModel: "deepseek-v4-flash"
};

const MYSTERY_TYPE_INFO = {
  honkaku: {
    code: "honkaku",
    label: "本格",
    explanation: "本格汤的谜底遵守现实逻辑或题内明确给出的普通规则，玩家主要靠线索、因果和物理常识还原真相。"
  },
  henkaku: {
    code: "henkaku",
    label: "变格",
    explanation: "变格汤允许超自然、科幻、梦境、非现实身份或特殊世界观规则；玩家需要先盘出并接受这些特殊规则，再继续推理。"
  }
};

const PLAYER_THEMES = [
  ["#8df7ff", "#7667f0"],
  ["#f3d889", "#c47cff"],
  ["#65e4a3", "#2f80ed"],
  ["#ff9f7a", "#8b5cf6"],
  ["#7dd3fc", "#14b8a6"],
  ["#fda4af", "#6366f1"],
  ["#bef264", "#0f766e"],
  ["#fbbf24", "#db2777"],
  ["#a78bfa", "#2563eb"],
  ["#fb7185", "#f97316"]
];

const els = {
  authGate: document.querySelector("#authGate"),
  authForm: document.querySelector("#authForm"),
  accessPassword: document.querySelector("#accessPassword"),
  authError: document.querySelector("#authError"),
  appShell: document.querySelector(".app-shell"),
  drawerToggle: document.querySelector("#drawerToggle"),
  drawerCloseButton: document.querySelector("#drawerCloseButton"),
  configTitle: document.querySelector("#configTitle"),
  configText: document.querySelector("#configText"),
  apiKeyOpenButton: document.querySelector("#apiKeyOpenButton"),
  apiKeyModal: document.querySelector("#apiKeyModal"),
  apiKeyForm: document.querySelector("#apiKeyForm"),
  apiKeyInput: document.querySelector("#apiKeyInput"),
  apiKeyCloseButton: document.querySelector("#apiKeyCloseButton"),
  apiKeyClearButton: document.querySelector("#apiKeyClearButton"),
  statusDot: document.querySelector("#statusDot"),
  importForm: document.querySelector("#importForm"),
  sourceText: document.querySelector("#sourceText"),
  fileInput: document.querySelector("#fileInput"),
  fileName: document.querySelector("#fileName"),
  loadSampleButton: document.querySelector("#loadSampleButton"),
  builtinList: document.querySelector("#builtinList"),
  playerNameInput: document.querySelector("#playerNameInput"),
  roomCodeInput: document.querySelector("#roomCodeInput"),
  joinRoomButton: document.querySelector("#joinRoomButton"),
  createUploadRoomButton: document.querySelector("#createUploadRoomButton"),
  roomEntryHint: document.querySelector("#roomEntryHint"),
  resetGameButton: document.querySelector("#resetGameButton"),
  caseTitle: document.querySelector("#caseTitle"),
  caseTypeTag: document.querySelector("#caseTypeTag"),
  readerOpenButton: document.querySelector("#readerOpenButton"),
  roomBar: document.querySelector("#roomBar"),
  roomStatusText: document.querySelector("#roomStatusText"),
  playerList: document.querySelector("#playerList"),
  renamePlayerButton: document.querySelector("#renamePlayerButton"),
  renameForm: document.querySelector("#renameForm"),
  renameInput: document.querySelector("#renameInput"),
  renameCancelButton: document.querySelector("#renameCancelButton"),
  copyRoomCodeButton: document.querySelector("#copyRoomCodeButton"),
  roomCodeStat: document.querySelector("#roomCodeStat"),
  roomCodeValue: document.querySelector("#roomCodeValue"),
  surfaceBoard: document.querySelector("#surfaceBoard"),
  chatWrap: document.querySelector("#chatWrap"),
  chatForm: document.querySelector("#chatForm"),
  questionInput: document.querySelector("#questionInput"),
  chatSendButton: document.querySelector("#chatSendButton"),
  askHostButton: document.querySelector("#askHostButton"),
  mobileReader: document.querySelector("#mobileReader"),
  readerTitle: document.querySelector("#readerTitle"),
  readerSurfaceText: document.querySelector("#readerSurfaceText"),
  readerCloseButton: document.querySelector("#readerCloseButton"),
  readerAskFab: document.querySelector("#readerAskFab"),
  readerChatSheet: document.querySelector("#readerChatSheet"),
  readerChatClose: document.querySelector("#readerChatClose"),
  readerChatLog: document.querySelector("#readerChatLog"),
  readerChatForm: document.querySelector("#readerChatForm"),
  readerQuestionInput: document.querySelector("#readerQuestionInput"),
  questionCount: document.querySelector("#questionCount"),
  progressValue: document.querySelector("#progressValue"),
  openingVeil: document.querySelector("#openingVeil"),
  openingTitle: document.querySelector("#openingTitle"),
  typeInfoPopover: document.querySelector("#typeInfoPopover"),
  typeInfoClose: document.querySelector("#typeInfoClose"),
  typeInfoTitle: document.querySelector("#typeInfoTitle"),
  typeInfoText: document.querySelector("#typeInfoText"),
  messageTemplate: document.querySelector("#messageTemplate")
};

init();

async function init() {
  state.playerName = localStorage.getItem("turtleSoupPlayerName") || "";
  if (els.playerNameInput) {
    els.playerNameInput.value = state.playerName;
  }
  bindEvents();
  updateComposerMode();
  const config = await loadConfig();

  if (config.accessRequired && !config.authenticated) {
    showAuthGate();
    return;
  }

  hideAuthGate();
  await loadBuiltinSoups();
}

function bindEvents() {
  els.authForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    await submitAccessPassword();
  });

  els.apiKeyOpenButton?.addEventListener("click", () => {
    showApiKeyModal();
  });

  els.apiKeyCloseButton?.addEventListener("click", () => {
    hideApiKeyModal();
  });

  els.apiKeyForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    saveApiKey();
  });

  els.apiKeyClearButton?.addEventListener("click", () => {
    clearApiKey();
  });

  els.apiKeyModal?.addEventListener("click", (event) => {
    if (event.target === els.apiKeyModal) {
      hideApiKeyModal();
    }
  });

  els.drawerToggle.addEventListener("click", () => {
    setDrawerOpen(true);
  });

  els.drawerCloseButton.addEventListener("click", () => {
    setDrawerOpen(false);
  });

  els.fileInput.addEventListener("change", async () => {
    const file = els.fileInput.files?.[0];
    if (!file) return;
    els.fileName.textContent = file.name;
    els.sourceText.value = await file.text();
  });

  els.loadSampleButton.addEventListener("click", () => {
    els.sourceText.value = `标题：消失的晚餐

汤面：
小林回到家，发现桌上摆着两副碗筷，饭菜还是热的。
他的妻子不在家，手机放在餐桌上。
他看了一眼窗外，立刻报警说妻子已经死了。

汤底：
小林家住在高层。妻子原本在家等他吃晚饭，但她为了擦窗户爬到了窗外的空调外机附近。
小林回家时，看到窗外玻璃上有妻子手掌拖拽留下的痕迹，楼下地面也有异常围观。
桌上的饭菜说明妻子刚才还在屋内，手机还在桌上说明她不是主动离家。
小林意识到妻子从窗外坠楼死亡，所以报警。

关键事实：
1. 妻子不是主动离家。
2. 事故发生在窗外。
3. 小林通过窗户和楼下异常判断妻子死亡。
4. 饭菜和手机说明妻子刚刚还在家中。

误导点：
1. 不要把重点放在谋杀或毒药上。
2. 两副碗筷只是说明夫妻准备一起吃饭。

提示：
轻提示：小林看到的关键线索不在餐桌上。
中提示：他看向窗外后才判断妻子死亡。
强提示：妻子的死亡和高层住宅的窗户有关。`;
    els.fileName.textContent = "已载入示例汤";
  });

  els.builtinList.addEventListener("click", async (event) => {
    const typeButton = event.target.closest("[data-type-code]");
    if (typeButton) {
      showMysteryTypeInfo(typeButton.dataset.typeCode);
      return;
    }

    const roomButton = event.target.closest("[data-create-room-id]");
    if (roomButton) {
      await createBuiltinRoom(roomButton.dataset.createRoomId);
      return;
    }

    const button = event.target.closest("[data-builtin-id]");
    if (!button) return;
    await startBuiltinSoup(button.dataset.builtinId);
  });

  els.playerNameInput?.addEventListener("input", () => {
    state.playerName = els.playerNameInput.value.trim();
    localStorage.setItem("turtleSoupPlayerName", state.playerName);
  });

  els.roomCodeInput?.addEventListener("input", () => {
    els.roomCodeInput.value = normalizeRoomCode(els.roomCodeInput.value);
  });

  els.roomCodeInput?.addEventListener("keydown", async (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    await joinRoomFromInput();
  });

  els.joinRoomButton?.addEventListener("click", async () => {
    await joinRoomFromInput();
  });

  els.createUploadRoomButton?.addEventListener("click", async () => {
    await createUploadedRoom();
  });

  els.copyRoomCodeButton?.addEventListener("click", async () => {
    await copyRoomCode();
  });

  els.renamePlayerButton?.addEventListener("click", () => {
    openRenameForm();
  });

  els.renameForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    await renameCurrentPlayer(els.renameInput?.value || "");
  });

  els.renameCancelButton?.addEventListener("click", () => {
    closeRenameForm();
  });

  els.renameInput?.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeRenameForm();
    }
  });

  els.caseTypeTag?.addEventListener("click", () => {
    if (!state.currentMysteryType?.code) return;
    showMysteryTypeInfo(state.currentMysteryType.code);
  });

  els.readerOpenButton?.addEventListener("click", () => {
    openMobileReader();
  });

  els.readerCloseButton?.addEventListener("click", () => {
    closeMobileReader();
  });

  els.readerAskFab?.addEventListener("click", () => {
    openReaderChatSheet();
  });

  els.readerChatClose?.addEventListener("click", () => {
    closeReaderChatSheet();
  });

  els.typeInfoClose?.addEventListener("click", () => {
    hideMysteryTypeInfo();
  });

  els.typeInfoPopover?.addEventListener("click", (event) => {
    if (event.target === els.typeInfoPopover) {
      hideMysteryTypeInfo();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !els.typeInfoPopover?.hidden) {
      hideMysteryTypeInfo();
    }
  });

  els.resetGameButton.addEventListener("click", () => {
    resetGame();
  });

  els.importForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await startGame();
  });

  els.chatForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await sendComposerMessage("main");
  });

  els.askHostButton?.addEventListener("click", async () => {
    await sendQuestion("ask");
  });

  els.readerChatForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    await sendQuestion("ask", "reader");
  });

  document.querySelectorAll("[data-action]").forEach((button) => {
    button.addEventListener("click", async () => {
      const action = button.dataset.action;
      if (action === "hint") {
        els.questionInput.value = "给我一个提示";
      }
      if (action === "final") {
        els.questionInput.value = "我要提交最终答案：";
        els.questionInput.focus();
        return;
      }
      if (action === "reveal") {
        els.questionInput.value = "我放弃了，请揭晓汤底";
      }
      await sendQuestion(action);
    });
  });

  els.questionInput.addEventListener("input", () => {
    resizeQuestionInput();
  });

  els.readerQuestionInput?.addEventListener("input", () => {
    resizeQuestionInput(els.readerQuestionInput);
  });

  els.questionInput.addEventListener("keydown", async (event) => {
    if (event.key !== "Enter" || event.isComposing) return;

    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      insertQuestionInputNewline();
      return;
    }

    event.preventDefault();
    await sendComposerMessage("main");
  });

  els.readerQuestionInput?.addEventListener("keydown", async (event) => {
    if (event.key !== "Enter" || event.isComposing) return;

    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      insertQuestionInputNewline(els.readerQuestionInput);
      return;
    }

    event.preventDefault();
    await sendQuestion("ask", "reader");
  });

  document.querySelectorAll("[data-reader-action]").forEach((button) => {
    button.addEventListener("click", async () => {
      const action = button.dataset.readerAction;
      if (action === "hint") {
        els.readerQuestionInput.value = "给我一个提示";
      }
      if (action === "final") {
        els.readerQuestionInput.value = "我要提交最终答案：";
        els.readerQuestionInput.focus();
        resizeQuestionInput(els.readerQuestionInput);
        return;
      }
      if (action === "reveal") {
        els.readerQuestionInput.value = "我放弃了，请揭晓汤底";
      }
      resizeQuestionInput(els.readerQuestionInput);
      await sendQuestion(action, "reader");
    });
  });
}

async function submitAccessPassword() {
  const password = els.accessPassword.value.trim();
  if (!password) {
    els.authError.textContent = "请输入访问密码。";
    els.accessPassword.focus();
    return;
  }

  els.authError.textContent = "";
  els.authForm.querySelector("button").disabled = true;

  try {
    await api("/api/auth", { password });
    hideAuthGate();
    els.accessPassword.value = "";
    await loadConfig();
    await loadBuiltinSoups();
  } catch (error) {
    els.authError.textContent = error.message;
    els.accessPassword.focus();
  } finally {
    els.authForm.querySelector("button").disabled = false;
  }
}

function showAuthGate() {
  state.authRequired = true;
  els.authGate.hidden = false;
  window.setTimeout(() => els.accessPassword?.focus(), 30);
}

function hideAuthGate() {
  if (els.authGate) {
    els.authGate.hidden = true;
  }
}

function hasRuntimeApiKey() {
  return Boolean(state.deepseekApiKey || state.serverHasApiKey);
}

function showApiKeyModal() {
  if (!els.apiKeyModal) return;
  els.apiKeyInput.value = state.deepseekApiKey || "";
  els.apiKeyModal.hidden = false;
  window.setTimeout(() => els.apiKeyInput?.focus(), 30);
}

function hideApiKeyModal() {
  if (els.apiKeyModal) {
    els.apiKeyModal.hidden = true;
  }
}

function saveApiKey() {
  const value = (els.apiKeyInput?.value || "").trim();
  if (!value) {
    showToast("请先填写 DeepSeek API Key。");
    els.apiKeyInput?.focus();
    return;
  }
  state.deepseekApiKey = value;
  localStorage.setItem("turtleSoupDeepSeekApiKey", value);
  updateApiKeyStatus();
  hideApiKeyModal();
  showToast("API Key 已保存到当前浏览器。");
}

function clearApiKey() {
  state.deepseekApiKey = "";
  localStorage.removeItem("turtleSoupDeepSeekApiKey");
  if (els.apiKeyInput) {
    els.apiKeyInput.value = "";
  }
  updateApiKeyStatus();
  showToast("已清除当前浏览器保存的 API Key。");
}

function updateApiKeyStatus() {
  const hasBrowserKey = Boolean(state.deepseekApiKey);
  const ready = hasRuntimeApiKey();
  els.configTitle.textContent = ready ? "DeepSeek 已就绪" : "DeepSeek 未配置";
  els.configText.textContent = hasBrowserKey
    ? `Key 已保存在当前浏览器。导入建议 ${state.importModel}，问答使用 ${state.askModel}。`
    : state.serverHasApiKey
      ? `正在使用服务端 Key。导入建议 ${state.importModel}，问答使用 ${state.askModel}。`
      : `请填写使用者自己的 API Key。导入建议 ${state.importModel}，问答使用 ${state.askModel}。`;
  els.statusDot.className = `status-dot ${ready ? "ready" : "warn"}`;
  if (els.apiKeyOpenButton) {
    els.apiKeyOpenButton.textContent = hasBrowserKey ? "更换 API Key" : "设置 API Key";
  }
}

async function loadConfig() {
  try {
    const config = await api("/api/config");
    state.authRequired = Boolean(config.accessRequired);
    state.serverHasApiKey = Boolean(config.hasApiKey);
    state.importModel = config.importModel || state.importModel;
    state.askModel = config.askModel || state.askModel;
    state.supabaseUrl = config.supabase?.url || "";
    state.supabaseAnonKey = config.supabase?.anonKey || "";
    updateApiKeyStatus();
    if (!hasRuntimeApiKey()) {
      window.setTimeout(() => showApiKeyModal(), 120);
    }
    return config;
  } catch (error) {
    els.configTitle.textContent = "配置读取失败";
    els.configText.textContent = error.message;
    els.statusDot.className = "status-dot warn";
    return {};
  }
}

async function loadBuiltinSoups() {
  try {
    const data = await api("/api/builtin-soups");
    state.builtinSoups = data.soups || [];
    if (!data.soups?.length) {
      els.builtinList.innerHTML = `<button type="button" class="builtin-card" disabled>暂无内置汤</button>`;
      return;
    }

    els.builtinList.innerHTML = data.soups.map((soup) => {
      const mysteryType = normalizeMysteryType(soup.mysteryType);
      const typeTag = mysteryType
        ? `<button type="button" class="type-pill builtin-type-pill" data-type-code="${escapeHtml(mysteryType.code)}" aria-label="查看${escapeHtml(mysteryType.label)}说明">${escapeHtml(mysteryType.label)}</button>`
        : "";

      return `
        <div class="builtin-card-shell">
          <button type="button" class="builtin-card" data-builtin-id="${escapeHtml(soup.id)}">
            <span class="builtin-difficulty">${escapeHtml(soup.difficulty || "经典汤")}</span>
            <strong>《${escapeHtml(soup.title)}》</strong>
            <small>${escapeHtml(soup.summary || "")}</small>
          </button>
          <button type="button" class="room-create-button" data-create-room-id="${escapeHtml(soup.id)}">开房间</button>
          ${typeTag}
        </div>
      `;
    }).join("");
  } catch (error) {
    els.builtinList.innerHTML = `<button type="button" class="builtin-card" disabled>内置汤读取失败</button>`;
  }
}

async function startGame() {
  leaveRoomConnection();
  const sourceText = els.sourceText.value.trim();
  if (!sourceText) {
    showToast("请先上传或粘贴一份包含汤面和汤底的文本。");
    return;
  }

  setBusy(true);
  showToast("正在疏通汤底逻辑，生成案件主持卡...");
  try {
    const data = await api("/api/start", { sourceText });
    await playOpeningAnimation(data);
    handleGameStart(data);
  } catch (error) {
    showToast(error.message);
  } finally {
    setBusy(false);
  }
}

async function startBuiltinSoup(id) {
  leaveRoomConnection();
  setBusy(true);
  showToast("正在读取固有汤主持卡...");
  try {
    const data = await api("/api/start-builtin", { id });
    await playOpeningAnimation(data);
    handleGameStart(data);
    els.fileName.textContent = `固定汤：${data.title}`;
  } catch (error) {
    showToast(error.message);
  } finally {
    setBusy(false);
  }
}

async function createBuiltinRoom(id) {
  setBusy(true);
  showToast("正在创建多人房间...");
  try {
    const room = await api("/api/rooms", {
      soup_id: id,
      display_name: getPlayerName("房主")
    });
    await enterRoom(room, { isNewRoom: true });
  } catch (error) {
    showToast(error.message);
  } finally {
    setBusy(false);
  }
}

async function createUploadedRoom() {
  const sourceText = els.sourceText.value.trim();
  if (!sourceText) {
    showToast("请先上传或粘贴一份包含汤面和汤底的文本。");
    return;
  }

  setBusy(true);
  showToast("正在把上传文本整理成多人房间...");
  try {
    const soup = await api("/api/soups/upload", {
      source_text: sourceText,
      difficulty: "自定义汤",
      mystery_type: "honkaku",
      tags: ["自定义"]
    });
    const room = await api("/api/rooms", {
      soup_id: soup.id,
      display_name: getPlayerName("房主")
    });
    await enterRoom(room, { isNewRoom: true });
    els.fileName.textContent = `多人房间：${soup.title}`;
  } catch (error) {
    showToast(error.message);
  } finally {
    setBusy(false);
  }
}

async function joinRoomFromInput() {
  const roomCode = normalizeRoomCode(els.roomCodeInput?.value || "");
  if (!roomCode) {
    showToast("请输入房间码。");
    els.roomCodeInput?.focus();
    return;
  }

  setBusy(true);
  showToast("正在加入多人房间...");
  try {
    const room = await api(`/api/rooms/${encodeURIComponent(roomCode)}/join`, {
      display_name: getPlayerName("玩家")
    });
    await enterRoom(room, { isNewRoom: false });
  } catch (error) {
    showToast(error.message);
  } finally {
    setBusy(false);
  }
}

async function enterRoom(room, { isNewRoom }) {
  const roomCode = room.room_code || room.roomCode;
  const playerToken = room.player_token || room.playerToken;
  state.mode = "room";
  state.sessionId = "";
  state.roomCode = roomCode;
  state.playerToken = playerToken;
  state.roomId = room.room_id || room.roomId || "";
  state.playerId = room.player_id || room.playerId || "";
  state.playerRole = room.role || "player";
  state.renderedMessageIds = new Set();
  state.activeThinkingJobId = "";
  state.pendingAskJobId = "";

  const snapshot = await api(`/api/rooms/${encodeURIComponent(roomCode)}/snapshot?player_token=${encodeURIComponent(playerToken)}`);
  await playOpeningAnimation({ title: snapshot.soup?.title || "多人房间" });
  handleRoomSnapshot(snapshot, { isNewRoom });
  connectRoomSocket();
  showToast(isNewRoom ? `房间已创建：${roomCode}` : `已加入房间：${roomCode}`);
}

function getPlayerName(fallback) {
  const name = (els.playerNameInput?.value || state.playerName || "").trim();
  const finalName = name || fallback;
  state.playerName = finalName;
  localStorage.setItem("turtleSoupPlayerName", finalName);
  if (els.playerNameInput) {
    els.playerNameInput.value = finalName;
  }
  return finalName;
}

function normalizeRoomCode(value) {
  return String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
}

function handleGameStart(data) {
  leaveRoomConnection();
  state.mode = "single";
  state.sessionId = data.sessionId;
  state.questionCount = 0;
  state.progress = 0;
  state.currentTitle = data.title || "未命名海龟汤";
  state.currentSurface = data.surface || "";

  els.caseTitle.textContent = state.currentTitle;
  setCaseType(data.mysteryType);
  els.surfaceBoard.innerHTML = `<div class="board-lines" aria-hidden="true"></div><p>${escapeHtml(state.currentSurface)}</p>`;
  els.chatWrap.innerHTML = "";
  syncMobileReader();
  appendMessage("assistant", "主持人", `《${state.currentTitle}》已开局。\n\n${surfaceLocationText()}\n你可以开始提问了，尽量问能用“是 / 否 / 是也不是 / 无关 / 部分正确”判断的问题。`);
  updateStats();
  updateComposerMode();
  setPlaying(true);
  if (isMobileLayout()) {
    openMobileReader();
  }
  showToast(data.source === "builtin" ? "固定汤已开局，汤底已藏入后端会话。" : "开局成功，汤底已藏入后端会话。");
}

function handleRoomSnapshot(snapshot, { isNewRoom = false } = {}) {
  const soup = snapshot.soup || {};
  state.roomId = snapshot.room_id || snapshot.roomId || state.roomId;
  state.questionCount = 0;
  state.progress = 0;
  state.currentTitle = soup.title || "未命名海龟汤";
  state.currentSurface = soup.surface || "";
  state.currentMysteryType = normalizeMysteryType(soup.mysteryType || soup.mystery_type);

  els.caseTitle.textContent = state.currentTitle;
  setCaseType(state.currentMysteryType);
  els.surfaceBoard.innerHTML = `<div class="board-lines" aria-hidden="true"></div><p>${escapeHtml(state.currentSurface)}</p>`;
  els.chatWrap.innerHTML = "";
  syncMobileReader();
  renderRoomChrome(snapshot);

  if (snapshot.messages?.length) {
    snapshot.messages.forEach((message) => renderServerMessage(message));
  } else {
    appendMessage("assistant", "主持人", `《${state.currentTitle}》多人房间已开启。\n\n房间码：${state.roomCode}\n把房间码发给朋友，他们输入后就能加入同一局。\n\n多人房间里直接输入是玩家聊天；需要提问时输入“@主持人 问题”，或点击“@主持”按钮。`);
  }

  if (snapshot.current_job_id) {
    state.activeThinkingJobId = snapshot.current_job_id;
    showThinkingIndicator(els.chatWrap);
    if (els.readerChatLog) {
      showThinkingIndicator(els.readerChatLog);
    }
    setBusy(true);
  }

  updateRoomStatsFromMessages(snapshot.messages || []);
  updateComposerMode();
  setPlaying(true);
  if (isMobileLayout()) {
    openMobileReader();
  }
  if (isNewRoom && els.roomCodeInput) {
    els.roomCodeInput.value = state.roomCode;
  }
}

function renderRoomChrome(snapshot = {}) {
  if (els.roomBar) {
    els.roomBar.hidden = state.mode !== "room";
  }
  if (state.mode !== "room") {
    closeRenameForm();
  }
  if (els.roomCodeStat) {
    els.roomCodeStat.hidden = state.mode !== "room";
  }
  if (els.roomCodeValue) {
    els.roomCodeValue.textContent = state.roomCode || "------";
  }
  if (els.roomStatusText) {
    const statusLabel = state.roomStatus === "online" ? "同步中" : "正在连接";
    els.roomStatusText.textContent = state.roomCode ? `房间 ${state.roomCode} · ${statusLabel}` : "未进入多人房间";
  }
  renderPlayerList(Array.isArray(snapshot.players) ? snapshot.players : state.roomPlayers);
}

function renderPlayerList(players) {
  if (!els.playerList) return;
  updateRoomPlayerDirectory(players);
  if (!state.roomPlayers.length) {
    els.playerList.innerHTML = `<span class="player-chip muted">等待玩家</span>`;
    return;
  }

  els.playerList.innerHTML = state.roomPlayers.map((player) => {
    const playerId = player.id;
    const me = playerId === state.playerId ? " · 我" : "";
    const role = player.role === "owner" ? "房主" : "玩家";
    const online = player.isOnline ? "online" : "offline";
    return `<span class="player-chip ${online}" style="${playerStyleVars(player)}" data-avatar="${escapeHtml(playerAvatar(player.displayName, role))}">${escapeHtml(player.displayName)}<small>${role}${me}</small></span>`;
  }).join("");
}

function updateRoomPlayerDirectory(players = []) {
  state.roomPlayers = players.map((player, index) => {
    const id = normalizePlayerId(player);
    const role = player.role === "owner" ? "owner" : "player";
    const fallback = role === "owner" ? "房主" : "玩家";
    const displayName = normalizePlayerName(player, fallback);
    return {
      ...player,
      id,
      key: id || `name:${displayName}`,
      displayName,
      display_name: displayName,
      role,
      isOnline: Boolean(player.is_online ?? player.isOnline),
      colorIndex: index % PLAYER_THEMES.length
    };
  });

  state.roomPlayerMap = new Map();
  state.roomPlayers.forEach((player) => {
    state.roomPlayerMap.set(player.key, player);
    if (player.id) {
      state.roomPlayerMap.set(player.id, player);
    }
    if (player.displayName) {
      state.roomPlayerMap.set(`name:${player.displayName}`, player);
    }
  });
}

function normalizePlayerId(player = {}) {
  return String(player.id || player.player_id || player.playerId || "").trim();
}

function normalizePlayerName(player = {}, fallback = "玩家") {
  return String(player.display_name || player.displayName || player.name || fallback).trim() || fallback;
}

function updateRoomStatsFromMessages(messages) {
  const playerQuestions = messages.filter((message) => message.role === "player" && message.action !== "chat").length;
  state.questionCount = playerQuestions;
  const hostResults = messages
    .filter((message) => message.role === "host" && message.decision)
    .map((message) => message.meta?.completionRate || message.meta?.completion_rate || 0);
  state.progress = Math.max(0, ...hostResults, state.progress);
  updateStats();
}

function playerStyleVars(player = {}) {
  const [from, to] = Number.isInteger(player.colorIndex)
    ? playerThemeByIndex(player.colorIndex)
    : playerTheme(player.id || player.player_id || player.display_name || player.displayName || "player");
  return `--avatar-from:${from};--avatar-to:${to};--avatar-glow:${hexToRgba(from, 0.34)};--bubble-from:${hexToRgba(from, 0.88)};--bubble-to:${hexToRgba(to, 0.9)};`;
}

function playerThemeByIndex(index) {
  const safeIndex = ((Number(index) || 0) % PLAYER_THEMES.length + PLAYER_THEMES.length) % PLAYER_THEMES.length;
  return PLAYER_THEMES[safeIndex];
}

function playerTheme(key) {
  const text = String(key || "player");
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
  }
  return PLAYER_THEMES[hash % PLAYER_THEMES.length];
}

function playerAvatar(name, fallback = "玩") {
  const text = String(name || fallback || "玩").trim();
  const match = text.match(/[\p{L}\p{N}]/u);
  return (match ? match[0] : String(fallback || "玩")[0] || "玩").toUpperCase();
}

function hexToRgba(hex, alpha) {
  const value = String(hex || "#8df7ff").replace("#", "");
  const full = value.length === 3
    ? value.split("").map((part) => part + part).join("")
    : value.padEnd(6, "0").slice(0, 6);
  const number = Number.parseInt(full, 16);
  const red = (number >> 16) & 255;
  const green = (number >> 8) & 255;
  const blue = number & 255;
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

function connectRoomSocket() {
  leaveRoomConnection({ keepRoomState: true });
  if (!state.roomCode || !state.playerToken) return;

  if (state.supabaseUrl && state.supabaseAnonKey && state.roomId) {
    connectSupabaseRealtime();
    return;
  }

  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(`${protocol}//${window.location.host}/ws/rooms/${encodeURIComponent(state.roomCode)}?player_token=${encodeURIComponent(state.playerToken)}`);
  state.ws = socket;
  state.roomStatus = "connecting";
  renderRoomChrome();

  socket.addEventListener("open", () => {
    state.roomStatus = "online";
    renderRoomChrome();
  });

  socket.addEventListener("message", (event) => {
    handleRoomEvent(event.data);
  });

  socket.addEventListener("close", () => {
    if (state.ws !== socket) return;
    state.roomStatus = "offline";
    renderRoomChrome();
    if (state.mode === "room" && state.roomCode && state.playerToken) {
      window.clearTimeout(state.wsReconnectTimer);
      state.wsReconnectTimer = window.setTimeout(() => connectRoomSocket(), 1800);
    }
  });

  socket.addEventListener("error", () => {
    state.roomStatus = "offline";
    renderRoomChrome();
  });
}

async function connectSupabaseRealtime() {
  state.roomStatus = "connecting";
  renderRoomChrome();

  try {
    if (!state.supabaseClient) {
      const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
      state.supabaseClient = createClient(state.supabaseUrl, state.supabaseAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      });
    }

    const channel = state.supabaseClient
      .channel(`room-${state.roomId}-${state.playerId || "guest"}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `room_id=eq.${state.roomId}` }, () => {
        removeThinkingIndicator(null, els.chatWrap);
        removeThinkingIndicator(null, els.readerChatLog);
        refreshRoomSnapshotQuietly();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "room_players", filter: `room_id=eq.${state.roomId}` }, () => {
        refreshRoomSnapshotQuietly();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "ask_jobs", filter: `room_id=eq.${state.roomId}` }, (payload) => {
        const job = payload.new || {};
        if (job.status === "running") {
          state.activeThinkingJobId = job.id || "";
          showThinkingIndicator(els.chatWrap);
          if (els.readerChatLog) {
            showThinkingIndicator(els.readerChatLog);
          }
        }
        if (job.status === "done" || job.status === "error") {
          state.activeThinkingJobId = "";
          removeThinkingIndicator(null, els.chatWrap);
          removeThinkingIndicator(null, els.readerChatLog);
          refreshRoomSnapshotQuietly();
        }
      })
      .subscribe((status) => {
        state.roomStatus = status === "SUBSCRIBED" ? "online" : "connecting";
        renderRoomChrome();
      });

    state.supabaseChannel = channel;
    state.roomPollTimer = window.setInterval(() => refreshRoomSnapshotQuietly(), 4000);
  } catch (error) {
    state.roomStatus = "offline";
    renderRoomChrome();
    state.roomPollTimer = window.setInterval(() => refreshRoomSnapshotQuietly(), 3000);
    showToast("实时同步连接失败，已切换为轮询同步。");
  }
}

function handleRoomEvent(rawData) {
  let packet;
  try {
    packet = JSON.parse(rawData);
  } catch (error) {
    return;
  }

  const payload = packet.payload || {};
  if (packet.event === "message.created" && payload.message) {
    if (payload.message.role === "host") {
      removeThinkingIndicator(null, els.chatWrap);
      removeThinkingIndicator(null, els.readerChatLog);
    }
    renderServerMessage(payload.message);
    return;
  }

  if (packet.event === "host.thinking") {
    state.activeThinkingJobId = payload.job_id || "";
    showThinkingIndicator(els.chatWrap);
    if (els.readerChatLog) {
      showThinkingIndicator(els.readerChatLog);
    }
    setBusy(true);
    return;
  }

  if (packet.event === "job.done") {
    state.pendingAskJobId = "";
    state.activeThinkingJobId = "";
    removeThinkingIndicator(null, els.chatWrap);
    removeThinkingIndicator(null, els.readerChatLog);
    updateStatsFromHostResult(payload.result || {});
    setBusy(false);
    return;
  }

  if (packet.event === "job.error") {
    state.pendingAskJobId = "";
    state.activeThinkingJobId = "";
    removeThinkingIndicator(null, els.chatWrap);
    removeThinkingIndicator(null, els.readerChatLog);
    appendMessage("assistant", "系统", formatRequestError(new Error(payload.error || "主持任务失败")));
    setBusy(false);
    return;
  }

  if (packet.event?.startsWith("room.")) {
    refreshRoomSnapshotQuietly();
  }
}

async function refreshRoomSnapshotQuietly() {
  if (state.mode !== "room" || !state.roomCode || !state.playerToken) return;
  try {
    const snapshot = await api(`/api/rooms/${encodeURIComponent(state.roomCode)}/snapshot?player_token=${encodeURIComponent(state.playerToken)}`);
    renderRoomChrome(snapshot);
    (snapshot.messages || []).forEach((message) => renderServerMessage(message));
    updateRoomStatsFromMessages(snapshot.messages || []);
  } catch (error) {
    if (els.roomStatusText) {
      els.roomStatusText.textContent = `房间 ${state.roomCode} · 同步失败`;
    }
  }
}

function renderServerMessage(message) {
  const messageId = String(message.id || "");
  if (messageId && state.renderedMessageIds.has(messageId)) return;
  if (messageId) {
    state.renderedMessageIds.add(messageId);
  }

  const isPlayer = message.role === "player";
  const isChat = message.action === "chat";
  const role = isPlayer ? "user" : "assistant";
  const meta = isPlayer
    ? (isChat ? (message.display_name || "玩家") : `${message.display_name || "玩家"} 向主持人`)
    : decisionLabel(message.decision || "unknown", false);
  appendMessage(role, meta, message.content || "", {
    messageId,
    kind: isChat ? "chat" : message.action,
    playerId: message.player_id || message.playerId || "",
    playerName: message.display_name || message.displayName || "玩家"
  });
  if (isPlayer && !isChat) {
    state.questionCount += 1;
    updateStats();
  }
}

function updateStatsFromHostResult(result) {
  if (typeof result.completion_rate === "number") {
    state.progress = Math.max(state.progress, result.completion_rate);
  }
  if (typeof result.completionRate === "number") {
    state.progress = Math.max(state.progress, result.completionRate);
  }
  updateStats();
}

function leaveRoomConnection(options = {}) {
  window.clearTimeout(state.wsReconnectTimer);
  state.wsReconnectTimer = null;
  window.clearInterval(state.roomPollTimer);
  state.roomPollTimer = null;
  if (state.ws) {
    const socket = state.ws;
    state.ws = null;
    socket.close();
  }
  if (state.supabaseChannel && state.supabaseClient) {
    state.supabaseClient.removeChannel(state.supabaseChannel);
    state.supabaseChannel = null;
  }
  state.roomStatus = "offline";
  if (!options.keepRoomState) {
    state.mode = "single";
    state.roomCode = "";
    state.roomId = "";
    state.playerId = "";
    state.playerToken = "";
    state.playerRole = "";
    state.roomPlayers = [];
    state.roomPlayerMap = new Map();
    state.renderedMessageIds = new Set();
    if (els.roomBar) els.roomBar.hidden = true;
    if (els.roomCodeStat) els.roomCodeStat.hidden = true;
  }
}

async function copyRoomCode() {
  if (!state.roomCode) return;
  try {
    await navigator.clipboard.writeText(state.roomCode);
    showToast(`房间码已复制：${state.roomCode}`);
  } catch (error) {
    showToast(`房间码：${state.roomCode}`);
  }
}

function currentPlayerDisplayName() {
  const currentPlayer = state.roomPlayerMap.get(state.playerId);
  return currentPlayer?.displayName || state.playerName || "";
}

function openRenameForm() {
  if (state.mode !== "room" || !state.roomCode || !state.playerToken) {
    showToast("请先进入多人房间。");
    return;
  }
  if (!els.renameForm || !els.renameInput) return;
  els.renameInput.value = currentPlayerDisplayName();
  els.renameForm.hidden = false;
  els.renamePlayerButton?.setAttribute("aria-expanded", "true");
  requestAnimationFrame(() => {
    els.renameInput?.focus();
    els.renameInput?.select();
  });
}

function closeRenameForm() {
  if (els.renameForm) {
    els.renameForm.hidden = true;
  }
  els.renamePlayerButton?.setAttribute("aria-expanded", "false");
}

async function renameCurrentPlayer(nextName = "") {
  if (state.mode !== "room" || !state.roomCode || !state.playerToken) {
    showToast("请先进入多人房间。");
    return;
  }

  const currentName = currentPlayerDisplayName();

  const displayName = String(nextName).trim().slice(0, 20);
  if (!displayName) {
    showToast("昵称不能为空。");
    els.renameInput?.focus();
    return;
  }
  if (displayName === currentName) {
    closeRenameForm();
    return;
  }

  try {
    const player = await api(`/api/rooms/${encodeURIComponent(state.roomCode)}/rename`, {
      player_token: state.playerToken,
      display_name: displayName
    });
    state.playerName = player.display_name || player.displayName || displayName;
    localStorage.setItem("turtleSoupPlayerName", state.playerName);
    if (els.playerNameInput) {
      els.playerNameInput.value = state.playerName;
    }
    await refreshRoomSnapshotQuietly();
    closeRenameForm();
    showToast(`昵称已改为：${state.playerName}`);
  } catch (error) {
    showToast(`改名失败：${error.message}`);
  }
}

function surfaceLocationText() {
  if (isMobileLayout()) {
    return "汤面在对话上方的星图区域，可以单独滚动查看。";
  }

  return "汤面在左侧星图区域，可以单独滚动查看。";
}

function isMobileLayout() {
  return window.matchMedia("(max-width: 900px)").matches;
}

function hasActiveGame() {
  return Boolean(state.sessionId || (state.mode === "room" && state.roomCode && state.playerToken));
}

function syncMobileReader() {
  if (!els.mobileReader) return;
  els.readerTitle.textContent = `《${state.currentTitle || "汤面"}》`;
  els.readerSurfaceText.textContent = state.currentSurface || "汤面还没有展开。";
  els.readerChatLog.innerHTML = "";
  els.readerQuestionInput.value = "";
  resizeQuestionInput(els.readerQuestionInput);
  closeReaderChatSheet();
}

function openMobileReader() {
  if (!els.mobileReader || !hasActiveGame() || !isMobileLayout()) return;
  els.mobileReader.hidden = false;
  els.mobileReader.setAttribute("aria-hidden", "false");
  document.body.classList.add("reader-active");
}

function closeMobileReader() {
  if (!els.mobileReader) return;
  closeReaderChatSheet();
  els.mobileReader.hidden = true;
  els.mobileReader.setAttribute("aria-hidden", "true");
  document.body.classList.remove("reader-active");
}

function openReaderChatSheet() {
  if (!els.readerChatSheet) return;
  els.readerChatSheet.hidden = false;
  els.readerAskFab?.setAttribute("aria-expanded", "true");
  window.setTimeout(() => els.readerQuestionInput?.focus(), 20);
}

function closeReaderChatSheet() {
  if (!els.readerChatSheet) return;
  els.readerChatSheet.hidden = true;
  els.readerAskFab?.setAttribute("aria-expanded", "false");
}

function playOpeningAnimation(data) {
  if (!els.openingVeil || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return Promise.resolve();
  }

  els.openingTitle.textContent = `《${data.title || "未命名海龟汤"}》`;
  els.openingVeil.classList.remove("closing");
  els.openingVeil.classList.add("is-active");
  els.openingVeil.setAttribute("aria-hidden", "false");

  return new Promise((resolve) => {
    window.setTimeout(() => {
      els.openingVeil.classList.add("closing");
    }, 1080);

    window.setTimeout(() => {
      els.openingVeil.classList.remove("is-active", "closing");
      els.openingVeil.setAttribute("aria-hidden", "true");
      resolve();
    }, 1380);
  });
}

async function sendComposerMessage(source = "main") {
  if (source !== "main" || state.mode !== "room") {
    await sendQuestion("ask", source);
    return;
  }

  if (!hasActiveGame()) {
    showToast("请先导入一份海龟汤。");
    return;
  }

  const rawText = els.questionInput.value.trim();
  if (!rawText) {
    showToast("请输入聊天内容或要问主持人的问题。");
    return;
  }

  const hostQuestion = extractHostMention(rawText);
  if (hostQuestion) {
    await sendQuestion("ask", source, { question: hostQuestion });
    return;
  }

  await sendRoomChat(rawText);
}

async function sendRoomChat(content) {
  if (state.mode !== "room" || !state.roomCode || !state.playerToken) {
    await sendQuestion("ask");
    return;
  }

  els.questionInput.value = "";
  els.questionInput.style.height = "auto";

  try {
    const message = await api(`/api/rooms/${encodeURIComponent(state.roomCode)}/chat`, {
      player_token: state.playerToken,
      content
    });
    renderServerMessage(message);
  } catch (error) {
    appendMessage("assistant", "系统", `聊天发送失败：${error.message}`);
  }
}

function extractHostMention(text) {
  const match = String(text || "").trim().match(/^[@＠]\s*(主持人|主持|AI|ai|Ai|海龟汤主持人)\s*[:：,，]?\s*(.+)$/);
  return match ? match[2].trim() : "";
}

async function sendQuestion(action, source = "main", options = {}) {
  if (!hasActiveGame()) {
    showToast("请先导入一份海龟汤。");
    return;
  }

  if (state.busy) {
    showToast("主持人还在思考中，普通聊天可以继续，提问请稍等。");
    return;
  }

  const input = source === "reader" ? els.readerQuestionInput : els.questionInput;
  const thinkingContainer = source === "reader" ? els.readerChatLog : els.chatWrap;
  const question = (options.question || input.value).trim();
  if (!question) {
    showToast("请输入你的问题。");
    return;
  }
  if (!hasRuntimeApiKey()) {
    showToast("请先填写 DeepSeek API Key，再让主持人裁判。");
    showApiKeyModal();
    return;
  }

  setBusy(true);
  const thinkingNode = showThinkingIndicator(thinkingContainer);
  input.value = "";
  input.style.height = "auto";

  try {
    const finalAction = detectAction(question, action);
    if (state.mode === "room") {
      const job = await api(`/api/rooms/${encodeURIComponent(state.roomCode)}/ask`, {
        player_token: state.playerToken,
        question,
        action: finalAction
      });
      state.pendingAskJobId = job.job_id || job.jobId || "";
      const data = await waitForRoomJob(state.pendingAskJobId);
      removeThinkingIndicator(thinkingNode);
      state.pendingAskJobId = "";
      updateStatsFromHostResult(data.result || {});
      await refreshRoomSnapshotQuietly();
    } else {
      appendMessage("user", "玩家", question);
      const job = await api("/api/ask-jobs", {
        sessionId: state.sessionId,
        question,
        action: finalAction
      });
      state.pendingAskJobId = job.jobId || "";

      const data = await waitForAskJob(job.jobId);
      removeThinkingIndicator(thinkingNode);
      state.pendingAskJobId = "";

      state.questionCount += 1;
      state.progress = clamp(state.progress + Number(data.progressDelta || 0), 0, 100);
      appendMessage("assistant", decisionLabel(data.decision, data.demoMode), data.reply);
      updateStats();
    }

  } catch (error) {
    removeThinkingIndicator(thinkingNode);
    state.pendingAskJobId = "";
    appendMessage("assistant", "系统", formatRequestError(error));
  } finally {
    setBusy(false);
  }
}

async function waitForRoomJob(jobId) {
  if (!jobId) {
    throw new Error("主持任务没有成功创建，请重发这一问。");
  }

  const deadline = Date.now() + 90000;

  while (Date.now() < deadline) {
    await delay(900);
    const data = await api(`/api/jobs/${encodeURIComponent(jobId)}`);

    if (data.status === "done") {
      return data;
    }

    if (data.status === "error") {
      throw new Error(data.error || "主持任务失败，请重发这一问。");
    }
  }

  throw new Error("主持人思考超时，请重发这一问。");
}

async function waitForAskJob(jobId) {
  if (!jobId) {
    throw new Error("主持任务没有成功创建，请重发这一问。");
  }

  const deadline = Date.now() + 90000;

  while (Date.now() < deadline) {
    await delay(900);
    const data = await api(`/api/ask-jobs/${encodeURIComponent(jobId)}`);

    if (data.status === "done") {
      return data.result;
    }

    if (data.status === "error") {
      throw new Error(data.error || "主持任务失败，请重发这一问。");
    }
  }

  throw new Error("主持人思考超时，请重发这一问。");
}

function delay(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function resizeQuestionInput(input = els.questionInput) {
  if (!input) return;
  input.style.height = "auto";
  input.style.height = `${Math.min(120, input.scrollHeight)}px`;
}

function insertQuestionInputNewline(input = els.questionInput) {
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;

  input.value = `${input.value.slice(0, start)}\n${input.value.slice(end)}`;
  input.selectionStart = start + 1;
  input.selectionEnd = start + 1;
  resizeQuestionInput(input);
}

function detectAction(question, action) {
  if (action && action !== "ask") return action;
  if (/提示|线索/.test(question)) return "hint";
  if (/最终答案|提交|我猜|真相是/.test(question)) return "final";
  if (/放弃|揭晓|告诉我汤底|答案是什么/.test(question)) return "reveal";
  return "ask";
}

function appendMessage(role, meta, body, options = {}) {
  const node = els.messageTemplate.content.firstElementChild.cloneNode(true);
  node.classList.add(role);
  if (options.kind) {
    node.classList.add(`message-${options.kind}`);
  }
  if (options.messageId) {
    node.dataset.messageId = options.messageId;
  }
  applyPlayerMessageTheme(node, role, options);
  node.querySelector(".message-meta").textContent = meta;
  node.querySelector(".message-body").textContent = body;
  els.chatWrap.appendChild(node);
  els.chatWrap.scrollTop = els.chatWrap.scrollHeight;
  appendReaderMessage(role, meta, body, options);
}

function appendReaderMessage(role, meta, body, options = {}) {
  if (!els.readerChatLog || !hasActiveGame()) return;
  const node = els.messageTemplate.content.firstElementChild.cloneNode(true);
  node.classList.add(role);
  if (options.kind) {
    node.classList.add(`message-${options.kind}`);
  }
  if (options.messageId) {
    node.dataset.messageId = options.messageId;
  }
  applyPlayerMessageTheme(node, role, options);
  node.querySelector(".message-meta").textContent = meta;
  node.querySelector(".message-body").textContent = body;
  els.readerChatLog.appendChild(node);
  els.readerChatLog.scrollTop = els.readerChatLog.scrollHeight;
}

function applyPlayerMessageTheme(node, role, options = {}) {
  if (role !== "user") return;
  const player = resolveMessagePlayer(options);
  const [from, to] = player.theme;
  node.style.setProperty("--avatar-from", from);
  node.style.setProperty("--avatar-to", to);
  node.style.setProperty("--avatar-glow", hexToRgba(from, 0.32));
  node.style.setProperty("--bubble-from", hexToRgba(from, 0.9));
  node.style.setProperty("--bubble-to", hexToRgba(to, 0.92));
  node.dataset.avatar = playerAvatar(player.displayName || "玩家", "玩");
  if (player.id) {
    node.dataset.playerId = player.id;
  }
  if (player.id && player.id === state.playerId) {
    node.classList.add("message-own-player");
  }
}

function resolveMessagePlayer(options = {}) {
  const playerId = String(options.playerId || options.player_id || "").trim();
  const playerName = String(options.playerName || options.display_name || options.displayName || "").trim();
  let player = null;

  if (playerId) {
    player = state.roomPlayerMap.get(playerId) || null;
  }
  if (!player && playerName) {
    player = state.roomPlayerMap.get(`name:${playerName}`) || null;
  }

  if (!player && state.mode === "room" && (playerId || playerName)) {
    const colorIndex = state.roomPlayers.length % PLAYER_THEMES.length;
    player = {
      id: playerId,
      displayName: playerName || "玩家",
      colorIndex
    };
    const key = playerId || `name:${player.displayName}`;
    state.roomPlayers.push({
      ...player,
      key,
      display_name: player.displayName,
      role: "player",
      isOnline: true
    });
    state.roomPlayerMap.set(key, player);
    if (playerId) {
      state.roomPlayerMap.set(playerId, player);
    }
    if (player.displayName) {
      state.roomPlayerMap.set(`name:${player.displayName}`, player);
    }
  }

  if (player) {
    return {
      id: player.id || "",
      displayName: player.displayName || player.display_name || playerName || "玩家",
      theme: playerThemeByIndex(player.colorIndex)
    };
  }

  const fallbackKey = state.mode === "room"
    ? (playerId || playerName || "unknown-room-player")
    : (state.playerId || state.playerName || playerName || "player");
  return {
    id: playerId,
    displayName: playerName || state.playerName || "玩家",
    theme: playerTheme(fallbackKey)
  };
}

function showThinkingIndicator(container = els.chatWrap) {
  removeThinkingIndicator(null, container);
  const node = document.createElement("div");
  node.className = "thinking-line";
  node.setAttribute("role", "status");
  node.setAttribute("aria-live", "polite");
  node.innerHTML = `
    <span class="thinking-main">
      <span>主持人思考中</span>
      <span class="thinking-dots" aria-hidden="true">
        <span>.</span><span>.</span><span>.</span>
      </span>
    </span>
    <span class="thinking-note">海龟汤需要高度逻辑严密性，通常需要 10-20 秒。</span>
  `;
  container.appendChild(node);
  container.scrollTop = container.scrollHeight;
  return node;
}

function removeThinkingIndicator(node = null, container = els.chatWrap) {
  const target = node || container.querySelector(".thinking-line");
  if (target) {
    target.remove();
  }
}

function updateStats() {
  els.questionCount.textContent = state.questionCount;
  els.progressValue.textContent = state.progress;
}

function updateComposerMode() {
  if (!els.questionInput) return;
  const isRoom = state.mode === "room";
  els.questionInput.placeholder = isRoom
    ? "直接输入是玩家聊天；@主持人 问题，或点 @主持 才会提问"
    : "例如：妻子是主动离开家的吗？";
  if (els.chatSendButton) {
    els.chatSendButton.textContent = isRoom ? "发送" : "提问";
    els.chatSendButton.title = isRoom ? "发送给房间玩家" : "发送给主持人";
  }
  if (els.askHostButton) {
    els.askHostButton.hidden = !isRoom;
    els.askHostButton.disabled = Boolean(state.busy);
    els.askHostButton.title = "把当前输入作为问题发给主持人";
  }
}

function setPlaying(playing) {
  els.appShell.classList.toggle("is-playing", playing);
  setDrawerOpen(!playing);
  updateComposerMode();
}

function setDrawerOpen(open) {
  els.appShell.classList.toggle("drawer-open", open);
}

function resetGame() {
  leaveRoomConnection();
  state.sessionId = "";
  state.questionCount = 0;
  state.progress = 0;
  state.currentMysteryType = null;
  state.currentTitle = "";
  state.currentSurface = "";
  state.pendingAskJobId = "";
  closeMobileReader();
  els.caseTitle.textContent = "等待导入海龟汤";
  setCaseType(null);
  els.surfaceBoard.innerHTML = `<div class="board-lines" aria-hidden="true"></div><p>导入文件后，这里只会显示汤面。汤底不会出现在玩家界面。</p>`;
  els.chatWrap.innerHTML = `
    <div class="empty-state">
      <div class="empty-visual" aria-hidden="true"></div>
      <h3>主持人还在等汤</h3>
      <p>上传或粘贴一份包含汤面和汤底的文本，就可以开始提问。</p>
    </div>
  `;
  updateStats();
  updateComposerMode();
  setPlaying(false);
}

function decisionLabel(decision, demoMode) {
  const labels = {
    yes: "主持人：是",
    no: "主持人：否",
    both: "主持人：是也不是",
    irrelevant: "主持人：无关",
    partial: "主持人：部分正确",
    close: "主持人：方向接近",
    unknown: "主持人：无法判断",
    hint: "主持人：提示",
    final_correct: "主持人：判定正确",
    final_partial: "主持人：部分正确",
    final_wrong: "主持人：方向错误",
    reveal: "主持人：汤底揭晓",
    blocked: "主持人"
  };
  return `${labels[decision] || "主持人"}${demoMode ? " · 演示模式" : ""}`;
}

function formatRequestError(error) {
  const message = String(error?.message || "请求失败。");
  if (/Failed to fetch|NetworkError|Load failed|ERR_|网络|超时|timeout|没有返回数据|无法识别的数据|Unexpected end|502|中转|通道/i.test(message)) {
    return "连接临时断开了，请检查手机通道窗口是否还开着，然后重发这一问。";
  }
  return `这次主持调用失败了，请重发这一问。后台错误：${message}`;
}

function normalizeMysteryType(mysteryType) {
  if (!mysteryType) return null;
  if (typeof mysteryType === "string") {
    return MYSTERY_TYPE_INFO[mysteryType] || null;
  }

  const code = mysteryType.code || "";
  const fallback = MYSTERY_TYPE_INFO[code] || {};
  const label = mysteryType.label || fallback.label;
  const explanation = mysteryType.explanation || fallback.explanation;

  if (!code || !label || !explanation) return null;
  return { code, label, explanation };
}

function setCaseType(mysteryType) {
  state.currentMysteryType = normalizeMysteryType(mysteryType);
  if (!els.caseTypeTag) return;

  if (!state.currentMysteryType) {
    els.caseTypeTag.hidden = true;
    els.caseTypeTag.textContent = "";
    els.caseTypeTag.removeAttribute("data-type-code");
    return;
  }

  els.caseTypeTag.hidden = false;
  els.caseTypeTag.textContent = state.currentMysteryType.label;
  els.caseTypeTag.dataset.typeCode = state.currentMysteryType.code;
  els.caseTypeTag.setAttribute("aria-label", `查看${state.currentMysteryType.label}说明`);
}

function showMysteryTypeInfo(typeCode) {
  const info = MYSTERY_TYPE_INFO[typeCode];
  if (!info || !els.typeInfoPopover) return;

  els.typeInfoTitle.textContent = info.label;
  els.typeInfoText.textContent = info.explanation;
  els.typeInfoPopover.hidden = false;
  window.setTimeout(() => els.typeInfoClose?.focus(), 0);
}

function hideMysteryTypeInfo() {
  if (els.typeInfoPopover) {
    els.typeInfoPopover.hidden = true;
  }
}

async function api(url, body) {
  const headers = {};
  if (body) {
    headers["content-type"] = "application/json";
  }
  if (state.deepseekApiKey) {
    headers["x-deepseek-api-key"] = state.deepseekApiKey;
  }
  const runtimeModel = getModelForRequest(url);
  if (runtimeModel) {
    headers["x-deepseek-model"] = runtimeModel;
  }

  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: Object.keys(headers).length ? headers : undefined,
    credentials: "same-origin",
    body: body ? JSON.stringify(body) : undefined
  });

  const rawText = await response.text();
  let data = {};

  if (rawText.trim()) {
    try {
      data = JSON.parse(rawText);
    } catch (error) {
      throw new Error(`服务器返回了无法识别的数据，请刷新后重试。状态码：${response.status}`);
    }
  }

  if (!response.ok) {
    if (data.authRequired) {
      showAuthGate();
    }
    if ([502, 503, 504].includes(response.status)) {
      throw new Error(`手机通道中转失败，状态码：${response.status}`);
    }
    throw new Error(data.error || data.detail || `服务器请求失败，状态码：${response.status}`);
  }

  if (!rawText.trim()) {
    throw new Error("手机通道这次没有返回数据，请确认隧道窗口还开着，然后重发这一问。");
  }

  return data;
}

function getModelForRequest(url) {
  if (/\/api\/(start|start-builtin|soups\/upload)(\?|$)/.test(url)) {
    return state.importModel;
  }
  if (/\/api\/(ask-jobs|rooms\/[^/]+\/ask)(\/|\?|$)/.test(url)) {
    return state.askModel;
  }
  return "";
}

function setBusy(busy) {
  state.busy = busy;
  document.querySelectorAll("button, textarea, input").forEach((el) => {
    if (el.id === "sourceText") return;
    if (state.mode === "room" && ["questionInput", "chatSendButton"].includes(el.id)) {
      el.disabled = false;
      return;
    }
    el.disabled = busy;
  });
  updateComposerMode();
}

function showToast(message) {
  const old = document.querySelector(".toast");
  if (old) old.remove();
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3200);
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
