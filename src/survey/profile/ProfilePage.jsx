import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../auth/useAuth';
import InstallPrompt from '../pwa/InstallPrompt.jsx';
import MyDataCard from '../account/MyDataCard';

function Card({ title, desc, children }) {
  return (
    <section className="card">
      <h3 className="text-base font-bold text-slate-700">{title}</h3>
      {desc && <p className="mt-0.5 text-sm text-slate-500">{desc}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Toggle({ checked, onChange, label, hint }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-2">
      <span>
        <span className="block text-sm font-medium text-slate-700">{label}</span>
        {hint && <span className="block text-xs text-slate-400">{hint}</span>}
      </span>
      {/* 按鈕本體是 44px 的觸控區（手機），裡面的膠囊維持原本外觀；桌機按鈕就是膠囊大小。 */}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className="flex h-11 w-12 flex-shrink-0 items-center justify-center sm:mt-0.5 sm:h-6 sm:w-11"
      >
        <span className={`relative h-6 w-11 rounded-full transition-colors ${checked ? 'bg-brass-500' : 'bg-slate-300'}`}>
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${checked ? 'translate-x-5' : 'translate-x-0.5'}`} />
        </span>
      </button>
    </label>
  );
}

// LINE 提醒（預設停用：伺服器沒設定 LINE 官方帳號時整張卡片不出現）。
// 綁定方式：按「產生綁定碼」→ 把 8 碼傳給官方帳號；提醒改走 LINE，每週最多 1 則。
function LineCard() {
  const [status, setStatus] = useState(null);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { Promise.resolve().then(() => api.lineStatus()).then(setStatus).catch(() => setStatus(null)); }, []);
  if (!status?.enabled) return null;
  const createCode = async () => {
    setMsg('');
    try { const d = await api.lineCreateCode(); setCode(d.code); } catch (e) { setMsg(e.message || '產生失敗'); }
  };
  const refresh = async () => { try { setStatus(await api.lineStatus()); setCode(''); } catch { /* 維持現狀 */ } };
  const unlink = async () => {
    setMsg('');
    try { await api.lineUnlink(); setStatus({ ...status, linked: false }); setCode(''); } catch (e) { setMsg(e.message || '解除失敗'); }
  };
  return (
    <Card title="LINE 提醒" desc="把學習提醒改成傳到 LINE（和 Email 擇一，每週最多 1 則）。你的 LINE 帳號識別碼只用來傳提醒，解除綁定就會刪除。">
      {status.linked ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-slate-600">已綁定 LINE，提醒會傳到那裡。</span>
          <button type="button" className="btn-secondary btn-sm" onClick={unlink}>解除綁定</button>
        </div>
      ) : code ? (
        <div className="space-y-2 text-sm text-slate-600">
          <p>請在 10 分鐘內，把這組綁定碼傳給榕光評測的 LINE 官方帳號：</p>
          <p className="text-2xl font-bold tracking-widest text-ink-700" aria-label={`綁定碼 ${code.split('').join(' ')}`}>{code}</p>
          <button type="button" className="btn-secondary btn-sm" onClick={refresh}>我已傳送</button>
        </div>
      ) : (
        <button type="button" className="btn-secondary btn-sm" onClick={createCode}>產生綁定碼</button>
      )}
      {msg && <p role="alert" className="mt-2 text-sm text-red-600">{msg}</p>}
    </Card>
  );
}

export default function ProfilePage() {
  const { user, updateProfile } = useAuth();
  const prefs = user.preferences ?? {};

  const [name, setName] = useState(user.name);
  const [savingName, setSavingName] = useState(false);
  const [nameMsg, setNameMsg] = useState('');

  const [assessments, setAssessments] = useState([]);
  const [savingPref, setSavingPref] = useState(false);
  const [prefMsg, setPrefMsg] = useState('');

  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [savingPw, setSavingPw] = useState(false);
  const [pwMsg, setPwMsg] = useState({ type: '', text: '' });

  useEffect(() => {
    api.assessments().then(setAssessments).catch(() => {});
  }, []);

  const saveName = async () => {
    if (!name.trim()) { setNameMsg('姓名不可為空'); return; }
    setSavingName(true);
    setNameMsg('');
    try {
      await updateProfile({ name: name.trim() });
      setNameMsg('✓ 已儲存');
      setTimeout(() => setNameMsg(''), 2500);
    } catch (e) {
      setNameMsg(e.message || '儲存失敗');
    } finally {
      setSavingName(false);
    }
  };

  const savePref = async (patch) => {
    setSavingPref(true);
    setPrefMsg('');
    try {
      await updateProfile({ preferences: { ...prefs, ...patch } });
      setPrefMsg('✓ 偏好已更新');
      setTimeout(() => setPrefMsg(''), 2000);
    } catch (e) {
      setPrefMsg(e.message || '儲存失敗');
    } finally {
      setSavingPref(false);
    }
  };

  const changePassword = async () => {
    if (pw.next.length < 8) { setPwMsg({ type: 'err', text: '新密碼至少需 8 碼' }); return; }
    if (pw.next !== pw.confirm) { setPwMsg({ type: 'err', text: '兩次輸入的新密碼不一致' }); return; }
    setSavingPw(true);
    setPwMsg({ type: '', text: '' });
    try {
      await api.changePassword({ currentPassword: pw.current, newPassword: pw.next });
      setPwMsg({ type: 'ok', text: '✓ 密碼已變更' });
      setPw({ current: '', next: '', confirm: '' });
    } catch (e) {
      setPwMsg({ type: 'err', text: e.message || '變更失敗' });
    } finally {
      setSavingPw(false);
    }
  };

  return (
    <main className="mx-auto max-w-2xl space-y-5 px-4 py-8 sm:px-6">
      <header className="mb-1">
        <h2 className="text-2xl font-bold text-slate-900">個人設定</h2>
        <p className="mt-1 text-sm text-slate-500">管理你的個人資料、密碼與偏好。</p>
      </header>

      <Card title="基本資料">
        <label htmlFor="profile-name" className="block text-sm font-medium text-slate-600">姓名</label>
        <div className="mt-1.5 flex gap-2">
          <input id="profile-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="button" onClick={saveName} disabled={savingName}
            className="btn-primary shrink-0 whitespace-nowrap">
            {savingName ? '儲存中…' : '儲存'}
          </button>
        </div>
        <p className="mt-2 text-sm text-slate-400">Email：{user.email}（不可變更）</p>
        {nameMsg && <p className="mt-1 text-sm text-brass-600">{nameMsg}</p>}
      </Card>

      <InstallPrompt variant="card" />

      <Card title="介面偏好">
        <Toggle
          label="深色模式"
          hint="切換深色佈景主題"
          checked={Boolean(prefs.darkMode)}
          onChange={(v) => savePref({ darkMode: v })}
        />
        <fieldset className="mt-3">
          <legend className="block text-sm font-medium text-slate-600">字級</legend>
          <p className="mt-0.5 text-sm text-slate-400">覺得字太小，可以調大；整個平台的字與間距會一起放大。</p>
          <div role="radiogroup" aria-label="字級" className="mt-2 grid grid-cols-3 gap-2">
            {[['normal', '標準', 'text-sm'], ['large', '大', 'text-base'], ['xl', '特大', 'text-lg']].map(([id, label, cls]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={(prefs.fontScale ?? 'normal') === id}
                onClick={() => savePref({ fontScale: id })}
                className={`rounded-xl border px-3 py-2 font-semibold transition-colors ${cls} ${(prefs.fontScale ?? 'normal') === id ? 'border-ink-700 bg-ink-700 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-ink-700'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="mt-3">
          <label htmlFor="profile-default-assessment" className="block text-sm font-medium text-slate-600">預設進入的評量</label>
          <select id="profile-default-assessment"
            className="input mt-1.5"
            value={prefs.defaultAssessmentId ?? ''}
            onChange={(e) => savePref({ defaultAssessmentId: e.target.value || null })}
          >
            <option value="">不指定（顯示評量列表）</option>
            {assessments.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </div>
        {prefMsg && <p className="mt-2 text-sm text-brass-600">{prefMsg}</p>}
        {savingPref && <p className="mt-2 text-sm text-slate-400">儲存中…</p>}
      </Card>

      {/* 這兩個開關決定後端要不要寄對應的通知信（server/src/lib/notifications.js）。
          教練寄給全班的催交信屬課程行政通知，不受這裡影響——寫在說明裡，免得學員
          以為關掉就收不到任何信、或關了還收到催交信覺得設定壞了。 */}
      <Card
        title="通知偏好"
        desc={`以 Email 寄到你的註冊信箱（${user.email}）。平台的自動提醒每週最多寄 1 則（多項提醒同時到期會依序延後）。教練寄給全班的課前／課後作答提醒屬課程通知，不受這裡的設定影響。`}
      >
        <Toggle
          label="評測提醒"
          hint="發展目標設定後第 3、10、24 天提醒我回報進度，預計檢視日到了時提醒我回來複測"
          checked={prefs.notifyAssessment !== false}
          onChange={(v) => savePref({ notifyAssessment: v })}
        />
        <Toggle
          label="教練評語通知"
          hint="教練留下或更新評語時寄信通知我（信裡不會包含評語內容）"
          checked={prefs.notifyComment !== false}
          onChange={(v) => savePref({ notifyComment: v })}
        />
      </Card>

      <LineCard />

      {/* AI 小幫手會把你正在看的評測結果摘要（分數、構面）傳給第三方 AI 服務（OpenRouter）。關掉後前端不顯示、伺服器也拒絕。 */}
      <Card
        title="AI 小幫手"
        desc="小幫手回答問題時，會把你目前看的評測結果摘要（總分、構面分數）傳給第三方 AI 服務。不想傳送就關閉，其他功能不受影響。"
      >
        <Toggle
          label="顯示 AI 小幫手"
          hint="關閉後畫面右下角不再出現小幫手，也不會傳送任何資料"
          checked={prefs.aiAssistant !== false}
          onChange={(v) => savePref({ aiAssistant: v })}
        />
      </Card>

      <Card title="變更密碼">
        <div className="space-y-3">
          <div>
            <label htmlFor="profile-pw-current" className="block text-sm font-medium text-slate-600">目前密碼</label>
            <input id="profile-pw-current" type="password" className="input mt-1.5" autoComplete="current-password"
              value={pw.current} onChange={(e) => setPw((p) => ({ ...p, current: e.target.value }))} />
          </div>
          <div>
            <label htmlFor="profile-pw-new" className="block text-sm font-medium text-slate-600">新密碼</label>
            <input id="profile-pw-new" type="password" className="input mt-1.5" autoComplete="new-password" placeholder="至少 8 碼"
              value={pw.next} onChange={(e) => setPw((p) => ({ ...p, next: e.target.value }))} />
          </div>
          <div>
            <label htmlFor="profile-pw-confirm" className="block text-sm font-medium text-slate-600">確認新密碼</label>
            <input id="profile-pw-confirm" type="password" className="input mt-1.5" autoComplete="new-password"
              value={pw.confirm} onChange={(e) => setPw((p) => ({ ...p, confirm: e.target.value }))} />
          </div>
          {pwMsg.text && (
            <p className={`text-sm ${pwMsg.type === 'err' ? 'text-red-500' : 'text-brass-600'}`}>{pwMsg.text}</p>
          )}
          <button type="button" onClick={changePassword} disabled={savingPw}
            className="btn-primary">
            {savingPw ? '處理中…' : '變更密碼'}
          </button>
        </div>
      </Card>

      <MyDataCard />
    </main>
  );
}
