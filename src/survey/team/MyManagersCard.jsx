import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useFeatures } from '../hooks/useFeatures';

/** 學員端：誰是我的主管、每一份評測要不要分享摘要。預設都不分享，取消勾選立即生效。 */
export default function MyManagersCard() {
  const { manager: on } = useFeatures();
  const [managers, setManagers] = useState([]);
  const [busy, setBusy] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    Promise.resolve(api.myManagers()).then((m) => alive && setManagers(m ?? [])).catch(() => {});
    return () => { alive = false; };
  }, [on]);
  if (!on || !managers.length) return null;
  const toggle = async (m, a) => {
    const key = `${m.id}${a.id}`;
    setBusy((list) => [...list, key]); setError('');
    try {
      const next = await api.setManagerShare(m.id, a.id, !a.shared);
      // 只更新這一份：連續勾兩份時回應可能前後顛倒，整筆蓋掉會把另一份顯示成相反的狀態。
      const shared = Boolean(next.assessments.find((x) => x.id === a.id)?.shared);
      setManagers((list) => list.map((x) => (x.id === m.id ? { ...x, assessments: x.assessments.map((y) => (y.id === a.id ? { ...y, shared } : y)) } : x)));
    } catch (e) { setError(e.message || '儲存失敗，請再試一次'); } finally { setBusy((list) => list.filter((k) => k !== key)); }
  };
  return (
    <section id="my-manager" className="card" aria-label="主管可以看到什麼">
      <h3 className="text-base font-bold text-slate-700">主管可以看到什麼</h3>
      <p className="mt-0.5 text-sm leading-relaxed text-slate-500">主管一定看得到：你的姓名、Email、班級、評測做完了沒。評測摘要要你勾選才會分享，隨時可以取消，取消後他立刻看不到。</p>
      {managers.map((m) => (
        <fieldset key={m.id} className="mt-4">
          <legend className="text-sm font-semibold text-slate-700">{m.managerName}（{m.groupName}）</legend>
          {m.assessments.map((a) => (
            <label key={a.id} className="flex min-h-[44px] items-center gap-3 text-sm text-slate-700">
              <input type="checkbox" checked={a.shared} disabled={busy.includes(`${m.id}${a.id}`)} onChange={() => toggle(m, a)} className="h-5 w-5 shrink-0 accent-ink-700" />分享「{a.name}」的摘要
            </label>
          ))}
        </fieldset>
      ))}
      <p className="mt-2 text-xs leading-relaxed text-slate-500">主管永遠看不到：逐題作答、個別的 360° 評分與是誰評的、教練的評語與筆記、會談反思、你的發展目標、和 AI 小幫手的對話、問卷答案、接班準備度。</p>
      {managers.some((m) => m.assessments.some((a) => a.id === 'leadership-compass')) && <p className="mt-2 text-xs leading-relaxed text-slate-500">領導力羅盤的他評只給同儕與部屬合併的平均，而且固定在你勾選當下的結果，之後新增的評分不會更新。當下同儕與部屬合計不到 3 位就不會顯示，建議等他評收齊再勾選。取消後再勾選，如果評分者只差一兩位，會沿用原本的數字或不顯示，避免主管猜出是誰評的。</p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
    </section>
  );
}
