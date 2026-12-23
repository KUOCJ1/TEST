import { useCallback, useEffect, useState } from 'react';
import { Users, Link2, Copy, Check, X } from 'lucide-react';
import { api } from '../api/client';
import { copyToClipboard } from '../utils/format';
import { WORK_WITH, STYLE_SHORT, pairNotes } from '../data/disc-compare';
import { readPendingCompare, clearPendingCompare } from './pendingCompare';
import { useConfirm } from '../components/useConfirm';

// DISC 結果頁的「和同事比較風格」（推廣期，見 server/src/lib/styleCompare.js）。
// 一條自己的連結傳給團隊；對方做完 DISC 接受後，雙方看得到彼此的風格與合作建議。任一方可隨時取消。

function StyleBars({ style }) {
  return (
    <ul className="space-y-1.5">
      {style.dimensions.map((d) => (
        <li key={d.id} className="flex items-center gap-2 text-xs">
          <span className="w-16 shrink-0 text-slate-600">{STYLE_SHORT[d.id] ?? d.subtitle}</span>
          <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
            <span className="block h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, d.percent))}%`, background: d.color }} />
          </span>
          <span className="w-9 shrink-0 text-right tabular-nums text-slate-500">{d.percent}%</span>
        </li>
      ))}
    </ul>
  );
}

function PairCard({ pair, myStyle, onRemove }) {
  const [open, setOpen] = useState(false);
  const theirs = pair.partner.style;
  const tips = theirs ? WORK_WITH[theirs.primary] : null;
  const notes = theirs && myStyle ? pairNotes(myStyle.primary, theirs.primary) : [];
  return (
    <li className="rounded-xl ring-1 ring-slate-200">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="tap flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <span className="min-w-0">
          <span className="block font-semibold text-slate-700">{pair.partner.name}</span>
          <span className="block text-xs text-slate-500">
            {theirs ? `主要風格：${STYLE_SHORT[theirs.primary]}・次要：${STYLE_SHORT[theirs.secondary]}` : '對方目前沒有 DISC 結果'}
          </span>
        </span>
        <span className="shrink-0 text-xs font-semibold text-brass-600">{open ? '收起' : '看合作建議'}</span>
      </button>
      {open && theirs && (
        <div className="space-y-4 border-t border-slate-100 px-4 py-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {myStyle && (
              <div>
                <p className="mb-1.5 text-xs font-semibold text-slate-500">你</p>
                <StyleBars style={myStyle} />
              </div>
            )}
            <div>
              <p className="mb-1.5 text-xs font-semibold text-slate-500">{pair.partner.name}</p>
              <StyleBars style={theirs} />
            </div>
          </div>
          {notes.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
              {notes.map((n) => <li key={n}>{n}</li>)}
            </ul>
          )}
          {tips && (
            <dl className="space-y-2 rounded-lg bg-paper-50 p-3 text-sm ring-1 ring-paper-300">
              <div><dt className="font-semibold text-ink-700">怎麼和他合作</dt><dd className="mt-0.5 text-slate-700">{tips.how}</dd></div>
              <div><dt className="font-semibold text-brass-600">容易卡住的地方</dt><dd className="mt-0.5 text-slate-700">{tips.friction}</dd></div>
              <div><dt className="font-semibold text-slate-700">可以這樣開口</dt><dd className="mt-0.5 text-slate-700">{tips.opener}</dd></div>
            </dl>
          )}
          <button type="button" onClick={() => onRemove(pair)} className="btn-ghost btn-sm">
            <X className="h-4 w-4" aria-hidden="true" /> 取消和 {pair.partner.name} 的對照
          </button>
        </div>
      )}
    </li>
  );
}

export default function StyleComparePanel() {
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api.styleCompare().then(setData).catch((e) => setError(e.message || '讀取失敗')), []);

  // 從同事的連結進來、剛做完 DISC：自動接受，並把新的對照展開在最上面。
  useEffect(() => {
    const pending = readPendingCompare();
    const run = pending
      ? api.acceptCompare(pending)
        .then((r) => { setNotice('已和對方建立風格對照，點名字看合作建議。'); return r; })
        .catch((e) => { setNotice(e.message || '對照連結無法使用'); })
        .finally(clearPendingCompare)
      : Promise.resolve();
    run.then(load);
  }, [load]);

  const makeLink = async () => {
    setBusy(true);
    setError('');
    try {
      const link = await api.createCompareLink();
      setData((d) => ({ ...d, link }));
    } catch (e) { setError(e.message || '產生連結失敗'); } finally { setBusy(false); }
  };
  const copy = async () => {
    if (await copyToClipboard(data.link.url)) { setCopied(true); setTimeout(() => setCopied(false), 2000); }
  };
  const revoke = async () => {
    const ok = await confirm({ title: '收回連結', message: '收回後，這條連結不能再用來建立新的對照；已經建立的對照不受影響。', confirmLabel: '收回' });
    if (!ok) return;
    await api.revokeCompareLink();
    setData((d) => ({ ...d, link: null }));
  };
  const remove = async (pair) => {
    const ok = await confirm({ title: '取消對照', message: `取消後，你和 ${pair.partner.name} 都不會再看到彼此的風格。`, confirmLabel: '取消對照', danger: true });
    if (!ok) return;
    const r = await api.removeComparePair(pair.id);
    setData((d) => ({ ...d, pairs: r.pairs }));
  };

  if (!data && !error) return null;
  return (
    <section aria-label="和同事比較風格" className="mt-6 rounded-2xl bg-white px-5 py-5 shadow-sm ring-1 ring-slate-100">
      <h3 className="flex items-center gap-1.5 text-base font-bold text-slate-700">
        <Users className="h-5 w-5 text-brass-500" aria-hidden="true" /> 和同事比較風格
      </h3>
      <p className="mt-1 text-sm text-slate-600">
        把連結傳給同事，對方做完 DISC 之後，你們就能看到彼此的風格和合作建議。只分享 DISC 風格，不會看到其他評量；任一方可以隨時取消。
      </p>
      {notice && <p role="status" className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}

      {data?.link ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">{data.link.url}</code>
          <button type="button" onClick={copy} className="btn-primary btn-sm">
            {copied ? <><Check className="h-4 w-4" aria-hidden="true" /> 已複製</> : <><Copy className="h-4 w-4" aria-hidden="true" /> 複製連結</>}
          </button>
          <button type="button" onClick={revoke} className="btn-ghost btn-sm">收回連結</button>
        </div>
      ) : (
        <button type="button" onClick={makeLink} aria-busy={busy} disabled={busy} className="btn-primary btn-sm mt-3">
          <Link2 className="h-4 w-4" aria-hidden="true" /> {busy ? '產生中…' : '產生邀請連結'}
        </button>
      )}

      {data?.pairs?.length > 0 && (
        <ul className="mt-4 space-y-2">
          {data.pairs.map((p) => <PairCard key={p.id} pair={p} myStyle={data.myStyle} onRemove={remove} />)}
        </ul>
      )}
    </section>
  );
}
