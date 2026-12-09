import { chromium } from 'playwright-core';

function isInternalPageUrl(url) {
  if (!url) return true;
  return (
    url.startsWith('devtools://') ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('chrome-search://')
  );
}

export async function verifyCdpEndpoint(cdpUrl) {
  const versionUrl = `${cdpUrl.replace(/\/+$/, '')}/json/version`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(versionUrl, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } catch (err) {
    throw new Error(
      `Khong the ket noi toi Chrome qua ${cdpUrl} (${err.message}).\n` +
        `-> Hay chay file "mo_chrome.bat" truoc, dang nhap Facebook tren cua so Chrome do roi chay lai tool.`
    );
  }
}

export async function connectToExistingChromeTab(cdpUrl, preferredTabIndex = null) {
  const versionInfo = await verifyCdpEndpoint(cdpUrl);
  const browser = await chromium.connectOverCDP(cdpUrl);

  const contexts = browser.contexts();
  if (!contexts.length) {
    await browser.close();
    throw new Error('Khong tim thay context nao trong cua so Chrome dang mo.');
  }

  const context = contexts[0];
  const allPages = context.pages();
  const usablePages = allPages.filter((p) => !isInternalPageUrl(p.url()));

  let selectedPage = null;
  let createdNewTab = false;

  if (Number.isInteger(preferredTabIndex)) {
    if (preferredTabIndex >= 0 && preferredTabIndex < usablePages.length) {
      selectedPage = usablePages[preferredTabIndex];
    } else {
      const listText = usablePages
        .map((p, idx) => `  [${idx}] ${p.url()}`)
        .join('\n');
      await browser.close();
      throw new Error(
        `Khong tim thay tab index ${preferredTabIndex}. Cac tab dang mo:\n${listText || '  (khong co tab nao)'}`
      );
    }
  } else {
    // Prefer an existing Facebook tab so we reuse the user's open tab directly
    selectedPage =
      usablePages.find((p) => /(^https?:\/\/)?([^/]+\.)?facebook\.com/i.test(p.url())) ||
      usablePages.find((p) => !p.url().startsWith('chrome://')) ||
      usablePages[0] ||
      null;
  }

  if (!selectedPage) {
    selectedPage = await context.newPage();
    createdNewTab = true;
  }

  try {
    await selectedPage.bringToFront();
  } catch {
    // Ignore if OS blocks foreground focus
  }

  return {
    browser,
    context,
    page: selectedPage,
    createdNewTab,
    usablePages,
    browserVersion: versionInfo.Browser || 'Chrome',
  };
}

export async function listOpenTabs(cdpUrl) {
  const { browser, usablePages, browserVersion } = await connectToExistingChromeTab(cdpUrl);
  const tabs = [];
  for (let i = 0; i < usablePages.length; i += 1) {
    const p = usablePages[i];
    let title = '';
    try {
      title = await p.title();
    } catch {
      title = '';
    }
    tabs.push({ index: i, title, url: p.url() });
  }
  await browser.close();
  return { browserVersion, tabs };
}
