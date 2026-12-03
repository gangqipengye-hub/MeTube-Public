const pad = value => String(value).padStart(2, '0');

// Prev / 01-03 counter / pause / next / film strip — manual controls for the
// scene reel.
export default function SceneControls({
  index,
  total,
  paused,
  stripOpen,
  onPrev,
  onNext,
  onTogglePause,
  onToggleStrip
}) {
  return (
    <div className="entry-controls">
      <button
        type="button"
        className="entry-controls__btn"
        onClick={onPrev}
        aria-label="上一张场景"
      >
        ‹
      </button>
      <button
        type="button"
        className="entry-controls__btn"
        aria-pressed={paused}
        onClick={onTogglePause}
        aria-label={paused ? '恢复自动切换' : '暂停自动切换'}
      >
        {paused ? '▶' : 'Ⅱ'}
      </button>
      <button
        type="button"
        className="entry-controls__btn"
        onClick={onNext}
        aria-label="下一张场景"
      >
        ›
      </button>
      <span className="entry-controls__btn entry-controls__count" role="status" aria-live="polite" aria-atomic="true">
        {pad(index + 1)} / {pad(total)}
      </span>
      <button
        type="button"
        className="entry-controls__btn entry-controls__film"
        onClick={onToggleStrip}
        aria-expanded={stripOpen}
        aria-controls="entry-strip"
        aria-label={stripOpen ? '收起场景列表' : '展开场景列表'}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
          <rect x="2.5" y="6" width="19" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="1.7" />
          <path d="M6.5 6v12M10.5 6v12M14.5 6v12M18.5 6v12" stroke="currentColor" strokeWidth="1" opacity=".5" />
        </svg>
      </button>
    </div>
  );
}
