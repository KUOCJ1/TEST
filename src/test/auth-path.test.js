import { describe, it, expect } from 'vitest';
import { parseAuthPath, codesFromPath, codeKind, joinPath } from '../survey/utils/authPath';

describe('登入入口網址', () => {
  it('解析 /login /register /forgot-password /start /join /join/:代碼；其他回 null', () => {
    expect(parseAuthPath('/login')).toEqual({ kind: 'login' });
    expect(parseAuthPath('/register/')).toEqual({ kind: 'register' });
    expect(parseAuthPath('/forgot-password')).toEqual({ kind: 'forgot' });
    expect(parseAuthPath('/start')).toEqual({ kind: 'start' });
    expect(parseAuthPath('/join')).toEqual({ kind: 'join', code: null });
    expect(parseAuthPath('/join/abc-234%20567')).toEqual({ kind: 'join', code: 'ABC234567' });
    for (const p of ['/', '/home', '/about', '/join/a/b', '/login/x']) expect(parseAuthPath(p)).toBeNull();
  });

  it('代碼種類：8 碼是班級報到碼、其他當作個人邀請碼；/join/:代碼 分流到對應機制', () => {
    expect(codeKind('ABCD2345')).toBe('join');
    expect(codeKind('ABCD234567')).toBe('invite');
    expect(codesFromPath('/join/ABCD2345')).toEqual({ joinCode: 'ABCD2345', inviteCode: null });
    expect(codesFromPath('/join/ABCD234567')).toEqual({ joinCode: null, inviteCode: 'ABCD234567' });
    expect(codesFromPath('/join/short')).toEqual({ joinCode: null, inviteCode: 'SHORT' });
    expect(codesFromPath('/login')).toEqual({ joinCode: null, inviteCode: null });
    expect(joinPath('abcd-2345')).toBe('/join/ABCD2345');
  });
});
