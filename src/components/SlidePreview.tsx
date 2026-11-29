import { useLayoutEffect, useRef, type ReactNode, type CSSProperties } from 'react';
import { defaults, type Profile } from '../lib/presentation';
import { groupAlternatingLanguages, orderSlides, type SongBeamerSlide } from '../lib/songbeamer';

type Props = {
  profile?: Profile;
  backgroundUrl?: string;
  slides: SongBeamerSlide[];
  order: string[];
  langCount: number;
};

function Screen({ children, style }: { children: ReactNode; style: CSSProperties }) {
  const screen = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const outer = screen.current!,
      inner = content.current!;
    const fit = () => {
      const css = getComputedStyle(outer);
      const height = outer.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
      const scale = Math.min(1, height / Math.max(1, inner.offsetHeight));
      inner.style.transform = 'scale(' + scale + ')';
    };
    const observer = new ResizeObserver(fit);
    observer.observe(outer);
    observer.observe(inner);
    fit();
    return () => observer.disconnect();
  }, []);
  return (
    <div className="slide-screen" ref={screen} style={style}>
      <div className="slide-content" ref={content}>
        {children}
      </div>
    </div>
  );
}

export default function SlidePreview({ slides, order, langCount, profile = defaults, backgroundUrl }: Props) {
  const orderedSlides = orderSlides(slides, order);

  return (
    <div className="preview-grid">
      {orderedSlides.length === 0 ? (
        <div className="empty-state preview-empty">Keine Folien für die Vorschau.</div>
      ) : null}
      {orderedSlides.map((slide, index) => (
        <article className="slide-card" key={`${slide.id}-${index}`}>
          <div className="slide-toolbar">
            <span>Folie {index + 1}</span>
            <strong>{slide.label || 'Ohne Versmarkierung'}</strong>
          </div>
          <Screen
            style={{
              fontFamily: profile.font,
              backgroundImage: backgroundUrl ? 'url("' + backgroundUrl + '")' : undefined,
              textShadow: profile.shadow ? '0.06em 0.06em 0.08em black' : undefined,
              WebkitTextStroke: profile.outline ? '0.025em black' : undefined,
            }}
          >
            {groupAlternatingLanguages(slide.lines, langCount).map((group, groupIndex) => {
              if (group.length === 1 && group[0] === '')
                return <div className="preview-spacer" key={groupIndex} />;
              return (
                <div className="translation-group" key={groupIndex}>
                  {group.map((line, languageIndex) => (
                    <div
                      className={`preview-line language-${languageIndex + 1}`}
                      style={{
                        color: profile.colors[languageIndex % 4],
                        fontSize: profile.size / 4.5 + 'cqh',
                      }}
                      key={`${languageIndex}-${line}`}
                    >
                      <span>{line}</span>
                    </div>
                  ))}
                </div>
              );
            })}
          </Screen>
        </article>
      ))}
    </div>
  );
}
