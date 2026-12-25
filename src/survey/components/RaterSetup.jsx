import { useEffect, useState } from 'react';
import { api } from '../api/client';
import LoadingState from './LoadingState';
import RaterPrivacyNote from './RaterPrivacyNote';
import { InvitationsToRate } from './compass/RaterInvitePanel.jsx';

const RATER_TYPES = [
  { id: 'manager', label: '主管評', desc: '我是對方的直屬主管' },
  { id: 'peer', label: '同儕評', desc: '我與對方是同等職級的同事' },
  { id: 'subordinate', label: '部屬評', desc: '我是對方的下屬' },
];

export default function RaterSetup({ onConfirm, onCancel, initialRateeId = null, initialRaterType = '', strictAssessmentId = null, assessmentId = null }) {
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [rateeId, setRateeId] = useState(initialRateeId);
  const [raterType, setRaterType] = useState(initialRaterType);
  const [confirmError, setConfirmError] = useState('');

  useEffect(() => {
    api.groupMembers()
      .then(setMembers)
      .catch(() => setMembers([]))
      .finally(() => setLoading(false));
  }, []);

  const handleRateeChange = (id) => {
    setRateeId(id);
    setRaterType('');
    setConfirmError('');
  };

  const handleConfirm = () => {
    if (!rateeId) {
      setConfirmError('請先選擇要評測的對象');
      return;
    }
    if (!raterType) {
      setConfirmError('請先選擇「你與對方的關係」');
      return;
    }
    const rateeName = members.find((m) => m.id === rateeId)?.name ?? '';
    onConfirm(rateeId, raterType, rateeName);
  };

  // 嚴格隱私題庫（領導力羅盤）：只能評「邀請了我」的人，身分由邀請決定。
  if (strictAssessmentId) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4 py-10">
        <div className="w-full max-w-md">
          <header className="mb-6 text-center">
            <h1 className="text-xl font-extrabold text-slate-800">等你評測的人</h1>
            <p className="mt-1 text-sm text-slate-500">這份評量的他評需要受評者本人或教練邀請，你的身分由邀請決定。</p>
          </header>
          <div className="space-y-4 rounded-3xl bg-white px-6 py-7 shadow-card ring-1 ring-slate-100">
            <InvitationsToRate assessmentId={strictAssessmentId} onRate={onConfirm} />
            <button type="button" onClick={onCancel} className="btn-secondary w-full">返回</button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <header className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-ink-700 text-2xl text-paper-50 shadow-lg">
            360°
          </div>
          <h1 className="text-xl font-extrabold text-slate-800">評測其他成員</h1>
          <p className="mt-1 text-sm text-slate-500">請選擇要評測的對象與你的角色關係</p>
        </header>

        <div className="rounded-3xl bg-white px-6 py-7 shadow-card ring-1 ring-slate-100 space-y-6">

          {/* Who are you rating */}
          <div>
            <label className="mb-2 block text-sm font-semibold text-slate-700">你在評誰？</label>
            <div className="space-y-2">
              {loading && <LoadingState label="載入同組成員…" />}
              {!loading && members.length === 0 && (
                <p className="rounded-lg bg-slate-50 px-4 py-3 text-center text-sm text-slate-400">
                  目前尚未加入任何班別，沒有可以評測的成員。請洽詢你的教練或平台管理者加入班級。
                </p>
              )}
              {members.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={rateeId === m.id}
                  onClick={() => handleRateeChange(m.id)}
                  className={`card-tap flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left ${
                    rateeId === m.id
                      ? 'border-brass-500 bg-brass-50 ring-1 ring-brass-300'
                      : 'border-[color:var(--border-strong)] bg-white hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${rateeId === m.id ? 'bg-ink-700 text-white' : 'bg-slate-100 text-slate-600'}`}>
                    {m.name.charAt(0)}
                  </div>
                  <p className="font-semibold text-slate-800">{m.name}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Rater type */}
          {rateeId && (
            <div>
              <label className="mb-2 block text-sm font-semibold text-slate-700">你與對方的關係？</label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {RATER_TYPES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={raterType === t.id}
                    onClick={() => { setRaterType(t.id); setConfirmError(''); }}
                    className={`rounded-xl border px-3 py-2.5 text-center text-sm transition-colors ${
                      raterType === t.id
                        ? 'border-brass-500 bg-brass-50 font-semibold text-brass-600 ring-1 ring-brass-300'
                        : 'border-[color:var(--border-strong)] bg-white text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <p className="font-semibold">{t.label}</p>
                    <p className="mt-0.5 text-xs text-slate-400 leading-tight">{t.desc}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {confirmError && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-600">
              {confirmError}
            </p>
          )}

          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={handleConfirm}
              className="btn-primary flex-1 py-3 text-base"
            >
              開始評測
            </button>
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="btn-secondary px-5 py-3 text-sm"
              >
                取消
              </button>
            )}
          </div>
        </div>

        {!strictAssessmentId && <RaterPrivacyNote assessmentId={assessmentId} className="mt-4" />}
      </div>
    </main>
  );
}
