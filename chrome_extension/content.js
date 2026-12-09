(() => {
  if (window.__FB_GROUP_HELPER_LOADED__) {
    return;
  }
  window.__FB_GROUP_HELPER_LOADED__ = true;

  let stagedMedia = [];
  let cancelled = false;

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

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function randomInt(min, max) {
    const lo = Math.ceil(Math.min(min, max));
    const hi = Math.floor(Math.max(min, max));
    return Math.floor(Math.random() * (hi - lo + 1)) + lo;
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function base64ToFile(base64, name, type) {
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new File([bytes], name, { type: type || 'application/octet-stream', lastModified: Date.now() });
  }

  function getMainTextSample() {
    const main = document.querySelector('div[role="main"]') || document.body;
    return (main?.innerText || '').slice(0, 4500);
  }

  function readGroupName() {
    const h1 = document.querySelector('div[role="main"] h1');
    if (h1 && isVisible(h1)) {
      const t = (h1.innerText || '').trim().replace(/\s+/g, ' ');
      if (t) return t;
    }
    const title = (document.title || '')
      .replace(/^\(\d+\)\s*/, '')
      .replace(/\s*\|\s*Facebook\s*$/i, '')
      .trim();
    return title && !/^facebook$/i.test(title) ? title : location.pathname;
  }

  function detectAuthOrCheckpoint() {
    const url = location.href;
    if (/\/(login|checkpoint|two_step_verification|recover|challenge)\b/i.test(url)) {
      return { blocked: true, reason: 'Trang đã chuyển sang màn hình đăng nhập hoặc xác minh (checkpoint).' };
    }
    const emailInput = document.querySelector('input[name="email"]');
    const passInput = document.querySelector('input[name="pass"]');
    if (isVisible(emailInput) && isVisible(passInput)) {
      return { blocked: true, reason: 'Bạn chưa đăng nhập Facebook trên trình duyệt này.' };
    }
    const bodyText = (document.body?.innerText || '').slice(0, 2500);
    if (
      /xác minh danh tính|nhập mã bảo mật|kiểm tra bảo mật|confirm your identity|security check|enter the code|prove you're human|captcha/i.test(
        bodyText
      )
    ) {
      return { blocked: true, reason: 'Facebook đang yêu cầu xác minh danh tính / kiểm tra bảo mật.' };
    }
    return { blocked: false, reason: '' };
  }

  async function smoothBrowseGroup() {
    const steps = randomInt(2, 4);
    for (let i = 0; i < steps; i += 1) {
      if (cancelled) return;
      const delta = randomInt(220, 460);
      window.scrollBy({ top: delta, behavior: 'smooth' });
      await sleep(randomInt(1500, 3200));
    }
    if (cancelled) return;
    window.scrollTo({ top: 0, behavior: 'smooth' });
    await sleep(randomInt(1200, 2200));
  }

  function findDiscussionTab() {
    // Always match by visible label text ("Thảo luận" / "Discussion"), NEVER by /buy_sell_discussion URL
    // because Facebook uses /buy_sell_discussion for "Mua và bán" on many groups!
    const selectors = [
      'a[role="tab"], div[role="tab"], div[role="tablist"] a',
      'div[role="main"] a, div[role="navigation"] a',
    ];

    for (const sel of selectors) {
      const candidates = Array.from(document.querySelectorAll(sel));
      for (const tab of candidates) {
        if (!isVisible(tab)) continue;
        if (tab.closest('[role="complementary"]')) continue;
        const rect = tab.getBoundingClientRect();
        if (rect.top < 0 || rect.top > 900) continue;

        const txt = (tab.innerText || '').trim().replace(/\s+/g, ' ');
        if (/^(thảo luận|discussion)$/i.test(txt)) {
          return tab;
        }
      }
    }
    return null;
  }

  function hasSellSomethingComposer() {
    const main = document.querySelector('div[role="main"]') || document.body;
    const buttons = Array.from(main.querySelectorAll('div[role="button"], button'));
    for (const btn of buttons) {
      if (!isVisible(btn)) continue;
      if (btn.closest('[role="complementary"]')) continue;
      const rect = btn.getBoundingClientRect();
      if (rect.top > 1000) continue;
      const txt = (btn.innerText || '').trim().replace(/\s+/g, ' ');
      if (/^(bán gì đó|sell something)$/i.test(txt)) {
        return true;
      }
    }
    return false;
  }

  function isTabSelected(tabEl) {
    if (!tabEl) return false;
    if (tabEl.getAttribute('aria-selected') === 'true') return true;
    if (tabEl.getAttribute('aria-current') === 'page') return true;
    return false;
  }

  async function switchToDiscussionTabIfNeeded(preferDiscussion) {
    if (!preferDiscussion) return false;

    const alreadyHasComposer = Boolean(findComposerTrigger());
    const onSellView = hasSellSomethingComposer();

    // If we already see a normal Discussion composer and NOT the Sell Something bar, stay put!
    if (alreadyHasComposer && !onSellView) {
      return false;
    }

    const discussionTab = findDiscussionTab();
    if (!discussionTab) {
      return false;
    }

    // Click "Thảo luận" if it's not selected OR we're currently stuck on the "Bán gì đó" view
    if (!isTabSelected(discussionTab) || onSellView || !alreadyHasComposer) {
      discussionTab.scrollIntoView({ behavior: 'smooth', block: 'center' });
      await sleep(randomInt(300, 600));
      discussionTab.click();
      await sleep(2500);
      return true;
    }

    return false;
  }

  function findComposerTrigger() {
    const root = document.querySelector('div[role="main"]') || document.body;
    const buttons = Array.from(root.querySelectorAll('div[role="button"], button'));

    for (const btn of buttons) {
      if (!isVisible(btn)) continue;
      const text = (btn.innerText || '').trim().replace(/\s+/g, ' ');
      const aria = (btn.getAttribute('aria-label') || '').trim();
      const combined = `${text} ${aria}`.trim();
      if (!combined || combined.length > 120) continue;
      if (EXCLUDED_TRIGGER_PATTERNS.some((rx) => rx.test(combined))) continue;
      if (COMPOSER_TRIGGER_PATTERNS.some((rx) => rx.test(combined))) {
        return { element: btn, label: combined };
      }
    }

    // Fallback: span inside composer prompt
    const spans = Array.from(root.querySelectorAll('span'));
    for (const span of spans) {
      if (!isVisible(span)) continue;
      const text = (span.innerText || '').trim().replace(/\s+/g, ' ');
      if (!text || text.length > 80) continue;
      if (EXCLUDED_TRIGGER_PATTERNS.some((rx) => rx.test(text))) continue;
      if (COMPOSER_TRIGGER_PATTERNS.some((rx) => rx.test(text))) {
        const clickable = span.closest('[role="button"], button') || span;
        return { element: clickable, label: text };
      }
    }

    return null;
  }

  function findComposerDialog() {
    const dialogs = Array.from(document.querySelectorAll('div[role="dialog"]'));
    for (let i = dialogs.length - 1; i >= 0; i -= 1) {
      const dialog = dialogs[i];
      if (!isVisible(dialog)) continue;
      const tb = dialog.querySelector('div[role="textbox"][contenteditable="true"]');
      if (tb && isVisible(tb)) {
        return dialog;
      }
    }
    return null;
  }

  function isBuySellListingDialog(dialog) {
    const text = (dialog?.innerText || '').slice(0, 1200);
    if (BUY_SELL_DIALOG_PATTERNS.some((rx) => rx.test(text))) {
      return /giá|price|tình trạng|condition|tiêu đề|title/i.test(text);
    }
    return false;
  }

  async function dismissDialogSafely() {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    await sleep(700);
    const buttons = Array.from(document.querySelectorAll('div[role="dialog"] div[role="button"], div[role="dialog"] button'));
    const discard = buttons.find(
      (b) => isVisible(b) && /^(bỏ|loại bỏ|rời khỏi|discard|leave)$/i.test((b.innerText || '').trim())
    );
    if (discard) {
      discard.click();
      await sleep(600);
    }
  }

  function findSubmitButton(dialog) {
    const buttons = Array.from(dialog.querySelectorAll('div[role="button"], button'));
    let fallback = null;

    for (let i = buttons.length - 1; i >= 0; i -= 1) {
      const btn = buttons[i];
      if (!isVisible(btn)) continue;
      const aria = (btn.getAttribute('aria-label') || '').trim();
      const text = (btn.innerText || '').trim().replace(/\s+/g, ' ');
      if (/^(đăng|post)$/i.test(aria) || /^(đăng|post)$/i.test(text)) {
        return btn;
      }
      if (!fallback && (/^(gửi|submit)$/i.test(aria) || /^(gửi|submit)$/i.test(text))) {
        fallback = btn;
      }
    }
    return fallback;
  }

  function isButtonDisabled(btn) {
    if (!btn) return true;
    if (btn.getAttribute('aria-disabled') === 'true') return true;
    if ('disabled' in btn && btn.disabled) return true;
    return false;
  }

  function focusEditable(textbox) {
    textbox.focus();
    textbox.click();
    const sel = window.getSelection();
    if (sel) {
      const range = document.createRange();
      range.selectNodeContents(textbox);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }

  function extractEditableText(textbox) {
    if (!textbox) return '';
    // Facebook Lexical renders Unicode emojis as <img alt="🚘"> which innerText omits
    const clone = textbox.cloneNode(true);
    clone.querySelectorAll('img[alt]').forEach((img) => {
      const alt = img.getAttribute('alt') || '';
      img.replaceWith(document.createTextNode(alt));
    });
    return (clone.innerText || clone.textContent || '').trim();
  }

  function stripForProbe(line) {
    return String(line || '')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function textMatchesExpected(textbox, expectedText) {
    const cleanActual = stripForProbe(extractEditableText(textbox));
    if (!cleanActual) return false;

    const probes = expectedText
      .split('\n')
      .map((l) => stripForProbe(l))
      .filter((l) => l.length >= 4);

    if (probes.length === 0) {
      return extractEditableText(textbox).length > 0;
    }

    const firstProbe = probes[0].slice(0, 14).trim();
    const lastProbe = probes[probes.length - 1].slice(0, 14).trim();
    return cleanActual.includes(firstProbe) && cleanActual.includes(lastProbe);
  }

  /**
   * Inserts formatted Vietnamese text with Unicode emojis (surrogate pairs) and exact blank lines
   * into Facebook's Lexical contenteditable composer.
   */
  async function insertFormattedPostText(dialog, postText) {
    if (!postText) return { ok: true, method: 'empty' };
    const normalized = postText.replace(/\r\n/g, '\n');
    const textbox = dialog.querySelector('div[role="textbox"][contenteditable="true"]');
    if (!textbox) {
      return { ok: false, note: 'Không tìm thấy ô nhập nội dung trong hộp thoại đăng bài.' };
    }

    focusEditable(textbox);
    await sleep(randomInt(300, 600));

    // Method 1: Native Lexical ClipboardEvent('paste') — preserves exact emojis, en-dashes & blank lines
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', normalized);
      const pasteEvt = new ClipboardEvent('paste', {
        clipboardData: dt,
        bubbles: true,
        cancelable: true,
      });
      textbox.dispatchEvent(pasteEvt);
      await sleep(550);

      if (textMatchesExpected(textbox, normalized)) {
        return { ok: true, method: 'paste' };
      }
    } catch {
      // Fallback below
    }

    // Method 2: Line-by-line execCommand('insertText') + line breaks (keeps emojis & blank lines)
    focusEditable(textbox);
    try {
      document.execCommand('selectAll', false, null);
      document.execCommand('delete', false, null);
    } catch {
      // ignore
    }
    await sleep(200);

    const lines = normalized.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (line.length > 0) {
        document.execCommand('insertText', false, line);
        await sleep(randomInt(25, 65));
      }
      if (i < lines.length - 1) {
        const insertedBreak =
          document.execCommand('insertLineBreak', false, null) ||
          document.execCommand('insertParagraph', false, null);
        if (!insertedBreak) {
          textbox.dispatchEvent(
            new InputEvent('beforeinput', {
              inputType: 'insertLineBreak',
              bubbles: true,
              cancelable: true,
            })
          );
        }
        await sleep(randomInt(25, 65));
      }
    }

    await sleep(500);
    if (extractEditableText(textbox).length > 0) {
      return { ok: true, method: 'execCommand' };
    }

    return { ok: false, note: 'Không thể chèn nội dung vào trình soạn thảo Facebook.' };
  }

  function findDialogFileInput(dialog, needMultiple) {
    const selectors = needMultiple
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
      const el = dialog.querySelector(sel);
      if (el) return el;
    }
    return null;
  }

  function countDialogMediaPreviews(dialog) {
    return dialog.querySelectorAll(
      'img[src^="blob:"], img[src*="scontent"], img[src^="data:image"], video[src^="blob:"], ' +
        '[role="button"][aria-label*="Chỉnh sửa" i], [role="button"][aria-label*="Edit" i]'
    ).length;
  }

  async function attachStagedMediaToDialog(dialog) {
    if (!stagedMedia.length) return { ok: true };

    const needMultiple = stagedMedia.length > 1;
    let fileInput = findDialogFileInput(dialog, needMultiple);

    // If no file input yet (or non-multiple when uploading multiple files), click Photo/Video button to open dropzone
    if (!fileInput || (needMultiple && !fileInput.hasAttribute('multiple'))) {
      const photoBtn = dialog.querySelector(
        '[role="button"][aria-label*="Ảnh/video" i], ' +
          '[role="button"][aria-label*="Photo/video" i], ' +
          '[role="button"][aria-label*="Thêm ảnh" i], ' +
          '[role="button"][aria-label*="Add photos" i], ' +
          'button[aria-label*="Ảnh/video" i], ' +
          'button[aria-label*="Photo/video" i]'
      );

      if (photoBtn && isVisible(photoBtn)) {
        photoBtn.click();
        const deadline = Date.now() + 6000;
        while (Date.now() < deadline) {
          const found = findDialogFileInput(dialog, needMultiple);
          if (found && (!needMultiple || found.hasAttribute('multiple'))) {
            fileInput = found;
            break;
          }
          if (found && !fileInput) fileInput = found;
          await sleep(250);
        }
      }
    }

    const beforePreviews = countDialogMediaPreviews(dialog);
    let dispatched = false;

    // Strategy A: Assign FileList via DataTransfer on <input type="file">
    if (fileInput) {
      if (needMultiple && !fileInput.hasAttribute('multiple')) {
        for (const file of stagedMedia) {
          const dtSingle = new DataTransfer();
          dtSingle.items.add(file);
          const currentInput = findDialogFileInput(dialog, false) || fileInput;
          currentInput.files = dtSingle.files;
          currentInput.dispatchEvent(new Event('input', { bubbles: true }));
          currentInput.dispatchEvent(new Event('change', { bubbles: true }));
          await sleep(1000);
        }
      } else {
        const dt = new DataTransfer();
        for (const file of stagedMedia) {
          dt.items.add(file);
        }
        fileInput.files = dt.files;
        fileInput.dispatchEvent(new Event('input', { bubbles: true }));
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
      dispatched = true;
    }

    // Strategy B: Fallback paste files directly onto composer textbox if no previews appear
    await sleep(1800);
    if (!dispatched || countDialogMediaPreviews(dialog) <= beforePreviews) {
      const textbox = dialog.querySelector('div[role="textbox"][contenteditable="true"]');
      if (textbox) {
        const dt = new DataTransfer();
        for (const file of stagedMedia) {
          dt.items.add(file);
        }
        focusEditable(textbox);
        textbox.dispatchEvent(
          new ClipboardEvent('paste', {
            clipboardData: dt,
            bubbles: true,
            cancelable: true,
          })
        );
      }
    }

    // Wait for upload previews to finish & Post button to be enabled
    const deadline = Date.now() + 90000;
    let sawPreview = false;

    while (Date.now() < deadline) {
      if (cancelled) return { ok: false, note: 'Đã dừng bởi người dùng.' };

      const progressCount = dialog.querySelectorAll(
        '[role="progressbar"], [aria-label*="Đang tải" i], [aria-label*="Uploading" i]'
      ).length;
      const previewCount = countDialogMediaPreviews(dialog);
      if (previewCount > beforePreviews) {
        sawPreview = true;
      }

      const submitBtn = findSubmitButton(dialog);
      const submitReady = submitBtn && !isButtonDisabled(submitBtn);

      if (sawPreview && progressCount === 0 && submitReady) {
        await sleep(1800);
        return { ok: true };
      }

      await sleep(600);
    }

    return { ok: false, note: 'Hết thời gian chờ tải ảnh/video lên khung đăng bài.' };
  }

  function detectPostNotice() {
    const alerts = Array.from(
      document.querySelectorAll('[role="alert"], [role="status"], [data-visualcompletion]')
    )
      .map((el) => el.innerText || '')
      .join('\n');
    const mainTop = (document.querySelector('div[role="main"]')?.innerText || '').slice(0, 1500);
    const combined = `${alerts}\n${mainTop}`;

    if (RATE_LIMIT_PATTERNS.some((rx) => rx.test(combined))) return 'rate_limit';
    if (PENDING_APPROVAL_PATTERNS.some((rx) => rx.test(combined))) return 'pending_approval';
    return 'none';
  }

  function findJoinGroupButton() {
    const main = document.querySelector('div[role="main"]');
    if (!main) return null;

    const buttons = Array.from(main.querySelectorAll('div[role="button"], button'));
    for (const btn of buttons) {
      if (!isVisible(btn)) continue;
      // Ignore sidebar / suggested groups widgets
      if (btn.closest('[role="complementary"]')) continue;

      const rect = btn.getBoundingClientRect();
      // Group header Join button lives near the top of the group page
      if (rect.top > 900) continue;

      const aria = (btn.getAttribute('aria-label') || '').trim();
      const text = (btn.innerText || '').trim().replace(/\s+/g, ' ');
      if (/^(tham gia nhóm|join group)$/i.test(aria) || /^(tham gia nhóm|join group)$/i.test(text)) {
        return btn;
      }
    }
    return null;
  }

  async function tryAutoJoinGroup() {
    const joinBtn = findJoinGroupButton();
    if (!joinBtn) {
      return { attempted: false };
    }

    joinBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await sleep(randomInt(500, 1000));
    joinBtn.click();
    await sleep(2600);

    // Check if Facebook popped up a "Trả lời câu hỏi thành viên" / "Answer questions" dialog
    const dialogs = Array.from(document.querySelectorAll('div[role="dialog"]')).filter(isVisible);
    for (const dlg of dialogs) {
      const txt = (dlg.innerText || '').slice(0, 1500);
      if (/trả lời câu hỏi|câu hỏi của quản trị viên|answer questions|membership questions|quy tắc nhóm|group rules/i.test(txt)) {
        await dismissDialogSafely();
        return {
          attempted: true,
          joined: false,
          needsQuestions: true,
          note: 'Nhóm yêu cầu trả lời câu hỏi thành viên — bỏ qua đợt này, bạn hãy tự vào trả lời để đăng ở đợt sau.',
        };
      }
    }

    // Confirm Join button disappeared or changed to Pending/Joined
    const stillHasJoin = Boolean(findJoinGroupButton());
    const afterText = getMainTextSample();
    if (
      !stillHasJoin ||
      /đã gửi yêu cầu|hủy yêu cầu|cancel request|đã tham gia|joined/i.test(afterText)
    ) {
      return {
        attempted: true,
        joined: true,
        note: 'Đã tự bấm "Tham gia nhóm" — bỏ qua đợt này, sẽ tự đăng ở đợt/vòng tiếp theo.',
      };
    }

    return {
      attempted: true,
      joined: false,
      note: 'Đã bấm "Tham gia nhóm" nhưng chưa xác nhận trạng thái — bỏ qua đợt này để thử lại ở đợt sau.',
    };
  }

  async function waitForGroupActionableState(timeoutMs = 10000, allowDiscussionTabShortcut = false) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (cancelled) return null;
      const trigger = findComposerTrigger();
      if (trigger) return { kind: 'composer', trigger };
      if (allowDiscussionTabShortcut) {
        if (hasSellSomethingComposer() && findDiscussionTab()) {
          return { kind: 'discussion_tab' };
        }
        const discTab = findDiscussionTab();
        if (discTab && !isTabSelected(discTab) && !findComposerTrigger()) {
          return { kind: 'discussion_tab' };
        }
      }
      if (findJoinGroupButton()) return { kind: 'join' };

      const sample = getMainTextSample();
      if (UNAVAILABLE_PATTERNS.some((rx) => rx.test(sample))) {
        return { kind: 'unavailable' };
      }
      if (/đã gửi yêu cầu|hủy yêu cầu|cancel request/i.test(sample)) {
        return { kind: 'pending_join' };
      }
      if (/tạm dừng nhóm|group is paused|không thể đăng|can't post|bị hạn chế|restricted/i.test(sample)) {
        return { kind: 'restricted' };
      }
      await sleep(400);
    }
    return { kind: 'timeout' };
  }

  async function processGroup(payload) {
    cancelled = false;
    const {
      postText = '',
      mode = 'assisted',
      smoothBrowse = true,
      preferBuySellDiscussion = true,
      autoJoinGroup = true,
    } = payload || {};

    // If opened via /share/g/<code...>, wait briefly for Facebook to finish redirecting to /groups/<id>
    const redirectDeadline = Date.now() + 8000;
    while (Date.now() < redirectDeadline && /\/share\/g\//i.test(location.pathname)) {
      if (cancelled) return { status: 'skipped', note: 'Đã dừng' };
      await sleep(350);
    }

    // Wait briefly for React main container
    const mainDeadline = Date.now() + 12000;
    while (Date.now() < mainDeadline && !document.querySelector('div[role="main"]')) {
      if (cancelled) return { status: 'skipped', note: 'Đã dừng' };
      await sleep(300);
    }
    await sleep(1000);

    // Check login / checkpoint / CAPTCHA
    const auth = detectAuthOrCheckpoint();
    if (auth.blocked) {
      return { status: 'needs_auth', note: auth.reason };
    }

    // Wait for slow network skeleton to hydrate (exits immediately if Thảo luận tab is ready)
    await waitForGroupActionableState(8000, preferBuySellDiscussion);
    if (cancelled) return { status: 'skipped', note: 'Đã dừng' };

    const groupName = readGroupName();

    // Check unavailable group
    const initialText = getMainTextSample();
    if (UNAVAILABLE_PATTERNS.some((rx) => rx.test(initialText))) {
      return { status: 'skipped', groupName, note: 'Nhóm không tồn tại hoặc không có quyền xem.' };
    }

    // Always prioritize switching to "Thảo luận" / "Discussion" tab before opening composer
    const switchedTab = await switchToDiscussionTabIfNeeded(preferBuySellDiscussion);
    if (cancelled) return { status: 'skipped', groupName, note: 'Đã dừng' };
    if (switchedTab) {
      await waitForGroupActionableState(7000, false);
      if (cancelled) return { status: 'skipped', groupName, note: 'Đã dừng' };
    }

    // Optional natural smooth scrolling before opening composer
    if (smoothBrowse) {
      await smoothBrowseGroup();
      if (cancelled) return { status: 'skipped', groupName, note: 'Đã dừng' };
    }

    // Poll cleanly for composer trigger or Join button (handles slow Wi-Fi / delayed hydration)
    const readyState = await waitForGroupActionableState(8000);
    if (cancelled) return { status: 'skipped', groupName, note: 'Đã dừng' };

    const trigger = readyState?.kind === 'composer' ? readyState.trigger : findComposerTrigger();
    if (!trigger) {
      const textSample = getMainTextSample();
      if (/đã gửi yêu cầu|hủy yêu cầu|cancel request/i.test(textSample)) {
        return {
          status: 'skipped',
          groupName,
          note: 'Đang chờ quản trị viên duyệt tham gia nhóm — bỏ qua đợt này, giữ cho đợt sau.',
        };
      }
      if (/tham gia nhóm|join group/i.test(textSample) || findJoinGroupButton()) {
        if (autoJoinGroup) {
          const joinOutcome = await tryAutoJoinGroup();
          if (joinOutcome.attempted) {
            return {
              status: 'skipped',
              joinedGroup: Boolean(joinOutcome.joined),
              groupName,
              note: joinOutcome.note,
            };
          }
        }
        return {
          status: 'skipped',
          groupName,
          note: 'Chưa tham gia nhóm — bỏ qua đợt này, giữ cho đợt sau.',
        };
      }
      if (/tạm dừng nhóm|group is paused|không thể đăng|can't post|bị hạn chế|restricted/i.test(textSample)) {
        return { status: 'skipped', groupName, note: 'Nhóm tạm dừng hoặc không có quyền đăng bài.' };
      }
      return { status: 'failed', groupName, note: 'Không tìm thấy khung tạo bài viết trên trang nhóm.' };
    }

    trigger.element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await sleep(randomInt(700, 1300));
    trigger.element.click();

    // Wait up to 12s for composer dialog
    const dialogDeadline = Date.now() + 12000;
    let dialog = null;
    while (Date.now() < dialogDeadline) {
      dialog = findComposerDialog();
      if (dialog) break;
      await sleep(350);
    }

    if (!dialog) {
      return { status: 'failed', groupName, note: 'Đã bấm ô tạo bài nhưng hộp thoại đăng bài không mở.' };
    }

    // Safeguard: if Buy & Sell listing form opened instead of Discussion composer
    if (preferBuySellDiscussion && isBuySellListingDialog(dialog)) {
      await dismissDialogSafely();
      const discTab = findDiscussionTab();
      const discHref = discTab?.getAttribute('href');
      const baseMatch = location.href.match(/(https?:\/\/[^/]+\/groups\/[^/?#]+)/i);
      const discussionUrl = discHref
        ? new URL(discHref, location.origin).toString()
        : baseMatch
          ? `${baseMatch[1]}/`
          : null;
      return {
        status: 'redirect_discussion',
        groupName,
        discussionUrl,
        note: 'Mở nhầm form bán hàng → chuyển sang tab Thảo luận.',
      };
    }

    // Insert post content (preserving emojis & blank lines)
    const textResult = await insertFormattedPostText(dialog, postText);
    if (!textResult.ok) {
      return { status: 'failed', groupName, note: textResult.note };
    }

    await sleep(randomInt(600, 1200));

    // Attach images / media
    if (stagedMedia.length > 0) {
      const mediaResult = await attachStagedMediaToDialog(dialog);
      if (!mediaResult.ok) {
        return { status: 'failed', groupName, note: mediaResult.note };
      }
    }

    // Assisted mode: stop right here so the user inspects & clicks Post personally!
    if (mode === 'assisted') {
      return {
        status: 'ready_for_manual_post',
        groupName,
        note: `Đã điền xong bài viết + ${stagedMedia.length} file đính kèm (giữ nguyên emoji & xuống dòng).`,
      };
    }

    // Slow Auto mode: click Post button and verify
    const submitBtn = findSubmitButton(dialog);
    if (!submitBtn) {
      return { status: 'failed', groupName, note: 'Không tìm thấy nút "Đăng" / "Post".' };
    }
    if (isButtonDisabled(submitBtn)) {
      return { status: 'failed', groupName, note: 'Nút "Đăng" vẫn đang bị mờ (kiểm tra lại nội dung/ảnh).' };
    }

    await sleep(randomInt(1400, 2600));
    submitBtn.click();

    const submitDeadline = Date.now() + 35000;
    let dialogClosed = false;

    while (Date.now() < submitDeadline) {
      if (!isVisible(dialog)) {
        dialogClosed = true;
        break;
      }
      const dText = (dialog.innerText || '').slice(0, 2000);
      if (RATE_LIMIT_PATTERNS.some((rx) => rx.test(dText))) {
        return {
          status: 'failed',
          rateLimited: true,
          groupName,
          note: 'Facebook cảnh báo giới hạn / tạm chặn đăng bài.',
        };
      }
      if (POST_ERROR_PATTERNS.some((rx) => rx.test(dText))) {
        return {
          status: 'failed',
          groupName,
          note: 'Facebook báo lỗi không thể đăng bài.',
        };
      }
      await sleep(600);
    }

    if (!dialogClosed) {
      return { status: 'failed', groupName, note: 'Hộp thoại đăng bài không đóng sau 35 giây.' };
    }

    await sleep(2500);
    const notice = detectPostNotice();
    if (notice === 'rate_limit') {
      return {
        status: 'failed',
        rateLimited: true,
        groupName,
        note: 'Facebook thông báo tạm hạn chế tính năng đăng bài.',
      };
    }
    if (notice === 'pending_approval') {
      return {
        status: 'pending_approval',
        groupName,
        note: 'Đã gửi bài thành công — đang chờ quản trị viên duyệt.',
      };
    }

    if (smoothBrowse && !cancelled) {
      await sleep(randomInt(2000, 4000));
    }

    return {
      status: 'posted',
      groupName,
      note: 'Đã đăng bài thành công.',
    };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.action) return false;

    if (message.action === 'CLEAR_STAGED_MEDIA') {
      stagedMedia = [];
      sendResponse({ ok: true });
      return false;
    }

    if (message.action === 'STAGE_MEDIA_ITEM') {
      try {
        const { name, type, base64 } = message.item;
        stagedMedia.push(base64ToFile(base64, name, type));
        sendResponse({ ok: true, count: stagedMedia.length });
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
      return false;
    }

    if (message.action === 'CANCEL_CURRENT') {
      cancelled = true;
      sendResponse({ ok: true });
      return false;
    }

    if (message.action === 'PROCESS_GROUP') {
      processGroup(message.payload)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ status: 'failed', note: `Lỗi script: ${err.message}` }));
      return true; // keep message channel open for async response
    }

    return false;
  });
})();
