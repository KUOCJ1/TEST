import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import MeetingRecords, { NextFocusBanner } from '../survey/companyMaturity/MeetingRecords.jsx';
import MeetingNotesFields, { NOTES_MAX, NEXT_FOCUS_MAX } from '../survey/components/MeetingNotesFields.jsx';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';

// C3-3：企業面談紀錄（管理員的預備單頁面）。
const m = vi.hoisted(() => ({ adminCreateCompanyMeeting: vi.fn(), adminUpdateCompanyMeeting: vi.fn(), adminDeleteCompanyMeeting: vi.fn() }));
vi.mock('../survey/api/client', () => ({ api: m }));
beforeEach(() => Object.values(m).forEach((f) => f.mockReset()));

const meeting = (over = {}) => ({ id: 'm1', responseId: 'r1', meetingDate: '2027-02-10T04:00:00.000Z', notes: '老闆其實擔心資安', nextFocus: '先談資料盤點', createdAt: '2027-02-10T05:00:00.000Z', updatedAt: null, ...over });

describe('NextFocusBanner：預備單最上面的「上次的下次焦點」', () => {
  it('顯示最近一筆「有填下次焦點」的面談（清單已由新到舊）；沒有就不顯示', () => {
    const { rerender, container } = render(<NextFocusBanner meetings={[meeting({ id: 'new', nextFocus: '', meetingDate: '2027-03-01T04:00:00Z' }), meeting({ id: 'old', nextFocus: '上次留的焦點' })]} />);
    expect(screen.getByRole('region', { name: '上次的下次焦點' })).toHaveTextContent('上次面談（2027/02/10）留下的下次焦點');
    expect(screen.getByRole('region', { name: '上次的下次焦點' })).toHaveTextContent('上次留的焦點');
    rerender(<NextFocusBanner meetings={[meeting({ nextFocus: '' })]} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<NextFocusBanner meetings={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
  it('列印預備單時不印出來', () => {
    render(<NextFocusBanner meetings={[meeting()]} />);
    expect(screen.getByRole('region', { name: '上次的下次焦點' }).className).toContain('print:hidden');
  });
});

describe('MeetingNotesFields：與教練會談筆記共用的欄位', () => {
  it('上限與伺服器一致（4,000／500）、顯示字數、可改標籤與提示', () => {
    expect(NOTES_MAX).toBe(4000);
    expect(NEXT_FOCUS_MAX).toBe(500);
    const onNotes = vi.fn(); const onNext = vi.fn();
    render(<MeetingNotesFields idPrefix="x" notes="一二三" nextFocus="" onNotes={onNotes} onNextFocus={onNext} notesLabel="面談筆記" nextFocusHint="提示文字" />);
    const body = screen.getByLabelText('面談筆記');
    expect(body).toHaveAttribute('maxlength', '4000');
    expect(screen.getByLabelText('下次焦點')).toHaveAttribute('maxlength', '500');
    expect(screen.getByText('3／4000')).toBeInTheDocument();
    expect(screen.getByText('提示文字')).toBeInTheDocument();
    fireEvent.change(body, { target: { value: '新內容' } });
    expect(onNotes).toHaveBeenCalledWith('新內容');
  });
});

function mount(initial = [], props = {}) {
  const onChange = vi.fn(); const showToast = vi.fn();
  render(<ConfirmProvider><MeetingRecords responseId="r1" meetings={initial} onChange={onChange} showToast={showToast} {...props} /></ConfirmProvider>);
  return { onChange, showToast };
}

describe('MeetingRecords：面談紀錄區', () => {
  it('標明只有管理員看得到、列印不印出；沒有紀錄時有空狀態', () => {
    mount([]);
    const sec = screen.getByRole('region', { name: '面談紀錄' });
    expect(sec.className).toContain('print:hidden');
    expect(sec).toHaveTextContent('只有管理員看得到');
    expect(sec).toHaveTextContent('受測者看不到');
    expect(sec).toHaveTextContent('還沒有面談紀錄');
  });

  it('列出每一筆（日期、筆記、下次焦點）', () => {
    mount([meeting()]);
    expect(screen.getByText('2027/02/10 面談')).toBeInTheDocument();
    expect(screen.getByText('老闆其實擔心資安')).toBeInTheDocument();
    expect(screen.getByText(/先談資料盤點/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '面談紀錄（1）' })).toBeInTheDocument();
  });

  it('新增：兩欄都空不能儲存；儲存後送出日期（中午）、筆記、下次焦點，並把新紀錄放到清單最前面', async () => {
    const saved = meeting({ id: 'new', meetingDate: '2027-03-01T04:00:00.000Z', notes: '新的紀錄', nextFocus: '' });
    m.adminCreateCompanyMeeting.mockResolvedValue(saved);
    const { onChange, showToast } = mount([meeting()]);
    fireEvent.click(screen.getByRole('button', { name: '新增面談紀錄' }));
    const save = screen.getByRole('button', { name: '儲存紀錄' });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('面談日期'), { target: { value: '2027-03-01' } });
    fireEvent.change(screen.getByLabelText('面談筆記'), { target: { value: '新的紀錄' } });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(m.adminCreateCompanyMeeting).toHaveBeenCalled());
    const [rid, body] = m.adminCreateCompanyMeeting.mock.calls[0];
    expect(rid).toBe('r1');
    expect(body.notes).toBe('新的紀錄');
    expect(body.nextFocus).toBe('');
    expect(new Date(body.meetingDate).getHours()).toBe(12);
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange.mock.calls[0][0].map((x) => x.id)).toEqual(['new', 'm1']);
    expect(showToast).toHaveBeenCalledWith('已新增面談紀錄');
  });

  it('新增失敗：顯示原因、表單與內容保留', async () => {
    m.adminCreateCompanyMeeting.mockRejectedValue(new Error('面談筆記最多 4000 字'));
    mount([]);
    fireEvent.click(screen.getByRole('button', { name: '新增面談紀錄' }));
    fireEvent.change(screen.getByLabelText('面談筆記'), { target: { value: '我寫的' } });
    fireEvent.click(screen.getByRole('button', { name: '儲存紀錄' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('最多 4000 字');
    expect(screen.getByLabelText('面談筆記')).toHaveValue('我寫的');
  });

  it('編輯：帶入原內容，儲存後更新該筆', async () => {
    const updated = meeting({ notes: '改過的紀錄' });
    m.adminUpdateCompanyMeeting.mockResolvedValue(updated);
    const { onChange, showToast } = mount([meeting()]);
    fireEvent.click(screen.getByRole('button', { name: '編輯 2027/02/10 的面談紀錄' }));
    const notes = screen.getByLabelText('面談筆記');
    expect(notes).toHaveValue('老闆其實擔心資安');
    expect(screen.getByLabelText('下次焦點')).toHaveValue('先談資料盤點');
    expect(screen.getByLabelText('面談日期')).toHaveValue('2027-02-10');
    fireEvent.change(notes, { target: { value: '改過的紀錄' } });
    fireEvent.click(screen.getByRole('button', { name: '儲存變更' }));
    await waitFor(() => expect(m.adminUpdateCompanyMeeting).toHaveBeenCalledWith('m1', expect.objectContaining({ notes: '改過的紀錄', nextFocus: '先談資料盤點' })));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith([updated]));
    expect(showToast).toHaveBeenCalledWith('已更新面談紀錄');
  });

  it('刪除：要先確認；確認後才呼叫並從清單移除；取消不動；失敗顯示錯誤提示', async () => {
    m.adminDeleteCompanyMeeting.mockResolvedValue({ ok: true });
    const { onChange, showToast } = mount([meeting()]);
    fireEvent.click(screen.getByRole('button', { name: '刪除 2027/02/10 的面談紀錄' }));
    const dlg = await screen.findByRole('alertdialog');
    fireEvent.click(within(dlg).getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(m.adminDeleteCompanyMeeting).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '刪除 2027/02/10 的面談紀錄' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: '刪除' }));
    await waitFor(() => expect(m.adminDeleteCompanyMeeting).toHaveBeenCalledWith('m1'));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith([]));
    expect(showToast).toHaveBeenCalledWith('已刪除面談紀錄');
    m.adminDeleteCompanyMeeting.mockRejectedValue(new Error('伺服器忙線'));
    fireEvent.click(screen.getByRole('button', { name: '刪除 2027/02/10 的面談紀錄' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: '刪除' }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('伺服器忙線', 'error'));
  });
});
