import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import RaterPrivacyNote from '../survey/components/RaterPrivacyNote';

describe('他評頁的告知（M02）', () => {
  it('一般 360° 題庫：寫明教練與管理員看得到姓名與分數', () => {
    const { container } = render(<RaterPrivacyNote assessmentId="disc" />);
    expect(container.textContent).toContain('本班教練與平台管理員看得到你的姓名與你給的分數'); expect(container.textContent).toContain('滿 3 位才單獨顯示');
  });
  it('羅盤有自己的匿名說明；不支援 360° 的題庫不顯示', () => {
    for (const id of ['leadership-compass', 'ai-competency', 'nope']) expect(render(<RaterPrivacyNote assessmentId={id} />).container).toBeEmptyDOMElement();
  });
});
