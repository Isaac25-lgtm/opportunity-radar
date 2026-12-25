import { CalendarPlus, FileUp, ListPlus, Quote, SearchCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CATEGORY_LABELS, EDUCATION_LABELS, type OpportunityCategory } from '../../../shared/constants';
import { CategoryChip, MatchPanel, type MatchResult } from '../../components/opportunity';
import {
  Alert,
  Button,
  ErrorAlert,
  PageHeader,
  SelectInput,
  TextArea,
  TextInput,
  useToast,
} from '../../components/ui';
import { api } from '../../lib/api';
import { readDraft, saveDraft } from '../../lib/drafts';
import { useAuth } from '../../lib/auth';
import { saveDeadline } from '../../lib/calendar';
import { deadlineLabel, fmtDateTime } from '../../lib/format';
import { useMoney } from '../../lib/money';
import { PROFILE_META } from './profileConfigs';

type Result = {
  notice: {
    title: string;
    organization: string;
    category: OpportunityCategory;
    country: string | null;
    remote: string;
    deadline: { iso: string; text: string; note: string | null } | null;
    funding: string[];
    how_to_apply: string | null;
    requirements: Record<string, any>;
    evidence: Array<{ fact: string; quote: string }>;
    method: 'ai' | 'basic';
  };
  matches: MatchResult[];
  missing_profiles: Array<keyof typeof PROFILE_META>;
  ai: { used: number; limit: number };
};

const BUSINESS = [
  'tender',
  'rfp',
  'rfq',
  'eoi',
  'supplier_registration',
  'framework_agreement',
  'business_grant',
];

function facts(n: Result['notice'], money: ReturnType<typeof useMoney>): Array<[string, string]> {
  const r = n.requirements;
  const list = (v: string[]) => v.join(', ');
  const rows: Array<[string, string | null | undefined | false]> = [
    ['Organisation', n.organization],
    ['Place', n.country && `${n.country}${n.remote === 'remote' ? ' (remote)' : ''}`],
    ['Who may apply', r.eligible_countries?.length > 0 && `Nationals of ${list(r.eligible_countries)}`],
    ['Not open to', r.excluded_countries?.length > 0 && list(r.excluded_countries)],
    ['You must be able to work in', r.work_countries?.length > 0 && list(r.work_countries)],
    ['Level offered', r.degree_levels?.length > 0 && list(r.degree_levels)],
    ['You need', r.education_level && EDUCATION_LABELS[r.education_level as keyof typeof EDUCATION_LABELS]],
    ['Experience', r.min_experience_years && `${r.min_experience_years}+ years`],
    ['Similar contracts', r.min_past_contracts && `At least ${r.min_past_contracts}`],
    [
      'Minimum turnover',
      r.min_turnover_amount
        ? money.stated(Number(r.min_turnover_amount), r.min_turnover_currency || 'USD')
        : r.min_turnover_text,
    ],
    ['Funding', r.funding !== 'unknown' && (r.funding === 'full' ? 'Full funding' : 'Partial funding')],
    ['Documents', r.required_documents?.length > 0 && list(r.required_documents)],
    ['How to apply', n.how_to_apply],
  ];
  return rows.filter((x): x is [string, string] => !!x[1]);
}

/** Read a notice the person found anywhere and compare it with their profile. Nothing is stored. */
export default function Check() {
  const toast = useToast();
  const { me } = useAuth();
  const money = useMoney();
  const file = useRef<HTMLInputElement>(null);
  const out = useRef<HTMLDivElement>(null);
  const user = me.user?.id;
  const [text, setText] = useState(() => readDraft('notice', user));
  const [link, setLink] = useState('');
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState<'' | 'reading' | 'checking'>('');
  const [err, setErr] = useState<unknown>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [tracked, setTracked] = useState(false);

  useEffect(() => {
    saveDraft('notice', user, text.slice(0, 120_000));
  }, [text, user]);

  // A result belongs to the text it was made from. With other text it goes away, also when it is still on its way.
  const turn = useRef(0);
  const change = (t: string) => {
    turn.current++;
    setText(t);
    setRes(null);
    setTracked(false);
  };

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    if (!/\.(pdf|docx)$/i.test(f.name))
      return setErr(new Error('Choose a PDF or Word (.docx) file, or paste the text.'));
    if (f.size > 15 * 1024 * 1024) return setErr(new Error('Files must be 15 MB or smaller.'));
    setBusy('reading');
    try {
      const { extractText } = await import('../../cv/exporters');
      const t = await extractText(f, 60);
      if (t.replace(/\s/g, '').length < 80)
        throw new Error(
          'We could not find text in this file. It may be a scan: please paste the text instead.',
        );
      change(t);
      setLink('');
      toast('Text read from your file. Nothing was uploaded.');
    } catch (e) {
      setErr(e);
    } finally {
      setBusy('');
    }
  };

  const check = async () => {
    setErr(null);
    setBusy('checking');
    setTracked(false);
    setRes(null);
    const mine = ++turn.current;
    try {
      const r = await api.post<Result>('/check', { text, ...(category ? { category } : {}) });
      if (mine !== turn.current) return;
      setRes(r);
      setTimeout(() => out.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy('');
    }
  };

  const n = res?.notice;
  const track = async () => {
    if (!n) return;
    try {
      await api.post('/applications', {
        kind: BUSINESS.includes(n.category) ? 'bid' : 'application',
        title: n.title,
        organization: n.organization,
        status: 'interested',
        deadline_at: n.deadline?.iso ?? null,
        notes: link ? `Notice: ${link}` : '',
      });
      setTracked(true);
      toast('Added to your tracker');
    } catch (e) {
      setErr(e);
    }
  };

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Check an opportunity"
        subtitle="Found something elsewhere? Paste the notice and we compare it with your profile: can you apply, is it worth your time, and what to do next."
      />
      <div className="card p-5 sm:p-6">
        <TextArea
          label="The notice"
          value={text}
          onChange={(e) => change(e.target.value)}
          rows={9}
          placeholder="Paste the whole notice here, including who can apply and the closing date."
        />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button variant="outline" onClick={() => file.current?.click()} loading={busy === 'reading'}>
            <FileUp className="h-4 w-4" /> Read a PDF or Word file
          </Button>
          <input
            ref={file}
            type="file"
            accept=".pdf,.docx"
            className="hidden"
            aria-label="Notice file"
            onChange={(e) => {
              void pick(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <p className="text-[13px] text-ink-500">Files are read on your device and are not uploaded.</p>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <TextInput
            label="Link to the notice (optional)"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://"
            hint="Kept with your tracker entry. We do not open it."
          />
          <SelectInput
            label="What is it?"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="Work it out for me"
            options={Object.entries(CATEGORY_LABELS)
              .filter(([k]) => k !== 'other')
              .map(([value, label]) => ({ value, label }))}
          />
        </div>
        <ErrorAlert error={err} className="mt-4" />
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button onClick={check} loading={busy === 'checking'} disabled={text.trim().length < 80 || !!busy}>
            <SearchCheck className="h-4 w-4" /> Check it
          </Button>
          <p className="text-[13px] text-ink-500">
            Private: we do not save the notice or the result.
            {!!me.plan?.entitlements.ai_requests_per_month &&
              ' The notice text (never your profile) is sent to our AI provider, DeepSeek, to read it.'}
          </p>
        </div>
      </div>

      {n && res && (
        <div ref={out} className="mt-6 grid scroll-mt-20 gap-6 lg:grid-cols-[1fr_360px]">
          <div className="min-w-0 space-y-6">
            <section className="card p-5 sm:p-6">
              <CategoryChip category={n.category} />
              <h2 className="mt-3 break-words text-[20px] font-semibold leading-snug">{n.title}</h2>
              {n.deadline ? (
                <>
                  <p className="mt-2 font-medium">{deadlineLabel(n.deadline.iso).text}</p>
                  <p className="text-sm text-ink-600">
                    {fmtDateTime(n.deadline.iso)} (your time). The notice says: “{n.deadline.text}”.
                  </p>
                  {n.deadline.note && <p className="mt-1 text-sm text-warn-700">{n.deadline.note}</p>}
                </>
              ) : (
                <p className="mt-2 text-sm text-warn-700">
                  We could not find a clear closing date. Look for it in the official notice.
                </p>
              )}
              <dl className="mt-5 grid gap-x-6 gap-y-3 sm:grid-cols-[190px_1fr]">
                {facts(n, money).map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-sm font-semibold text-ink-500">{k}</dt>
                    <dd className="break-words text-sm text-ink-800">{v}</dd>
                  </div>
                ))}
              </dl>
              {n.funding.length > 0 && (
                <>
                  <h3 className="mt-5 text-sm font-semibold text-ink-500">Money and benefits, as written</h3>
                  <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-ink-800">
                    {n.funding.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </>
              )}
              <div className="mt-6 flex flex-wrap gap-2">
                {tracked ? (
                  <Link to="/app/tracker" className="btn btn-md btn-outline">
                    <ListPlus className="h-4 w-4" /> In your tracker
                  </Link>
                ) : (
                  <Button onClick={track}>
                    <ListPlus className="h-4 w-4" /> Track it
                  </Button>
                )}
                {n.deadline && (
                  <Button
                    variant="outline"
                    onClick={() =>
                      saveDeadline({
                        id: `check-${n.title.slice(0, 60).replace(/\W+/g, '-')}`,
                        title: n.title,
                        deadline: n.deadline!.iso,
                        details: n.organization,
                        url: link,
                      })
                    }
                  >
                    <CalendarPlus className="h-4 w-4" /> Add to calendar
                  </Button>
                )}
              </div>
            </section>

            {n.evidence.length > 0 && (
              <section className="card p-5 sm:p-6">
                <h2 className="flex items-center gap-2 font-semibold">
                  <Quote className="h-4 w-4 text-ink-500" aria-hidden /> Where we read it
                </h2>
                <dl className="mt-3 space-y-3 text-sm">
                  {n.evidence.map((e, i) => (
                    <div key={i}>
                      <dt className="font-semibold text-ink-500">{e.fact}</dt>
                      <dd className="text-ink-800">“{e.quote}”</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}
            {n.method === 'basic' && (
              <Alert tone="info" title="Read with our basic reader">
                It picks up clearly worded requirements only.{' '}
                {res.ai.limit === 0 ? (
                  <>
                    The free trial and every plan include a more thorough AI reading that shows the exact
                    passage behind each fact.{' '}
                    <Link to="/pricing" className="link">
                      Compare plans
                    </Link>
                  </>
                ) : res.ai.used >= res.ai.limit ? (
                  'You have used this month’s AI readings. They renew on the 1st.'
                ) : (
                  'The AI reader was not available just now, and this check did not use up your allowance.'
                )}
              </Alert>
            )}
          </div>
          <aside className="space-y-4">
            {res.matches.map((m) => (
              <MatchPanel key={m.profile_type} m={m} />
            ))}
            {res.missing_profiles.map((t) => (
              <div key={t} className="card p-5 text-sm text-ink-600">
                <p className="font-semibold text-ink">Can you apply?</p>
                <p className="mt-1">
                  Add your {PROFILE_META[t].title.toLowerCase()} and check again: we need it to compare you
                  with this notice.
                </p>
                <Link to={`/app/profiles/${t}`} className="btn btn-sm btn-primary mt-3">
                  Add {PROFILE_META[t].title.toLowerCase()}
                </Link>
              </div>
            ))}
          </aside>
        </div>
      )}
    </div>
  );
}
