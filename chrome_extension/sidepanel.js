import {
  addMediaFiles,
  blobToBase64,
  clearAllMediaFiles,
  deleteMediaFile,
  listMediaFiles,
  moveMediaFile,
} from './media_db.js';
import { getSecondsUntilActiveWindow, selectTemplateForStep } from './scheduler.js';
import {
  analyzeGroupLines,
  DEFAULT_TELEGRAM_CONFIG,
  HISTORY_STORAGE_KEY,
  normalizeFacebookGroupUrl,
  RUNTIME_STATUS_KEY,
  SHARE_MAP_STORAGE_KEY,
  STATE_STORAGE_KEY,
  TELEGRAM_CMD_KEY,
  TELEGRAM_EVENT_KEY,
  TELEGRAM_STORAGE_KEY,
} from './telegram.js';

const STORAGE_KEY = STATE_STORAGE_KEY;
const HISTORY_KEY = HISTORY_STORAGE_KEY;

const SAMPLE_POST_TEXT = `🚘 MAZDA 2015–2019 LÊN CARPLAY & ANDROID AUTO KHÔNG DÂY – KHÔNG CẦN THAY HUB USB!

Không cần tốn gần 2 triệu thay cụm USB, không tháo taplo, không lắp thêm thiết bị ngoài!

🔥 Giải pháp phần mềm cài trực tiếp trên CMU:

- Giữ nguyên 100% cụm USB zin theo xe.
- Hỗ trợ cả Apple CarPlay & Android Auto không dây.
- Tự động kết nối điện thoại khi lên xe.
- Sử dụng bản đồ, Spotify, nghe gọi tiện lợi.

📌 Điều kiện cài đặt:
✅ Mazda đời 2015–2019, firmware 74.00.324.
✅ USB FAT32 từ 2GB đến dưới 32GB.
✅ Cung cấp 8 ký tự cuối số VIN để tạo bộ cài riêng cho xe.

🔥 Không cần thay hub – Không cần độ chế – Giữ nguyên nội thất zin!

Anh em chưa biết kiểm tra firmware? Comment hoặc inbox, mình hướng dẫn nhé! 🚗`;

// UI elements
const el = {
  statusBadge: document.getElementById('statusBadge'),
  tabBtns: document.querySelectorAll('.tab-btn'),
  tabPanels: {
    content: document.getElementById('tab-content'),
    groups: document.getElementById('tab-groups'),
    run: document.getElementById('tab-run'),
  },
  runModeRadios: document.querySelectorAll('input[name="runMode"]'),
  templateSelect: document.getElementById('templateSelect'),
  btnAddTemplate: document.getElementById('btnAddTemplate'),
  btnRenameTemplate: document.getElementById('btnRenameTemplate'),
  btnDeleteTemplate: document.getElementById('btnDeleteTemplate'),
  optRotateTemplates: document.getElementById('optRotateTemplates'),
  postText: document.getElementById('postText'),
  charCount: document.getElementById('charCount'),
  btnLoadSample: document.getElementById('btnLoadSample'),
  btnPreviewPost: document.getElementById('btnPreviewPost'),
  previewBox: document.getElementById('previewBox'),
  previewContent: document.getElementById('previewContent'),
  btnClosePreview: document.getElementById('btnClosePreview'),
  dropZone: document.getElementById('dropZone'),
  mediaInput: document.getElementById('mediaInput'),
  mediaCount: document.getElementById('mediaCount'),
  mediaGrid: document.getElementById('mediaGrid'),
  btnClearMedia: document.getElementById('btnClearMedia'),
  groupsText: document.getElementById('groupsText'),
  groupsFileInput: document.getElementById('groupsFileInput'),
  btnAddCurrentGroup: document.getElementById('btnAddCurrentGroup'),
  btnDeduplicateGroups: document.getElementById('btnDeduplicateGroups'),
  btnImportGroups: document.getElementById('btnImportGroups'),
  backupFileInput: document.getElementById('backupFileInput'),
  btnExportBackup: document.getElementById('btnExportBackup'),
  btnImportBackup: document.getElementById('btnImportBackup'),
  groupStats: document.getElementById('groupStats'),
  historyStats: document.getElementById('historyStats'),
  tgEnabled: document.getElementById('tgEnabled'),
  tgBotToken: document.getElementById('tgBotToken'),
  tgAllowedChats: document.getElementById('tgAllowedChats'),
  tgReplyConfirm: document.getElementById('tgReplyConfirm'),
  tgNotifyEvents: document.getElementById('tgNotifyEvents'),
  btnTgToggleToken: document.getElementById('btnTgToggleToken'),
  btnTgVerify: document.getElementById('btnTgVerify'),
  btnTgSyncNow: document.getElementById('btnTgSyncNow'),
  tgStatusBox: document.getElementById('tgStatusBox'),
  delayMin: document.getElementById('delayMin'),
  delayMax: document.getElementById('delayMax'),
  delayUnit: document.getElementById('delayUnit'),
  longBreakEvery: document.getElementById('longBreakEvery'),
  longBreakMin: document.getElementById('longBreakMin'),
  longBreakMax: document.getElementById('longBreakMax'),
  longBreakUnit: document.getElementById('longBreakUnit'),
  skipCooldownHours: document.getElementById('skipCooldownHours'),
  activeStart: document.getElementById('activeStart'),
  activeEnd: document.getElementById('activeEnd'),
  optActiveHours: document.getElementById('optActiveHours'),
  optAutoActivateTab: document.getElementById('optAutoActivateTab'),
  optSmoothBrowse: document.getElementById('optSmoothBrowse'),
  optBuySell: document.getElementById('optBuySell'),
  optAutoJoin: document.getElementById('optAutoJoin'),
  optSkipPosted: document.getElementById('optSkipPosted'),
  optLoopForever: document.getElementById('optLoopForever'),
  btnResetHistory: document.getElementById('btnResetHistory'),
  btnBindCurrentTab: document.getElementById('btnBindCurrentTab'),
  tabInfo: document.getElementById('tabInfo'),
  progressText: document.getElementById('progressText'),
  countdownText: document.getElementById('countdownText'),
  btnSkipWait: document.getElementById('btnSkipWait'),
  progressFill: document.getElementById('progressFill'),
  statPosted: document.getElementById('statPosted'),
  statPending: document.getElementById('statPending'),
  statSkipped: document.getElementById('statSkipped'),
  statFailed: document.getElementById('statFailed'),
  actionPrompt: document.getElementById('actionPrompt'),
  promptTitle: document.getElementById('promptTitle'),
  promptDesc: document.getElementById('promptDesc'),
  btnPromptConfirm: document.getElementById('btnPromptConfirm'),
  btnPromptSkip: document.getElementById('btnPromptSkip'),
  logList: document.getElementById('logList'),
  btnExportCsv: document.getElementById('btnExportCsv'),
  btnClearLog: document.getElementById('btnClearLog'),
  btnStartPause: document.getElementById('btnStartPause'),
  btnStop: document.getElementById('btnStop'),
};

// Runtime state
let postedHistory = {};
let shareLinkMap = {};
let postTemplates = [{ id: 'tpl_1', name: 'Mẫu 1 (Mazda)', text: SAMPLE_POST_TEXT }];
let activeTemplateId = 'tpl_1';
let telegramConfig = { ...DEFAULT_TELEGRAM_CONFIG };
let telegramPollTimer = null;
let lastSeenTelegramEventId = '';
let lastSeenTelegramCmdId = '';
let mediaThumbUrls = [];
let workingTabId = null;
let isRunning = false;
let isPaused = false;
let stopRequested = false;
let skipWaitRequested = false;
let promptResolver = null;
let runReportRows = [];
let sessionStats = { posted: 0, pending: 0, skipped: 0, failed: 0 };
let runtimeStatusCache = {
  state: 'idle',
  mode: 'assisted',
  currentGroup: '',
  progress: '',
  nextActionAt: '',
  nextActionReason: '',
  stats: { posted: 0, pending: 0, skipped: 0, failed: 0 },
};

// ---------- Helpers ----------

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function randomInt(min, max) {
  const lo = Math.ceil(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

function formatClock(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`;
}

function formatDuration(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${p(h)}:${p(m)}:${p(rem)}` : `${p(m)}:${p(rem)}`;
}

export function unitToSeconds(value, unit) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  if (unit === 'hours') return Math.round(num * 3600);
  if (unit === 'minutes') return Math.round(num * 60);
  return Math.round(num);
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Resolve optional spintax {A|B|C}. Preserves exact emojis and blank lines when no spintax exists.
 */
export function resolveSpintax(text) {
  let result = String(text || '').replace(/\r\n/g, '\n');
  let guard = 0;
  const rx = /\{([^{}]+)\}/g;
  while (rx.test(result) && guard < 10) {
    result = result.replace(rx, (_, group) => {
      const options = group.split('|');
      if (options.length <= 1) return `{${group}}`;
      return options[Math.floor(Math.random() * options.length)];
    });
    guard += 1;
  }
  return result;
}

export function normalizeGroupUrl(rawLine) {
  return normalizeFacebookGroupUrl(rawLine);
}

function parseGroupList(rawText) {
  return analyzeGroupLines(rawText, shareLinkMap).uniqueGroups;
}

function getRunMode() {
  for (const r of el.runModeRadios) {
    if (r.checked) return r.value;
  }
  return 'assisted';
}

function setBadge(text, variant = 'idle') {
  el.statusBadge.textContent = text;
  el.statusBadge.className = `badge badge-${variant}`;
}

function switchTab(tabName) {
  el.tabBtns.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  for (const [key, panel] of Object.entries(el.tabPanels)) {
    panel.classList.toggle('active', key === tabName);
  }
}

function appendLog(message, type = 'info') {
  const empty = el.logList.querySelector('.log-empty');
  if (empty) empty.remove();

  const row = document.createElement('div');
  row.className = `log-row ${type}`;
  const timeSpan = document.createElement('span');
  timeSpan.className = 'log-time';
  timeSpan.textContent = `[${formatClock()}]`;
  const msgSpan = document.createElement('span');
  msgSpan.textContent = message;
  row.appendChild(timeSpan);
  row.appendChild(msgSpan);
  el.logList.prepend(row);
}

function updateStatsUi() {
  el.statPosted.textContent = String(sessionStats.posted);
  el.statPending.textContent = String(sessionStats.pending);
  el.statSkipped.textContent = String(sessionStats.skipped);
  el.statFailed.textContent = String(sessionStats.failed);
}

function updatePostCounters() {
  const text = el.postText.value.replace(/\r\n/g, '\n');
  const lines = text ? text.split('\n').length : 0;
  el.charCount.textContent = `${text.length} ký tự · ${lines} dòng`;
}

function updateGroupCounters() {
  const analysis = analyzeGroupLines(el.groupsText.value, shareLinkMap);
  const postedCount = analysis.uniqueGroups.filter((g) => isAlreadyPosted(g.groupKey)).length;
  el.groupStats.textContent =
    `${analysis.uniqueGroups.length} nhóm hợp lệ` +
    (analysis.duplicateCount > 0 ? ` · ⚠️ ${analysis.duplicateCount} trùng` : '');
  el.historyStats.textContent = `${postedCount} nhóm đã đăng trước đó`;
}

async function saveShareLinkMap() {
  await chrome.storage.local.set({ [SHARE_MAP_STORAGE_KEY]: shareLinkMap });
}

async function deduplicateGroupsInput(showAlert = false) {
  const analysis = analyzeGroupLines(el.groupsText.value, shareLinkMap);
  const changed = analysis.cleanedText !== el.groupsText.value.trim();
  if (changed) {
    el.groupsText.value = analysis.cleanedText;
    updateGroupCounters();
    await saveFormState();
  }
  if (showAlert) {
    if (analysis.duplicateCount > 0 || analysis.invalidCount > 0) {
      appendLog(
        `🧹 Đã lọc trùng danh sách: xóa ${analysis.duplicateCount} link trùng` +
          (analysis.invalidCount > 0 ? `, ${analysis.invalidCount} dòng không hợp lệ` : '') +
          ` → còn ${analysis.uniqueGroups.length} nhóm duy nhất.`,
        'info'
      );
      alert(
        `Đã xóa ${analysis.duplicateCount} link trùng` +
          (analysis.invalidCount > 0 ? ` và ${analysis.invalidCount} dòng không hợp lệ` : '') +
          `.\nCòn lại ${analysis.uniqueGroups.length} nhóm duy nhất.`
      );
    } else {
      alert(`Không có link nào bị trùng (${analysis.uniqueGroups.length} nhóm duy nhất).`);
    }
  }
  return analysis;
}

function isAlreadyPosted(groupKey) {
  const rec = postedHistory[groupKey.toLowerCase()];
  if (!rec || (rec.status !== 'posted' && rec.status !== 'pending_approval')) {
    return false;
  }
  const cooldownHours = Math.max(0, Number(el.skipCooldownHours?.value) || 0);
  if (cooldownHours <= 0) {
    return true; // 0 = permanently skip once posted
  }
  const postedTs = Number(rec.updatedAtTs) || 0;
  if (!postedTs) {
    return true;
  }
  const elapsedMs = Date.now() - postedTs;
  return elapsedMs < cooldownHours * 3600 * 1000;
}

// ---------- Persistence ----------

function getActiveTemplate() {
  return postTemplates.find((t) => t.id === activeTemplateId) || postTemplates[0];
}

function renderTemplateSelector() {
  el.templateSelect.innerHTML = '';
  for (const tpl of postTemplates) {
    const opt = document.createElement('option');
    opt.value = tpl.id;
    opt.textContent = tpl.name;
    opt.selected = tpl.id === activeTemplateId;
    el.templateSelect.appendChild(opt);
  }
  el.btnDeleteTemplate.disabled = postTemplates.length <= 1;
}

function syncActiveTemplateFromEditor() {
  const active = getActiveTemplate();
  if (active) {
    active.text = el.postText.value;
  }
}

function publishRuntimeStatus(patch = {}) {
  runtimeStatusCache = {
    ...runtimeStatusCache,
    ...patch,
    stats: { ...sessionStats },
    updatedAt: formatClock(),
  };
  chrome.storage.local.set({ [RUNTIME_STATUS_KEY]: runtimeStatusCache }).catch(() => {});
}

function notifyTelegram(text) {
  if (!telegramConfig.enabled || !telegramConfig.notifyEvents || !telegramConfig.botToken.trim()) {
    return;
  }
  chrome.runtime.sendMessage({ action: 'NOTIFY_TELEGRAM', text }).catch(() => {});
}

async function saveFormState() {
  syncActiveTemplateFromEditor();
  const state = {
    runMode: getRunMode(),
    postText: el.postText.value,
    postTemplates,
    activeTemplateId,
    rotateTemplates: el.optRotateTemplates.checked,
    groupsText: el.groupsText.value,
    delayMin: Number(el.delayMin.value) || 180,
    delayMax: Number(el.delayMax.value) || 360,
    delayUnit: el.delayUnit.value || 'seconds',
    longBreakEvery: Number(el.longBreakEvery.value) || 0,
    longBreakMin: Number(el.longBreakMin.value) || 10,
    longBreakMax: Number(el.longBreakMax.value) || 15,
    longBreakUnit: el.longBreakUnit.value || 'minutes',
    skipCooldownHours: Math.max(0, Number(el.skipCooldownHours.value) || 0),
    activeHoursEnabled: el.optActiveHours.checked,
    activeStart: el.activeStart.value || '07:00',
    activeEnd: el.activeEnd.value || '22:30',
    autoActivateTab: el.optAutoActivateTab.checked,
    smoothBrowse: el.optSmoothBrowse.checked,
    buySell: el.optBuySell.checked,
    autoJoin: el.optAutoJoin.checked,
    skipPosted: el.optSkipPosted.checked,
    loopForever: el.optLoopForever.checked,
  };
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
}

async function saveHistory() {
  await chrome.storage.local.set({ [HISTORY_KEY]: postedHistory });
  updateGroupCounters();
}

function renderTelegramStatus(cfg = telegramConfig) {
  el.tgStatusBox.classList.remove('ok', 'err');
  if (!cfg.enabled) {
    el.tgStatusBox.textContent = cfg.botUsername
      ? `Bot @${cfg.botUsername} đã lưu (đang tắt đồng bộ).`
      : 'Chưa bật đồng bộ Telegram.';
    return;
  }
  if (!cfg.botToken.trim()) {
    el.tgStatusBox.classList.add('err');
    el.tgStatusBox.textContent = 'Hãy nhập Bot Token từ @BotFather để bắt đầu đồng bộ.';
    return;
  }
  if (cfg.lastError) {
    el.tgStatusBox.classList.add('err');
    el.tgStatusBox.textContent = `Lỗi Telegram: ${cfg.lastError}`;
    return;
  }
  el.tgStatusBox.classList.add('ok');
  const botLabel = cfg.botUsername ? `@${cfg.botUsername}` : 'Bot Telegram';
  const syncLabel = cfg.lastSyncAt ? ` · đồng bộ lúc ${cfg.lastSyncAt}` : '';
  el.tgStatusBox.textContent = `Đang bật ${botLabel}${syncLabel}`;
}

async function saveTelegramConfig(extraPatch = {}) {
  const newToken = el.tgBotToken.value.trim();
  const tokenChanged = newToken !== (telegramConfig.botToken || '').trim();

  telegramConfig = {
    ...telegramConfig,
    enabled: el.tgEnabled.checked,
    botToken: newToken,
    allowedChatIds: el.tgAllowedChats.value.trim(),
    replyConfirm: el.tgReplyConfirm.checked,
    notifyEvents: el.tgNotifyEvents.checked,
    ...(tokenChanged ? { lastUpdateId: 0, botUsername: '', lastError: '' } : {}),
    ...extraPatch,
  };

  await chrome.storage.local.set({ [TELEGRAM_STORAGE_KEY]: telegramConfig });
  renderTelegramStatus();
  updateTelegramForegroundPolling();
  chrome.runtime.sendMessage({ action: 'ENSURE_TELEGRAM_ALARM' }).catch(() => {});
}

async function triggerTelegramSync(manual = false) {
  if (!telegramConfig.enabled || !telegramConfig.botToken.trim()) {
    if (manual) {
      el.tgStatusBox.classList.remove('ok');
      el.tgStatusBox.classList.add('err');
      el.tgStatusBox.textContent = 'Hãy bật đồng bộ và nhập Bot Token trước khi đồng bộ.';
    }
    return;
  }
  if (manual) {
    el.tgStatusBox.classList.remove('ok', 'err');
    el.tgStatusBox.textContent = 'Đang kiểm tra tin nhắn mới từ Telegram...';
  }
  try {
    const res = await chrome.runtime.sendMessage({ action: 'SYNC_TELEGRAM_NOW' });
    if (manual && res?.ok) {
      if (res.addedGroupsCount > 0 || res.updatedPost) {
        appendLog(
          `📲 Đồng bộ Telegram xong: +${res.addedGroupsCount} nhóm mới` +
            (res.updatedPost ? ', đã cập nhật bài viết' : '') +
            '.',
          'ok'
        );
      } else {
        el.tgStatusBox.classList.add('ok');
        el.tgStatusBox.textContent = `Đã đồng bộ lúc ${new Date().toLocaleTimeString('vi-VN')} (không có link mới).`;
      }
    } else if (manual && res?.error) {
      el.tgStatusBox.classList.add('err');
      el.tgStatusBox.textContent = `Lỗi Telegram: ${res.error}`;
    }
  } catch (err) {
    if (manual) {
      el.tgStatusBox.classList.add('err');
      el.tgStatusBox.textContent = `Không thể đồng bộ: ${err.message}`;
    }
  }
}

function updateTelegramForegroundPolling() {
  if (telegramPollTimer) {
    clearInterval(telegramPollTimer);
    telegramPollTimer = null;
  }
  if (telegramConfig.enabled && telegramConfig.botToken.trim()) {
    telegramPollTimer = setInterval(() => {
      triggerTelegramSync(false);
    }, 6000);
  }
}

async function loadSavedState() {
  const data = await chrome.storage.local.get([
    STORAGE_KEY,
    HISTORY_KEY,
    SHARE_MAP_STORAGE_KEY,
    TELEGRAM_STORAGE_KEY,
    TELEGRAM_EVENT_KEY,
    TELEGRAM_CMD_KEY,
  ]);
  postedHistory = data[HISTORY_KEY] || {};
  shareLinkMap = data[SHARE_MAP_STORAGE_KEY] || {};
  telegramConfig = { ...DEFAULT_TELEGRAM_CONFIG, ...(data[TELEGRAM_STORAGE_KEY] || {}) };
  lastSeenTelegramEventId = data[TELEGRAM_EVENT_KEY]?.id || '';
  lastSeenTelegramCmdId = data[TELEGRAM_CMD_KEY]?.id || '';

  const saved = data[STORAGE_KEY];
  if (saved) {
    el.runModeRadios.forEach((r) => {
      r.checked = r.value === (saved.runMode || 'assisted');
    });

    if (Array.isArray(saved.postTemplates) && saved.postTemplates.length > 0) {
      postTemplates = saved.postTemplates;
      activeTemplateId = saved.activeTemplateId || postTemplates[0].id;
      if (!postTemplates.some((t) => t.id === activeTemplateId)) {
        activeTemplateId = postTemplates[0].id;
      }
    } else {
      postTemplates = [
        { id: 'tpl_1', name: 'Mẫu 1 (Mazda)', text: saved.postText ?? SAMPLE_POST_TEXT },
      ];
      activeTemplateId = 'tpl_1';
    }
    el.postText.value = getActiveTemplate()?.text ?? SAMPLE_POST_TEXT;
    el.optRotateTemplates.checked = Boolean(saved.rotateTemplates);

    el.groupsText.value = saved.groupsText ?? '';
    el.delayMin.value = saved.delayMin ?? 180;
    el.delayMax.value = saved.delayMax ?? 360;
    el.delayUnit.value = saved.delayUnit || 'seconds';
    el.longBreakEvery.value = saved.longBreakEvery ?? 5;
    if (saved.longBreakUnit) {
      el.longBreakUnit.value = saved.longBreakUnit;
      el.longBreakMin.value = saved.longBreakMin ?? 10;
      el.longBreakMax.value = saved.longBreakMax ?? 15;
    } else {
      // Backwards-compatible migration from old seconds-only storage
      el.longBreakUnit.value = 'minutes';
      el.longBreakMin.value = saved.longBreakMin ? Math.max(1, Math.round(saved.longBreakMin / 60)) : 10;
      el.longBreakMax.value = saved.longBreakMax ? Math.max(1, Math.round(saved.longBreakMax / 60)) : 15;
    }
    el.skipCooldownHours.value = saved.skipCooldownHours ?? 0;
    el.optActiveHours.checked = saved.activeHoursEnabled ?? true;
    el.activeStart.value = saved.activeStart || '07:00';
    el.activeEnd.value = saved.activeEnd || '22:30';
    el.optAutoActivateTab.checked = saved.autoActivateTab ?? true;
    el.optSmoothBrowse.checked = saved.smoothBrowse ?? true;
    el.optBuySell.checked = saved.buySell ?? true;
    el.optAutoJoin.checked = saved.autoJoin ?? true;
    el.optSkipPosted.checked = saved.skipPosted ?? true;
    el.optLoopForever.checked = saved.loopForever ?? false;
  } else {
    postTemplates = [{ id: 'tpl_1', name: 'Mẫu 1 (Mazda)', text: SAMPLE_POST_TEXT }];
    activeTemplateId = 'tpl_1';
    el.postText.value = SAMPLE_POST_TEXT;
  }

  renderTemplateSelector();
  el.tgEnabled.checked = Boolean(telegramConfig.enabled);
  el.tgBotToken.value = telegramConfig.botToken || '';
  el.tgAllowedChats.value = telegramConfig.allowedChatIds || '';
  el.tgReplyConfirm.checked = telegramConfig.replyConfirm ?? true;
  el.tgNotifyEvents.checked = telegramConfig.notifyEvents ?? true;
  renderTelegramStatus();
  updateTelegramForegroundPolling();

  updatePostCounters();
  updateGroupCounters();
  publishRuntimeStatus({ state: 'idle', currentGroup: '', progress: '', nextActionAt: '', nextActionReason: '' });
}

// ---------- Media Rendering ----------

async function renderMediaGrid() {
  for (const url of mediaThumbUrls) {
    URL.revokeObjectURL(url);
  }
  mediaThumbUrls = [];

  const items = await listMediaFiles();
  el.mediaCount.textContent = String(items.length);
  el.mediaGrid.innerHTML = '';

  for (let idx = 0; idx < items.length; idx += 1) {
    const item = items[idx];
    const card = document.createElement('div');
    card.className = 'media-item';

    if (idx === 0) {
      const badge = document.createElement('span');
      badge.className = 'media-badge-cover';
      badge.textContent = '#1 Bìa';
      card.appendChild(badge);
    }

    if (item.type.startsWith('video/')) {
      const vid = document.createElement('div');
      vid.className = 'media-video-badge';
      vid.textContent = '🎬 VIDEO';
      card.appendChild(vid);
    } else {
      const url = URL.createObjectURL(item.blob);
      mediaThumbUrls.push(url);
      const img = document.createElement('img');
      img.className = 'media-thumb';
      img.src = url;
      img.alt = item.name;
      card.appendChild(img);
    }

    const cap = document.createElement('div');
    cap.className = 'media-caption';
    cap.title = `${item.name} (${formatSize(item.size)})`;
    cap.textContent = `${item.name}`;
    card.appendChild(cap);

    const controls = document.createElement('div');
    controls.className = 'media-controls';

    const leftBtn = document.createElement('button');
    leftBtn.className = 'media-move-btn';
    leftBtn.type = 'button';
    leftBtn.textContent = '◀';
    leftBtn.title = 'Đưa sang trái';
    leftBtn.disabled = idx === 0;
    leftBtn.addEventListener('click', async () => {
      await moveMediaFile(item.id, -1);
      await renderMediaGrid();
    });

    const orderLabel = document.createElement('span');
    orderLabel.className = 'media-order-label';
    orderLabel.textContent = `#${idx + 1}`;

    const rightBtn = document.createElement('button');
    rightBtn.className = 'media-move-btn';
    rightBtn.type = 'button';
    rightBtn.textContent = '▶';
    rightBtn.title = 'Đưa sang phải';
    rightBtn.disabled = idx === items.length - 1;
    rightBtn.addEventListener('click', async () => {
      await moveMediaFile(item.id, 1);
      await renderMediaGrid();
    });

    controls.appendChild(leftBtn);
    controls.appendChild(orderLabel);
    controls.appendChild(rightBtn);
    card.appendChild(controls);

    const delBtn = document.createElement('button');
    delBtn.className = 'media-del';
    delBtn.type = 'button';
    delBtn.textContent = '×';
    delBtn.title = 'Xóa file này';
    delBtn.addEventListener('click', async () => {
      await deleteMediaFile(item.id);
      await renderMediaGrid();
    });
    card.appendChild(delBtn);

    el.mediaGrid.appendChild(card);
  }
}

// ---------- Chrome Tab Orchestration ----------

async function bindCurrentActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    throw new Error('Không tìm thấy tab Chrome đang hoạt động.');
  }
  workingTabId = tab.id;
  el.tabInfo.textContent = `Tab #${tab.id}: ${tab.title || '(Đang tải)'} — ${tab.url || ''}`;
  return tab;
}

async function ensureWorkingTab(activate = false, fallbackUrl = 'https://www.facebook.com/') {
  if (workingTabId !== null) {
    try {
      const existing = await chrome.tabs.get(workingTabId);
      if (existing?.id) {
        if (activate) {
          await chrome.tabs.update(existing.id, { active: true }).catch(() => {});
          if (existing.windowId !== undefined) {
            await chrome.windows.update(existing.windowId, { focused: true }).catch(() => {});
          }
        }
        el.tabInfo.textContent = `Tab #${existing.id}: ${existing.title || ''} — ${existing.url || ''}`;
        return existing;
      }
    } catch {
      workingTabId = null;
    }
  }

  // Try to reuse an already-open Facebook tab in current window before falling back
  const allTabs = await chrome.tabs.query({ currentWindow: true }).catch(() => []);
  const fbTab = allTabs.find((t) => t.id && /(^https?:\/\/)?([^/]+\.)?facebook\.com/i.test(t.url || ''));
  if (fbTab?.id) {
    workingTabId = fbTab.id;
    if (activate) {
      await chrome.tabs.update(fbTab.id, { active: true }).catch(() => {});
    }
    el.tabInfo.textContent = `Tab #${fbTab.id}: ${fbTab.title || ''} — ${fbTab.url || ''}`;
    return fbTab;
  }

  // Try active tab, or create 1 single clean tab if previous tab was closed
  const activeTab = allTabs.find((t) => t.active && t.id && !String(t.url || '').startsWith('chrome://'));
  if (activeTab?.id) {
    workingTabId = activeTab.id;
    el.tabInfo.textContent = `Tab #${activeTab.id}: ${activeTab.title || ''} — ${activeTab.url || ''}`;
    return activeTab;
  }

  const created = await chrome.tabs.create({ url: fallbackUrl, active: activate });
  workingTabId = created.id;
  el.tabInfo.textContent = `Tab #${created.id} (đã tự khôi phục): ${fallbackUrl}`;
  return created;
}

function navigateTabAndWait(tabId, url, activate = false, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timer);
    };

    const onUpdated = (updatedTabId, info) => {
      if (updatedTabId === tabId && info.status === 'complete' && !settled) {
        settled = true;
        cleanup();
        resolve();
      }
    };

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        resolve(); // Continue even if background analytics keeps loading
      }
    }, timeoutMs);

    chrome.tabs.onUpdated.addListener(onUpdated);
    const updateProps = activate ? { url, active: true } : { url };
    chrome.tabs.update(tabId, updateProps).catch((err) => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(err);
      }
    });
  });
}

async function injectContentScript(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content.js'],
  });
}

async function sendTabMessage(tabId, message) {
  return await chrome.tabs.sendMessage(tabId, message);
}

async function stageMediaToTab(tabId, mediaItems) {
  await sendTabMessage(tabId, { action: 'CLEAR_STAGED_MEDIA' });
  for (let i = 0; i < mediaItems.length; i += 1) {
    const item = mediaItems[i];
    const base64 = await blobToBase64(item.blob);
    await sendTabMessage(tabId, {
      action: 'STAGE_MEDIA_ITEM',
      item: {
        name: item.name,
        type: item.type,
        base64,
      },
    });
  }
}

function waitForUserPrompt({ title, desc, confirmText, skipText, isWarning = false }) {
  el.promptTitle.textContent = title;
  el.promptDesc.textContent = desc;
  el.btnPromptConfirm.textContent = confirmText;
  el.btnPromptSkip.textContent = skipText || 'Bỏ qua nhóm này';
  el.btnPromptSkip.classList.toggle('hidden', !skipText);
  el.actionPrompt.classList.toggle('warning', isWarning);
  el.actionPrompt.classList.remove('hidden');

  return new Promise((resolve) => {
    promptResolver = (decision) => {
      promptResolver = null;
      el.actionPrompt.classList.add('hidden');
      resolve(decision);
    };
  });
}

async function waitWhilePaused() {
  while (isPaused && !stopRequested) {
    await sleep(300);
  }
}

async function waitForOnlineIfNeeded() {
  if (typeof navigator === 'undefined' || navigator.onLine) return;
  setBadge('Mất mạng', 'waiting');
  appendLog('📡 Phát hiện mất kết nối mạng → đang chờ có mạng trở lại...', 'warn');
  publishRuntimeStatus({ state: 'waiting', nextActionAt: '', nextActionReason: 'Đang chờ có mạng trở lại' });
  while (!navigator.onLine && !stopRequested) {
    await sleep(2000);
  }
  if (!stopRequested) {
    appendLog('✅ Đã có mạng trở lại — chờ 3 giây ổn định rồi chạy tiếp.', 'ok');
    await sleep(3000);
  }
}

function setKeepAwake(enabled) {
  try {
    if (!chrome.power) return;
    if (enabled) {
      chrome.power.requestKeepAwake('system');
    } else {
      chrome.power.releaseKeepAwake();
    }
  } catch {
    // Ignore if power permission not granted
  }
}

async function countdownDelay(totalSeconds, label) {
  const durationSec = Math.max(0, Math.round(totalSeconds));
  if (durationSec <= 0) return;

  skipWaitRequested = false;
  let endAt = Date.now() + durationSec * 1000;
  let pausedRemainingMs = null;

  const formatTargetHhMm = (ms) => {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  setBadge('Đang nghỉ chờ', 'waiting');
  el.btnSkipWait.classList.remove('hidden');
  publishRuntimeStatus({
    state: 'waiting',
    nextActionAt: formatTargetHhMm(endAt),
    nextActionReason: label,
  });

  try {
    while (!stopRequested && !skipWaitRequested) {
      if (isPaused) {
        if (pausedRemainingMs === null) {
          pausedRemainingMs = Math.max(0, endAt - Date.now());
          publishRuntimeStatus({ state: 'paused', nextActionAt: '', nextActionReason: 'Đã tạm dừng' });
        }
        el.countdownText.textContent = `⏸ Đã tạm dừng (còn ${formatDuration(Math.ceil(pausedRemainingMs / 1000))})`;
        await sleep(300);
        continue;
      }

      if (pausedRemainingMs !== null) {
        endAt = Date.now() + pausedRemainingMs;
        pausedRemainingMs = null;
        setBadge('Đang nghỉ chờ', 'waiting');
        publishRuntimeStatus({
          state: 'waiting',
          nextActionAt: formatTargetHhMm(endAt),
          nextActionReason: label,
        });
      }

      const remainingMs = endAt - Date.now();
      if (remainingMs <= 0) break;

      const remSec = Math.ceil(remainingMs / 1000);
      if (durationSec >= 60) {
        el.countdownText.textContent = `⏳ Tới ${formatTargetHhMm(endAt)} (còn ${formatDuration(remSec)})`;
      } else {
        el.countdownText.textContent = `⏳ ${label}: ${formatDuration(remSec)}`;
      }
      await sleep(Math.min(1000, remainingMs));
    }
  } finally {
    el.btnSkipWait.classList.add('hidden');
    el.countdownText.textContent = '';
    skipWaitRequested = false;
  }
}

function recordGroupOutcome(group, groupName, status, note, extraKey = null) {
  const nowDate = new Date();
  const now = nowDate.toLocaleString('vi-VN');
  runReportRows.push({ time: now, groupKey: group.groupKey, groupName, url: group.url, status, note });

  if (status === 'posted' || status === 'pending_approval') {
    const entry = {
      groupKey: group.groupKey,
      groupName,
      url: group.url,
      status,
      note,
      updatedAt: now,
      updatedAtTs: nowDate.getTime(),
    };
    postedHistory[group.groupKey.toLowerCase()] = entry;
    if (extraKey && extraKey.toLowerCase() !== group.groupKey.toLowerCase()) {
      postedHistory[extraKey.toLowerCase()] = entry;
    }
    saveHistory();
  }
}

// ---------- Main Orchestration Loop ----------

async function runCampaign() {
  syncActiveTemplateFromEditor();
  const hasAnyPostText = el.optRotateTemplates.checked
    ? postTemplates.some((t) => String(t.text || '').trim().length > 0)
    : el.postText.value.trim().length > 0;
  const mediaItems = await listMediaFiles();
  const allGroups = parseGroupList(el.groupsText.value);

  if (!hasAnyPostText && mediaItems.length === 0) {
    alert('Hãy nhập nội dung bài viết hoặc chọn ít nhất 1 ảnh trước khi chạy.');
    switchTab('content');
    return;
  }
  if (allGroups.length === 0) {
    alert('Chưa có link nhóm Facebook hợp lệ nào. Hãy dán danh sách link nhóm vào tab "2. Nhóm & Cài đặt".');
    switchTab('groups');
    return;
  }

  const skipPosted = el.optSkipPosted.checked;
  const queue = skipPosted ? allGroups.filter((g) => !isAlreadyPosted(g.groupKey)) : allGroups;
  const skippedBefore = allGroups.length - queue.length;

  if (queue.length === 0) {
    alert('Tất cả các nhóm trong danh sách đều đã đăng trước đó. Hãy bỏ tick "Bỏ qua các nhóm đã đăng" hoặc bấm "Xóa lịch sử đã đăng".');
    switchTab('groups');
    return;
  }

  await saveFormState();
  switchTab('run');

  isRunning = true;
  isPaused = false;
  stopRequested = false;
  runReportRows = [];
  sessionStats = { posted: 0, pending: 0, skipped: 0, failed: 0 };
  updateStatsUi();

  el.btnStartPause.textContent = '⏸ Tạm dừng';
  el.btnStop.disabled = false;
  setBadge('Đang chạy', 'running');

  const mode = getRunMode();
  const loopForever = mode === 'auto' && el.optLoopForever.checked;
  const delayUnit = el.delayUnit.value || 'seconds';
  const longBreakUnit = el.longBreakUnit.value || 'minutes';
  const delayMinSec = Math.max(5, unitToSeconds(el.delayMin.value, delayUnit) || 180);
  const delayMaxSec = Math.max(delayMinSec, unitToSeconds(el.delayMax.value, delayUnit) || delayMinSec);
  const longBreakEvery = Math.max(0, Number(el.longBreakEvery.value) || 0);
  const longBreakMinSec = Math.max(30, unitToSeconds(el.longBreakMin.value, longBreakUnit) || 600);
  const longBreakMaxSec = Math.max(longBreakMinSec, unitToSeconds(el.longBreakMax.value, longBreakUnit) || longBreakMinSec);

  appendLog(
    `Bắt đầu đợt đăng (${mode === 'assisted' ? 'Hỗ trợ bán tự động' : 'Tự động chậm rãi'}): ${queue.length} nhóm, ${mediaItems.length} file đính kèm, nghỉ mỗi nhóm ${formatDuration(delayMinSec)}–${formatDuration(delayMaxSec)}.` +
      (loopForever ? ' (Bật tự lặp lại danh sách)' : '') +
      (skippedBefore > 0 ? ` (Bỏ qua ${skippedBefore} nhóm đã đăng)` : ''),
    'info'
  );

  try {
    setKeepAwake(true);
    const tab = await ensureWorkingTab(el.optAutoActivateTab.checked);
    appendLog(`Sử dụng duy nhất Tab #${tab.id}.`, 'info');
    publishRuntimeStatus({
      state: 'running',
      mode,
      currentGroup: '',
      progress: `0 / ${queue.length}`,
      nextActionAt: '',
      nextActionReason: '',
    });

    let successInSession = 0;
    let templateStepIndex = 0;
    let roundNumber = 1;
    let currentQueue = [...queue];
    let currentMediaItems = mediaItems;

    const appendNewlyAddedGroups = (queueArr, queuedKeys, seenKeys) => {
      const latestGroups = parseGroupList(el.groupsText.value);
      let addedNow = 0;
      for (const g of latestGroups) {
        const k = g.groupKey.toLowerCase();
        if (queuedKeys.has(k) || seenKeys.has(k)) continue;
        if (el.optSkipPosted.checked && isAlreadyPosted(k)) continue;
        queuedKeys.add(k);
        queueArr.push(g);
        addedNow += 1;
      }
      if (addedNow > 0) {
        appendLog(
          `📲 Phát hiện ${addedNow} nhóm mới vừa thêm → tự nối vào hàng đợi đang chạy (tổng: ${queueArr.length} nhóm).`,
          'ok'
        );
      }
      return addedNow;
    };

    while (!stopRequested) {
      let rateLimitedHit = false;
      const seenInThisRound = new Set();
      const queuedKeys = new Set(currentQueue.map((g) => g.groupKey.toLowerCase()));

      for (let i = 0; i < currentQueue.length; i += 1) {
        if (stopRequested) break;
        await waitWhilePaused();
        if (stopRequested) break;

        // Check Active Hours window (e.g. 07:00 - 22:30) before opening next group
        if (el.optActiveHours.checked) {
          const sleepUntilActive = getSecondsUntilActiveWindow(
            new Date(),
            el.activeStart.value || '07:00',
            el.activeEnd.value || '22:30'
          );
          if (sleepUntilActive > 0) {
            const startStr = el.activeStart.value || '07:00';
            const endStr = el.activeEnd.value || '22:30';
            appendLog(
              `🌙 Ngoài khung giờ hoạt động (${startStr}–${endStr}) → tự ngủ chờ ${formatDuration(sleepUntilActive)} tới ${startStr}...`,
              'info'
            );
            notifyTelegram(
              `🌙 Ngoài khung giờ hoạt động (${startStr}–${endStr}). Extension tự ngủ chờ tới ${startStr} rồi đăng tiếp.`
            );
            await countdownDelay(sleepUntilActive, `Chờ tới khung giờ ${startStr}`);
            if (stopRequested) break;
            await waitWhilePaused();
            if (stopRequested) break;
          }
        }

        // Wait cleanly if Wi-Fi/internet dropped during a long rest
        await waitForOnlineIfNeeded();
        if (stopRequested) break;

        const group = currentQueue[i];
        let effectiveGroup = group;
        const roundPrefix = loopForever ? `Vòng ${roundNumber} · ` : '';
        const progressLabel = `${roundPrefix}${i + 1} / ${currentQueue.length}`;
        el.progressText.textContent = `${progressLabel} — ${group.groupKey}`;
        el.progressFill.style.width = `${Math.round((i / currentQueue.length) * 100)}%`;
        setBadge(`Nhóm ${i + 1}/${currentQueue.length}`, 'running');
        publishRuntimeStatus({
          state: 'running',
          currentGroup: group.groupKey,
          progress: progressLabel,
          nextActionAt: '',
          nextActionReason: '',
        });

        // Recover & activate working tab before every group (handles 10-hour rest or closed tabs cleanly)
        const shouldActivate = el.optAutoActivateTab.checked;
        const activeTab = await ensureWorkingTab(shouldActivate, group.url);
        workingTabId = activeTab.id;

        syncActiveTemplateFromEditor();
        const chosenTpl = selectTemplateForStep(
          postTemplates,
          activeTemplateId,
          el.optRotateTemplates.checked,
          templateStepIndex
        );
        const resolvedPost = resolveSpintax((chosenTpl?.text || '').replace(/\r\n/g, '\n').trim());
        if (el.optRotateTemplates.checked && postTemplates.length > 1 && chosenTpl?.name) {
          appendLog(`📝 Xoay vòng mẫu bài: "${chosenTpl.name}"`, 'info');
        }

        let targetUrl = group.url;
        let result = null;
        let skippedAsDuplicate = false;

        // Up to 2 attempts if Buy & Sell modal requires direct /buy_sell_discussion navigation
        for (let attempt = 1; attempt <= 2; attempt += 1) {
          if (stopRequested) break;
          appendLog(`[${progressLabel}] Mở nhóm trên tab hiện tại: ${targetUrl}`, 'info');
          await navigateTabAndWait(workingTabId, targetUrl, shouldActivate);
          if (group.isShareLink || /\/share\/g\//i.test(targetUrl)) {
            const shareDeadline = Date.now() + 8000;
            while (Date.now() < shareDeadline && !stopRequested) {
              const curTab = await chrome.tabs.get(workingTabId).catch(() => null);
              if (curTab && curTab.status === 'complete' && !/\/share\/g\//i.test(curTab.url || '')) {
                break;
              }
              await sleep(400);
            }
          }
          await sleep(2200);

          if (stopRequested) break;

          // Resolve real /groups/<id> after /share/g/ redirect to catch cross-format duplicates before posting!
          if (attempt === 1) {
            const landedTab = await chrome.tabs.get(workingTabId).catch(() => null);
            const landedParsed = landedTab?.url ? normalizeFacebookGroupUrl(landedTab.url) : null;
            if (landedParsed && !landedParsed.isShareLink) {
              if (group.isShareLink) {
                shareLinkMap[group.groupKey.toLowerCase()] = {
                  groupKey: landedParsed.groupKey,
                  url: landedParsed.url,
                };
                await saveShareLinkMap();
                // Auto-upgrade /share/g/ link to canonical /groups/ URL & deduplicate textarea
                const cleaned = analyzeGroupLines(el.groupsText.value, shareLinkMap);
                if (cleaned.cleanedText !== el.groupsText.value.trim()) {
                  el.groupsText.value = cleaned.cleanedText;
                  updateGroupCounters();
                  await saveFormState();
                }
              }
              effectiveGroup = landedParsed;
            }

            const effKey = effectiveGroup.groupKey.toLowerCase();
            if (seenInThisRound.has(effKey)) {
              skippedAsDuplicate = true;
              result = {
                status: 'skipped',
                groupName: effectiveGroup.groupKey,
                note: `Trùng nhóm (${effectiveGroup.url}) đã xử lý trong cùng đợt chạy → tự bỏ qua.`,
              };
              break;
            }
            if (el.optSkipPosted.checked && isAlreadyPosted(effKey)) {
              skippedAsDuplicate = true;
              result = {
                status: 'skipped',
                groupName: effectiveGroup.groupKey,
                note: `Trùng với nhóm đã đăng trước đó (${effectiveGroup.url}) → tự bỏ qua để không đăng trùng.`,
              };
              break;
            }
            seenInThisRound.add(effKey);
          }

          await injectContentScript(workingTabId);

          if (currentMediaItems.length > 0) {
            await stageMediaToTab(workingTabId, currentMediaItems);
          } else {
            await sendTabMessage(workingTabId, { action: 'CLEAR_STAGED_MEDIA' });
          }

          result = await sendTabMessage(workingTabId, {
            action: 'PROCESS_GROUP',
            payload: {
              postText: resolvedPost,
              mode,
              smoothBrowse: el.optSmoothBrowse.checked && attempt === 1,
              preferBuySellDiscussion: el.optBuySell.checked,
              autoJoinGroup: el.optAutoJoin.checked,
            },
          });

          // Handle login / checkpoint / CAPTCHA pause
          while (result?.status === 'needs_auth' && !stopRequested) {
            setBadge('Cần xác minh', 'waiting');
            publishRuntimeStatus({ state: 'waiting_auth', currentGroup: group.groupKey });
            appendLog(`⚠️ ${result.note}`, 'warn');
            notifyTelegram(
              `⚠️ [CẦN XÁC MINH] Facebook yêu cầu đăng nhập / Checkpoint tại nhóm ${group.groupKey}.\nHãy xử lý trên Chrome rồi bấm Tiếp tục.`
            );
            const choice = await waitForUserPrompt({
              title: '⚠️ Facebook yêu cầu đăng nhập / xác minh',
              desc: `${result.note}. Hãy xử lý trực tiếp trên tab Facebook bên cạnh rồi bấm Tiếp tục.`,
              confirmText: 'Đã xong → Thử lại nhóm này',
              skipText: 'Bỏ qua nhóm này',
              isWarning: true,
            });
            if (stopRequested || choice === 'stop') break;
            if (choice === 'skip') {
              result = { status: 'skipped', groupName: group.groupKey, note: 'Bỏ qua do cần xác minh' };
              break;
            }
            await navigateTabAndWait(workingTabId, targetUrl, shouldActivate);
            await sleep(2000);
            await injectContentScript(workingTabId);
            if (currentMediaItems.length > 0) await stageMediaToTab(workingTabId, currentMediaItems);
            result = await sendTabMessage(workingTabId, {
              action: 'PROCESS_GROUP',
              payload: {
                postText: resolvedPost,
                mode,
                smoothBrowse: false,
                preferBuySellDiscussion: el.optBuySell.checked,
                autoJoinGroup: el.optAutoJoin.checked,
              },
            });
          }

          if (result?.status === 'redirect_discussion' && attempt === 1) {
            appendLog('🔄 Nhóm Mua bán → chuyển thẳng sang trang Thảo luận...', 'info');
            targetUrl = result.discussionUrl || `${group.url.replace(/\/+$/, '')}/buy_sell_discussion`;
            continue;
          }

          break;
        }

        if (stopRequested || !result) break;

        const groupName = result.groupName || group.groupKey;
        let nextDelayNote = '';

        // Assisted mode: content + images are filled, wait for human to review & click Post
        if (result.status === 'ready_for_manual_post') {
          setBadge('Chờ bấm Đăng', 'waiting');
          publishRuntimeStatus({ state: 'waiting_manual', currentGroup: groupName });
          appendLog(`✍️ [${groupName}] ${result.note}`, 'ok');

          const decision = await waitForUserPrompt({
            title: `✅ Đã điền bài vào "${groupName}"`,
            desc: 'Hãy kiểm tra lại emoji, khoảng trống và ảnh trên khung Facebook bên cạnh rồi tự tay bấm nút "Đăng". Sau khi đăng xong, bấm nút bên dưới để sang nhóm tiếp theo.',
            confirmText: 'Đã bấm Đăng → Nhóm tiếp theo',
            skipText: 'Bỏ qua nhóm này',
            isWarning: false,
          });

          if (stopRequested || decision === 'stop') break;

          if (decision === 'confirm') {
            sessionStats.posted += 1;
            successInSession += 1;
            templateStepIndex += 1;
            recordGroupOutcome(
              effectiveGroup,
              groupName,
              'posted',
              'Người dùng đã kiểm tra và bấm Đăng (Bán tự động)',
              group.groupKey
            );
            appendLog(`✅ [${groupName}] Đã đánh dấu hoàn thành.`, 'ok');
          } else {
            sessionStats.skipped += 1;
            recordGroupOutcome(effectiveGroup, groupName, 'skipped', 'Người dùng chọn bỏ qua');
            appendLog(`⏭️ [${groupName}] Đã bỏ qua.`, 'warn');
          }
        } else if (result.status === 'posted') {
          sessionStats.posted += 1;
          successInSession += 1;
          templateStepIndex += 1;
          recordGroupOutcome(effectiveGroup, groupName, 'posted', result.note, group.groupKey);
          appendLog(`✅ [${groupName}] ${result.note}`, 'ok');
        } else if (result.status === 'pending_approval') {
          sessionStats.pending += 1;
          successInSession += 1;
          templateStepIndex += 1;
          recordGroupOutcome(effectiveGroup, groupName, 'pending_approval', result.note, group.groupKey);
          appendLog(`🕒 [${groupName}] ${result.note}`, 'warn');
        } else if (result.status === 'skipped') {
          sessionStats.skipped += 1;
          recordGroupOutcome(effectiveGroup, groupName, 'skipped', result.note);
          const skipIcon = skippedAsDuplicate ? '🔁' : result.joinedGroup ? '🤝' : '⏭️';
          appendLog(`${skipIcon} [${groupName}] ${result.note}`, result.joinedGroup ? 'info' : 'warn');
          if (result.joinedGroup) {
            notifyTelegram(`🤝 [${groupName}] Đã tự bấm "Tham gia nhóm" — bỏ qua đợt này, tự đăng ở đợt sau.`);
          }
        } else {
          sessionStats.failed += 1;
          recordGroupOutcome(effectiveGroup, groupName, 'failed', result.note || 'Lỗi không xác định');
          appendLog(`❌ [${groupName}] ${result.note || 'Lỗi không xác định'}`, 'err');
          notifyTelegram(
            result.rateLimited
              ? `🚨 [DỪNG KHẨN CẤP] Facebook cảnh báo giới hạn tính năng tại nhóm "${groupName}". Extension đã tự dừng để bảo vệ tài khoản!`
              : `❌ [${groupName}] Đăng bài lỗi: ${result.note || 'Lỗi không xác định'}`
          );

          if (result.rateLimited) {
            appendLog('🚨 Facebook cảnh báo giới hạn tính năng! Đã tự dừng ngay để bảo vệ tài khoản.', 'err');
            rateLimitedHit = true;
            break;
          }
        }

        updateStatsUi();

        // Dynamically pull in any new groups added via Telegram / UI during the run
        appendNewlyAddedGroups(currentQueue, queuedKeys, seenInThisRound);
        el.progressFill.style.width = `${Math.round(((i + 1) / currentQueue.length) * 100)}%`;

        // Delay before next group (or before next loop round if looping)
        const hasMore = i < currentQueue.length - 1 || loopForever;
        let plannedWaitSec = 0;
        let plannedWaitLabel = '';

        if (hasMore && !stopRequested) {
          if (mode === 'assisted') {
            plannedWaitSec = randomInt(4, 9);
            plannedWaitLabel = 'Chuẩn bị sang nhóm tiếp';
          } else if (result.status === 'skipped') {
            plannedWaitSec = randomInt(8, 16);
            plannedWaitLabel = 'Nghỉ ngắn sau nhóm bỏ qua';
          } else if (
            longBreakEvery > 0 &&
            successInSession > 0 &&
            successInSession % longBreakEvery === 0 &&
            (result.status === 'posted' || result.status === 'pending_approval')
          ) {
            plannedWaitSec = randomInt(longBreakMinSec, longBreakMaxSec);
            plannedWaitLabel = 'Nghỉ dài tự nhiên';
          } else {
            plannedWaitSec = randomInt(delayMinSec, delayMaxSec);
            plannedWaitLabel = 'Chờ đăng nhóm tiếp';
          }
          if (plannedWaitSec >= 60) {
            const nextDate = new Date(Date.now() + plannedWaitSec * 1000);
            const hhmm = `${String(nextDate.getHours()).padStart(2, '0')}:${String(nextDate.getMinutes()).padStart(2, '0')}`;
            nextDelayNote = `\n⏳ Nhóm tiếp theo dự kiến lúc ${hhmm} (nghỉ ${formatDuration(plannedWaitSec)}).`;
          }
        }

        // Send concise Telegram status notification for completed posts in auto mode
        if (mode === 'auto' && (result.status === 'posted' || result.status === 'pending_approval')) {
          const icon = result.status === 'posted' ? '✅' : '🕒';
          const statusTxt = result.status === 'posted' ? 'Đã đăng bài' : 'Đã gửi bài (chờ duyệt)';
          notifyTelegram(
            `${icon} [${progressLabel}] ${statusTxt} vào "${groupName}"` +
              (el.optRotateTemplates.checked && chosenTpl?.name ? ` (${chosenTpl.name})` : '') +
              nextDelayNote
          );
        }

        if (!hasMore || stopRequested) continue;

        if (plannedWaitLabel === 'Nghỉ dài tự nhiên') {
          appendLog(`☕ Nghỉ dài ${formatDuration(plannedWaitSec)} sau ${successInSession} bài thành công...`, 'info');
        } else if (plannedWaitSec >= 60) {
          appendLog(`⏳ Nghỉ ${formatDuration(plannedWaitSec)} trước khi đăng nhóm tiếp theo...`, 'info');
        }
        await countdownDelay(plannedWaitSec, plannedWaitLabel);
        // Check again after long countdown (e.g. 10 hours) in case Telegram added new links while waiting
        appendNewlyAddedGroups(currentQueue, queuedKeys, seenInThisRound);
      }

      if (stopRequested || rateLimitedHit || !loopForever) {
        break;
      }

      // Prepare next round (picks up any newly added Telegram group links or updated post templates)
      roundNumber += 1;
      currentMediaItems = await listMediaFiles();
      const refreshedGroups = parseGroupList(el.groupsText.value);
      currentQueue = el.optSkipPosted.checked
        ? refreshedGroups.filter((g) => !isAlreadyPosted(g.groupKey))
        : refreshedGroups;

      if (currentQueue.length === 0) {
        appendLog(
          'ℹ️ Đã hết nhóm đủ điều kiện đăng cho vòng tiếp theo (đang bật bỏ qua nhóm đã đăng). Dừng vòng lặp.',
          'info'
        );
        break;
      }
      appendLog(`🔁 Bắt đầu vòng ${roundNumber} (${currentQueue.length} nhóm)...`, 'info');
    }

    if (stopRequested) {
      setBadge('Đã dừng', 'idle');
      appendLog('⏹ Đã dừng theo yêu cầu.', 'warn');
    } else {
      setBadge('Hoàn thành', 'done');
      const summary = `🎉 Hoàn tất đợt chạy: ✅ ${sessionStats.posted} đã đăng · 🕒 ${sessionStats.pending} chờ duyệt · ⏭️ ${sessionStats.skipped} bỏ qua · ❌ ${sessionStats.failed} lỗi.`;
      appendLog(summary, 'ok');
      notifyTelegram(summary);
    }
  } catch (err) {
    setBadge('Lỗi', 'waiting');
    appendLog(`❌ Lỗi thực thi: ${err.message}`, 'err');
    notifyTelegram(`❌ Extension gặp lỗi thực thi: ${err.message}`);
  } finally {
    setKeepAwake(false);
    isRunning = false;
    isPaused = false;
    el.btnSkipWait.classList.add('hidden');
    el.countdownText.textContent = '';
    el.actionPrompt.classList.add('hidden');
    el.btnStartPause.textContent = '▶ Bắt đầu';
    el.btnStop.disabled = true;
    publishRuntimeStatus({
      state: 'idle',
      currentGroup: '',
      progress: '',
      nextActionAt: '',
      nextActionReason: '',
    });
  }
}

// ---------- CSV Export ----------

function exportReportCsv() {
  if (runReportRows.length === 0) {
    alert('Chưa có kết quả nào trong đợt chạy hiện tại để xuất CSV.');
    return;
  }
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ['ThoiGian', 'GroupKey', 'TenNhom', 'LinkNhom', 'TrangThai', 'GhiChu'];
  const lines = [
    header.join(','),
    ...runReportRows.map((r) =>
      [r.time, r.groupKey, r.groupName, r.url, r.status, r.note].map(esc).join(',')
    ),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `bao-cao-dang-bai-${Date.now()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Event Bindings ----------

el.tabBtns.forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

el.postText.addEventListener('input', () => {
  updatePostCounters();
  saveFormState();
});

el.groupsText.addEventListener('input', () => {
  updateGroupCounters();
  saveFormState();
});

[
  ...el.runModeRadios,
  el.optRotateTemplates,
  el.delayMin,
  el.delayMax,
  el.delayUnit,
  el.longBreakEvery,
  el.longBreakMin,
  el.longBreakMax,
  el.longBreakUnit,
  el.skipCooldownHours,
  el.activeStart,
  el.activeEnd,
  el.optActiveHours,
  el.optAutoActivateTab,
  el.optSmoothBrowse,
  el.optBuySell,
  el.optAutoJoin,
  el.optSkipPosted,
  el.optLoopForever,
].forEach((node) => {
  node.addEventListener('change', () => {
    updateGroupCounters();
    saveFormState();
  });
});

// Post Templates event bindings
el.templateSelect.addEventListener('change', () => {
  syncActiveTemplateFromEditor();
  activeTemplateId = el.templateSelect.value;
  el.postText.value = getActiveTemplate()?.text ?? '';
  updatePostCounters();
  saveFormState();
});

el.btnAddTemplate.addEventListener('click', () => {
  syncActiveTemplateFromEditor();
  const defaultName = `Mẫu ${postTemplates.length + 1}`;
  const name = prompt('Nhập tên mẫu bài viết mới:', defaultName);
  if (name === null) return;
  const trimmedName = name.trim() || defaultName;
  const newTpl = {
    id: `tpl_${Date.now()}`,
    name: trimmedName,
    text: '',
  };
  postTemplates.push(newTpl);
  activeTemplateId = newTpl.id;
  renderTemplateSelector();
  el.postText.value = '';
  el.postText.focus();
  updatePostCounters();
  saveFormState();
});

el.btnRenameTemplate.addEventListener('click', () => {
  const active = getActiveTemplate();
  if (!active) return;
  const name = prompt('Đổi tên mẫu bài viết:', active.name);
  if (name === null || !name.trim()) return;
  active.name = name.trim();
  renderTemplateSelector();
  saveFormState();
});

el.btnDeleteTemplate.addEventListener('click', () => {
  if (postTemplates.length <= 1) return;
  const active = getActiveTemplate();
  if (!active) return;
  if (!confirm(`Xóa mẫu bài viết "${active.name}"?`)) return;
  postTemplates = postTemplates.filter((t) => t.id !== active.id);
  activeTemplateId = postTemplates[0].id;
  renderTemplateSelector();
  el.postText.value = getActiveTemplate()?.text ?? '';
  updatePostCounters();
  saveFormState();
});

el.btnSkipWait.addEventListener('click', () => {
  skipWaitRequested = true;
  appendLog('⚡ Đã bỏ qua thời gian chờ — chuyển sang đăng ngay.', 'info');
});

el.btnLoadSample.addEventListener('click', () => {
  el.postText.value = SAMPLE_POST_TEXT;
  updatePostCounters();
  saveFormState();
});

el.btnPreviewPost.addEventListener('click', () => {
  el.previewContent.textContent = resolveSpintax(el.postText.value);
  el.previewBox.classList.remove('hidden');
});

el.btnClosePreview.addEventListener('click', () => {
  el.previewBox.classList.add('hidden');
});

el.dropZone.addEventListener('click', () => el.mediaInput.click());
el.dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  el.dropZone.classList.add('dragover');
});
el.dropZone.addEventListener('dragleave', () => el.dropZone.classList.remove('dragover'));
el.dropZone.addEventListener('drop', async (e) => {
  e.preventDefault();
  el.dropZone.classList.remove('dragover');
  if (e.dataTransfer?.files?.length) {
    await addMediaFiles(e.dataTransfer.files);
    await renderMediaGrid();
  }
});

el.mediaInput.addEventListener('change', async () => {
  if (el.mediaInput.files?.length) {
    await addMediaFiles(el.mediaInput.files);
    el.mediaInput.value = '';
    await renderMediaGrid();
  }
});

el.btnClearMedia.addEventListener('click', async () => {
  await clearAllMediaFiles();
  await renderMediaGrid();
});

el.btnAddCurrentGroup.addEventListener('click', async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const parsed = tab?.url ? normalizeFacebookGroupUrl(tab.url) : null;
    if (!parsed) {
      alert('Tab hiện tại không phải trang nhóm Facebook (/groups/... hoặc /share/g/...).');
      return;
    }
    const analysis = analyzeGroupLines(el.groupsText.value, shareLinkMap);
    const exists = analysis.uniqueGroups.some(
      (g) => g.groupKey.toLowerCase() === parsed.groupKey.toLowerCase()
    );
    if (exists) {
      alert(`Nhóm này đã có sẵn trong danh sách:\n${parsed.url}`);
      return;
    }
    const cur = el.groupsText.value.trim();
    el.groupsText.value = cur ? `${cur}\n${parsed.url}` : parsed.url;
    updateGroupCounters();
    await saveFormState();
    appendLog(`➕ Đã thêm nhóm đang mở: ${parsed.url}`, 'ok');
  } catch (err) {
    alert(`Không thể đọc link tab hiện tại: ${err.message}`);
  }
});

el.btnDeduplicateGroups.addEventListener('click', () => deduplicateGroupsInput(true));

el.btnExportBackup.addEventListener('click', async () => {
  await saveFormState();
  const data = await chrome.storage.local.get([
    STORAGE_KEY,
    HISTORY_KEY,
    SHARE_MAP_STORAGE_KEY,
  ]);
  const backup = {
    version: '1.3.0',
    exportedAt: new Date().toISOString(),
    note: 'Sao luu cau hinh & lich su (khong bao gom Bot Token vi bao mat)',
    state: data[STORAGE_KEY] || {},
    history: data[HISTORY_KEY] || {},
    shareMap: data[SHARE_MAP_STORAGE_KEY] || {},
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  a.href = url;
  a.download = `fb-poster-backup-${stamp}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  appendLog('💾 Đã xuất file sao lưu cấu hình (.json).', 'info');
});

el.btnImportBackup.addEventListener('click', () => el.backupFileInput.click());
el.backupFileInput.addEventListener('change', async () => {
  const file = el.backupFileInput.files?.[0];
  el.backupFileInput.value = '';
  if (!file) return;
  try {
    const parsed = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
    if (!parsed || typeof parsed !== 'object' || !parsed.state) {
      throw new Error('File không đúng định dạng sao lưu của Extension.');
    }
    const patch = {
      [STORAGE_KEY]: parsed.state,
    };
    if (parsed.history && typeof parsed.history === 'object') {
      patch[HISTORY_KEY] = parsed.history;
    }
    if (parsed.shareMap && typeof parsed.shareMap === 'object') {
      patch[SHARE_MAP_STORAGE_KEY] = parsed.shareMap;
    }
    await chrome.storage.local.set(patch);
    await loadSavedState();
    appendLog(`📂 Đã khôi phục cấu hình từ "${file.name}".`, 'ok');
    alert('Đã khôi phục thành công mẫu bài, danh sách nhóm, cài đặt và lịch sử!');
  } catch (err) {
    alert(`Không thể khôi phục sao lưu: ${err.message}`);
  }
});

el.btnImportGroups.addEventListener('click', () => el.groupsFileInput.click());
el.groupsFileInput.addEventListener('change', async () => {
  const file = el.groupsFileInput.files?.[0];
  if (!file) return;
  const text = await file.text();
  el.groupsText.value = text.replace(/^\uFEFF/, '');
  el.groupsFileInput.value = '';
  const analysis = await deduplicateGroupsInput(false);
  updateGroupCounters();
  await saveFormState();
  if (analysis.duplicateCount > 0) {
    appendLog(
      `📥 Đã nhập file "${file.name}": ${analysis.uniqueGroups.length} nhóm duy nhất (tự bỏ ${analysis.duplicateCount} link trùng).`,
      'info'
    );
  }
});

el.btnResetHistory.addEventListener('click', async () => {
  if (!confirm('Xóa toàn bộ lịch sử các nhóm đã đăng để chạy lại từ đầu?')) return;
  postedHistory = {};
  await saveHistory();
  appendLog('Đã xóa lịch sử các nhóm đã đăng.', 'info');
});

el.btnBindCurrentTab.addEventListener('click', async () => {
  try {
    const tab = await bindCurrentActiveTab();
    appendLog(`Đã gắn vào Tab #${tab.id} (${tab.url}).`, 'info');
  } catch (err) {
    appendLog(`Không thể chọn tab: ${err.message}`, 'err');
  }
});

el.btnPromptConfirm.addEventListener('click', () => {
  if (promptResolver) promptResolver('confirm');
});

el.btnPromptSkip.addEventListener('click', () => {
  if (promptResolver) promptResolver('skip');
});

el.btnExportCsv.addEventListener('click', exportReportCsv);
el.btnClearLog.addEventListener('click', () => {
  el.logList.innerHTML = '<div class="log-empty">Đã xóa nhật ký.</div>';
});

el.btnStartPause.addEventListener('click', () => {
  if (!isRunning) {
    runCampaign();
    return;
  }
  isPaused = !isPaused;
  el.btnStartPause.textContent = isPaused ? '▶ Tiếp tục' : '⏸ Tạm dừng';
  setBadge(isPaused ? 'Tạm dừng' : 'Đang chạy', isPaused ? 'waiting' : 'running');
});

el.btnStop.addEventListener('click', () => {
  if (!isRunning) return;
  stopRequested = true;
  isPaused = false;
  if (promptResolver) promptResolver('stop');
  if (workingTabId !== null) {
    chrome.tabs.sendMessage(workingTabId, { action: 'CANCEL_CURRENT' }).catch(() => {});
  }
  el.btnStop.disabled = true;
});

// Telegram UI event bindings
el.tgEnabled.addEventListener('change', async () => {
  await saveTelegramConfig();
  if (telegramConfig.enabled && telegramConfig.botToken.trim()) {
    await triggerTelegramSync(true);
  }
});

el.tgBotToken.addEventListener('change', () => saveTelegramConfig());
el.tgAllowedChats.addEventListener('change', () => saveTelegramConfig());
el.tgReplyConfirm.addEventListener('change', () => saveTelegramConfig());
el.tgNotifyEvents.addEventListener('change', () => saveTelegramConfig());

el.btnTgToggleToken.addEventListener('click', () => {
  const hidden = el.tgBotToken.type === 'password';
  el.tgBotToken.type = hidden ? 'text' : 'password';
  el.btnTgToggleToken.textContent = hidden ? 'Ẩn' : 'Hiện';
});

el.btnTgVerify.addEventListener('click', async () => {
  const token = el.tgBotToken.value.trim();
  if (!token) {
    el.tgStatusBox.classList.remove('ok');
    el.tgStatusBox.classList.add('err');
    el.tgStatusBox.textContent = 'Vui lòng nhập Bot Token trước khi kiểm tra.';
    return;
  }
  el.tgStatusBox.classList.remove('ok', 'err');
  el.tgStatusBox.textContent = 'Đang kiểm tra kết nối tới Bot Telegram...';
  try {
    const res = await chrome.runtime.sendMessage({ action: 'VERIFY_TELEGRAM_BOT', botToken: token });
    if (res?.ok && res.info) {
      await saveTelegramConfig({ botUsername: res.info.username || res.info.firstName, lastError: '' });
      el.tgStatusBox.classList.add('ok');
      el.tgStatusBox.textContent = `✅ Kết nối thành công: @${res.info.username || res.info.firstName}`;
    } else {
      el.tgStatusBox.classList.add('err');
      el.tgStatusBox.textContent = `❌ Token không hợp lệ: ${res?.error || 'Không thể kết nối'}`;
    }
  } catch (err) {
    el.tgStatusBox.classList.add('err');
    el.tgStatusBox.textContent = `❌ Lỗi kiểm tra Bot: ${err.message}`;
  }
});

el.btnTgSyncNow.addEventListener('click', () => triggerTelegramSync(true));

// Real-time sync when background.js pulls new group links or post text from Telegram
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;

  if (changes[TELEGRAM_STORAGE_KEY]?.newValue) {
    telegramConfig = { ...DEFAULT_TELEGRAM_CONFIG, ...changes[TELEGRAM_STORAGE_KEY].newValue };
    renderTelegramStatus();
  }

  if (changes[STATE_STORAGE_KEY]?.newValue) {
    const nextState = changes[STATE_STORAGE_KEY].newValue;
    if (typeof nextState.groupsText === 'string' && nextState.groupsText !== el.groupsText.value) {
      el.groupsText.value = nextState.groupsText;
      updateGroupCounters();
    }
    if (
      typeof nextState.postText === 'string' &&
      nextState.postText !== el.postText.value &&
      document.activeElement !== el.postText
    ) {
      if (Array.isArray(nextState.postTemplates) && nextState.postTemplates.length > 0) {
        postTemplates = nextState.postTemplates;
        activeTemplateId = nextState.activeTemplateId || postTemplates[0].id;
        renderTemplateSelector();
      }
      el.postText.value = nextState.postText;
      syncActiveTemplateFromEditor();
      updatePostCounters();
    }
  }

  if (changes[TELEGRAM_CMD_KEY]?.newValue) {
    const cmd = changes[TELEGRAM_CMD_KEY].newValue;
    if (cmd?.id && cmd.id !== lastSeenTelegramCmdId) {
      lastSeenTelegramCmdId = cmd.id;
      if (cmd.command === 'pause' && isRunning && !isPaused) {
        isPaused = true;
        el.btnStartPause.textContent = '▶ Tiếp tục';
        setBadge('Tạm dừng', 'waiting');
        publishRuntimeStatus({ state: 'paused', nextActionReason: 'Tạm dừng từ Telegram' });
        appendLog('⏸ Đã tạm dừng theo lệnh /pause từ Telegram.', 'warn');
      } else if (cmd.command === 'resume' && isRunning && isPaused) {
        isPaused = false;
        el.btnStartPause.textContent = '⏸ Tạm dừng';
        setBadge('Đang chạy', 'running');
        publishRuntimeStatus({ state: 'running', nextActionReason: '' });
        appendLog('▶ Đã tiếp tục chạy theo lệnh /resume từ Telegram.', 'ok');
      }
    }
  }

  if (changes[TELEGRAM_EVENT_KEY]?.newValue) {
    const evt = changes[TELEGRAM_EVENT_KEY].newValue;
    if (evt?.id && evt.id !== lastSeenTelegramEventId) {
      lastSeenTelegramEventId = evt.id;
      for (const msg of evt.messages || []) {
        appendLog(`📲 ${msg}`, 'ok');
      }
    }
  }
});

// Initialize
await loadSavedState();
await renderMediaGrid();
if (telegramConfig.enabled && telegramConfig.botToken.trim()) {
  triggerTelegramSync(false);
}
