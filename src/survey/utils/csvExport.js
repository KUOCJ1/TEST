import { toDateInputValue } from './format.js';
import { formatDate } from './format';

// CSV 公式注入防護（UAT DEF-006）：文字儲存格以 = + - @ Tab CR 開頭時，Excel 會當公式執行
// （例如 =HYPERLINK(...)）。前面補一個單引號 '，Excel 就會當文字顯示。
// 純數字（含負數、小數，如分數 -3.5）不是公式，不能被補成文字，所以放行。
const NUMERIC = /^-?\d+(\.\d+)?$/;
const FORMULA_START = /^[=+\-@\t\r]/;

export function neutralizeCell(value) {
  if (typeof value === 'number') return String(value);
  const text = String(value ?? '');
  if (NUMERIC.test(text) || !FORMULA_START.test(text)) return text;
  return `'${text}`;
}

export function buildCsvText(rows) {
  return rows
    .map((row) => row.map((cell) => `"${neutralizeCell(cell).replace(/"/g, '""')}"`).join(','))
    .join('\n');
}

export function buildCsvBlob(rows, filename) {
  const csv = buildCsvText(rows);
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportAdminCsv(rows, activeConfig, assessmentName) {
  if (!rows.length) return;
  const dimHeaders = (activeConfig?.DIMENSIONS ?? []).map((d) => d.subtitle);
  const header = ['姓名', 'Email', '作答時間', '總分', '達成率', '落點等級', '作答次數', ...dimHeaders];
  const data = rows.map((r) => {
    const sub = r._latestSub;
    const dimScores = sub
      ? (activeConfig?.DIMENSIONS ?? []).map((d) => {
          const found = sub.result?.dimensions?.find((x) => x.id === d.id);
          return found ? found.score : '';
        })
      : dimHeaders.map(() => '');
    return [r.name, r.email, formatDate(r.when), r.total, `${r.percent}%`, r.level.badge, r.attempts, ...dimScores];
  });
  buildCsvBlob(
    [header, ...data],
    `${assessmentName ?? 'assessment'}-${toDateInputValue(new Date())}.csv`,
  );
}

export function exportGroupCsv(group, submissions, users, getAssessment, latestPerUser) {
  const config = getAssessment(group.assessmentId);
  const dimHeaders = (config?.DIMENSIONS ?? []).map((d) => d.subtitle);
  const header = ['姓名', 'Email', '作答時間', '總分', '達成率', '落點等級', ...dimHeaders, '教練評語'];
  const latest = latestPerUser(submissions);
  const data = latest.map((s) => {
    const u = users.find((x) => x.id === s.userId);
    const dims = (config?.DIMENSIONS ?? []).map(
      (d) => s.result?.dimensions?.find((x) => x.id === d.id)?.score ?? '',
    );
    const comment = s.comments?.[0]?.text ?? '';
    return [
      u?.name ?? s.userName,
      u?.email ?? '',
      formatDate(s.createdAt),
      s.result?.total,
      `${s.result?.percent}%`,
      s.result?.level?.badge,
      ...dims,
      comment,
    ];
  });
  buildCsvBlob(
    [header, ...data],
    `${group.name}-成績-教練內部-${toDateInputValue(new Date())}.csv`,
  );
}
