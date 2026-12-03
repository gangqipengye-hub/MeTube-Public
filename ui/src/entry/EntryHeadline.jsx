import { HEADLINE } from './scene-assets';

// Stable headline across all scenes (contract s.4): the copy never changes and
// never re-animates per scene. The entrance is pure CSS (fade + 12px rise,
// forwards fill) instead of a GSAP char split: an interrupted GSAP intro used to
// leave split chars mid-fade, which read as washed-out text on the light plate.
export default function EntryHeadline({ onPrimary, onRegister, reduced = false }) {
  return (
    <div className={`entry-headline${reduced ? ' is-static' : ''}`}>
      <h1 className="entry-headline__title">{HEADLINE.title}</h1>
      <div className="entry-headline__sub"><p>{HEADLINE.subtitle}</p></div>
      <div className="entry-headline__actions">
        <button
          type="button"
          className="entry-cta entry-cta--primary"
          data-magnet=""
          onClick={onPrimary}
        >
          登录
        </button>
        <button type="button" className="entry-cta" onClick={onRegister}>
          创建账号
        </button>
      </div>
    </div>
  );
}
