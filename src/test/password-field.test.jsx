import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import PasswordField from '../survey/auth/PasswordField';
import { passwordChecks, passwordOk } from '../survey/auth/passwordRules';
import { passwordProblem } from '../../server/src/lib/passwordPolicy.js';

describe('密碼規則', () => {
  it('與伺服器的 passwordProblem 一致（長度、全同字元、等於 Email 帳號）', () => {
    const cases = [['abcdef12', 'a@b.co'], ['aaaaaaaa', 'a@b.co'], ['johnsmith', 'johnsmith@x.co'], ['short', 'a@b.co'], ['Zq8!mnop', 'a@b.co']];
    for (const [pw, email] of cases) {
      const serverBlocks = pw.length < 8 || Boolean(passwordProblem(pw, email));
      expect(passwordOk(pw, email), `${pw} / ${email}`).toBe(!serverBlocks);
    }
    expect(passwordChecks('', '').every((c) => !c.ok)).toBe(true);
  });
});

function Harness({ showRules = false, email = '' }) {
  const [v, setV] = useState('');
  return <PasswordField value={v} onChange={(e) => setV(e.target.value)} showRules={showRules} email={email} autoComplete="new-password" />;
}

describe('密碼欄', () => {
  it('標籤是「密碼」、沒有 placeholder；可以顯示／隱藏', () => {
    render(<Harness />);
    const input = screen.getByLabelText('密碼');
    expect(input).toHaveAttribute('type', 'password');
    expect(input).not.toHaveAttribute('placeholder');
    fireEvent.change(input, { target: { value: 'abcdef12' } });
    fireEvent.click(screen.getByRole('button', { name: '顯示密碼' }));
    expect(input).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: '隱藏密碼' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: '隱藏密碼' }));
    expect(input).toHaveAttribute('type', 'password');
  });

  it('註冊時即時顯示規則；符合的打勾（文字也說明，不只靠顏色）', () => {
    render(<Harness showRules email="johnsmith@x.co" />);
    expect(screen.getByText('至少 8 碼').closest('li')).toHaveTextContent('尚未符合');
    fireEvent.change(screen.getByLabelText('密碼'), { target: { value: 'johnsmith' } });
    expect(screen.getByText('至少 8 碼').closest('li')).toHaveTextContent('已符合');
    expect(screen.getByText('不能和 Email 帳號部分相同').closest('li')).toHaveTextContent('尚未符合');
    fireEvent.change(screen.getByLabelText('密碼'), { target: { value: 'Zq8!mnop' } });
    expect(screen.getByText('不能和 Email 帳號部分相同').closest('li')).toHaveTextContent('已符合');
  });
});
