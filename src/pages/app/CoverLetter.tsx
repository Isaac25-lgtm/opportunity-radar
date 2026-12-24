import { ArrowLeft, FileDown, Printer, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { LETTER_KIND_LABELS, letterName } from '../../../shared/letter';
import { PaperThumb } from '../../components/CvThumb';
import {
  Alert,
  Button,
  ErrorAlert,
  Spinner,
  TextArea,
  TextInput,
  useConfirm,
  useToast,
} from '../../components/ui';
import { LetterDocument } from '../../cv/plain';
import { PAGE_PADDING } from '../../cv/templates';
import { letterToDocx } from '../../cv/plainDocx';
import { api } from '../../lib/api';
import { downloadBlob } from '../../lib/format';

export type Letter = { id: string; title: string; body: string };

/** "Motivation letter — PhD in …" is a motivation letter; everything else is a cover letter. */
export const letterLabel = (title: string) =>
  title.startsWith(LETTER_KIND_LABELS.motivation) ? LETTER_KIND_LABELS.motivation : LETTER_KIND_LABELS.cover;

export default function CoverLetter() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const [l, setL] = useState<Letter | null>(null);
  const [saved, setSaved] = useState<Letter | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api
      .get<{ letters: Letter[] }>('/cover-letters')
      .then((r) => {
        const found = r.letters.find((x) => x.id === id);
        if (!found) throw new Error('Cover letter not found.');
        setL(found);
        setSaved(found);
      })
      .catch(setErr);
  }, [id]);
  const dirty = !!l && !!saved && (l.title !== saved.title || l.body !== saved.body);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [dirty]);
  if (err && !l) return <ErrorAlert error={err} />;
  if (!l) return <Spinner />;
  const placeholders = (l.body.match(/\[[^\]]+\]/g) ?? []).length;

  const save = async () => {
    await api.put(`/cover-letters/${l.id}`, { title: l.title, body: l.body });
    setSaved(l);
  };
  const guarded = async (work: () => Promise<void>) => {
    setBusy(true);
    setErr(null);
    try {
      await work();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  const pdf = () => {
    // Opened at once, inside the click, so pop-up blockers allow it.
    const win = window.open('about:blank', '_blank');
    void guarded(async () => {
      try {
        if (!win) throw new Error('Allow pop-ups to open the PDF print view.');
        win.opener = null;
        if (dirty) await save();
        win.location.replace(`/app/cover-letters/${l.id}/print`);
      } catch (e) {
        win?.close();
        throw e;
      }
    });
  };
  const label = letterLabel(l.title);
  return (
    <div className="mx-auto max-w-6xl">
      {dialog}
      <Link
        to="/app/cvs"
        className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-ink-500 hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4" /> CVs & cover letters
      </Link>
      <h1 className="sr-only">{label}</h1>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="card space-y-4 p-5 sm:p-7">
          <TextInput label="Title" value={l.title} onChange={(e) => setL({ ...l, title: e.target.value })} />
          {placeholders > 0 && (
            <Alert tone="warn">
              Replace the {placeholders} [bracketed prompt{placeholders === 1 ? '' : 's'}] with your own facts
              before sending.
            </Alert>
          )}
          <TextArea
            label="Letter"
            hint="Leave an empty line between paragraphs. Read every sentence before you send it: it goes out in your name."
            rows={22}
            maxLength={10000}
            value={l.body}
            onChange={(e) => setL({ ...l, body: e.target.value })}
          />
          <ErrorAlert error={err} />
          <div className="flex flex-wrap justify-between gap-2">
            <Button
              variant="ghost"
              className="text-bad-700"
              onClick={async () => {
                if (
                  !(await confirm('Delete this letter?', 'This cannot be undone.', {
                    confirm: 'Delete',
                    danger: true,
                  }))
                )
                  return;
                await guarded(async () => {
                  await api.del(`/cover-letters/${l.id}`);
                  setSaved(l);
                  nav('/app/cvs');
                });
              }}
            >
              <Trash2 className="h-4 w-4" /> Delete
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={pdf}>
                <Printer className="h-4 w-4" /> PDF
              </Button>
              <Button
                variant="secondary"
                onClick={() =>
                  guarded(async () =>
                    downloadBlob(
                      await letterToDocx(l.title, label, l.body),
                      `${`${letterName(l.body)} ${label}`.replace(/[^\p{L}\p{N}\- ]+/gu, '').trim()}.docx`,
                    ),
                  )
                }
              >
                <FileDown className="h-4 w-4" /> Word
              </Button>
              <Button
                loading={busy}
                onClick={() =>
                  guarded(async () => {
                    await save();
                    toast('Saved');
                  })
                }
              >
                Save
              </Button>
            </div>
          </div>
        </div>
        <PaperThumb
          padding={PAGE_PADDING.plain}
          pageMarks
          className="rounded-md shadow-paper ring-1 ring-ink-100"
        >
          <LetterDocument body={l.body} />
        </PaperThumb>
      </div>
    </div>
  );
}
