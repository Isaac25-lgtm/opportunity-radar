import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LETTER_KIND_LABELS, LETTER_KINDS, type LetterKind } from '../../shared/letter';
import { api } from '../lib/api';
import { Button, ErrorAlert, Modal, SelectInput, TextArea, TextInput, Toggle, useToast } from './ui';

/** The choice to use AI is always the person's, with what is sent stated next to it. */
export function UseAi({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <Toggle
      checked={checked}
      onChange={onChange}
      label="Write it with AI"
      description="Sends the work, education and skills in this CV, and the notice, to our AI provider DeepSeek. Your name, contact details and referees are left out. Personal details written inside your CV text may not all be recognised. Leave it off for a simple draft made here."
    />
  );
}

export type DraftReply = { id: string; method: 'ai' | 'basic' };
/** Tells people when AI was asked for but the simple draft was used. */
export const draftNote = (r: DraftReply, useAi: boolean) =>
  useAi && r.method === 'basic' ? 'AI was not available, so this is the simple draft.' : null;

/** A letter for any role: found on another website, in a newspaper, or sent by a friend. */
export function NewLetterModal({
  cvs,
  onClose,
}: {
  cvs: Array<{ id: string; title: string }>;
  onClose: () => void;
}) {
  const nav = useNavigate();
  const toast = useToast();
  const [f, setF] = useState({
    cv_id: cvs[0]?.id ?? '',
    kind: 'cover' as LetterKind,
    role: '',
    organization: '',
    recipient: '',
    place: '',
    notice: '',
    use_ai: false,
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const text = (key: 'role' | 'organization' | 'recipient' | 'place' | 'notice') => ({
    value: f[key],
    onChange: (e: { target: { value: string } }) => setF({ ...f, [key]: e.target.value }),
  });
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Write a letter"
      footer={
        <Button
          loading={busy}
          disabled={!f.cv_id || f.role.trim().length < 3}
          onClick={async () => {
            setBusy(true);
            setErr(null);
            try {
              const r = await api.post<DraftReply>('/cover-letters/draft', f);
              const note = draftNote(r, f.use_ai);
              if (note) toast(note, 'info');
              nav(`/app/cover-letters/${r.id}`);
            } catch (e) {
              setErr(e);
              setBusy(false);
            }
          }}
        >
          Write the letter
        </Button>
      }
    >
      <ErrorAlert error={err} className="mb-4" />
      <p className="mb-4 text-sm text-ink-600">
        We use the facts in your CV and never make anything up. Gaps are marked in [brackets] for you to fill
        in.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectInput
          label="Letter"
          value={f.kind}
          onChange={(e) => setF({ ...f, kind: e.target.value as LetterKind })}
          options={LETTER_KINDS.map((k) => ({
            value: k,
            label: `${LETTER_KIND_LABELS[k]} (${k === 'cover' ? 'jobs' : 'study and research'})`,
          }))}
        />
        <SelectInput
          label="Facts from"
          value={f.cv_id}
          onChange={(e) => setF({ ...f, cv_id: e.target.value })}
          options={cvs.map((c) => ({ value: c.id, label: c.title }))}
        />
        <TextInput
          label="Role or programme"
          maxLength={200}
          placeholder="e.g. Data Analyst"
          {...text('role')}
        />
        <TextInput label="Organisation or university (optional)" maxLength={200} {...text('organization')} />
        <TextInput
          label="Addressed to (optional)"
          maxLength={160}
          placeholder="e.g. Dr Maria Santos"
          {...text('recipient')}
        />
        <TextInput
          label="Department or address (optional)"
          maxLength={200}
          placeholder="e.g. Department of Economics, Lisbon"
          {...text('place')}
        />
      </div>
      <TextArea
        className="mt-4"
        label="The notice (optional)"
        hint="Paste it so the letter can pick your most relevant facts."
        rows={5}
        maxLength={20000}
        {...text('notice')}
      />
      <div className="mt-4">
        <UseAi checked={f.use_ai} onChange={(use_ai) => setF({ ...f, use_ai })} />
      </div>
    </Modal>
  );
}
