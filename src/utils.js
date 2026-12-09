import fs from 'node:fs';
import readline from 'node:readline';

export function randomInt(min, max) {
  const low = Math.ceil(Math.min(min, max));
  const high = Math.floor(Math.max(min, max));
  return Math.floor(Math.random() * (high - low + 1)) + low;
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function formatDuration(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function formatFileStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export async function sleepWithCountdown(totalSeconds, label, shouldStop = () => false) {
  let remaining = Math.max(0, Math.round(totalSeconds));
  if (remaining <= 0) return;

  while (remaining > 0) {
    if (shouldStop()) {
      process.stdout.write('\n');
      return;
    }
    const line = `⏳ ${label}: con ${formatDuration(remaining)} (${remaining}s)...   `;
    process.stdout.write(`\r${line}`);
    await sleep(1000);
    remaining -= 1;
  }
  process.stdout.write(`\r✅ ${label}: da xong.                              \n`);
}

export function askUser(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

export function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

export function sanitizeFilename(value) {
  return String(value || 'unknown')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60) || 'group';
}

export function naturalCompare(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Normalize a Facebook group URL into https://www.facebook.com/groups/<groupKey>
 */
export function normalizeGroupUrl(rawLine) {
  const original = String(rawLine || '').trim();
  if (!original || original.startsWith('#') || original.startsWith('//')) {
    return null;
  }

  let candidate = original;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^(www\.|m\.|mbasic\.|web\.)?facebook\.com\//i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else if (/^fb\.com\//i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      return { valid: false, original, reason: 'Khong phai link Facebook hop le' };
    }
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return { valid: false, original, reason: 'URL khong dung dinh dang' };
  }

  const host = parsed.hostname.toLowerCase();
  const isFbHost =
    host === 'facebook.com' ||
    host.endsWith('.facebook.com') ||
    host === 'fb.com' ||
    host.endsWith('.fb.com');

  if (!isFbHost) {
    return { valid: false, original, reason: `Domain khong phai Facebook (${host})` };
  }

  const match = parsed.pathname.match(/\/groups\/([^/?#]+)/i);
  if (match && match[1]) {
    const groupKey = decodeURIComponent(match[1]).trim();
    if (!groupKey || ['feed', 'discover', 'joins', 'create', 'search'].includes(groupKey.toLowerCase())) {
      return { valid: false, original, reason: `Link nhom khong hop le (${groupKey})` };
    }

    return {
      valid: true,
      original,
      groupKey,
      url: `https://www.facebook.com/groups/${encodeURIComponent(groupKey)}/`,
    };
  }

  const shareMatch = parsed.pathname.match(/\/share\/g\/([^/?#]+)/i);
  if (shareMatch && shareMatch[1]) {
    const shareCode = shareMatch[1].trim();
    if (shareCode) {
      return {
        valid: true,
        original,
        groupKey: `share_g_${shareCode}`,
        url: `https://www.facebook.com/share/g/${encodeURIComponent(shareCode)}/`,
      };
    }
  }

  return { valid: false, original, reason: 'Link khong chua /groups/<id> hoac /share/g/<code>' };
}
