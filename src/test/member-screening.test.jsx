import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import JoinClassBanner from '../survey/components/JoinClassBanner.jsx';


describe('報到頁說明限制', () => {
  const base = { groupName: '韋能班', companyName: '韋能能源', assessmentName: 'AI 評測' };
  it('限定網域與名額已滿會在掃碼頁先說明', () => {
    const { rerender } = render(<JoinClassBanner info={{ ...base, emailDomains: ['weineng.com.tw'] }} />);
    expect(screen.getByText(/請使用 @weineng\.com\.tw 的 Email 註冊/)).toBeInTheDocument();
    rerender(<JoinClassBanner info={{ ...base, emailDomains: [], full: true }} />);
    expect(screen.getByText(/名額已滿/)).toBeInTheDocument();
  });
});
