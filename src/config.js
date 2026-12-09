import fs from 'node:fs';
import path from 'node:path';
import { naturalCompare, normalizeGroupUrl } from './utils.js';

const SUPPORTED_IMAGE_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.bmp',
]);

export const DEFAULT_CONFIG = {
  cdpUrl: 'http://127.0.0.1:9222',
  postFile: 'post.txt',
  groupsFile: 'groups.txt',
  imagesDir: 'images',
  delayMinSeconds: 90,
  delayMaxSeconds: 180,
  actionDelayMinMs: 600,
  actionDelayMaxMs: 1400,
  longBreakEvery: 0,
  longBreakMinSeconds: 300,
  longBreakMaxSeconds: 420,
  uploadTimeoutSeconds: 90,
  postSubmitTimeoutSeconds: 35,
  skipPostedGroups: true,
  preferBuySellDiscussion: true,
  dryRun: false,
  stopOnRateLimit: true,
  saveErrorScreenshots: true,
};

export function parseCliArgs(argv) {
  const args = {
    dryRun: null,
    force: false,
    limit: null,
    tabIndex: null,
    delayMin: null,
    delayMax: null,
    resetHistory: false,
    listTabs: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--dry-run') {
      args.dryRun = true;
    } else if (token === '--force') {
      args.force = true;
    } else if (token === '--reset-history') {
      args.resetHistory = true;
    } else if (token === '--list-tabs') {
      args.listTabs = true;
    } else if (token === '--help' || token === '-h') {
      args.help = true;
    } else if (token === '--limit' && argv[i + 1]) {
      args.limit = Number(argv[++i]);
    } else if (token === '--tab' && argv[i + 1]) {
      args.tabIndex = Number(argv[++i]);
    } else if (token === '--delay-min' && argv[i + 1]) {
      args.delayMin = Number(argv[++i]);
    } else if (token === '--delay-max' && argv[i + 1]) {
      args.delayMax = Number(argv[++i]);
    }
  }

  return args;
}

export function loadConfig(rootDir, cliArgs) {
  const configPath = path.join(rootDir, 'config.json');
  let fileConfig = {};
  if (fs.existsSync(configPath)) {
    const raw = fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, '');
    fileConfig = JSON.parse(raw);
  }

  const config = {
    ...DEFAULT_CONFIG,
    ...fileConfig,
  };

  if (cliArgs.dryRun !== null) config.dryRun = cliArgs.dryRun;
  if (cliArgs.force) config.skipPostedGroups = false;
  if (Number.isFinite(cliArgs.delayMin) && cliArgs.delayMin >= 0) {
    config.delayMinSeconds = cliArgs.delayMin;
  }
  if (Number.isFinite(cliArgs.delayMax) && cliArgs.delayMax >= 0) {
    config.delayMaxSeconds = cliArgs.delayMax;
  }
  if (config.delayMaxSeconds < config.delayMinSeconds) {
    config.delayMaxSeconds = config.delayMinSeconds;
  }

  return {
    ...config,
    rootDir,
    postPath: path.resolve(rootDir, config.postFile),
    groupsPath: path.resolve(rootDir, config.groupsFile),
    imagesPath: path.resolve(rootDir, config.imagesDir),
    logsDir: path.resolve(rootDir, 'logs'),
    screenshotsDir: path.resolve(rootDir, 'logs', 'screenshots'),
    historyPath: path.resolve(rootDir, 'logs', 'history.json'),
  };
}

export function loadPostContent(postPath) {
  if (!fs.existsSync(postPath)) {
    throw new Error(`Khong tim thay file noi dung bai viet: ${postPath}`);
  }
  const raw = fs.readFileSync(postPath, 'utf8').replace(/^\uFEFF/, '');
  return raw.replace(/\r\n/g, '\n').trim();
}

export function loadImages(imagesDir) {
  if (!fs.existsSync(imagesDir)) {
    return [];
  }
  const entries = fs.readdirSync(imagesDir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((name) => SUPPORTED_IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase()))
    .sort(naturalCompare)
    .map((name) => path.join(imagesDir, name));
}

export function loadGroups(groupsPath) {
  if (!fs.existsSync(groupsPath)) {
    throw new Error(`Khong tim thay file danh sach nhom: ${groupsPath}`);
  }
  const raw = fs.readFileSync(groupsPath, 'utf8').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/);

  const groups = [];
  const invalid = [];
  const seen = new Set();

  for (let i = 0; i < lines.length; i += 1) {
    const parsed = normalizeGroupUrl(lines[i]);
    if (!parsed) continue;
    if (!parsed.valid) {
      invalid.push({ lineNumber: i + 1, ...parsed });
      continue;
    }
    const dedupKey = parsed.groupKey.toLowerCase();
    if (seen.has(dedupKey)) {
      continue;
    }
    seen.add(dedupKey);
    groups.push(parsed);
  }

  return { groups, invalid };
}
