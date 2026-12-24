import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { CvData } from '../../shared/cv';
import type { CvTemplate } from '../../shared/constants';
import { CvDocument, PAGE_PADDING } from '../cv/templates';
import { cx } from './ui';

const A4_W = 794;
const A4_H = 1123;

type PaperProps = { className?: string; maxHeight?: number; pageMarks?: boolean };

export function CvThumb({ data, template, ...paper }: PaperProps & { data: CvData; template: CvTemplate }) {
  return (
    <PaperThumb padding={PAGE_PADDING[template]} {...paper}>
      <CvDocument data={data} template={template} />
    </PaperThumb>
  );
}

/**
 * Renders an A4 document scaled to the width of its container. The height follows the real document
 * height (so longer documents are fully visible) unless capped with maxHeight. Page breaks are marked.
 */
export function PaperThumb({
  children,
  padding: [top, bottom],
  className,
  maxHeight,
  pageMarks,
}: PaperProps & { children: ReactNode; padding: [top: number, bottom: number] }) {
  const ref = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.3);
  const [contentH, setContentH] = useState(A4_H);
  useEffect(() => {
    const el = ref.current;
    const doc = inner.current;
    if (!el || !doc) return;
    const update = () => {
      setScale(el.clientWidth / A4_W);
      setContentH(Math.max(A4_H, doc.scrollHeight));
    };
    const ro = new ResizeObserver(update);
    ro.observe(el);
    ro.observe(doc);
    update();
    return () => ro.disconnect();
  }, []);
  const fullH = contentH * scale;
  const h = Math.min(fullH, maxHeight ?? Infinity);
  // Every page has the same space above and below the text.
  const perPage = A4_H - top - bottom;
  const pages = Math.max(1, Math.ceil((contentH - top - bottom - 1) / perPage));
  return (
    <div
      ref={ref}
      className={cx('relative w-full min-w-0 overflow-hidden bg-white', className)}
      style={{ height: h }}
      aria-hidden
      // A picture of the page: links inside it must not take the focus. (React 18 has no `inert` prop type.)
      {...{ inert: '' }}
    >
      <div
        ref={inner}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
          width: A4_W,
          pointerEvents: 'none',
        }}
      >
        {children}
      </div>
      {pageMarks &&
        Array.from({ length: pages - 1 }, (_, i) => (
          <div
            key={i}
            className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-ink-300"
            style={{ top: (top + (i + 1) * perPage) * scale }}
          >
            <span className="absolute right-2 top-1 rounded bg-ink-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">
              Page {i + 2}
            </span>
          </div>
        ))}
    </div>
  );
}
