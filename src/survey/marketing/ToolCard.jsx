// 介紹頁的評測工具卡片外框：懸停時上浮、柔光跟著游標（樣式在 src/index.css 的 .tool-card*）。
// 卡片本身不可點，所以沒有按下回饋；可點的是裡面的「了解這份評測」。
export default function ToolCard({ className = '', children }) {
  const follow = (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    const box = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--gx', `${Math.round(e.clientX - box.left)}px`);
    e.currentTarget.style.setProperty('--gy', `${Math.round(e.clientY - box.top)}px`);
  };
  return (
    <div className={`tool-card ${className}`} onPointerMove={follow}>
      <span className="tool-card-shadow print:hidden" aria-hidden="true" />
      <span className="tool-card-glow print:hidden" aria-hidden="true" />
      {children}
    </div>
  );
}
