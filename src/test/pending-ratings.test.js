import { describe, it, expect } from 'vitest';
import { computeNextStep } from '../survey/utils/nextStep';
import { computeNavBadges } from '../survey/utils/navBadges';

// 首頁「還有 N 位同事等你評分」與 360° 徽章：只看所屬班級的評量（含附加），兩邊同一個數字。

const assessments = ['ai-competency', 'archetype', 'succession-intent', 'disc', 'leadership-compass'].map((id) => ({ id, name: `題庫 ${id}`, enabled: true }));
const klass = (id, assessmentId, others, extra = {}) => ({ id, assessmentId, phase: 'closed', memberIds: ['me', ...others], ...extra });
/** 同一份資料各算一次；groupMembers 和伺服器一樣是跨班聯集、不含自己。 */
function both(myGroups, { mySubmissions = [], list = assessments, raterInvites = [] } = {}) {
  const groupMembers = [...new Set(myGroups.flatMap((g) => g.memberIds))].filter((id) => id !== 'me').map((id) => ({ id, name: id }));
  const data = { assessments: list, mySubmissions, myGroups, groupMembers, raterInvites };
  const step = computeNextStep(data);
  return { step, home: step?.kind === 'rate-others' ? step.count : 0, badge: computeNavBadges(data)['360'] };
}
const four = ['a', 'b', 'c', 'd'];

describe('等我評分的同學：只看所屬班級的評量', () => {
  it.each(['ai-competency', 'archetype', 'succession-intent'])('%s 班不支援 360°：平台上有 DISC 也不顯示', (id) => {
    expect(both([klass('g1', id, four)])).toMatchObject({ home: 0, badge: 0 });
  });

  it('disc 班支援 360°：照舊顯示，題庫名稱是自己班的', () => {
    expect(both([klass('g1', 'disc', four)])).toMatchObject({ home: 4, badge: 4, step: { assessmentId: 'disc', assessmentName: '題庫 disc' } });
  });

  it('羅盤班要受邀才能評：沒收到邀請不顯示；只算還沒填的邀請', () => {
    const g = [klass('g1', 'leadership-compass', four)];
    expect(both(g)).toMatchObject({ home: 0, badge: 0 });
    const invite = (rateeId, usedPhases = []) => ({ assessmentId: 'leadership-compass', rateeId, usedPhases });
    expect(both(g, { raterInvites: [invite('a'), invite('b'), invite('c', ['pre'])] })).toMatchObject({ home: 2, badge: 2, step: { assessmentId: 'leadership-compass' } });
  });

  it('同一位同學另一份評量評過，這份還沒評：仍然計入', () => {
    expect(both([klass('g1', 'disc', ['a'])], { mySubmissions: [{ assessmentId: 'leadership-compass', raterType: 'peer', rateeId: 'a' }] })).toMatchObject({ home: 1, badge: 1 });
  });

  it('主要評量不支援、附加評量支援：計入，題庫名稱是附加的那份', () => {
    const r = both([klass('g1', 'ai-competency', four, { extraAssessmentIds: ['ai-course-post', 'disc'] })]);
    expect(r).toMatchObject({ home: 4, badge: 4, step: { assessmentId: 'disc' } });
  });

  it('同時在支援與不支援的班：只算支援那一班的同學', () => {
    expect(both([klass('g1', 'ai-competency', four), klass('g2', 'disc', ['d', 'e'])])).toMatchObject({ home: 2, badge: 2 });
  });

  it('兩個支援的班：同一位同學只算一次，評過的不算，兩邊數字一致', () => {
    const mySubmissions = [{ assessmentId: 'disc', raterType: 'peer', rateeId: 'a' }];
    const raterInvites = ['b', 'c'].map((rateeId) => ({ assessmentId: 'leadership-compass', rateeId, usedPhases: [] }));
    expect(both([klass('g1', 'disc', ['a', 'b']), klass('g2', 'leadership-compass', ['b', 'c'])], { mySubmissions, raterInvites })).toMatchObject({ home: 2, badge: 2 });
  });

  it('班級的評量已停用（清單裡沒有）：不顯示', () => {
    expect(both([klass('g1', 'disc', four)], { list: assessments.filter((a) => a.id !== 'disc') })).toMatchObject({ home: 0, badge: 0 });
  });

  it('舊班級沒有 assessmentId：視為 ai-competency，不顯示', () => {
    expect(both([klass('g1', undefined, four)])).toMatchObject({ home: 0, badge: 0 });
  });
});
