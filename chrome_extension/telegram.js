export const STATE_STORAGE_KEY = 'fb_helper_state_v1';
export const HISTORY_STORAGE_KEY = 'fb_helper_history_v1';
export const TELEGRAM_STORAGE_KEY = 'fb_helper_telegram_v1';
export const TELEGRAM_EVENT_KEY = 'fb_helper_telegram_last_event_v1';
export const SHARE_MAP_STORAGE_KEY = 'fb_helper_share_map_v1';
export const RUNTIME_STATUS_KEY = 'fb_helper_runtime_status_v1';
export const TELEGRAM_CMD_KEY = 'fb_helper_telegram_cmd_v1';

export const DEFAULT_TELEGRAM_CONFIG = {
  enabled: false,
  botToken: '',
  allowedChatIds: '',
  replyConfirm: true,
  notifyEvents: true,
  lastChatId: '',
  lastUpdateId: 0,
  botUsername: '',
  lastSyncAt: '',
  lastError: '',
};

const URL_CANDIDATE_REGEX =
  /(?:https?:\/\/)?(?:(?:www|m|mbasic|web)\.)?(?:facebook\.com|fb\.com)\/(?:groups|share\/g)\/[^\s<>)"']+/gi;

export function normalizeFacebookGroupUrl(raw) {
  const original = String(raw || '').trim().replace(/[.,;!?)]+$/, '');
  if (!original || original.startsWith('#') || original.startsWith('//')) return null;

  let candidate = original;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^(www\.|m\.|mbasic\.|web\.)?(facebook\.com|fb\.com)\//i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      return null;
    }
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const isFb =
    host === 'facebook.com' ||
    host.endsWith('.facebook.com') ||
    host === 'fb.com' ||
    host.endsWith('.fb.com');
  if (!isFb) return null;

  // Format 1: Standard group link (/groups/<id-or-slug>)
  const groupMatch = parsed.pathname.match(/\/groups\/([^/?#]+)/i);
  if (groupMatch && groupMatch[1]) {
    let groupKey;
    try {
      groupKey = decodeURIComponent(groupMatch[1]).trim();
    } catch {
      groupKey = groupMatch[1].trim();
    }

    if (!groupKey || ['feed', 'discover', 'joins', 'create', 'search'].includes(groupKey.toLowerCase())) {
      return null;
    }

    return {
      groupKey,
      url: `https://www.facebook.com/groups/${encodeURIComponent(groupKey)}/`,
      isShareLink: false,
    };
  }

  // Format 2: Facebook Share group link (/share/g/<shareCode>/)
  const shareMatch = parsed.pathname.match(/\/share\/g\/([^/?#]+)/i);
  if (shareMatch && shareMatch[1]) {
    const shareCode = shareMatch[1].trim();
    if (!shareCode) return null;
    return {
      groupKey: `share_g_${shareCode}`,
      url: `https://www.facebook.com/share/g/${encodeURIComponent(shareCode)}/`,
      isShareLink: true,
    };
  }

  return null;
}

export function canonicalizeGroupItem(item, shareMap = {}) {
  if (!item) return null;
  if (item.isShareLink && shareMap) {
    const mapped = shareMap[item.groupKey.toLowerCase()];
    if (mapped?.groupKey && mapped?.url) {
      return {
        groupKey: mapped.groupKey,
        url: mapped.url,
        isShareLink: false,
        originalShareKey: item.groupKey,
      };
    }
  }
  return item;
}

/**
 * Extract all valid Facebook group URLs (including duplicates within the text).
 */
export function extractAllFacebookGroupUrls(text, shareMap = {}) {
  const matches = String(text || '').match(URL_CANDIDATE_REGEX) || [];
  const results = [];
  for (const m of matches) {
    const parsed = normalizeFacebookGroupUrl(m);
    if (!parsed) continue;
    results.push(canonicalizeGroupItem(parsed, shareMap));
  }
  return results;
}

/**
 * Extract all unique valid Facebook group URLs anywhere inside a free-form message.
 */
export function extractFacebookGroupUrls(text, shareMap = {}) {
  const all = extractAllFacebookGroupUrls(text, shareMap);
  const results = [];
  const seen = new Set();

  for (const parsed of all) {
    const key = parsed.groupKey.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(parsed);
  }
  return results;
}

export function analyzeGroupLines(groupsText, shareMap = {}) {
  const lines = String(groupsText || '').split(/\r?\n/);
  const uniqueGroups = [];
  const cleanedLines = [];
  const seen = new Set();
  let duplicateCount = 0;
  let invalidCount = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('#') || trimmed.startsWith('//')) {
      cleanedLines.push(trimmed);
      continue;
    }

    const parsed = normalizeFacebookGroupUrl(trimmed);
    if (!parsed) {
      invalidCount += 1;
      continue;
    }

    const canonical = canonicalizeGroupItem(parsed, shareMap);
    const key = canonical.groupKey.toLowerCase();
    if (seen.has(key)) {
      duplicateCount += 1;
      continue;
    }

    seen.add(key);
    uniqueGroups.push(canonical);
    cleanedLines.push(canonical.url);
  }

  return {
    uniqueGroups,
    duplicateCount,
    invalidCount,
    cleanedText: cleanedLines.join('\n'),
  };
}

export function parseGroupLines(groupsText, shareMap = {}) {
  return analyzeGroupLines(groupsText, shareMap).uniqueGroups;
}

export function parseAllowedChatIds(raw) {
  return new Set(
    String(raw || '')
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

export function buildTelegramApiUrl(botToken, method, params = null) {
  const base = `https://api.telegram.org/bot${encodeURIComponent(botToken.trim())}/${method}`;
  if (!params) return base;
  const qs = new URLSearchParams(params).toString();
  return qs ? `${base}?${qs}` : base;
}

export async function verifyTelegramBot(botToken, fetchImpl = fetch) {
  const token = String(botToken || '').trim();
  if (!token) {
    throw new Error('Vui lòng nhập Bot Token từ @BotFather.');
  }
  const res = await fetchImpl(buildTelegramApiUrl(token, 'getMe'));
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.description || `HTTP ${res.status}`);
  }
  return {
    id: data.result.id,
    username: data.result.username || '',
    firstName: data.result.first_name || '',
  };
}

export async function sendTelegramMessage(botToken, chatId, text, fetchImpl = fetch) {
  const token = String(botToken || '').trim();
  if (!token || !chatId) return;
  try {
    await fetchImpl(buildTelegramApiUrl(token, 'sendMessage'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
      }),
    });
  } catch {
    // Do not break sync on reply network hiccup
  }
}

export function getNotificationChatIds(telegramConfig) {
  const allowed = Array.from(parseAllowedChatIds(telegramConfig?.allowedChatIds));
  if (allowed.length > 0) return allowed;
  const fallback = String(telegramConfig?.lastChatId || '').trim();
  return fallback ? [fallback] : [];
}

export async function notifyTelegramSubscribers(text, fetchImpl = fetch) {
  try {
    const stored = await chrome.storage.local.get([TELEGRAM_STORAGE_KEY]);
    const cfg = { ...DEFAULT_TELEGRAM_CONFIG, ...(stored[TELEGRAM_STORAGE_KEY] || {}) };
    if (!cfg.enabled || !cfg.notifyEvents || !cfg.botToken.trim()) {
      return { sent: 0 };
    }
    const chatIds = getNotificationChatIds(cfg);
    if (chatIds.length === 0) {
      return { sent: 0 };
    }
    for (const chatId of chatIds) {
      await sendTelegramMessage(cfg.botToken, chatId, text, fetchImpl);
    }
    return { sent: chatIds.length };
  } catch {
    return { sent: 0 };
  }
}

export async function downloadTelegramTextDocument(botToken, documentObj, fetchImpl = fetch) {
  if (!documentObj?.file_id) return '';
  const fileName = String(documentObj.file_name || '').toLowerCase();
  const mime = String(documentObj.mime_type || '').toLowerCase();
  const isTextLike =
    fileName.endsWith('.txt') ||
    fileName.endsWith('.csv') ||
    mime.startsWith('text/');
  if (!isTextLike) return '';
  if (documentObj.file_size && documentObj.file_size > 2 * 1024 * 1024) {
    throw new Error('File vượt quá 2MB');
  }

  const token = String(botToken || '').trim();
  const metaRes = await fetchImpl(buildTelegramApiUrl(token, 'getFile', { file_id: documentObj.file_id }));
  const metaData = await metaRes.json().catch(() => null);
  if (!metaRes.ok || !metaData?.ok || !metaData?.result?.file_path) {
    throw new Error(metaData?.description || 'Không thể lấy đường dẫn file từ Telegram');
  }

  const fileUrl = `https://api.telegram.org/file/bot${encodeURIComponent(token)}/${metaData.result.file_path}`;
  const fileRes = await fetchImpl(fileUrl);
  if (!fileRes.ok) {
    throw new Error(`Không tải được file (HTTP ${fileRes.status})`);
  }
  return (await fileRes.text()).replace(/^\uFEFF/, '');
}

function collectEntityUrls(msg) {
  const entities = [...(msg.entities || []), ...(msg.caption_entities || [])];
  const urls = [];
  for (const ent of entities) {
    if (ent?.type === 'text_link' && ent.url) {
      urls.push(ent.url);
    }
  }
  return urls;
}

/**
 * Pure update processor so it can run inside background.js and be easily unit-tested.
 */
export async function processTelegramUpdates({
  updates,
  telegramConfig,
  appState,
  postedHistory,
  shareMap = {},
  runtimeStatus = null,
  sendReply,
  downloadDocument = null,
}) {
  const allowedSet = parseAllowedChatIds(telegramConfig.allowedChatIds);
  const existingGroups = parseGroupLines(appState.groupsText || '', shareMap);
  const existingKeys = new Set(existingGroups.map((g) => g.groupKey.toLowerCase()));

  let nextGroupsText = String(appState.groupsText || '');
  let nextPostText = appState.postText ?? '';
  let maxUpdateId = Number(telegramConfig.lastUpdateId) || 0;
  let lastChatId = String(telegramConfig.lastChatId || '');

  let addedGroupsCount = 0;
  let duplicateGroupsCount = 0;
  let cleanedDuplicates = false;
  let updatedPost = false;
  let remoteCommand = null;
  const events = [];

  for (const update of updates) {
    if (typeof update?.update_id === 'number' && update.update_id > maxUpdateId) {
      maxUpdateId = update.update_id;
    }

    const msg = update?.message || update?.edited_message;
    if (!msg || !msg.chat) continue;

    const chatId = String(msg.chat.id);
    const rawText = String(msg.text || msg.caption || '').trim();
    const hasDoc = Boolean(msg.document?.file_id);
    const entityUrls = collectEntityUrls(msg);

    if (!rawText && !hasDoc && entityUrls.length === 0) continue;

    // Access control: if allowedChatIds is configured, silently ignore unauthorized chats
    if (allowedSet.size > 0 && !allowedSet.has(chatId)) {
      continue;
    }

    lastChatId = chatId;

    // Command: /id
    if (/^\/id(?:@\w+)?(?:\s|$)/i.test(rawText)) {
      if (telegramConfig.replyConfirm) {
        await sendReply(
          chatId,
          `🆔 Chat ID của bạn: ${chatId}\n\nBạn có thể dán số này vào ô "Chat ID được phép" trong Extension để chỉ cho phép tài khoản của bạn gửi link và nhận thông báo.`
        );
      }
      continue;
    }

    // Command: /start or /help
    if (/^\/(start|help)(?:@\w+)?(?:\s|$)/i.test(rawText)) {
      if (telegramConfig.replyConfirm) {
        await sendReply(
          chatId,
          `🤖 Trợ Lý Đăng Bài Nhóm Facebook\n\n` +
            `• Dán trực tiếp 1 hoặc cả danh sách nhiều link nhóm (/groups/... hoặc /share/g/...) trong 1 tin nhắn.\n` +
            `• Hoặc gửi file .txt / .csv chứa danh sách link nhóm.\n` +
            `• /status — Xem trạng thái chạy hiện tại, tiến độ & giờ đăng kế tiếp.\n` +
            `• /pause — Tạm dừng đợt đăng đang chạy.\n` +
            `• /resume — Tiếp tục chạy lại.\n` +
            `• /list — Xem số nhóm hiện có & số nhóm chưa đăng.\n` +
            `• /loctrung — Lọc sạch các link bị trùng.\n` +
            `• /post <nội dung> — Cập nhật nội dung bài viết mới.\n` +
            `• /id — Lấy Chat ID của bạn.`
        );
      }
      continue;
    }

    // Command: /pause
    if (/^\/pause(?:@\w+)?(?:\s|$)/i.test(rawText)) {
      remoteCommand = { id: `${Date.now()}_${update.update_id}`, command: 'pause', chatId };
      events.push('Telegram: đã gửi lệnh TẠM DỪNG (/pause).');
      if (telegramConfig.replyConfirm) {
        await sendReply(chatId, '⏸ Đã gửi lệnh TẠM DỪNG tới Extension trên Chrome.');
      }
      continue;
    }

    // Command: /resume
    if (/^\/resume(?:@\w+)?(?:\s|$)/i.test(rawText)) {
      remoteCommand = { id: `${Date.now()}_${update.update_id}`, command: 'resume', chatId };
      events.push('Telegram: đã gửi lệnh TIẾP TỤC CHẠY (/resume).');
      if (telegramConfig.replyConfirm) {
        await sendReply(chatId, '▶ Đã gửi lệnh TIẾP TỤC CHẠY tới Extension trên Chrome.');
      }
      continue;
    }

    // Command: /status
    if (/^\/status(?:@\w+)?(?:\s|$)/i.test(rawText)) {
      const analysis = analyzeGroupLines(nextGroupsText, shareMap);
      const currentGroups = analysis.uniqueGroups;
      const postedCount = currentGroups.filter((g) => {
        const rec = postedHistory[g.groupKey.toLowerCase()];
        return rec && (rec.status === 'posted' || rec.status === 'pending_approval');
      }).length;
      const pendingCount = currentGroups.length - postedCount;

      const rt = runtimeStatus || { state: 'idle' };
      const stateLabelMap = {
        idle: '⚪ Đang nghỉ (chưa chạy)',
        running: '🟢 Đang chạy',
        waiting: '⏳ Đang chờ đến giờ đăng',
        paused: '⏸ Đang tạm dừng',
        waiting_auth: '⚠️ Đang dừng chờ xác minh/Checkpoint',
        waiting_manual: '✍️ Đang chờ bạn bấm Đăng (Bán tự động)',
      };
      const lines = [
        `📊 Trạng thái Extension: ${stateLabelMap[rt.state] || rt.state}`,
      ];
      if (rt.progress) lines.push(`• Tiến độ phiên: ${rt.progress}`);
      if (rt.currentGroup) lines.push(`• Nhóm hiện tại: ${rt.currentGroup}`);
      if (rt.nextActionAt) {
        lines.push(`• Lịch kế tiếp: ${rt.nextActionAt}${rt.nextActionReason ? ` (${rt.nextActionReason})` : ''}`);
      }
      if (rt.stats) {
        lines.push(
          `• Phiên này: ✅ ${rt.stats.posted || 0} · 🕒 ${rt.stats.pending || 0} · ⏭️ ${rt.stats.skipped || 0} · ❌ ${rt.stats.failed || 0}`
        );
      }
      lines.push(
        `\n📋 Danh sách nhóm: ${currentGroups.length} nhóm (✅ ${postedCount} đã đăng · 📌 ${pendingCount} chưa đăng)`
      );

      if (telegramConfig.replyConfirm) {
        await sendReply(chatId, lines.join('\n'));
      }
      continue;
    }

    // Command: /loctrung or /dedup
    if (/^\/(loctrung|dedup)(?:@\w+)?(?:\s|$)/i.test(rawText)) {
      const analysis = analyzeGroupLines(nextGroupsText, shareMap);
      nextGroupsText = analysis.cleanedText;
      existingKeys.clear();
      for (const g of analysis.uniqueGroups) existingKeys.add(g.groupKey.toLowerCase());
      if (analysis.duplicateCount > 0 || analysis.invalidCount > 0) {
        cleanedDuplicates = true;
        events.push(
          `Telegram: đã lọc trùng danh sách nhóm (xóa ${analysis.duplicateCount} link trùng, còn ${analysis.uniqueGroups.length} nhóm).`
        );
      }
      if (telegramConfig.replyConfirm) {
        await sendReply(
          chatId,
          `🧹 Đã lọc trùng danh sách nhóm:\n` +
            `• Xóa ${analysis.duplicateCount} link trùng` +
            (analysis.invalidCount > 0 ? `, ${analysis.invalidCount} dòng không hợp lệ` : '') +
            `.\n• Còn lại ${analysis.uniqueGroups.length} nhóm duy nhất.`
        );
      }
      continue;
    }

    // Command: /list
    if (/^\/list(?:@\w+)?(?:\s|$)/i.test(rawText)) {
      const analysis = analyzeGroupLines(nextGroupsText, shareMap);
      const currentGroups = analysis.uniqueGroups;
      const postedCount = currentGroups.filter((g) => {
        const rec = postedHistory[g.groupKey.toLowerCase()];
        return rec && (rec.status === 'posted' || rec.status === 'pending_approval');
      }).length;
      const pendingCount = currentGroups.length - postedCount;
      if (telegramConfig.replyConfirm) {
        await sendReply(
          chatId,
          `📋 Danh sách nhóm hiện tại:\n` +
            `• Tổng số nhóm duy nhất: ${currentGroups.length}` +
            (analysis.duplicateCount > 0 ? ` (có ${analysis.duplicateCount} dòng trùng — gõ /loctrung để dọn)` : '') +
            `\n• Đã đăng / chờ duyệt: ${postedCount}\n` +
            `• Chưa đăng: ${pendingCount}`
        );
      }
      continue;
    }

    // Command: /post <new content> (supports multi-line with emojis & blank lines)
    const postMatch = rawText.match(/^\/post(?:@\w+)?(?:\s+|\r?\n)([\s\S]+)$/i);
    if (postMatch && postMatch[1]?.trim()) {
      const newPost = postMatch[1].replace(/\r\n/g, '\n').trim();
      nextPostText = newPost;
      updatedPost = true;
      const lineCount = newPost.split('\n').length;
      events.push(`Telegram: đã cập nhật nội dung bài viết mới (${newPost.length} ký tự, ${lineCount} dòng).`);
      if (telegramConfig.replyConfirm) {
        await sendReply(
          chatId,
          `✅ Đã cập nhật nội dung bài viết mới vào Extension (${newPost.length} ký tự, ${lineCount} dòng).`
        );
      }
      continue;
    }

    // Default: extract Facebook group links from text + clickable entities + attached .txt/.csv document
    let combinedSource = [rawText, ...entityUrls].filter(Boolean).join('\n');
    let importedFileName = '';

    if (hasDoc && typeof downloadDocument === 'function') {
      try {
        const docText = await downloadDocument(msg.document);
        if (docText) {
          combinedSource = `${combinedSource}\n${docText}`;
          importedFileName = msg.document.file_name || 'file.txt';
        }
      } catch (err) {
        if (telegramConfig.replyConfirm) {
          await sendReply(chatId, `❌ Không đọc được file "${msg.document.file_name || 'đính kèm'}": ${err.message}`);
        }
        continue;
      }
    }

    const foundLinks = extractAllFacebookGroupUrls(combinedSource, shareMap);
    if (foundLinks.length === 0) {
      if (rawText.startsWith('/') && telegramConfig.replyConfirm) {
        await sendReply(
          chatId,
          '❓ Lệnh không hợp lệ. Gõ /help để xem hướng dẫn, dán danh sách link nhóm hoặc gửi file .txt.'
        );
      } else if (importedFileName && telegramConfig.replyConfirm) {
        await sendReply(chatId, `⚠️ Không tìm thấy link nhóm Facebook hợp lệ nào trong file "${importedFileName}".`);
      }
      continue;
    }

    const newlyAdded = [];
    let msgDupCount = 0;

    for (const item of foundLinks) {
      const key = item.groupKey.toLowerCase();
      if (existingKeys.has(key)) {
        msgDupCount += 1;
        duplicateGroupsCount += 1;
        continue;
      }
      existingKeys.add(key);
      newlyAdded.push(item);
      addedGroupsCount += 1;
    }

    const sourceTag = importedFileName ? ` từ file "${importedFileName}"` : '';

    if (newlyAdded.length > 0) {
      const prefix = nextGroupsText && !nextGroupsText.endsWith('\n') ? '\n' : '';
      nextGroupsText = `${nextGroupsText}${prefix}${newlyAdded.map((g) => g.url).join('\n')}`;
      events.push(
        `Telegram: đã thêm ${newlyAdded.length} nhóm mới${sourceTag}` +
          (msgDupCount > 0 ? ` (bỏ qua ${msgDupCount} link trùng)` : '') +
          '.'
      );
    }

    const totalNow = existingKeys.size;
    if (telegramConfig.replyConfirm) {
      if (newlyAdded.length > 0) {
        const dupNote = msgDupCount > 0 ? `\n• Bỏ qua ${msgDupCount} link đã có sẵn.` : '';
        await sendReply(
          chatId,
          `✅ Đã thêm ${newlyAdded.length} nhóm mới${sourceTag} vào Extension!${dupNote}\n• Tổng danh sách hiện tại: ${totalNow} nhóm.`
        );
      } else {
        await sendReply(
          chatId,
          `ℹ️ Tất cả ${msgDupCount} link nhóm${sourceTag} đều đã có sẵn trong danh sách (tổng: ${totalNow} nhóm).`
        );
      }
    }
  }

  return {
    maxUpdateId,
    lastChatId,
    nextGroupsText,
    nextPostText,
    addedGroupsCount,
    duplicateGroupsCount,
    cleanedDuplicates,
    updatedPost,
    remoteCommand,
    events,
  };
}

let syncInProgress = false;

export async function syncTelegramNow(fetchImpl = fetch) {
  if (syncInProgress) {
    return { skipped: true, reason: 'busy' };
  }
  syncInProgress = true;

  try {
    const stored = await chrome.storage.local.get([
      TELEGRAM_STORAGE_KEY,
      STATE_STORAGE_KEY,
      HISTORY_STORAGE_KEY,
      SHARE_MAP_STORAGE_KEY,
      RUNTIME_STATUS_KEY,
    ]);
    const telegramConfig = {
      ...DEFAULT_TELEGRAM_CONFIG,
      ...(stored[TELEGRAM_STORAGE_KEY] || {}),
    };

    if (!telegramConfig.enabled || !telegramConfig.botToken.trim()) {
      return { skipped: true, reason: 'disabled' };
    }

    const appState = stored[STATE_STORAGE_KEY] || { groupsText: '', postText: '' };
    const postedHistory = stored[HISTORY_STORAGE_KEY] || {};
    const shareMap = stored[SHARE_MAP_STORAGE_KEY] || {};
    const runtimeStatus = stored[RUNTIME_STATUS_KEY] || null;

    const params = {
      timeout: '0',
      allowed_updates: JSON.stringify(['message', 'edited_message']),
    };
    if (telegramConfig.lastUpdateId > 0) {
      params.offset = String(telegramConfig.lastUpdateId + 1);
    }

    const url = buildTelegramApiUrl(telegramConfig.botToken, 'getUpdates', params);
    const res = await fetchImpl(url);
    const data = await res.json().catch(() => null);

    if (!res.ok || !data?.ok) {
      const desc = data?.description || `HTTP ${res.status}`;
      const friendly =
        res.status === 409
          ? 'Xung đột (409): Bot Token đang được dùng ở nơi khác hoặc đang bật Webhook.'
          : desc;
      await chrome.storage.local.set({
        [TELEGRAM_STORAGE_KEY]: {
          ...telegramConfig,
          lastError: friendly,
          lastSyncAt: new Date().toLocaleTimeString('vi-VN'),
        },
      });
      return { ok: false, error: friendly };
    }

    const updates = Array.isArray(data.result) ? data.result : [];
    const outcome = await processTelegramUpdates({
      updates,
      telegramConfig,
      appState,
      postedHistory,
      shareMap,
      runtimeStatus,
      sendReply: (chatId, text) => sendTelegramMessage(telegramConfig.botToken, chatId, text, fetchImpl),
      downloadDocument: (doc) => downloadTelegramTextDocument(telegramConfig.botToken, doc, fetchImpl),
    });

    const nextTelegramConfig = {
      ...telegramConfig,
      lastUpdateId: outcome.maxUpdateId,
      lastChatId: outcome.lastChatId || telegramConfig.lastChatId || '',
      lastSyncAt: new Date().toLocaleTimeString('vi-VN'),
      lastError: '',
    };

    const storagePatch = {
      [TELEGRAM_STORAGE_KEY]: nextTelegramConfig,
    };

    if (outcome.addedGroupsCount > 0 || outcome.updatedPost || outcome.cleanedDuplicates) {
      const nextState = {
        ...appState,
        groupsText: outcome.nextGroupsText,
        postText: outcome.nextPostText,
      };
      // Keep active postTemplate synced when /post arrives from Telegram
      if (outcome.updatedPost && Array.isArray(appState.postTemplates) && appState.postTemplates.length > 0) {
        const activeId = appState.activeTemplateId || appState.postTemplates[0].id;
        nextState.postTemplates = appState.postTemplates.map((tpl) =>
          tpl.id === activeId ? { ...tpl, text: outcome.nextPostText } : tpl
        );
      }
      storagePatch[STATE_STORAGE_KEY] = nextState;
    }

    if (outcome.remoteCommand) {
      storagePatch[TELEGRAM_CMD_KEY] = outcome.remoteCommand;
    }

    if (outcome.events.length > 0) {
      storagePatch[TELEGRAM_EVENT_KEY] = {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        messages: outcome.events,
        addedGroupsCount: outcome.addedGroupsCount,
        updatedPost: outcome.updatedPost,
      };
    }

    await chrome.storage.local.set(storagePatch);

    return {
      ok: true,
      updatesCount: updates.length,
      addedGroupsCount: outcome.addedGroupsCount,
      duplicateGroupsCount: outcome.duplicateGroupsCount,
      updatedPost: outcome.updatedPost,
      events: outcome.events,
    };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    syncInProgress = false;
  }
}
