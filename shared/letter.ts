import { z } from 'zod';

/**
 * Letters are stored as plain text the person can edit freely. These helpers write that text in the layout
 * of an ordinary formal letter, and read the layout back so the preview, PDF and Word file look the same.
 */
export const LETTER_KINDS = ['cover', 'motivation'] as const;
export type LetterKind = (typeof LETTER_KINDS)[number];
export const LETTER_KIND_LABELS: Record<LetterKind, string> = {
  cover: 'Cover letter',
  motivation: 'Motivation letter',
};

const text = (max: number) => z.string().trim().max(max).optional().default('');
export const letterDraftSchema = z
  .object({
    cv_id: z.string().max(60),
    /** A listing on Opportunity Radar, or the role typed in by hand for anything found elsewhere. */
    opportunity_id: z.string().max(60).optional(),
    role: text(200),
    organization: text(200),
    recipient: text(160),
    place: text(200),
    notice: text(20_000),
    kind: z.enum(LETTER_KINDS).optional(),
    /** The person agreed that CV facts (never contact details) are sent to the AI provider. */
    use_ai: z.boolean().optional().default(false),
  })
  .refine((v) => !!v.opportunity_id || v.role.length >= 3, {
    message: 'Say which role or programme the letter is for.',
    path: ['role'],
  });
export type LetterDraft = z.infer<typeof letterDraftSchema>;

export type LetterParts = {
  name: string;
  contact: string[];
  date: string;
  recipient?: string;
  organization?: string;
  place?: string;
  subject: string;
  salutation: string;
  paragraphs: string[];
};

/** Name and contact line, date, recipient, "Re:", salutation, paragraphs, sign-off. */
export function composeLetter(p: LetterParts): string {
  const name = p.name || '[Your name]';
  const to = [p.recipient, p.organization, p.place].filter(Boolean) as string[];
  return [
    [name, p.contact.filter(Boolean).join(' | '), p.date].filter(Boolean).join('\n'),
    to.join('\n'),
    `Re: ${p.subject}`,
    p.salutation,
    ...p.paragraphs,
    `Yours sincerely,\n${name}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export type LetterBlock = {
  kind: 'name' | 'strong' | 'line' | 'para' | 'item';
  text: string;
  /** True for the first line after a blank line. */
  start: boolean;
};

const GREETING = /^(dear\b|to whom\b|attention\b|attn\b)/i;
const SIGN_OFF =
  /^(yours|kind regards|best regards|warm regards|regards|sincerely|respectfully)\b[^.]{0,30}$/i;
const SUBJECT = /^(re|ref|subject)\s*:/i;
const BULLET = /^[-•*▪●]\s+/;
const DATE = /^(\d{1,2}(st|nd|rd|th)?\s+\p{L}+,?\s+\d{4}|\p{L}+\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2})$/u;

/** Reads the layout from the text. Works on any letter; one without a heading is just paragraphs. */
export function letterBlocks(body: string): LetterBlock[] {
  const lines = body.replace(/\r/g, '').split('\n');
  const greeting = lines.findIndex((l) => GREETING.test(l.trim()));
  const out: LetterBlock[] = [];
  let start = true;
  let heading = 0; // how many groups of the heading we have seen
  let signed = false;
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) {
      start = true;
      return;
    }
    const push = (kind: LetterBlock['kind'], t = line) => out.push({ kind, text: t, start });
    if (i < greeting) {
      if (SUBJECT.test(line)) push('strong');
      else if (start && !DATE.test(line)) push(heading++ === 0 ? 'name' : 'strong');
      else push('line');
    } else if (signed) {
      push('strong');
      signed = false;
    } else if (SIGN_OFF.test(line)) {
      push('para');
      signed = true;
    } else if (BULLET.test(line)) push('item', line.replace(BULLET, ''));
    else push(start ? 'para' : 'line');
    start = false;
  });
  return out;
}

/** The name printed in the page footer: the letter's own heading, when it has one. */
export const letterName = (body: string) => letterBlocks(body).find((b) => b.kind === 'name')?.text ?? '';
