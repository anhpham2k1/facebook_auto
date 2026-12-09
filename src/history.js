import fs from 'node:fs';
import path from 'node:path';
import { ensureDir, formatFileStamp, formatTimestamp } from './utils.js';

function csvEscape(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export class RunHistory {
  constructor(logsDir, historyPath) {
    this.logsDir = logsDir;
    this.historyPath = historyPath;
    this.stamp = formatFileStamp();
    this.reportPath = path.join(logsDir, `report-${this.stamp}.csv`);
    this.logPath = path.join(logsDir, `run-${this.stamp}.log`);
    this.records = {};

    ensureDir(this.logsDir);
    this._load();
  }

  _load() {
    if (!fs.existsSync(this.historyPath)) {
      this.records = {};
      return;
    }
    try {
      const raw = fs.readFileSync(this.historyPath, 'utf8').replace(/^\uFEFF/, '');
      const data = JSON.parse(raw);
      if (data && typeof data === 'object') {
        this.records = data;
      }
    } catch {
      this.records = {};
    }
  }

  _save() {
    ensureDir(path.dirname(this.historyPath));
    fs.writeFileSync(this.historyPath, JSON.stringify(this.records, null, 2), 'utf8');
  }

  initRunFiles() {
    const header = ['ThoiGian', 'GroupKey', 'TenNhom', 'LinkNhom', 'TrangThai', 'GhiChu', 'AnhLoi'];
    fs.writeFileSync(this.reportPath, `\uFEFF${header.join(',')}\n`, 'utf8');
  }

  log(message) {
    const line = `[${formatTimestamp()}] ${message}`;
    console.log(line);
    try {
      fs.appendFileSync(this.logPath, `${line}\n`, 'utf8');
    } catch {
      // Ignore disk write issues for log lines
    }
  }

  isAlreadyPosted(groupKey) {
    const rec = this.records[groupKey.toLowerCase()];
    if (!rec) return false;
    return rec.status === 'posted' || rec.status === 'pending_approval';
  }

  getRecord(groupKey) {
    return this.records[groupKey.toLowerCase()] || null;
  }

  recordResult({ groupKey, groupName = '', url, status, note = '', screenshot = '' }) {
    const timestamp = formatTimestamp();
    const key = groupKey.toLowerCase();

    // Only persist terminal posting outcomes to history.json (keep dry_run out of skip history)
    if (status !== 'dry_run') {
      this.records[key] = {
        groupKey,
        groupName,
        url,
        status,
        note,
        screenshot,
        updatedAt: timestamp,
      };
      this._save();
    }

    const row = [timestamp, groupKey, groupName, url, status, note, screenshot].map(csvEscape).join(',');
    try {
      fs.appendFileSync(this.reportPath, `${row}\n`, 'utf8');
    } catch {
      // Ignore csv append errors
    }
  }

  static reset(historyPath) {
    if (fs.existsSync(historyPath)) {
      fs.unlinkSync(historyPath);
      return true;
    }
    return false;
  }
}
