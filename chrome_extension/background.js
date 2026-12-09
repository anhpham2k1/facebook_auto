import {
  DEFAULT_TELEGRAM_CONFIG,
  notifyTelegramSubscribers,
  syncTelegramNow,
  TELEGRAM_STORAGE_KEY,
  verifyTelegramBot,
} from './telegram.js';

const TELEGRAM_ALARM_NAME = 'telegram_sync_alarm';

async function ensureTelegramAlarm() {
  try {
    const data = await chrome.storage.local.get([TELEGRAM_STORAGE_KEY]);
    const cfg = { ...DEFAULT_TELEGRAM_CONFIG, ...(data[TELEGRAM_STORAGE_KEY] || {}) };
    if (cfg.enabled && cfg.botToken.trim()) {
      await chrome.alarms.create(TELEGRAM_ALARM_NAME, { periodInMinutes: 0.5 });
    } else {
      await chrome.alarms.clear(TELEGRAM_ALARM_NAME);
    }
  } catch {
    // Fallback for older alarm interval limits
    try {
      await chrome.alarms.create(TELEGRAM_ALARM_NAME, { periodInMinutes: 1 });
    } catch {
      // ignore
    }
  }
}

function setupSidePanel() {
  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }
}

chrome.runtime.onInstalled.addListener(() => {
  setupSidePanel();
  ensureTelegramAlarm();
});

chrome.runtime.onStartup.addListener(() => {
  setupSidePanel();
  ensureTelegramAlarm();
});

chrome.action.onClicked.addListener(async (tab) => {
  try {
    if (chrome.sidePanel?.open && tab?.windowId !== undefined) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
    }
  } catch {
    // Ignore
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm?.name === TELEGRAM_ALARM_NAME) {
    syncTelegramNow().catch(() => {});
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes[TELEGRAM_STORAGE_KEY]) {
    const prev = changes[TELEGRAM_STORAGE_KEY].oldValue || {};
    const next = changes[TELEGRAM_STORAGE_KEY].newValue || {};
    if (prev.enabled !== next.enabled || prev.botToken !== next.botToken) {
      ensureTelegramAlarm();
    }
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.action) return false;

  if (message.action === 'SYNC_TELEGRAM_NOW') {
    syncTelegramNow()
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.action === 'VERIFY_TELEGRAM_BOT') {
    verifyTelegramBot(message.botToken)
      .then((info) => sendResponse({ ok: true, info }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.action === 'NOTIFY_TELEGRAM') {
    notifyTelegramSubscribers(message.text)
      .then((res) => sendResponse({ ok: true, ...res }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.action === 'ENSURE_TELEGRAM_ALARM') {
    ensureTelegramAlarm()
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  return false;
});
