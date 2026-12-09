/**
 * Parse "HH:MM" into minutes since midnight [0..1439].
 */
export function parseTimeToMinutes(hhmm, fallbackMinutes) {
  const match = String(hhmm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallbackMinutes;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return fallbackMinutes;
  }
  return h * 60 + m;
}

/**
 * Calculate how many seconds to wait until `nowDate` enters the active window [startHHMM, endHHMM].
 * Returns 0 if already inside the active window (or if start == end).
 * Supports both normal daytime windows (07:00 - 22:30) and overnight windows (22:00 - 06:00).
 */
export function getSecondsUntilActiveWindow(nowDate, startHHMM, endHHMM) {
  const startMin = parseTimeToMinutes(startHHMM, 7 * 60);
  const endMin = parseTimeToMinutes(endHHMM, 22 * 60 + 30);

  if (startMin === endMin) return 0;

  const nowMin = nowDate.getHours() * 60 + nowDate.getMinutes();
  const nowSecInMin = nowDate.getSeconds();
  const nowTotalSec = nowMin * 60 + nowSecInMin;
  const startTotalSec = startMin * 60;
  const endTotalSec = endMin * 60;

  let isInside;
  if (startMin < endMin) {
    // Daytime window e.g. 07:00 -> 22:30
    isInside = nowTotalSec >= startTotalSec && nowTotalSec < endTotalSec;
  } else {
    // Overnight window e.g. 22:00 -> 06:00
    isInside = nowTotalSec >= startTotalSec || nowTotalSec < endTotalSec;
  }

  if (isInside) return 0;

  // Next start time is either later today or tomorrow
  let diffSec = startTotalSec - nowTotalSec;
  if (diffSec <= 0) {
    diffSec += 24 * 3600;
  }
  return diffSec;
}

/**
 * Pick the next non-empty template from `templates` without repeating the same template back-to-back
 * when rotating across 2+ templates.
 */
export function selectTemplateForStep(templates, activeTemplateId, rotateTemplates, stepIndex) {
  const valid = (templates || []).filter((t) => t && typeof t.text === 'string' && t.text.trim().length > 0);
  if (valid.length === 0) {
    const active = (templates || []).find((t) => t.id === activeTemplateId) || (templates || [])[0];
    return active || { id: 'default', name: 'Mẫu 1', text: '' };
  }
  if (!rotateTemplates || valid.length === 1) {
    return valid.find((t) => t.id === activeTemplateId) || valid[0];
  }
  return valid[stepIndex % valid.length];
}
