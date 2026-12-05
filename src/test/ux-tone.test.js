/* global process */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// UX-5：畫面與報告不用 emoji（榕耀：圖示用元件或字元符號）；稱呼規則：
//  - 「您」：結果頁與報告敘事、A4／客戶版報告、給客戶的邀請信、教練與管理後台。
//  - 「你」：操作介面、通知信、目標／練習／反思／時間軸、課後問卷等學員端。
const walk = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : /\.jsx?$/.test(n) ? [p] : [];
});
const files = walk(join(process.cwd(), 'src/survey')).filter((f) => !f.endsWith('levelBadge.js'));
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2705}\u{274C}\u{2B50}]/u;

describe('UX-5 語氣與符號', () => {
  it('src/survey 沒有 emoji（levelBadge 的去除函式與其註解除外）', () => {
    const bad = files.filter((f) => EMOJI.test(readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });
  it('學員端的操作介面與通知信不用「您」', () => {
    for (const f of ['auth/LoginPage.jsx', 'components/HelpModal.jsx', 'course/CoursePostSurvey.jsx', 'analysis/MultiRaterHome.jsx', 'components/RaterSetup.jsx']) {
      expect(readFileSync(join(process.cwd(), 'src/survey', f), 'utf8'), f).not.toContain('您');
    }
    expect(readFileSync(join(process.cwd(), 'server/src/lib/notifications.js'), 'utf8')).not.toContain('您');
  });
  it('結果頁文字（一分鐘版、落點說明、等級標語）一律用「您」', () => {
    for (const f of ['utils/oneMinute.js', 'utils/levelBadge.js', 'components/ResultPanel.jsx', 'data/assessments/ai-competency.js', 'data/assessments/archetype.js', 'data/assessments/disc.js', 'data/assessments/compass-framework.js', 'data/assessments/compass-narrative.js', 'utils/compassText.js']) {
      expect(readFileSync(join(process.cwd(), 'src/survey', f), 'utf8'), f).not.toContain('你');
    }
  });
});
