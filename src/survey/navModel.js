import {
  BookOpen, BriefcaseBusiness, CalendarClock, ChartColumn, ClipboardList, Contact, FolderKanban, Gauge, LayoutDashboard,
  Library, ListChecks, MessagesSquare, QrCode, ShieldCheck, SlidersHorizontal, Users, UsersRound,
} from 'lucide-react';
import { COACH_PAGES } from './coach/coachPages';
import { ADMIN_GROUPS, adminGroupOf } from './admin/adminTabs';

/**
 * 導覽架構（docs/PLATFORM_MANUAL.md 第 6 節「導覽」）：
 *   工作區（學習／教練／管理）→ 該工作區的功能（最多 8 項）→ 頁面內的分頁。
 * 選單一次只顯示目前工作區的功能；桌機側欄、平板窄欄、手機底部導覽都讀這一份，不要各寫一份。
 * shortLabel 給平板窄欄與手機；primary 是手機底部要直接露出的（最多 4 項，其餘收進「更多」）。
 */
const COACH_META = {
  '': { shortLabel: '總覽', Icon: LayoutDashboard, primary: true },
  projects: { shortLabel: '專案', Icon: FolderKanban },
  sessions: { shortLabel: '會談', Icon: MessagesSquare, primary: true },
  members: { shortLabel: '名單', Icon: QrCode, primary: true },
  schedule: { shortLabel: '施測', Icon: CalendarClock, primary: true },
  assessment: { shortLabel: '設定', Icon: SlidersHorizontal },
  360: { shortLabel: '360°', Icon: UsersRound },
};
const ADMIN_META = {
  home: { shortLabel: '工作台', Icon: LayoutDashboard },
  ops: { shortLabel: '營運', Icon: BriefcaseBusiness },
  lists: { shortLabel: '名單', Icon: Contact },
  data: { shortLabel: '題庫', Icon: Library },
  security: { shortLabel: '帳號', Icon: ShieldCheck },
};
export const adminPath = (tab) => (tab === 'home' ? '/admin' : `/admin?tab=${tab}`);

export function buildWorkspaces({ isCoach, isAdmin, hide360, hasTeam, hasClientPm, surveyKinds = [] }) {
  // 匿名調查只占一格：只開敬業度時維持原本的名稱；其他種類開放後改叫「匿名調查」，種類在頁面內分頁。
  const survey = surveyKinds.length === 1 && surveyKinds[0] === 'engagement' ? { label: '敬業度調查', shortLabel: '敬業度' } : { label: '匿名調查', shortLabel: '調查' };
  const learn = {
    id: 'learn', label: '學習', path: '/home', items: [
      { id: 'home', label: '我的評量', shortLabel: '評量', path: '/home', Icon: ClipboardList, primary: true, hint: '選擇評量並作答' },
      { id: 'analysis', label: '我的分析', shortLabel: '分析', path: '/analysis', Icon: ChartColumn, primary: true, hint: '查看結果與歷次趨勢' },
      ...(hide360 ? [] : [{ id: '360', label: '360° 評測', shortLabel: '360°', path: '/360', Icon: UsersRound, hint: '請同班的人評分，並看自評與他評的落差' }]),
      { id: 'learning', label: '我的學習', shortLabel: '學習', path: '/learning', Icon: BookOpen, hint: '延伸閱讀、發展目標與學習清單' },
      ...(hasTeam ? [{ id: 'team', label: '我的團隊', shortLabel: '團隊', path: '/team', Icon: Users, primary: true, hint: '您負責的成員與進度' }] : []),
      ...(hasClientPm ? [{ id: 'client-progress', label: '專案進度', shortLabel: '進度', path: '/client-progress', Icon: ListChecks, primary: true, hint: '各班完成進度與催辦' }] : []),
    ],
  };
  const coach = {
    id: 'coach', label: '教練', path: '/coach', items: [
      ...COACH_PAGES.map((p) => ({ id: `coach-${p.id || 'overview'}`, label: p.label, path: p.path, hint: p.desc, ...COACH_META[p.id] })),
      ...(surveyKinds.length ? [{ id: 'engagement', ...survey, path: '/engagement', Icon: Gauge }] : []),
    ],
  };
  const admin = {
    id: 'admin', label: '管理', path: '/admin',
    items: ADMIN_GROUPS.map((g) => ({ id: `admin-${g.id}`, label: g.label, path: adminPath(g.tabs[0]), ...ADMIN_META[g.id] })),
  };
  return [learn, ...(isCoach ? [coach] : []), ...(isAdmin ? [admin] : [])];
}

const under = (pathname, path) => pathname === path || pathname.startsWith(`${path}/`);

/** 這個網址屬於哪個工作區；個人設定這類共用頁回 null（呼叫端沿用上一個）。 */
export function workspaceIdOf(pathname) {
  if (under(pathname, '/admin')) return 'admin';
  if (under(pathname, '/coach') || under(pathname, '/engagement')) return 'coach';
  if (under(pathname, '/profile')) return null;
  return 'learn';
}

/** 目前網址對應選單的哪一項（沒有對應時回 null）。 */
export function activeItemId({ pathname, search = '' }) {
  if (under(pathname, '/admin')) return `admin-${adminGroupOf(new URLSearchParams(search).get('tab') ?? 'home').id}`;
  if (under(pathname, '/coach')) return `coach-${pathname.split('/')[2] || 'overview'}`;
  return ['home', 'analysis', '360', 'learning', 'team', 'client-progress', 'engagement'].find((id) => under(pathname, `/${id}`)) ?? null;
}

/** 手機底部導覽最多 5 項：放得下就全放，放不下露出 primary，其餘收進「更多」。 */
export function splitForBottomNav(items) {
  if (items.length <= 5) return { shown: items, more: [] };
  return { shown: items.filter((t) => t.primary), more: items.filter((t) => !t.primary) };
}
