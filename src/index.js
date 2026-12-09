import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectToExistingChromeTab, listOpenTabs } from './chrome.js';
import { loadConfig, loadGroups, loadImages, loadPostContent, parseCliArgs } from './config.js';
import { ensureFacebookSession, postToGroup } from './facebook.js';
import { RunHistory } from './history.js';
import { randomInt, sleep, sleepWithCountdown } from './utils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function printHelp() {
  console.log(`
=== TOOL TU DONG DANG BAI NHOM FACEBOOK (1 TAB CHROME CO SAN) ===

Cach dung:
  node src/index.js [tuy chon]

Tuy chon:
  --dry-run            Chay thu: dien noi dung + tai anh nhung KHONG bam nut Dang
  --force              Dang lai ca cac nhom da co trong lich su (logs/history.json)
  --limit <N>          Chi xu ly toi da N nhom trong lan chay nay
  --tab <index>        Chon dung so thu tu tab Chrome muon dieu khien
  --list-tabs          Liet ke cac tab dang mo trong Chrome roi thoat
  --delay-min <giay>   Ghi de thoi gian nghi toi thieu giua cac nhom
  --delay-max <giay>   Ghi de thoi gian nghi toi da giua cac nhom
  --reset-history      Xoa lich su da dang (logs/history.json) de chay dot moi
  --help, -h           Hien huong dan nay

Quy trinh nhanh:
  1. Mo file post.txt (dien noi dung), groups.txt (dan link nhom), bo anh vao thu muc images/
  2. Chay "mo_chrome.bat" -> dang nhap Facebook tren cua so Chrome do (chi can 1 lan)
  3. Chay "chay_thu.bat" de test truoc, sau do chay "chay_tool.bat" de dang that
`);
}

async function main() {
  const cliArgs = parseCliArgs(process.argv.slice(2));
  if (cliArgs.help) {
    printHelp();
    return;
  }

  const config = loadConfig(ROOT_DIR, cliArgs);

  if (cliArgs.resetHistory) {
    const deleted = RunHistory.reset(config.historyPath);
    console.log(
      deleted
        ? '✅ Da xoa lich su da dang (logs/history.json). Lan chay tiep theo se dang lai tu dau.'
        : 'ℹ️  Chua co file lich su nao de xoa.'
    );
    return;
  }

  if (cliArgs.listTabs) {
    const { browserVersion, tabs } = await listOpenTabs(config.cdpUrl);
    console.log(`Chrome: ${browserVersion}`);
    console.log(`Cac tab dang mo (${tabs.length}):`);
    for (const tab of tabs) {
      console.log(`  [${tab.index}] ${tab.title || '(Khong co tieu de)'} -> ${tab.url}`);
    }
    return;
  }

  // Load inputs
  const postText = loadPostContent(config.postPath);
  const imagePaths = loadImages(config.imagesPath);
  const { groups, invalid } = loadGroups(config.groupsPath);

  if (!postText && imagePaths.length === 0) {
    throw new Error('Ca post.txt va thu muc images/ deu dang trong. Hay them noi dung hoac anh truoc khi chay.');
  }
  if (groups.length === 0) {
    throw new Error(
      `Khong co link nhom hop le nao trong ${config.groupsPath}.\n` +
        `Hay dan danh sach link nhom dang https://www.facebook.com/groups/... (moi dong 1 link).`
    );
  }

  const history = new RunHistory(config.logsDir, config.historyPath);
  history.initRunFiles();

  // Filter already-posted groups unless --force / skipPostedGroups=false
  const queue = [];
  let preSkippedCount = 0;
  for (const group of groups) {
    if (config.skipPostedGroups && history.isAlreadyPosted(group.groupKey)) {
      preSkippedCount += 1;
      continue;
    }
    queue.push(group);
  }

  const finalQueue =
    Number.isInteger(cliArgs.limit) && cliArgs.limit > 0
      ? queue.slice(0, cliArgs.limit)
      : queue;

  history.log('==============================================================');
  history.log(`TOOL DANG BAI NHOM FACEBOOK - ${config.dryRun ? 'CHE DO CHAY THU (DRY-RUN)' : 'CHE DO DANG THAT'}`);
  history.log('==============================================================');
  history.log(`- Noi dung (post.txt): ${postText ? `${postText.length} ky tu` : '(Trong - chi dang anh)'}`);
  history.log(`- So luong anh (images/): ${imagePaths.length} anh`);
  for (const imgPath of imagePaths) {
    history.log(`    + ${path.basename(imgPath)}`);
  }
  history.log(`- Tong nhom hop le (groups.txt): ${groups.length}`);
  if (invalid.length > 0) {
    history.log(`- ⚠️  Bo qua ${invalid.length} dong link khong hop le trong groups.txt:`);
    for (const bad of invalid) {
      history.log(`    Dong ${bad.lineNumber}: "${bad.original}" (${bad.reason})`);
    }
  }
  if (preSkippedCount > 0) {
    history.log(`- Bo qua ${preSkippedCount} nhom da dang truoc do (dung --force hoac --reset-history de dang lai).`);
  }
  history.log(`- So nhom se chay dot nay: ${finalQueue.length}`);
  history.log(`- Gian cach giua cac nhom: ${config.delayMinSeconds}s - ${config.delayMaxSeconds}s`);
  if (config.longBreakEvery > 0) {
    history.log(
      `- Nghi dai: cu moi ${config.longBreakEvery} bai thanh cong nghi ${config.longBreakMinSeconds}s - ${config.longBreakMaxSeconds}s`
    );
  }
  history.log(`- File bao cao CSV: ${history.reportPath}`);

  if (finalQueue.length === 0) {
    history.log('✅ Tat ca cac nhom trong groups.txt deu da duoc dang truoc do. Khong con nhom nao can chay.');
    return;
  }

  // Handle Ctrl+C cleanly
  let stopRequested = false;
  const onSigInt = () => {
    if (stopRequested) {
      console.log('\nDang thoat ngay...');
      process.exit(130);
    }
    stopRequested = true;
    console.log('\n⚠️  Da nhan Ctrl+C -> se dung an toan sau thao tac hien tai (khong dong Chrome)...');
  };
  process.on('SIGINT', onSigInt);

  let browser = null;
  const stats = {
    posted: 0,
    pending_approval: 0,
    dry_run: 0,
    skipped: 0,
    failed: 0,
  };

  try {
    const conn = await connectToExistingChromeTab(config.cdpUrl, cliArgs.tabIndex);
    browser = conn.browser;
    const { page, createdNewTab, browserVersion } = conn;

    const initialTitle = await page.title().catch(() => '');
    history.log(`✅ Da ket noi ${browserVersion}`);
    history.log(
      `🧭 Su dung ${createdNewTab ? '1 tab moi' : '1 tab co san'}: "${initialTitle || '(Khong tieu de)'}" (${page.url()})`
    );

    // If the attached tab isn't on Facebook yet, open Facebook homepage first to verify login once
    if (!/(^https?:\/\/)?([^/]+\.)?facebook\.com/i.test(page.url())) {
      history.log('🌐 Chuyen tab hien tai toi facebook.com de kiem tra phien dang nhap...');
      await page.goto('https://www.facebook.com/', { waitUntil: 'domcontentloaded', timeout: 45000 });
      await sleep(2000);
    }

    const sessionCheck = await ensureFacebookSession(page, (msg) => history.log(msg));
    if (sessionCheck.aborted) {
      history.log('🛑 Da dung theo yeu cau nguoi dung.');
      return;
    }

    let successInSession = 0;

    for (let idx = 0; idx < finalQueue.length; idx += 1) {
      if (stopRequested) break;

      const group = finalQueue[idx];
      history.log('--------------------------------------------------------------');
      history.log(`[${idx + 1}/${finalQueue.length}] Bat dau xu ly nhom: ${group.groupKey}`);

      const result = await postToGroup(page, group, {
        postText,
        imagePaths,
        config,
        log: (msg) => history.log(msg),
      });

      if (result.aborted) {
        history.log('🛑 Da dung theo yeu cau nguoi dung.');
        break;
      }

      if (result.status in stats) {
        stats[result.status] += 1;
      }

      history.recordResult({
        groupKey: group.groupKey,
        groupName: result.groupName,
        url: group.url,
        status: result.status,
        note: result.note,
        screenshot: result.screenshot || '',
      });

      const icon =
        result.status === 'posted'
          ? '✅'
          : result.status === 'pending_approval'
            ? '🕒'
            : result.status === 'dry_run'
              ? '🧪'
              : result.status === 'skipped'
                ? '⏭️ '
                : '❌';

      history.log(`${icon} Ket qua [${result.status}]: ${result.note}`);
      if (result.screenshot) {
        history.log(`   📸 Da luu anh loi: ${result.screenshot}`);
      }

      if (result.status === 'posted' || result.status === 'pending_approval') {
        successInSession += 1;
      }

      if (result.rateLimited && config.stopOnRateLimit) {
        history.log(
          '🚨 [DUNG KHAN CAP] Facebook phat canh bao gioi han tinh nang. Tool tu dung de bao ve tai khoan!'
        );
        break;
      }

      const hasMore = idx < finalQueue.length - 1;
      if (!hasMore || stopRequested) continue;

      // Spacing delay before navigating the same tab to the next group
      const needLongBreak =
        !config.dryRun &&
        config.longBreakEvery > 0 &&
        successInSession > 0 &&
        successInSession % config.longBreakEvery === 0 &&
        (result.status === 'posted' || result.status === 'pending_approval');

      let waitSec;
      let waitLabel;

      if (needLongBreak) {
        waitSec = randomInt(config.longBreakMinSeconds, config.longBreakMaxSeconds);
        waitLabel = `Nghi dai sau ${successInSession} bai`;
      } else if (config.dryRun && cliArgs.delayMin === null && cliArgs.delayMax === null) {
        waitSec = Math.min(randomInt(config.delayMinSeconds, config.delayMaxSeconds), 8);
        waitLabel = 'Gian cach chay thu truoc nhom tiep theo';
      } else if (result.status === 'skipped') {
        waitSec = randomInt(5, 12);
        waitLabel = 'Nghi ngan sau nhom bo qua';
      } else {
        waitSec = randomInt(config.delayMinSeconds, config.delayMaxSeconds);
        waitLabel = 'Gian cach truoc khi sang nhom tiep theo';
      }

      await sleepWithCountdown(waitSec, waitLabel, () => stopRequested);
    }
  } finally {
    process.off('SIGINT', onSigInt);
    if (browser) {
      // Disconnects CDP without closing the user's Chrome window
      await browser.close().catch(() => {});
    }

    history.log('==============================================================');
    history.log('TONG KET DOT CHAY:');
    history.log(`  ✅ Da dang thanh cong : ${stats.posted}`);
    history.log(`  🕒 Cho admin duyet    : ${stats.pending_approval}`);
    if (stats.dry_run > 0) {
      history.log(`  🧪 Chay thu (dry-run) : ${stats.dry_run}`);
    }
    history.log(`  ⏭️  Bo qua             : ${stats.skipped}`);
    history.log(`  ❌ That bai           : ${stats.failed}`);
    history.log(`  📄 Bao cao chi tiet   : ${history.reportPath}`);
    history.log('==============================================================');
  }
}

main().catch((err) => {
  console.error(`\n❌ LOI: ${err.message}\n`);
  process.exit(1);
});
