import path from 'node:path';
import {
  askUser,
  ensureDir,
  formatFileStamp,
  randomInt,
  sanitizeFilename,
  sleep,
} from './utils.js';

const COMPOSER_TRIGGER_PATTERNS = [
  /bạn viết gì đi/i,
  /bạn đang nghĩ gì/i,
  /tạo bài viết công khai/i,
  /viết gì đó/i,
  /bắt đầu thảo luận/i,
  /write something/i,
  /what's on your mind/i,
  /create a public post/i,
  /start discussion/i,
];

const EXCLUDED_TRIGGER_PATTERNS = [
  /bán gì đó/i,
  /sell something/i,
  /bình luận/i,
  /comment/i,
  /tìm kiếm/i,
  /search/i,
];

const BUY_SELL_DIALOG_PATTERNS = [
  /bán gì đó/i,
  /tạo bài niêm yết/i,
  /mặt hàng cần bán/i,
  /sell something/i,
  /create listing/i,
  /item for sale/i,
];

const UNAVAILABLE_PATTERNS = [
  /nội dung này hiện không hiển thị/i,
  /trang này hiện không hiển thị/i,
  /bạn hiện không xem được nội dung này/i,
  /this content isn't available/i,
  /this page isn't available/i,
];

const PENDING_APPROVAL_PATTERNS = [
  /đang chờ phê duyệt/i,
  /chờ quản trị viên duyệt/i,
  /chờ duyệt/i,
  /cảm ơn bài viết của bạn/i,
  /bài viết của bạn đang chờ/i,
  /submitted to (group )?admins/i,
  /pending( admin)? approval/i,
  /pending post/i,
  /thanks for your post/i,
];

const RATE_LIMIT_PATTERNS = [
  /tạm thời bị chặn/i,
  /bạn tạm thời bị chặn/i,
  /tính năng này hiện không khả dụng/i,
  /bạn không thể sử dụng tính năng này/i,
  /temporarily blocked/i,
  /you can't use this feature right now/i,
  /you're temporarily restricted/i,
  /posting too fast/i,
];

const POST_ERROR_PATTERNS = [
  /không thể đăng/i,
  /đã xảy ra lỗi/i,
  /couldn't post/i,
  /could not be posted/i,
  /something went wrong/i,
];

async function humanPause(config, multiplier = 1) {
  const min = Math.round((config.actionDelayMinMs || 600) * multiplier);
  const max = Math.round((config.actionDelayMaxMs || 1400) * multiplier);
  await sleep(randomInt(min, max));
}

async function detectAuthOrCheckpoint(page) {
  const url = page.url();
  if (/\/(login|checkpoint|two_step_verification|recover|challenge)\b/i.test(url)) {
    return { blocked: true, reason: `URL chuyen huong den trang xac minh/dang nhap (${url})` };
  }

  try {
    const loginInputs = await page.locator('input[name="email"], input[name="pass"]').count();
    if (loginInputs >= 2) {
      const emailVisible = await page.locator('input[name="email"]').first().isVisible().catch(() => false);
      if (emailVisible) {
        return { blocked: true, reason: 'Chua dang nhap Facebook' };
      }
    }

    const bodyText = await page.evaluate(() => (document.body?.innerText || '').slice(0, 2500)).catch(() => '');
    if (
      /xác minh danh tính|nhập mã bảo mật|kiểm tra bảo mật|confirm your identity|security check|enter the code|prove you're human|captcha/i.test(
        bodyText
      )
    ) {
      return { blocked: true, reason: 'Facebook yeu cau xac minh danh tinh / checkpoint / CAPTCHA' };
    }
  } catch {
    // Ignore transient navigation errors
  }

  return { blocked: false, reason: '' };
}

export async function ensureFacebookSession(page, log, targetUrl = null) {
  let check = await detectAuthOrCheckpoint(page);
  while (check.blocked) {
    log(`⚠️  [TAM DUNG] ${check.reason}`);
    log('👉 Hay tu dang nhap / hoan tat xac minh ngay tren cua so Chrome dang mo.');
    const answer = await askUser('   Sau khi xong, bam ENTER de tiep tuc (hoac go "q" roi ENTER de dung): ');
    if (/^(q|quit|exit)$/i.test(answer)) {
      return { ok: false, aborted: true };
    }

    await sleep(1500);
    if (targetUrl && !page.url().includes('/groups/')) {
      try {
        await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await sleep(2000);
      } catch {
        // Re-check below
      }
    }
    check = await detectAuthOrCheckpoint(page);
  }
  return { ok: true, aborted: false };
}

async function readGroupName(page, fallbackKey) {
  try {
    const h1 = page.locator('div[role="main"] h1').first();
    if (await h1.isVisible({ timeout: 1500 }).catch(() => false)) {
      const text = (await h1.innerText()).trim().replace(/\s+/g, ' ');
      if (text) return text;
    }
  } catch {
    // fallback below
  }

  try {
    const title = (await page.title())
      .replace(/^\(\d+\)\s*/, '')
      .replace(/\s*\|\s*Facebook\s*$/i, '')
      .trim();
    if (title && !/^facebook$/i.test(title)) return title;
  } catch {
    // fallback below
  }
  return fallbackKey;
}

async function getMainTextSample(page) {
  try {
    return await page.evaluate(() => {
      const main = document.querySelector('div[role="main"]') || document.body;
      return (main?.innerText || '').slice(0, 4000);
    });
  } catch {
    return '';
  }
}

async function switchBuySellToDiscussionIfNeeded(page, group, config, log) {
  if (!config.preferBuySellDiscussion) return false;

  const currentUrl = page.url();
  if (/\/buy_sell_discussion\b/i.test(currentUrl)) {
    return false;
  }

  // Case 1: Explicit /buy_sell_discussion tab link (standard Facebook Buy & Sell groups)
  const buySellDiscussionTab = page
    .locator('a[href*="/buy_sell_discussion"]')
    .first();

  if (await buySellDiscussionTab.isVisible({ timeout: 1500 }).catch(() => false)) {
    const selected = await buySellDiscussionTab.getAttribute('aria-selected').catch(() => null);
    if (selected !== 'true') {
      log('🔄 Phat hien nhom Mua ban -> chuyen sang tab "Thao luan"...');
      const href = await buySellDiscussionTab.getAttribute('href').catch(() => null);
      try {
        await buySellDiscussionTab.click({ timeout: 5000 });
      } catch {
        if (href) {
          const target = new URL(href, 'https://www.facebook.com').toString();
          await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 30000 });
        }
      }
      await sleep(2500);
      return true;
    }
  }

  // Case 2: Page shows "Ban gi do" / "Sell Something" or "Mua va ban" / "Buy and sell" tab
  const mainSample = await getMainTextSample(page);
  const looksLikeBuySell = /bán gì đó|sell something|mua và bán|buy and sell|bài niêm yết|for sale/i.test(
    mainSample
  );
  if (!looksLikeBuySell) return false;

  const tabs = page.locator('a[role="tab"], div[role="tab"]');
  const tabCount = await tabs.count().catch(() => 0);
  for (let i = 0; i < Math.min(tabCount, 20); i += 1) {
    const tab = tabs.nth(i);
    if (!(await tab.isVisible().catch(() => false))) continue;
    const text = ((await tab.innerText().catch(() => '')) || '').trim();
    if (/^(thảo luận|discussion)$/i.test(text)) {
      const selected = await tab.getAttribute('aria-selected').catch(() => null);
      if (selected !== 'true') {
        log('🔄 Phat hien nhom Mua ban -> bam chuyen tab "Thao luan"...');
        await tab.click({ timeout: 5000 }).catch(() => {});
        await sleep(2500);
        return true;
      }
    }
  }

  return false;
}

async function findComposerTrigger(page) {
  const main = page.locator('div[role="main"]').first();
  const root = (await main.count().catch(() => 0)) > 0 ? main : page;

  // Prefer clicking [role="button"] whose text matches composer prompts (and excludes Sell Something / Comment)
  const buttons = root.locator('div[role="button"], button');
  const count = await buttons.count().catch(() => 0);
  const limit = Math.min(count, 120);

  for (let i = 0; i < limit; i += 1) {
    const btn = buttons.nth(i);
    if (!(await btn.isVisible().catch(() => false))) continue;

    const text = ((await btn.innerText().catch(() => '')) || '').trim().replace(/\s+/g, ' ');
    const aria = ((await btn.getAttribute('aria-label').catch(() => '')) || '').trim();
    const combined = `${text} ${aria}`.trim();
    if (!combined || combined.length > 120) continue;

    if (EXCLUDED_TRIGGER_PATTERNS.some((rx) => rx.test(combined))) {
      continue;
    }

    if (COMPOSER_TRIGGER_PATTERNS.some((rx) => rx.test(combined))) {
      return { locator: btn, label: combined };
    }
  }

  // Fallback: span matching exact prompt phrases
  for (const pattern of COMPOSER_TRIGGER_PATTERNS) {
    const candidate = root.getByText(pattern).first();
    if (await candidate.isVisible().catch(() => false)) {
      const text = ((await candidate.innerText().catch(() => '')) || '').trim();
      if (!EXCLUDED_TRIGGER_PATTERNS.some((rx) => rx.test(text))) {
        return { locator: candidate, label: text };
      }
    }
  }

  return null;
}

async function findComposerDialog(page) {
  const dialogs = page.locator('div[role="dialog"]');
  const count = await dialogs.count().catch(() => 0);

  for (let i = count - 1; i >= 0; i -= 1) {
    const dialog = dialogs.nth(i);
    if (!(await dialog.isVisible().catch(() => false))) continue;

    const textboxCount = await dialog
      .locator('div[role="textbox"][contenteditable="true"]')
      .count()
      .catch(() => 0);

    if (textboxCount > 0) {
      const tbVisible = await dialog
        .locator('div[role="textbox"][contenteditable="true"]')
        .first()
        .isVisible()
        .catch(() => false);
      if (tbVisible) {
        return dialog;
      }
    }
  }

  return null;
}

async function isBuySellListingDialog(dialog) {
  try {
    const text = ((await dialog.innerText()) || '').slice(0, 1200);
    if (BUY_SELL_DIALOG_PATTERNS.some((rx) => rx.test(text))) {
      // Confirm it really has listing fields like Price / Gia
      const hasPriceField = /giá|price|tình trạng|condition|tiêu đề|title/i.test(text);
      if (hasPriceField) return true;
    }
  } catch {
    // ignore
  }
  return false;
}

async function dismissDialogSafely(page) {
  try {
    await page.keyboard.press('Escape');
    await sleep(800);

    // Handle "Bo bai viet?" / "Discard post?" confirm dialog if it appears
    const discardBtn = page
      .locator('div[role="dialog"] div[role="button"], div[role="dialog"] button')
      .filter({ hasText: /^(Bỏ|Loại bỏ|Rời khỏi|Discard|Leave)$/i })
      .first();
    if (await discardBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
      await discardBtn.click().catch(() => {});
      await sleep(700);
    }
  } catch {
    // ignore
  }
}

async function openComposerDialog(page, group, config, log) {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const trigger = await findComposerTrigger(page);
    if (!trigger) {
      return { dialog: null, reason: 'Khong tim thay nut tao bai viet' };
    }

    log(`📝 Mo khung dang bai ("${trigger.label}")...`);
    await trigger.locator.scrollIntoViewIfNeeded().catch(() => {});
    await humanPause(config, 0.7);
    await trigger.locator.click({ timeout: 8000 });

    // Wait up to 12s for composer modal
    const deadline = Date.now() + 12000;
    let dialog = null;
    while (Date.now() < deadline) {
      dialog = await findComposerDialog(page);
      if (dialog) break;
      await sleep(400);
    }

    if (!dialog) {
      return { dialog: null, reason: 'Da bam nut tao bai nhung hop thoai dang bai khong mo' };
    }

    // Safeguard: if Facebook opened a Buy & Sell Listing form instead of Discussion post
    if (config.preferBuySellDiscussion && (await isBuySellListingDialog(dialog))) {
      log('⚠️  Hop thoai mo ra la form "Ban gi do". Dang dong va chuyen sang tab Thao luan...');
      await dismissDialogSafely(page);
      if (attempt === 1) {
        const discussionUrl = `${group.url.replace(/\/+$/, '')}/buy_sell_discussion`;
        await page.goto(discussionUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await sleep(2500);
        continue;
      }
      return { dialog: null, reason: 'Nhom chi mo form ban hang, khong mo duoc form Thao luan' };
    }

    return { dialog, reason: '' };
  }

  return { dialog: null, reason: 'Khong mo duoc hop thoai tao bai viet' };
}

async function fillComposerText(page, dialog, postText, config, log) {
  if (!postText) return;

  const textbox = dialog.locator('div[role="textbox"][contenteditable="true"]').first();
  await textbox.waitFor({ state: 'visible', timeout: 8000 });
  await textbox.click({ timeout: 5000 });
  await humanPause(config, 0.6);

  const lines = postText.split('\n');
  log(`✍️  Dang nhap noi dung bai viet (${postText.length} ky tu, ${lines.length} dong)...`);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.length > 0) {
      await page.keyboard.insertText(line);
      await sleep(randomInt(40, 110));
    }
    if (i < lines.length - 1) {
      // Shift+Enter creates a clean line break inside Lexical without ever triggering form submit
      await page.keyboard.press('Shift+Enter');
      await sleep(randomInt(40, 100));
    }
  }

  await humanPause(config, 0.8);

  // Verify text landed inside editor
  const actualText = ((await textbox.innerText().catch(() => '')) || '').trim();
  if (!actualText) {
    log('⚠️  Kiem tra o nhap lieu thay trong, thu nhap lai bang keyboard.type...');
    await textbox.click().catch(() => {});
    await sleep(300);
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].length > 0) {
        await page.keyboard.type(lines[i], { delay: 12 });
      }
      if (i < lines.length - 1) {
        await page.keyboard.press('Shift+Enter');
      }
    }
    await humanPause(config, 0.8);
  }
}

async function findSubmitButton(dialog) {
  const buttons = dialog.locator('div[role="button"], button');
  const count = await buttons.count().catch(() => 0);

  let fallbackSubmit = null;

  for (let i = count - 1; i >= 0; i -= 1) {
    const btn = buttons.nth(i);
    if (!(await btn.isVisible().catch(() => false))) continue;

    const aria = ((await btn.getAttribute('aria-label').catch(() => '')) || '').trim();
    const text = ((await btn.innerText().catch(() => '')) || '').trim().replace(/\s+/g, ' ');

    if (/^(đăng|post)$/i.test(aria) || /^(đăng|post)$/i.test(text)) {
      return btn;
    }
    if (!fallbackSubmit && (/^(gửi|submit)$/i.test(aria) || /^(gửi|submit)$/i.test(text))) {
      fallbackSubmit = btn;
    }
  }

  return fallbackSubmit;
}

async function isButtonDisabled(btn) {
  if (!btn) return true;
  const ariaDisabled = await btn.getAttribute('aria-disabled').catch(() => null);
  if (ariaDisabled === 'true') return true;
  const disabledProp = await btn.isDisabled().catch(() => false);
  return Boolean(disabledProp);
}

async function uploadComposerImages(page, dialog, imagePaths, config, log) {
  if (!imagePaths || imagePaths.length === 0) return;

  log(`🖼️  Dang tai len ${imagePaths.length} anh...`);

  const findDialogFileInput = async () => {
    const selectors =
      imagePaths.length > 1
        ? [
            'input[type="file"][accept*="image"][multiple]',
            'input[type="file"][multiple]',
            'input[type="file"][accept*="image"]',
            'input[type="file"]',
          ]
        : [
            'input[type="file"][accept*="image"]',
            'input[type="file"][multiple]',
            'input[type="file"]',
          ];

    for (const sel of selectors) {
      const loc = dialog.locator(sel);
      if ((await loc.count().catch(() => 0)) > 0) {
        return loc.first();
      }
    }
    return null;
  };

  const hasMultipleAttr = async (loc) => {
    if (!loc) return false;
    const attr = await loc.getAttribute('multiple').catch(() => null);
    return attr !== null;
  };

  let fileInput = await findDialogFileInput();
  let uploadedViaChooser = false;

  const needClickPhotoBtn = !fileInput || (imagePaths.length > 1 && !(await hasMultipleAttr(fileInput)));

  if (needClickPhotoBtn) {
    // Click the Photo/Video icon inside the composer dialog to mount the multi-photo input (or trigger filechooser)
    const photoBtn = dialog
      .locator(
        '[role="button"][aria-label*="Ảnh/video" i], ' +
          '[role="button"][aria-label*="Photo/video" i], ' +
          '[role="button"][aria-label*="Thêm ảnh" i], ' +
          '[role="button"][aria-label*="Add photos" i], ' +
          'button[aria-label*="Ảnh/video" i], ' +
          'button[aria-label*="Photo/video" i]'
      )
      .first();

    if (await photoBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      const chooserPromise = page
        .waitForEvent('filechooser', { timeout: 4000 })
        .then((fc) => fc)
        .catch(() => null);

      await photoBtn.click({ timeout: 5000 });
      const chooser = await chooserPromise;

      if (chooser) {
        await chooser.setFiles(imagePaths);
        uploadedViaChooser = true;
      } else {
        // Wait for dropzone input[type="file"] to appear inside dialog
        const deadline = Date.now() + 6000;
        while (Date.now() < deadline) {
          const candidate = await findDialogFileInput();
          if (candidate && (imagePaths.length === 1 || (await hasMultipleAttr(candidate)))) {
            fileInput = candidate;
            break;
          }
          if (candidate && !fileInput) {
            fileInput = candidate;
          }
          await sleep(300);
        }
      }
    } else if (!fileInput) {
      throw new Error('Khong tim thay nut "Anh/video" trong khung tao bai viet');
    }
  }

  if (!uploadedViaChooser) {
    if (!fileInput) {
      throw new Error('Khong tim thay o chon file anh (<input type="file">) trong khung dang bai');
    }
    if (imagePaths.length > 1 && !(await hasMultipleAttr(fileInput))) {
      log('⚠️  O chon file chi nhan 1 anh/lan -> dang tai lan luot tung anh...');
      for (const imgPath of imagePaths) {
        const currentInput = (await findDialogFileInput()) || fileInput;
        await currentInput.setInputFiles(imgPath);
        await sleep(1200);
      }
    } else {
      await fileInput.setInputFiles(imagePaths);
    }
  }

  // Wait for upload previews to finish and Post button to become enabled
  const timeoutMs = (config.uploadTimeoutSeconds || 90) * 1000;
  const deadline = Date.now() + timeoutMs;
  let sawPreview = false;

  await sleep(1500);

  while (Date.now() < deadline) {
    const progressCount = await dialog
      .locator('[role="progressbar"], [aria-label*="Đang tải" i], [aria-label*="Uploading" i]')
      .count()
      .catch(() => 0);

    const previewCount = await dialog
      .locator(
        'img[src^="blob:"], img[src*="scontent"], img[src^="data:image"], ' +
          '[role="button"][aria-label*="Chỉnh sửa" i], [role="button"][aria-label*="Edit" i]'
      )
      .count()
      .catch(() => 0);

    if (previewCount > 0) {
      sawPreview = true;
    }

    const submitBtn = await findSubmitButton(dialog);
    const submitReady = submitBtn && !(await isButtonDisabled(submitBtn));

    if (sawPreview && progressCount === 0 && submitReady) {
      // Extra settle time so Facebook completes attaching media IDs
      await sleep(2200);
      log('✅ Tai anh hoan tat.');
      return;
    }

    await sleep(700);
  }

  throw new Error(`Het thoi gian cho tai anh (${config.uploadTimeoutSeconds}s)`);
}

async function detectPostNotice(page) {
  try {
    const text = await page.evaluate(() => {
      const alerts = Array.from(
        document.querySelectorAll('[role="alert"], [role="status"], [data-visualcompletion]')
      )
        .map((el) => el.innerText || '')
        .join('\n');
      const mainTop = (document.querySelector('div[role="main"]')?.innerText || '').slice(0, 1500);
      return `${alerts}\n${mainTop}`;
    });

    if (RATE_LIMIT_PATTERNS.some((rx) => rx.test(text))) {
      return { type: 'rate_limit' };
    }
    if (PENDING_APPROVAL_PATTERNS.some((rx) => rx.test(text))) {
      return { type: 'pending_approval' };
    }
  } catch {
    // ignore
  }
  return { type: 'none' };
}

async function captureErrorScreenshot(page, config, groupKey) {
  if (!config.saveErrorScreenshots) return '';
  try {
    ensureDir(config.screenshotsDir);
    const filename = `${formatFileStamp()}_${sanitizeFilename(groupKey)}.png`;
    const filePath = path.join(config.screenshotsDir, filename);
    await page.screenshot({ path: filePath, fullPage: false });
    return filePath;
  } catch {
    return '';
  }
}

export async function postToGroup(page, group, { postText, imagePaths, config, log }) {
  let groupName = group.groupKey;

  try {
    log(`🌐 Dang mo nhom tren tab hien tai: ${group.url}`);
    await page.goto(group.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.locator('div[role="main"]').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    await sleep(2200);

    // Check login / checkpoint / captcha
    const session = await ensureFacebookSession(page, log, group.url);
    if (session.aborted) {
      return { groupName, status: 'aborted', aborted: true, note: 'Nguoi dung dung thu cong' };
    }

    groupName = await readGroupName(page, group.groupKey);
    log(`📌 Nhom: ${groupName}`);

    // Check unavailable / dead group
    const initialText = await getMainTextSample(page);
    if (UNAVAILABLE_PATTERNS.some((rx) => rx.test(initialText))) {
      return {
        groupName,
        status: 'skipped',
        note: 'Nhom khong ton tai hoac khong co quyen xem',
      };
    }

    // Buy & Sell groups: switch to Discussion tab when needed
    await switchBuySellToDiscussionIfNeeded(page, group, config, log);

    // Try opening composer
    const { dialog, reason: openError } = await openComposerDialog(page, group, config, log);
    if (!dialog) {
      const mainText = await getMainTextSample(page);
      if (/đã gửi yêu cầu|hủy yêu cầu|cancel request/i.test(mainText)) {
        return { groupName, status: 'skipped', note: 'Dang cho duyet tham gia nhom' };
      }
      if (/tham gia nhóm|join group/i.test(mainText)) {
        return { groupName, status: 'skipped', note: 'Chua tham gia nhom' };
      }
      if (/tạm dừng nhóm|group is paused|không thể đăng|can't post|bị hạn chế|restricted/i.test(mainText)) {
        return { groupName, status: 'skipped', note: 'Nhom tam dung hoac khong cho phep dang bai' };
      }
      const screenshot = await captureErrorScreenshot(page, config, group.groupKey);
      return { groupName, status: 'failed', note: openError, screenshot };
    }

    // Fill post content & upload images
    await fillComposerText(page, dialog, postText, config, log);
    await uploadComposerImages(page, dialog, imagePaths, config, log);

    // Dry-run mode: verify Post button exists without clicking it
    if (config.dryRun) {
      const submitBtn = await findSubmitButton(dialog);
      const ready = submitBtn && !(await isButtonDisabled(submitBtn));
      log(
        `🧪 [CHAY THU] Da dien xong noi dung + ${imagePaths.length} anh (nut Dang san sang: ${ready ? 'Co' : 'Chua'}). KHONG bam Dang.`
      );
      await sleep(5000);
      await dismissDialogSafely(page);
      return {
        groupName,
        status: 'dry_run',
        note: `Chay thu thanh cong (${imagePaths.length} anh, chua bam Dang)`,
      };
    }

    // Find & click Post button
    const submitBtn = await findSubmitButton(dialog);
    if (!submitBtn) {
      const screenshot = await captureErrorScreenshot(page, config, group.groupKey);
      await dismissDialogSafely(page);
      return { groupName, status: 'failed', note: 'Khong tim thay nut "Dang" / "Post"', screenshot };
    }

    if (await isButtonDisabled(submitBtn)) {
      const screenshot = await captureErrorScreenshot(page, config, group.groupKey);
      await dismissDialogSafely(page);
      return {
        groupName,
        status: 'failed',
        note: 'Nut "Dang" dang bi vo hieu hoa (kiem tra noi dung/anh)',
        screenshot,
      };
    }

    await humanPause(config, 1);
    log('🚀 Dang bam nut "Dang"...');
    await submitBtn.click({ timeout: 8000 });

    // Wait for modal to close or error to appear
    const submitDeadline = Date.now() + (config.postSubmitTimeoutSeconds || 35) * 1000;
    let dialogClosed = false;

    while (Date.now() < submitDeadline) {
      const stillVisible = await dialog.isVisible().catch(() => false);
      if (!stillVisible) {
        dialogClosed = true;
        break;
      }

      const dialogText = ((await dialog.innerText().catch(() => '')) || '').slice(0, 2000);
      if (RATE_LIMIT_PATTERNS.some((rx) => rx.test(dialogText))) {
        const screenshot = await captureErrorScreenshot(page, config, group.groupKey);
        return {
          groupName,
          status: 'failed',
          rateLimited: true,
          note: 'Facebook canh bao gioi han / tam chan tinh nang dang bai',
          screenshot,
        };
      }
      if (POST_ERROR_PATTERNS.some((rx) => rx.test(dialogText))) {
        const screenshot = await captureErrorScreenshot(page, config, group.groupKey);
        await dismissDialogSafely(page);
        return {
          groupName,
          status: 'failed',
          note: 'Facebook bao loi khi dang bai (xem anh chup trong logs/screenshots)',
          screenshot,
        };
      }

      await sleep(700);
    }

    if (!dialogClosed) {
      const screenshot = await captureErrorScreenshot(page, config, group.groupKey);
      return {
        groupName,
        status: 'failed',
        note: `Hop thoai dang bai khong dong sau ${config.postSubmitTimeoutSeconds}s`,
        screenshot,
      };
    }

    // Brief wait to inspect toast/banner for "pending admin approval" or rate limit
    await sleep(2500);
    const notice = await detectPostNotice(page);
    if (notice.type === 'rate_limit') {
      const screenshot = await captureErrorScreenshot(page, config, group.groupKey);
      return {
        groupName,
        status: 'failed',
        rateLimited: true,
        note: 'Facebook thong bao tam han che dang bai',
        screenshot,
      };
    }
    if (notice.type === 'pending_approval') {
      return {
        groupName,
        status: 'pending_approval',
        note: 'Da gui bai thanh cong (dang cho quan tri vien nhom duyet)',
      };
    }

    return {
      groupName,
      status: 'posted',
      note: 'Da dang bai thanh cong',
    };
  } catch (err) {
    const screenshot = await captureErrorScreenshot(page, config, group.groupKey);
    return {
      groupName,
      status: 'failed',
      note: `Loi: ${err.message}`,
      screenshot,
    };
  }
}
