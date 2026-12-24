import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { CV_SECTION_LABELS, dateRange, type CvData, type CvSectionKey } from '../../shared/cv';
import { letterBlocks } from '../../shared/letter';

/** Ordinary documents: black text on white, one column, no colour. Shared by the Plain CV and all letters. */
export const PLAIN_FONT = 'Calibri, Carlito, "Segoe UI", Arial, sans-serif';
const SOFT = '#4a4a4a';
const PAGE: CSSProperties = { fontFamily: PLAIN_FONT, color: '#000', padding: '53px 61px 64px' };

const BULLET = /^[-•*▪●]\s*/;

function Lines({ text }: { text: string }) {
  return (
    <>
      {text
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l, i) =>
          BULLET.test(l) ? (
            <Item key={i}>{l.replace(BULLET, '')}</Item>
          ) : (
            <p key={i} style={{ margin: '0 0 2px' }}>
              {l}
            </p>
          ),
        )}
    </>
  );
}

/** The bullet is real text, so it is also there when the PDF text is copied or read by software. */
function Item({ children }: { children: ReactNode }) {
  return (
    <div style={{ display: 'flex', gap: 6, paddingLeft: 6, marginBottom: 1 }}>
      <span>•</span>
      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{children}</span>
    </div>
  );
}

/** "Title | place | dates": bold, then the rest in italics. */
function Entry({ title, meta, children }: { title: string; meta: string[]; children?: ReactNode }) {
  const rest = meta.filter(Boolean);
  return (
    <div style={{ marginBottom: 6 }}>
      <div style={{ breakAfter: 'avoid' }}>
        <strong>{title}</strong>
        {rest.length > 0 && (
          <span style={{ color: SOFT }}>
            {title && '  |  '}
            <em>{rest.join(' | ')}</em>
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

const withLevel = (xs: Array<{ name: string; level: string }>) =>
  xs.map((s) => (s.level ? `${s.name} (${s.level})` : s.name)).join(', ');

function Section({ d, k }: { d: CvData; k: CvSectionKey }) {
  switch (k) {
    case 'summary':
      return <Lines text={d.summary} />;
    case 'references':
      return <Lines text={d.references} />;
    case 'experience':
      return d.experience.map((e) => (
        <Entry
          key={e.id}
          title={[e.title, e.employer].filter(Boolean).join(' | ')}
          meta={[e.location, dateRange(e.start, e.end, e.current)]}
        >
          <Lines text={e.description} />
        </Entry>
      ));
    case 'education':
      return d.education.map((e) => (
        <Entry
          key={e.id}
          title={e.degree || e.institution}
          meta={[e.degree ? e.institution : '', e.location, dateRange(e.start, e.end), e.grade]}
        >
          <Lines text={e.details} />
        </Entry>
      ));
    case 'projects':
      return d.projects.map((p) => (
        <Entry key={p.id} title={p.name} meta={[p.role]}>
          <Lines text={p.description} />
          {p.link && <div style={{ paddingLeft: 18, overflowWrap: 'anywhere' }}>{p.link}</div>}
        </Entry>
      ));
    case 'skills':
      return <p style={{ margin: 0 }}>{withLevel(d.skills)}</p>;
    case 'languages':
      return <p style={{ margin: 0 }}>{withLevel(d.languages)}</p>;
    case 'certifications':
      return d.certifications.map((c) => (
        <Item key={c.id}>{[c.name, c.issuer, c.date].filter(Boolean).join(', ')}</Item>
      ));
    case 'awards':
      return d.awards.map((a) => (
        <Item key={a.id}>{[a.title, a.issuer, a.year].filter(Boolean).join(', ')}</Item>
      ));
    case 'memberships':
      return d.memberships.map((m) => <Item key={m.id}>{[m.name, m.role].filter(Boolean).join(', ')}</Item>);
    case 'publications':
      return d.publications.map((p) => (
        <Item key={p.id}>
          {p.title}
          {p.venue && <em>. {p.venue}</em>}
          {p.year && ` (${p.year})`}
          {p.link && `. ${p.link}`}
        </Item>
      ));
  }
}

export const plainLabel = (k: CvSectionKey) => (k === 'summary' ? 'Profile' : CV_SECTION_LABELS[k]);

export function PlainCv({ d, sections }: { d: CvData; sections: CvSectionKey[] }) {
  const p = d.personal;
  const contact = [p.location, p.email, p.phone, p.linkedin, p.website].filter(Boolean);
  return (
    <div className="cv-paper cv-plain" style={{ ...PAGE, fontSize: 13.3, lineHeight: 1.36 }}>
      <header style={{ textAlign: 'center', marginBottom: 6 }}>
        <div style={{ fontSize: 23, fontWeight: 700, textTransform: 'uppercase', lineHeight: 1.25 }}>
          {p.fullName || 'Your Name'}
        </div>
        {p.headline && <div style={{ fontStyle: 'italic', color: SOFT }}>{p.headline}</div>}
        {contact.length > 0 && (
          <div style={{ overflowWrap: 'anywhere' }}>
            {contact.map((c, i) => (
              <Fragment key={c}>
                {i > 0 && '  |  '}
                {c}
              </Fragment>
            ))}
          </div>
        )}
      </header>
      {sections.map((k) => (
        <section key={k} style={{ marginTop: 9 }}>
          <h2
            style={{
              fontSize: 14.6,
              fontWeight: 700,
              textTransform: 'uppercase',
              borderBottom: '1px solid #222',
              margin: '0 0 4px',
              paddingBottom: 1,
              breakAfter: 'avoid',
            }}
          >
            {plainLabel(k)}
          </h2>
          <Section d={d} k={k} />
        </section>
      ))}
    </div>
  );
}

export function LetterDocument({ body }: { body: string }) {
  return (
    <div className="cv-paper cv-plain" style={{ ...PAGE, fontSize: 14.2, lineHeight: 1.38 }}>
      {letterBlocks(body).map((b, i) => {
        const marginTop = b.start && i > 0 ? 9 : 0;
        if (b.kind === 'item')
          return (
            <div key={i} style={{ marginTop }}>
              <Item>{b.text}</Item>
            </div>
          );
        return (
          <p
            key={i}
            style={{
              margin: 0,
              marginTop,
              overflowWrap: 'anywhere',
              ...(b.kind === 'name' ? { fontSize: 21, fontWeight: 700, lineHeight: 1.25 } : {}),
              ...(b.kind === 'strong' ? { fontWeight: 700 } : {}),
            }}
          >
            {b.text}
          </p>
        );
      })}
    </div>
  );
}

/** Text for a CSS content rule: letters, digits and simple punctuation only. */
const cssText = (s: string) => `"${s.replace(/[^\p{L}\p{M}\p{N} .,|'()&-]/gu, ' ').slice(0, 120)}"`;

/**
 * Real page margins with "Name | CV | Page 1" at the foot of every page. The empty top box also switches
 * off the date and web address Chrome prints by default.
 */
export function PlainPageStyle({ name, label }: { name: string; label: string }) {
  const foot = [name, label].filter(Boolean).join(' | ');
  return (
    <style>{`@media print {
  @page {
    size: A4; margin: 14mm 16mm 17mm;
    @top-left { content: ""; }
    @bottom-right { content: ${cssText(foot + ' | Page ')} counter(page); font: 9pt ${PLAIN_FONT.replace(/"/g, "'")}; color: #555; }
  }
}`}</style>
  );
}
