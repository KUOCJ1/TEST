/** 登入／註冊頁上方：以主管身分受邀的說明（對象是客戶主管，用「您」）。 */
export default function ManagerInviteBanner({ info }) {
  const title = !info ? '正在確認您的邀請' : info.error ? '主管邀請無法使用' : '邀請您以主管身分加入';
  const text = !info ? '請稍候。' : info.error ?? `${info.groupName}。${info.accountExists ? '登入' : '註冊'}後會先請您閱讀主管保密聲明，再看到您負責的成員。`;
  return (
    <div role={info?.error ? 'alert' : 'status'} className="mb-5 rounded-md bg-ink-700 px-5 py-4 text-paper-50">
      <div className="mb-1 text-sm font-semibold">{title}</div>
      <div className="text-xs leading-relaxed text-paper-50/80">{text}</div>
    </div>
  );
}
