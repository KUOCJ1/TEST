import { useState } from 'react';

/** 健檢場次的兩個設定：公司申訴窗口（填答頁會顯示）與開放題。發出後就不能改開放題。 */
export default function WpvOptions({ survey: s, busy, onSave }) {
  const [contact, setContact] = useState(s.companyContact ?? ''); const [open, setOpen] = useState(Boolean(s.openEnabled));
  const changed = contact.trim() !== (s.companyContact ?? '') || open !== Boolean(s.openEnabled);
  return (
    <div className="mt-3 space-y-3 border-t border-slate-200 pt-3">
      <label className="block text-sm font-medium text-slate-700">公司申訴窗口（填答頁會顯示）<textarea className="input mt-1" rows={2} required maxLength={200} value={contact} onChange={(e) => setContact(e.target.value)} /></label>
      <OpenToggle checked={open} onChange={setOpen} />
      {changed && <button type="button" className="btn-secondary" disabled={busy || !contact.trim()} onClick={() => onSave({ companyContact: contact, openEnabled: open })}>儲存設定</button>}
    </div>);
}
export const OpenToggle = ({ checked, onChange }) => (
  <label className="flex min-h-[44px] items-start gap-2 text-sm text-slate-800"><input type="checkbox" className="mt-1" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span>加問 1 題開放題<span className="block text-slate-600">受邀 30 人以上才能發出；滿 5 則才顯示，只有管理員與負責的教練看得到。</span></span></label>);
