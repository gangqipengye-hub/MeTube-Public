const pad = value => String(value).padStart(2, '0');

// Lower-third style caption for the current plate: number, hairline, title.
// The text node is keyed so a scene change runs the short fade/slide instead
// of swapping glyphs in place.
export default function SceneCaption({ index, label }) {
  return (
    <div className="entry-caption" aria-hidden={!label}>
      <span className="entry-caption__num">{pad(index + 1)}</span>
      <span className="entry-caption__line" aria-hidden="true" />
      <span key={`${index}-${label}`} className="entry-caption__text">
        {label}
      </span>
    </div>
  );
}
