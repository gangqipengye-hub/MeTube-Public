import { useEffect, useRef } from 'react';
import { SCENES } from './scene-assets';

const pad = value => String(value).padStart(2, '0');

// Film-strip scene picker: 30 thumbnails on one scrollable rail. Opening it
// pauses the reel (manual selection already does that) and moves focus to the
// current frame so arrow keys / Tab keep working without a mouse.
export default function SceneStrip({ index, open, onPick, onClose }) {
  const activeRef = useRef(null);
  const stripRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const active = activeRef.current;
    if (!active) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    active.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: reduce ? 'auto' : 'smooth' });
    active.focus?.({ preventScroll: true });
  }, [open, index]);

  if (!open) return null;

  return (
    <div
      ref={stripRef}
      id="entry-strip"
      className="entry-strip"
      role="group"
      aria-label="场景列表"
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose?.();
        }
      }}
    >
      <div className="entry-strip__rail">
        {SCENES.map((scene, i) => (
          <button
            key={scene.id}
            type="button"
            ref={i === index ? activeRef : null}
            className={`entry-strip__item${i === index ? ' is-active' : ''}`}
            aria-label={`第 ${i + 1} 张场景`}
            aria-current={i === index ? 'true' : undefined}
            onClick={() => onPick?.(i)}
          >
            <img
              src={scene.thumb || scene.mobile}
              alt=""
              loading="lazy"
              decoding="async"
              draggable={false}
              style={{ objectPosition: scene.mobilePosition }}
            />
            <span className="entry-strip__num">{pad(i + 1)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
