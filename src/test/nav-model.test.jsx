import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { buildWorkspaces, workspaceIdOf, activeItemId, splitForBottomNav } from '../survey/navModel.js';
import { ADMIN_TABS, ADMIN_GROUPS } from '../survey/admin/adminTabs.js';
import BottomNav from '../survey/components/BottomNav.jsx';
import WorkspaceSwitch from '../survey/components/WorkspaceSwitch.jsx';

const all = buildWorkspaces({ isCoach: true, isAdmin: true, hide360: false, hasTeam: true, surveyKinds: ['engagement'] });

describe('導覽架構', () => {
  it('依身分決定工作區；學員只有一個', () => {
    expect(buildWorkspaces({}).map((w) => w.id)).toEqual(['learn']);
    expect(buildWorkspaces({ isCoach: true }).map((w) => w.id)).toEqual(['learn', 'coach']);
    expect(all.map((w) => w.id)).toEqual(['learn', 'coach', 'admin']);
  });
  it('每個工作區最多 8 項、手機底部含「更多」最多 5 項，圖示與短標籤齊全', () => {
    for (const w of all) {
      expect(w.items.length).toBeLessThanOrEqual(8);
      const { shown, more } = splitForBottomNav(w.items);
      expect(shown.length + (more.length ? 1 : 0)).toBeLessThanOrEqual(5);
      expect([...shown, ...more]).toHaveLength(w.items.length);
      for (const t of w.items) { expect(t.Icon, t.id).toBeTruthy(); expect(t.shortLabel, t.id).toBeTruthy(); }
    }
  });
  it('管理的每個分頁都剛好屬於一組', () => {
    expect(ADMIN_GROUPS.flatMap((g) => g.tabs).sort()).toEqual(ADMIN_TABS.map((t) => t.id).sort());
  });
  it('網址對應工作區與選單項目', () => {
    expect(['/home', '/coach/members', '/engagement/1', '/admin', '/profile'].map(workspaceIdOf)).toEqual(['learn', 'coach', 'coach', 'admin', null]);
    expect(activeItemId({ pathname: '/coach' })).toBe('coach-overview');
    expect(activeItemId({ pathname: '/coach/members' })).toBe('coach-members');
    expect(activeItemId({ pathname: '/admin', search: '?tab=audit' })).toBe('admin-security');
    expect(activeItemId({ pathname: '/admin', search: '?tab=nope' })).toBe('admin-home');
    expect(activeItemId({ pathname: '/profile' })).toBeNull();
  });
});

describe('手機底部導覽', () => {
  it('「更多」展開後可前往其餘功能；Esc 收起', () => {
    const go = vi.fn();
    render(<BottomNav workspace={all[1]} activeId="coach-projects" onNavigate={go} />);
    const more = screen.getByRole('button', { name: '更多，目前在專案' });
    fireEvent.click(more);
    expect(within(screen.getByRole('list', { name: '更多功能' })).getAllByRole('button')).toHaveLength(4);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('list', { name: '更多功能' })).toBeNull();
    fireEvent.click(more);
    fireEvent.click(screen.getByRole('button', { name: '360° 進度' }));
    expect(go).toHaveBeenCalledWith('/coach/360');
  });
});

describe('工作區切換', () => {
  it('學員不顯示；在別的工作區時標出學習的待辦數', () => {
    const { container, rerender } = render(<WorkspaceSwitch workspaces={buildWorkspaces({})} currentId="learn" />);
    expect(container).toBeEmptyDOMElement();
    const go = vi.fn();
    rerender(<WorkspaceSwitch workspaces={all} currentId="admin" learnBadge={2} onNavigate={go} />);
    expect(screen.getByRole('button', { name: '學習工作區，2 項待辦' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '教練後台' }));
    expect(go).toHaveBeenCalledWith('/coach');
  });
});
