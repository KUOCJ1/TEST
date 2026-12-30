/** 登入／註冊頁上方：受邀擔任客戶窗口的說明（對象是客戶，用「您」）。 */
export default function ClientInviteBanner({ info }) {
  const title = !info ? '正在確認您的邀請' : info.error ? '窗口邀請無法使用' : '邀請您擔任客戶窗口';
  const text = !info ? '請稍候。' : info.error ?? `${info.projectName}。${info.accountExists ? '登入' : '註冊'}後會先請您閱讀保密聲明，再看到各班的完成進度。`;
  return (
    <div role={info?.error ? 'alert' : 'status'} className="mb-5 rounded-md bg-ink-700 px-5 py-4 text-paper-50">
      <div className="mb-1 text-sm font-semibold">{title}</div>
      <div className="text-xs leading-relaxed text-paper-50/80">{text}</div>
    </div>
  );
}
