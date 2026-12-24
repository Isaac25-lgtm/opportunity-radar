import { dateRange, type CvData, type CvSectionKey } from '../../shared/cv';
import { letterBlocks, letterName } from '../../shared/letter';
import { plainLabel } from './plain';

const BULLET = /^[-•*▪●]\s*/;
const SOFT = '4A4A4A';
/** 16 mm at the sides, 14 mm above and 17 mm below, like the PDF. */
const MARGIN = { top: 794, bottom: 964, left: 907, right: 907, footer: 480 };

type Docx = typeof import('docx');

function footer({ Footer, Paragraph, TextRun, AlignmentType, PageNumber }: Docx, parts: string[]) {
  const style = { size: 18, color: '555555' };
  return new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        children: [
          new TextRun({ text: `${parts.filter(Boolean).join(' | ')} | Page `, ...style }),
          new TextRun({ children: [PageNumber.CURRENT], ...style }),
        ],
      }),
    ],
  });
}

const document = (x: Docx, title: string, parts: string[], size: number, children: any[]) =>
  x.Packer.toBlob(
    new x.Document({
      creator: 'Opportunity Radar',
      title,
      styles: { default: { document: { run: { font: 'Calibri', size, color: '000000' } } } },
      sections: [
        {
          properties: { page: { size: { width: 11906, height: 16838 }, margin: MARGIN } },
          footers: { default: footer(x, parts) },
          children,
        },
      ],
    }),
  );

/** An ordinary CV: black text, centred name, ruled headings, page numbers. */
export async function plainCvToDocx(d: CvData): Promise<Blob> {
  const x = await import('docx');
  const { Paragraph, TextRun, AlignmentType, BorderStyle, HeadingLevel } = x;
  const p = d.personal;
  const out: InstanceType<typeof Paragraph>[] = [];
  const centred = (text: string, run: object, after = 0) =>
    out.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after },
        children: [new TextRun({ text, ...run })],
      }),
    );
  centred((p.fullName || 'Your Name').toUpperCase(), { bold: true, size: 34 });
  if (p.headline) centred(p.headline, { italics: true, color: SOFT });
  const contact = [p.location, p.email, p.phone, p.linkedin, p.website].filter(Boolean).join('  |  ');
  if (contact) centred(contact, {}, 60);

  const line = (text: string) =>
    out.push(new Paragraph({ spacing: { after: 30 }, children: [new TextRun(text)] }));
  const item = (runs: Array<string | InstanceType<typeof TextRun>>) =>
    out.push(
      new Paragraph({
        bullet: { level: 0 },
        spacing: { after: 15 },
        indent: { left: 300, hanging: 200 },
        children: runs.map((r) => (typeof r === 'string' ? new TextRun(r) : r)),
      }),
    );
  const lines = (text: string) => {
    for (const l of text.split('\n').map((v) => v.trim()))
      if (BULLET.test(l)) item([l.replace(BULLET, '')]);
      else if (l) line(l);
  };
  const entry = (title: string, meta: string[]) => {
    const rest = meta.filter(Boolean).join(' | ');
    out.push(
      new Paragraph({
        keepNext: true,
        spacing: { before: 70, after: 15 },
        children: [
          new TextRun({ text: title, bold: true }),
          ...(rest
            ? [new TextRun({ text: `${title ? '  |  ' : ''}${rest}`, italics: true, color: SOFT })]
            : []),
        ],
      }),
    );
  };
  const levels = (xs: Array<{ name: string; level: string }>) =>
    xs.map((s) => (s.level ? `${s.name} (${s.level})` : s.name)).join(', ');
  const joined = (...xs: string[]) => [xs.filter(Boolean).join(', ')];

  const write: Record<CvSectionKey, () => void> = {
    summary: () => lines(d.summary),
    references: () => lines(d.references),
    experience: () =>
      d.experience.forEach((e) => {
        entry([e.title, e.employer].filter(Boolean).join(' | '), [
          e.location,
          dateRange(e.start, e.end, e.current),
        ]);
        lines(e.description);
      }),
    education: () =>
      d.education.forEach((e) => {
        entry(e.degree || e.institution, [
          e.degree ? e.institution : '',
          e.location,
          dateRange(e.start, e.end),
          e.grade,
        ]);
        lines(e.details);
      }),
    projects: () =>
      d.projects.forEach((pr) => {
        entry(pr.name, [pr.role]);
        lines(pr.description);
        if (pr.link) line(pr.link);
      }),
    skills: () => line(levels(d.skills)),
    languages: () => line(levels(d.languages)),
    certifications: () => d.certifications.forEach((c) => item(joined(c.name, c.issuer, c.date))),
    awards: () => d.awards.forEach((a) => item(joined(a.title, a.issuer, a.year))),
    memberships: () => d.memberships.forEach((m) => item(joined(m.name, m.role))),
    publications: () =>
      d.publications.forEach((pb) =>
        item([
          pb.title,
          ...(pb.venue ? [new TextRun({ text: `. ${pb.venue}`, italics: true })] : []),
          `${pb.year ? ` (${pb.year})` : ''}${pb.link ? `. ${pb.link}` : ''}`,
        ]),
      ),
  };
  for (const k of d.order) {
    if (d.hidden.includes(k)) continue;
    if (typeof d[k] === 'string' ? !(d[k] as string).trim() : !(d[k] as unknown[]).length) continue;
    out.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        keepNext: true,
        spacing: { before: 140, after: 50 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '222222', space: 1 } },
        children: [new TextRun({ text: plainLabel(k).toUpperCase(), bold: true, size: 22, color: '000000' })],
      }),
    );
    write[k]();
  }
  return document(x, `${p.fullName || 'CV'} — CV`, [p.fullName, 'CV'], 20, out);
}

export async function letterToDocx(title: string, label: string, body: string): Promise<Blob> {
  const x = await import('docx');
  const { Paragraph, TextRun } = x;
  const children = letterBlocks(body).map(
    (b, i) =>
      new Paragraph({
        spacing: { before: b.start && i > 0 ? 130 : 0, after: 0, line: 264 },
        ...(b.kind === 'item' ? { bullet: { level: 0 } } : {}),
        children: [
          new TextRun({
            text: b.text,
            bold: b.kind === 'name' || b.kind === 'strong',
            ...(b.kind === 'name' ? { size: 32 } : {}),
          }),
        ],
      }),
  );
  return document(x, title, [letterName(body), label], 21, children);
}
