import { useId, useState } from 'react';
import { passwordChecks } from './passwordRules';

/**
 * 密碼欄（Sprint 53-B）：有「顯示／隱藏」切換（觸控目標 44px）；`showRules` 時即時列出密碼規則
 * （用 ✓／○ 加文字，不只靠顏色）。標籤文字固定是「密碼」，不放 placeholder。
 */
export default function PasswordField({ value, onChange, autoComplete, showRules = false, email = '', label = '密碼' }) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const checks = showRules ? passwordChecks(value, email) : [];
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-slate-600">{label}</label>
      <div className="relative">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          autoComplete={autoComplete}
          autoCapitalize="none"
          spellCheck={false}
          className="input pr-14"
          aria-describedby={showRules ? `${id}-rules` : undefined}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? '隱藏密碼' : '顯示密碼'}
          aria-pressed={visible}
          className="absolute inset-y-0 right-0 flex min-w-[44px] items-center justify-center px-3 text-sm font-semibold text-ink-700"
        >
          {visible ? '隱藏' : '顯示'}
        </button>
      </div>
      {showRules && (
        <ul id={`${id}-rules`} aria-live="polite" className="mt-2 space-y-0.5 text-xs text-ink-100">
          {checks.map((c) => (
            <li key={c.id} className={c.ok ? 'font-medium text-emerald-700' : ''}>
              <span aria-hidden="true">{c.ok ? '✓' : '○'}</span>{' '}
              <span className="sr-only">{c.ok ? '已符合：' : '尚未符合：'}</span>
              {c.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
