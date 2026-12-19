import { useCallback, useState, type CSSProperties } from 'react';
import { useT } from '../i18n/index.ts';

/** A computer screen is drawn at this width and scaled down, so the desktop layout is really shown. */
const DESKTOP = 1280;

/** A generated website in a frame. `still` makes it a picture that cannot be used or focused. */
export function SitePreview({
  id,
  version,
  page = 'home',
  still = false,
}: {
  id: string;
  version: number;
  page?: string;
  still?: boolean;
}) {
  const t = useT();
  const [width, setWidth] = useState(DESKTOP);
  const measure = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const watch = new ResizeObserver(([e]) => setWidth(e!.contentRect.width));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <div className="stage" ref={measure} inert={still}>
      <div
        className={still ? 'frame still' : 'frame'}
        style={{ '--scale': Math.min(1, width / DESKTOP) } as CSSProperties}
      >
        {/* Scripts stay disabled. Same-origin lets the preview load its own styles and images. */}
        <iframe
          key={`${version}-${page}`}
          title={t.website.preview}
          sandbox="allow-same-origin"
          loading={still ? 'lazy' : undefined}
          src={`/api/websites/${id}/preview/${page}`}
        />
      </div>
    </div>
  );
}
