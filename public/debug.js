const state = {
  entries: [],
  selectedIndex: 0,
  authRequired: false
};

const els = {
  authPanel: document.querySelector("#authPanel"),
  authForm: document.querySelector("#authForm"),
  accessPassword: document.querySelector("#accessPassword"),
  authError: document.querySelector("#authError"),
  debugGrid: document.querySelector("#debugGrid"),
  refreshButton: document.querySelector("#refreshButton"),
  typeSelect: document.querySelector("#typeSelect"),
  limitSelect: document.querySelector("#limitSelect"),
  statusLine: document.querySelector("#statusLine"),
  logList: document.querySelector("#logList"),
  detailPanel: document.querySelector("#detailPanel"),
  logItemTemplate: document.querySelector("#logItemTemplate")
};

init();

async function init() {
  bindEvents();
  const config = await loadConfig();

  if (config.accessRequired && !config.authenticated) {
    showAuth();
    return;
  }

  showDebug();
  await loadLogs();
}

function bindEvents() {
  els.authForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await submitPassword();
  });

  els.refreshButton.addEventListener("click", loadLogs);
  els.typeSelect.addEventListener("change", loadLogs);
  els.limitSelect.addEventListener("change", loadLogs);
}

async function loadConfig() {
  const response = await fetch("/api/config", { cache: "no-store" });
  if (!response.ok) {
    return { accessRequired: true, authenticated: false };
  }
  return response.json();
}

async function submitPassword() {
  els.authError.textContent = "";
  const password = els.accessPassword.value.trim();
  if (!password) {
    els.authError.textContent = "请输入访问密码。";
    return;
  }

  try {
    const response = await fetch("/api/auth", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "验证失败。");
    showDebug();
    await loadLogs();
  } catch (error) {
    els.authError.textContent = error.message;
  }
}

function showAuth() {
  els.authPanel.hidden = false;
  els.debugGrid.hidden = true;
}

function showDebug() {
  els.authPanel.hidden = true;
  els.debugGrid.hidden = false;
}

async function loadLogs() {
  setStatus("正在读取日志...");
  els.refreshButton.disabled = true;

  try {
    const type = encodeURIComponent(els.typeSelect.value);
    const limit = encodeURIComponent(els.limitSelect.value);
    const response = await fetch(`/api/debug/logs?type=${type}&limit=${limit}`, { cache: "no-store" });
    const data = await response.json();

    if (response.status === 401 && data.authRequired) {
      showAuth();
      return;
    }

    if (!response.ok) throw new Error(data.error || "读取日志失败。");

    state.entries = data.entries || [];
    state.selectedIndex = 0;
    renderList();
    renderDetail(state.entries[0]);
    setStatus(`${state.entries.length} 条日志。${data.note || ""}`);
  } catch (error) {
    setStatus(error.message, true);
    els.detailPanel.innerHTML = emptyDetail("读取失败", error.message);
  } finally {
    els.refreshButton.disabled = false;
  }
}

function renderList() {
  els.logList.innerHTML = "";

  if (!state.entries.length) {
    els.logList.innerHTML = `<div class="status-line">暂无日志。</div>`;
    return;
  }

  state.entries.forEach((entry, index) => {
    const node = els.logItemTemplate.content.firstElementChild.cloneNode(true);
    node.classList.toggle("is-active", index === state.selectedIndex);
    node.querySelector(".log-time").textContent = formatTime(entry.at);
    node.querySelector(".log-title").textContent = entry.title || entry.type || "未命名";
    node.querySelector(".log-question").textContent = entry.question || summarizeCaseProfile(entry);
    const timingText = entry.timing?.totalMs ? ` · ${formatDuration(entry.timing.totalMs)}` : "";
    node.querySelector(".log-decision").textContent = `${entry.finalResult?.decision || entry.modelResult?.decision || entry.type}${timingText}`;
    node.addEventListener("click", () => {
      state.selectedIndex = index;
      renderList();
      renderDetail(entry);
    });
    els.logList.appendChild(node);
  });
}

function renderDetail(entry) {
  if (!entry) {
    els.detailPanel.innerHTML = emptyDetail("选择一条日志", "这里会展示模型输入后的安全审计信息。不会展示隐藏逐字思考链。");
    return;
  }

  if (entry.type === "case_profile") {
    renderCaseProfile(entry);
    return;
  }

  const summary = entry.debugSummary || {};
  const attempts = entry.modelDebug?.attempts || [];
  const selfCheckAttempts = entry.modelDebug?.selfCheckRounds || (entry.modelDebug?.selfCheck ? [entry.modelDebug.selfCheck] : []);
  const finalResult = entry.finalResult || {};
  const modelResult = entry.modelResult || {};
  const checkedResult = entry.checkedResult || {};

  els.detailPanel.innerHTML = `
    <div class="detail-head">
      <div>
        <p class="eyebrow">${escapeHtml(entry.type || "debug")} · ${escapeHtml(formatTime(entry.at))}</p>
        <h2>${escapeHtml(entry.title || "未命名")}</h2>
        <p class="muted">${escapeHtml(entry.sessionId || "")}</p>
      </div>
      <span class="pill">${escapeHtml(finalResult.decision || modelResult.decision || "unknown")}</span>
    </div>

    <section class="section">
      <h3>本次提问</h3>
      <div class="kv">
        <span>动作</span><strong>${escapeHtml(entry.action || "ask")}</strong>
        <span>玩家问题</span><strong>${escapeHtml(entry.question || "")}</strong>
        <span>最终回复</span><strong>${escapeHtml(finalResult.reply || "")}</strong>
        <span>模型原判</span><strong>${escapeHtml(modelResult.decision || "")} / ${escapeHtml(modelResult.reply || "")}</strong>
        <span>循环后判定</span><strong>${escapeHtml(checkedResult.decision || modelResult.decision || "")} / ${escapeHtml(checkedResult.reply || modelResult.reply || "")}</strong>
      </div>
    </section>

    ${renderTiming(summary.timing || entry.timing)}

    <section class="section">
      <h3>判定依据摘要</h3>
      ${summary.modelBasis ? `<p><strong>模型自报依据：</strong>${escapeHtml(summary.modelBasis)}</p>` : `<p class="muted">模型没有返回额外依据摘要。</p>`}
      ${renderQuestionCard(summary.basis?.questionCard || entry.questionCard)}
      ${renderSelfCheck(summary.basis?.selfCheck, entry.selfCheckApplied)}
      ${renderSelfCheckRounds(summary.basis?.selfCheckRounds)}
      ${renderScopeAnalysis("后端口径预解析", summary.basis?.questionScope)}
      ${renderScopeAnalysis("模型自报口径", summary.basis?.modelScope)}
      ${renderListBlock("相关事实", summary.basis?.relevantFacts)}
      ${renderListBlock("相关口径规则", summary.basis?.relevantScopeRules)}
      ${renderListBlock("相关判定规则", summary.basis?.relevantJudgementRules)}
      ${renderListBlock("最近判定", summary.basis?.recentDecisions)}
      ${renderListBlock("系统备注", summary.notes)}
    </section>

    <section class="section">
      <h3>模型调用</h3>
      <div class="kv">
        <span>模型</span><strong>${escapeHtml(entry.model || "")}</strong>
        <span>预处理</span><strong>${escapeHtml(entry.caseProfile?.source || "")}</strong>
        <span>总思考时间</span><strong>${escapeHtml(formatDuration((summary.timing || entry.timing)?.totalMs))}</strong>
        <span>模型请求耗时</span><strong>${escapeHtml(formatDuration((summary.timing || entry.timing)?.modelMs))}</strong>
        <span>后端拦截</span><strong>${entry.preflightResult ? "是" : "否"}</strong>
        <span>自查触发重答</span><strong>${entry.selfCheckApplied ? "是" : "否"}</strong>
        <span>防泄底压缩</span><strong>${entry.repairApplied ? "是" : "否"}</strong>
      </div>
      ${attempts.map(renderAttempt).join("") || `<p class="muted">没有模型调用记录。</p>`}
      ${selfCheckAttempts.map(renderAttempt).join("")}
    </section>

    <section class="section">
      <h3>案件主持卡</h3>
      ${renderListBlock("事实层", entry.caseProfile?.facts)}
      ${renderListBlock("口径层", entry.caseProfile?.scopeRules)}
      ${renderListBlock("判定层", entry.caseProfile?.judgementRules)}
      ${renderListBlock("风险点", entry.caseProfile?.riskNotes)}
    </section>

    <section class="section">
      <h3>原始日志</h3>
      <pre class="pre">${escapeHtml(JSON.stringify(entry, null, 2))}</pre>
    </section>
  `;
}

function renderCaseProfile(entry) {
  const profile = entry.caseProfile || {};
  els.detailPanel.innerHTML = `
    <div class="detail-head">
      <div>
        <p class="eyebrow">case profile · ${escapeHtml(formatTime(entry.at))}</p>
        <h2>${escapeHtml(entry.title || "未命名")}</h2>
        <p class="muted">来源：${escapeHtml(profile.source || entry.source || "")}</p>
      </div>
      <span class="pill">开局</span>
    </div>
    <section class="section">
      <h3>案件主持卡</h3>
      ${renderListBlock("事实层", profile.facts)}
      ${renderListBlock("口径层", profile.scopeRules)}
      ${renderListBlock("判定层", profile.judgementRules)}
      ${renderListBlock("完成度", profile.completionCriteria)}
      ${renderListBlock("风险点", profile.riskNotes)}
      ${profile.hostPrompt ? `<h3>本汤提示词</h3><pre class="pre">${escapeHtml(profile.hostPrompt)}</pre>` : ""}
    </section>
    <section class="section">
      <h3>原始日志</h3>
      <pre class="pre">${escapeHtml(JSON.stringify(entry, null, 2))}</pre>
    </section>
  `;
}

function renderTiming(timing) {
  if (!timing) {
    return `
      <section class="section">
        <h3>思考耗时</h3>
        <p class="muted">暂无耗时记录。</p>
      </section>
    `;
  }

  return `
    <section class="section">
      <h3>思考耗时</h3>
      <div class="kv compact">
        <span>总耗时</span><strong>${escapeHtml(formatDuration(timing.totalMs))}</strong>
        <span>模型请求</span><strong>${escapeHtml(formatDuration(timing.modelMs))}</strong>
        <span>后台整理</span><strong>${escapeHtml(formatDuration(timing.overheadMs))}</strong>
        <span>开始</span><strong>${escapeHtml(formatTime(timing.startedAt))}</strong>
        <span>结束</span><strong>${escapeHtml(formatTime(timing.completedAt))}</strong>
        <span>自查循环</span><strong>${escapeHtml(timing.reviewLoop?.disabled ? "关闭" : (timing.reviewLoop ? "开启" : "无"))}</strong>
      </div>
      ${renderTimingAttempts(timing.attempts)}
    </section>
  `;
}

function renderTimingAttempts(attempts = []) {
  if (!attempts?.length) return `<p class="muted">没有模型请求耗时明细。</p>`;

  return `
    <h3>请求明细</h3>
    <ul class="list">
      ${attempts.map((attempt) => `<li>${escapeHtml(attempt.attempt || attempt.kind || "request")}：${escapeHtml(formatDuration(attempt.durationMs))}${attempt.finishReason ? ` · ${escapeHtml(attempt.finishReason)}` : ""}</li>`).join("")}
    </ul>
  `;
}

function renderQuestionCard(card) {
  if (!card) {
    return `<h3>裁判卡</h3><p class="muted">无。</p>`;
  }

  return `
    <h3>裁判卡</h3>
    <div class="kv compact">
      <span>不匹配类型</span><strong>${escapeHtml(card.mismatchType || "无")}</strong>
      <span>玩家整句命题</span><strong>${escapeHtml(card.proposition || "")}</strong>
      <span>时间核对</span><strong>${escapeHtml(card.timeCheck || "")}</strong>
      <span>视角核对</span><strong>${escapeHtml(card.viewpointCheck || "")}</strong>
      <span>空间核对</span><strong>${escapeHtml(card.spaceCheck || "")}</strong>
      <span>路径核对</span><strong>${escapeHtml(card.pathCheck || "")}</strong>
      <span>集合核对</span><strong>${escapeHtml(card.setCheck || "")}</strong>
      <span>因果核对</span><strong>${escapeHtml(card.causalityCheck || "")}</strong>
      <span>最终裁判规则</span><strong>${escapeHtml(card.verdictRule || "")}</strong>
    </div>
    ${renderListBlock("子命题/前提", card.assertions)}
    ${renderListBlock("人物核对", card.entityCheck)}
    ${renderListBlock("命中事实", card.matchedFacts)}
    ${renderListBlock("不一致点", card.mismatches)}
  `;
}

function renderAttempt(attempt) {
  return `
    <div class="section">
      <h3>${escapeHtml(attempt.attempt || "attempt")}</h3>
      <div class="kv">
        <span>耗时</span><strong>${escapeHtml(formatDuration(attempt.durationMs))}</strong>
        <span>响应 ID</span><strong>${escapeHtml(attempt.responseId || "")}</strong>
        <span>结束原因</span><strong>${escapeHtml(attempt.finishReason || "")}</strong>
        <span>消息字段</span><strong>${escapeHtml((attempt.messageKeys || []).join(", "))}</strong>
        <span>隐藏思考字段</span><strong class="${attempt.hasHiddenReasoningKey ? "warning" : ""}">${attempt.hasHiddenReasoningKey ? "检测到字段名，但不展示内容" : "未检测到"}</strong>
        <span>Token</span><strong>${escapeHtml(formatUsage(attempt.usage))}</strong>
      </div>
      <h3>模型原始输出</h3>
      <pre class="pre">${escapeHtml(attempt.rawContent || "")}</pre>
    </div>
  `;
}

function renderSelfCheck(check, applied) {
  if (!check) {
    return `<h3>二次自查</h3><p class="muted">无。</p>`;
  }

  const status = check.skipped
    ? "跳过"
    : check.ok
      ? (applied ? "通过（曾触发主模型重答）" : "通过")
      : applied
        ? "发现问题，已触发主模型重答"
        : "发现问题但未修正";

  return `
    <h3>二次自查</h3>
    <div class="kv compact">
      <span>状态</span><strong>${escapeHtml(status)}</strong>
      <span>问题类型</span><strong>${escapeHtml(check.issueType || "")}</strong>
      <span>置信度</span><strong>${escapeHtml(check.confidence || "")}</strong>
      <span>需要重答</span><strong>${check.needsRevision ? "是" : "否"}</strong>
      <span>轮次</span><strong>${escapeHtml(check.round || "")}</strong>
    </div>
    ${check.checkedBasis ? `<p><strong>审查依据：</strong>${escapeHtml(check.checkedBasis)}</p>` : ""}
    ${check.feedbackToHost ? `<p><strong>反馈给主模型：</strong>${escapeHtml(check.feedbackToHost)}</p>` : ""}
    ${check.correctionBasis ? `<p><strong>兼容修正依据：</strong>${escapeHtml(check.correctionBasis)}</p>` : ""}
    ${check.gateReason ? `<p><strong>闸门拦截：</strong>${escapeHtml(check.gateReason)}</p>` : ""}
  `;
}

function renderSelfCheckRounds(rounds = []) {
  if (!rounds?.length || rounds.length <= 1) return "";

  return `
    <h3>自查循环</h3>
    <ul class="list">
      ${rounds.map((round) => {
        const status = round.skipped
          ? "跳过"
          : round.ok
            ? "通过"
            : round.blockedByGate
              ? "被闸门拦截"
              : "要求主模型重答";
        return `<li>第 ${escapeHtml(round.round || "")} 轮：${escapeHtml(status)} · ${escapeHtml(round.issueType || "")} · ${escapeHtml(round.checkedBasis || round.feedbackToHost || "")}</li>`;
      }).join("")}
    </ul>
  `;
}

function renderScopeAnalysis(title, scope) {
  if (!scope) {
    return `<h3>${escapeHtml(title)}</h3><p class="muted">无。</p>`;
  }

  const rows = [
    ["视角口径", scope.viewpointLabel || scope.viewpoint || ""],
    ["时间口径", scope.timeLabel || scope.timeScope || ""],
    ["空间关系", scope.spatialLabel || scope.spatialRelation || ""],
    ["是否提到远程通讯", typeof scope.hasRemoteCommunication === "boolean" ? (scope.hasRemoteCommunication ? "是" : "否") : ""],
    ["玩家提到人物", scope.entityScope?.mentioned?.join("、") || ""],
    ["未定义/疑似错名", scope.entityScope?.unknown?.join("、") || ""],
    ["规范化等价问题", scope.entityScope?.canonicalQuestion || ""],
    ["人物指代要求", scope.entityScope?.instruction || ""]
  ].filter(([, value]) => value);

  return `
    <h3>${escapeHtml(title)}</h3>
    <div class="kv compact">
      ${rows.map(([key, value]) => `<span>${escapeHtml(key)}</span><strong>${escapeHtml(value)}</strong>`).join("")}
    </div>
    ${renderListBlock("必须使用的证据范围", scope.requiredEvidence || scope.usedEvidence)}
    ${renderListBlock("必须排除的错误依据", scope.excludedEvidence)}
  `;
}

function renderListBlock(title, items = []) {
  if (!items?.length) {
    return `<h3>${escapeHtml(title)}</h3><p class="muted">无命中。</p>`;
  }

  return `
    <h3>${escapeHtml(title)}</h3>
    <ul class="list">
      ${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
    </ul>
  `;
}

function summarizeCaseProfile(entry) {
  const count = entry.caseProfile?.facts?.length || 0;
  return count ? `${count} 条事实，${entry.caseProfile?.source || ""}` : "开局主持卡";
}

function formatUsage(usage) {
  if (!usage) return "";
  return `prompt ${usage.prompt_tokens ?? "-"} / completion ${usage.completion_tokens ?? "-"} / total ${usage.total_tokens ?? "-"}`;
}

function formatDuration(ms) {
  const value = Number(ms || 0);
  if (!Number.isFinite(value) || value <= 0) return "";
  if (value < 1000) return `${Math.round(value)} ms`;
  return `${(value / 1000).toFixed(2)} 秒`;
}

function emptyDetail(title, text) {
  return `
    <div class="empty-detail">
      <div>
        <h2>${escapeHtml(title)}</h2>
        <p>${escapeHtml(text)}</p>
      </div>
    </div>
  `;
}

function setStatus(text, isError = false) {
  els.statusLine.textContent = text;
  els.statusLine.classList.toggle("warning", isError);
}

function formatTime(value) {
  if (!value) return "";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
