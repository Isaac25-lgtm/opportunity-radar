import { SECTION_TIPS, SectionEditor } from '../../cv/editor/SectionEditor';
import { ArrowLeft, Check, Download, Eye, LayoutGrid, Loader2, Pencil, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  CV_SECTION_LABELS,
  careerFieldsFromCv,
  cvCompleteness,
  type CvData,
  type CvSectionKey,
} from '../../../shared/cv';
import { Button, ErrorAlert, Spinner, TextInput, cx, useToast, useDialog } from '../../components/ui';
import { useUnsaved } from '../../components/Unsaved';
import { ACADEMIC_ORDER } from '../../cv/templates';
import { HistoryModal } from '../../cv/editor/HistoryModal';
import { PreviewPane } from '../../cv/editor/PreviewPane';
import { ScaledPage, SectionShell, type Cv } from '../../cv/editor/parts';
import { TailorPanel } from '../../cv/editor/TailorPanel';
import { TemplatePanel } from '../../cv/editor/TemplatePanel';
import { Toolbar } from '../../cv/editor/Toolbar';
import { cvToDocx } from '../../cv/exporters';
import { api } from '../../lib/api';
import { downloadBlob } from '../../lib/format';

/** Full-screen CV editor (form on the left, live A4 preview on the right). */
export default function CvEditor() {
  const { id } = useParams();
  return <Editor key={id} id={id!} />;
}

function Editor({ id }: { id: string }) {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const [cv, setCv] = useState<Cv | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved');
  const [panel, setPanel] = useState<null | 'templates' | 'history' | 'tailor' | 'preview'>(
    sp.get('tailor') ? 'tailor' : null,
  );
  const previewRef = useDialog(panel === 'preview', () => setPanel(null));
  const [editingTitle, setEditingTitle] = useState(false);
  const [exporting, setExporting] = useState<null | 'pdf' | 'docx'>(null);
  const [menu, setMenu] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const latest = useRef<Cv | null>(null);
  const saved = useRef<Cv | null>(null);
  const revision = useRef('');
  const saveQueue = useRef(Promise.resolve());

  useEffect(() => {
    let active = true;
    api
      .get<{ cv: Cv }>(`/cvs/${id}`)
      .then((r) => {
        if (!active) return;
        setCv(r.cv);
        latest.current = r.cv;
        saved.current = r.cv;
        revision.current = r.cv.updated_at;
      })
      .catch((error) => {
        if (active) setErr(error);
      });
    return () => {
      active = false;
    };
  }, [id]);

  const persist = useCallback(async (snapshot = false, note?: string) => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const c = latest.current;
    if (!c) return;
    setSaveState('saving');
    const request = saveQueue.current.then(async () => {
      if (saved.current !== c || snapshot) {
        const result = await api.put<{ updated_at: string }>(
          `/cvs/${c.id}?base_updated_at=${encodeURIComponent(revision.current)}`,
          { title: c.title, template: c.template, data: c.data, snapshot, note },
        );
        revision.current = result.updated_at;
        saved.current = c;
      }
    });
    saveQueue.current = request.catch(() => {});
    try {
      await request;
      if (latest.current === c) {
        setSaveState('saved');
        setErr(null);
      }
      return c;
    } catch (e) {
      if (latest.current === c) {
        setSaveState('error');
        setErr(e);
      }
      throw e;
    }
  }, []);

  const update = useCallback(
    (fn: (c: Cv) => Cv) => {
      if (!latest.current) return;
      const next = fn(latest.current);
      latest.current = next;
      setCv(next);
      setSaveState('dirty');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void persist().catch(() => {}), 1200);
    },
    [persist],
  );
  const setData = (fn: (d: CvData) => CvData) => update((c) => ({ ...c, data: fn(c.data) }));

  // Saves before leaving the page; asks only when the save fails.
  const unsaved = useUnsaved(saveState !== 'saved', async () => {
    // Typing may go on while the save runs.
    while (latest.current !== saved.current) await persist();
  });

  useEffect(() => {
    return () => {
      if (timer.current !== undefined) void persist().catch(() => {});
    };
  }, [persist]);

  const comp = useMemo(() => (cv ? cvCompleteness(cv.data) : { score: 0, warnings: [] }), [cv]);

  if (err && !cv)
    return (
      <div className="p-6">
        <ErrorAlert error={err} />
      </div>
    );
  if (!cv) return <Spinner className="min-h-screen" />;
  const d = cv.data;
  const p = d.personal;
  const setP = (k: keyof CvData['personal'], v: string) =>
    setData((x) => ({ ...x, personal: { ...x.personal, [k]: v } }));
  const toggleHidden = (k: CvSectionKey) =>
    setData((x) => ({
      ...x,
      hidden: x.hidden.includes(k) ? x.hidden.filter((h) => h !== k) : [...x.hidden, k],
    }));
  const moveSection = (k: CvSectionKey, dir: -1 | 1) =>
    setData((x) => {
      const o = [...x.order];
      const i = o.indexOf(k);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= o.length) return x;
      [o[i], o[j]] = [o[j], o[i]];
      return { ...x, order: o };
    });

  const exportAs = async (format: 'pdf' | 'docx') => {
    setMenu(false);
    setExporting(format);
    setErr(null);
    const printWindow = format === 'pdf' ? window.open('about:blank', '_blank') : null;
    try {
      if (format === 'pdf' && !printWindow) throw new Error('Allow pop-ups to open the PDF print view.');
      if (printWindow) printWindow.opener = null;
      const current = await persist();
      if (!current) return;
      if (printWindow) printWindow.location.replace(`/app/cvs/${current.id}/print`);
      else {
        await api.post(`/cvs/${current.id}/export`, { format });
        downloadBlob(
          await cvToDocx(current.data, current.template),
          `${(current.data.personal.fullName || current.title).replace(/[^\w\- ]+/g, '').trim() || 'CV'}.docx`,
        );
      }
    } catch (e) {
      printWindow?.close();
      setErr(e);
    } finally {
      setExporting(null);
    }
  };

  const nextTip = comp.warnings.find((w) => w.level !== 'tip') ?? comp.warnings[0];

  return (
    <main id="main" tabIndex={-1} className="flex h-screen flex-col bg-white lg:flex-row">
      <h1 className="sr-only">Edit CV: {cv.title}</h1>
      {/* LEFT: form */}
      <div className="flex min-h-0 flex-1 flex-col lg:w-1/2 lg:flex-none">
        <div className="flex items-center gap-3 border-b border-ink-100 px-4 py-3 sm:px-10">
          <button
            type="button"
            onClick={() =>
              void persist()
                .then(() => nav('/app/cvs'))
                .catch(() => {})
            }
            className="rounded p-1.5 text-ink-500 hover:bg-ink-100"
            aria-label="Back to CVs"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="flex min-w-0 flex-1 justify-center">
            {editingTitle ? (
              <input
                autoFocus
                value={cv.title}
                onChange={(e) => update((c) => ({ ...c, title: e.target.value.slice(0, 150) }))}
                onBlur={() => setEditingTitle(false)}
                onKeyDown={(e) => e.key === 'Enter' && setEditingTitle(false)}
                className="w-full max-w-sm border-b-2 border-brand-600 bg-transparent text-center text-lg font-semibold outline-none"
                aria-label="CV title"
              />
            ) : (
              <button
                onClick={() => setEditingTitle(true)}
                aria-label={`Rename CV: ${cv.title}`}
                className="group flex min-w-0 items-center gap-2 text-lg font-semibold"
              >
                <span className="truncate">{cv.title}</span>
                <Pencil className="h-4 w-4 flex-none text-ink-500 group-hover:text-ink-700" />
              </button>
            )}
          </div>
          <span className="flex w-20 items-center justify-end gap-1 text-xs text-ink-500" aria-live="polite">
            {saveState === 'saving' ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving
              </>
            ) : saveState === 'saved' ? (
              <>
                <Check className="h-3.5 w-3.5 text-ok-500" /> Saved
              </>
            ) : saveState === 'error' ? (
              <span className="text-bad-700">Not saved</span>
            ) : (
              'Editing'
            )}
          </span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-28 sm:px-10 lg:pb-10">
          {/* Completeness */}
          <div className="pt-6">
            <div className="flex items-center gap-3 text-sm">
              <span
                className={cx(
                  'rounded px-1.5 py-0.5 text-xs font-semibold text-white',
                  comp.score >= 80 ? 'bg-ok-700' : comp.score >= 50 ? 'bg-ink' : 'bg-warn-700',
                )}
              >
                {comp.score}%
              </span>
              <span className="text-ink-500">CV completeness</span>
              {nextTip && (
                <span className="ml-auto hidden truncate text-xs text-ink-500 sm:inline">
                  Next: {nextTip.message}
                </span>
              )}
            </div>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-ink-100">
              <div
                className={cx(
                  'h-full transition-all',
                  comp.score >= 80 ? 'bg-ok-500' : comp.score >= 50 ? 'bg-ink' : 'bg-warn-500',
                )}
                style={{ width: `${comp.score}%` }}
              />
            </div>
            {comp.warnings.filter((w) => w.level !== 'tip').length > 0 && (
              <details className="mt-3 rounded bg-warn-50 px-4 py-2 text-sm text-warn-700">
                <summary className="cursor-pointer font-semibold">
                  {comp.warnings.filter((w) => w.level !== 'tip').length} item(s) need attention
                </summary>
                <ul className="mt-2 list-disc space-y-0.5 pl-5">
                  {comp.warnings.map((w, i) => (
                    <li key={i} className={w.level === 'tip' ? 'text-ink-500' : ''}>
                      {w.message}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <ErrorAlert error={err} className="mt-3" />
          </div>

          {/* Personal details */}
          <SectionShell k="personal" title="Personal details">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextInput
                label="Wanted job title"
                placeholder="e.g. Accountant"
                value={p.headline}
                onChange={(e) => setP('headline', e.target.value)}
                className="sm:col-span-2"
              />
              <TextInput
                label="Full name"
                value={p.fullName}
                onChange={(e) => setP('fullName', e.target.value)}
              />
              <TextInput
                label="Email"
                type="email"
                value={p.email}
                onChange={(e) => setP('email', e.target.value)}
              />
              <TextInput label="Phone" value={p.phone} onChange={(e) => setP('phone', e.target.value)} />
              <TextInput
                label="City, country"
                value={p.location}
                onChange={(e) => setP('location', e.target.value)}
              />
              <TextInput
                label="LinkedIn"
                value={p.linkedin}
                onChange={(e) => setP('linkedin', e.target.value)}
              />
              <TextInput
                label="Website / portfolio"
                value={p.website}
                onChange={(e) => setP('website', e.target.value)}
              />
            </div>
          </SectionShell>

          {d.order.map((k) => (
            <SectionShell
              key={k}
              k={k}
              title={CV_SECTION_LABELS[k]}
              hidden={d.hidden.includes(k)}
              onToggle={() => toggleHidden(k)}
              onMove={(dir) => moveSection(k, dir)}
              tip={SECTION_TIPS[k]}
            >
              <SectionEditor section={k} data={d} onChange={setData} />
            </SectionShell>
          ))}

          <div className="py-8 text-sm text-ink-500">
            <p className="font-semibold text-ink">Factual integrity</p>
            <p className="mt-1">
              Everything on your CV must be true. Opportunity Radar never adds employers, dates,
              qualifications, skills or results you did not write.
            </p>
            <button
              className="mt-3 font-semibold text-brand-600 hover:underline"
              onClick={async () => {
                const prof = await api.get('/profiles/career');
                const merged = {
                  ...(prof.profile?.data ?? {}),
                  ...Object.fromEntries(
                    Object.entries(careerFieldsFromCv(d)).filter(([, v]) =>
                      Array.isArray(v) ? v.length : v,
                    ),
                  ),
                };
                try {
                  await api.put('/profiles/career', { data: merged });
                  toast('Career profile updated from this CV');
                } catch (e) {
                  setErr(e);
                }
              }}
            >
              Update my career profile from this CV
            </button>
          </div>
        </div>
      </div>

      {/* RIGHT: preview */}
      <div className="relative hidden min-h-0 flex-1 flex-col bg-night-700 lg:flex">
        <div className="min-h-0 flex-1">
          <PreviewPane data={d} template={cv.template} />
        </div>
        <Toolbar
          onTemplates={() => setPanel('templates')}
          onHistory={() => setPanel('history')}
          onTailor={() => setPanel('tailor')}
          onExport={exportAs}
          exporting={exporting}
          menu={menu}
          setMenu={setMenu}
        />
      </div>

      {/* Mobile bottom bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-2 border-t border-ink-200 bg-white px-4 py-3 lg:hidden">
        <Button variant="secondary" className="flex-1" onClick={() => setPanel('preview')}>
          <Eye className="h-4 w-4" /> Preview
        </Button>
        <Button variant="outline" onClick={() => setPanel('templates')} aria-label="Templates">
          <LayoutGrid className="h-4 w-4" />
        </Button>
        <Button className="flex-1" loading={exporting === 'pdf'} onClick={() => exportAs('pdf')}>
          <Download className="h-4 w-4" /> PDF
        </Button>
      </div>

      {panel === 'preview' && (
        <div
          ref={previewRef}
          role="dialog"
          aria-modal="true"
          aria-label="Preview"
          tabIndex={-1}
          className="fixed inset-0 z-40 flex flex-col bg-night-700 lg:hidden"
        >
          <div className="flex items-center justify-between bg-night px-4 py-3 text-white">
            <span className="font-semibold">Preview</span>
            <button className="rounded p-1.5" onClick={() => setPanel(null)} aria-label="Close preview">
              <X className="h-6 w-6" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <ScaledPage data={d} template={cv.template} />
          </div>
          <Toolbar
            onTemplates={() => setPanel('templates')}
            onHistory={() => setPanel('history')}
            onTailor={() => setPanel('tailor')}
            onExport={exportAs}
            exporting={exporting}
            menu={menu}
            setMenu={setMenu}
          />
        </div>
      )}

      {panel === 'templates' && (
        <TemplatePanel
          cv={cv}
          onClose={() => setPanel(null)}
          onPick={(t) => update((c) => ({ ...c, template: t }))}
          onAccent={(a) => setData((x) => ({ ...x, accent: a }))}
          onAcademicOrder={() => setData((x) => ({ ...x, order: ACADEMIC_ORDER }))}
        />
      )}
      {panel === 'history' && (
        <HistoryModal
          cvId={cv.id}
          onClose={() => setPanel(null)}
          onSnapshot={async () => {
            await persist(true, 'Saved version');
          }}
          onRestore={async (version) => {
            await persist();
            await api.post(
              `/cvs/${cv.id}/versions/${version}/restore?base_updated_at=${encodeURIComponent(revision.current)}`,
            );
            const r = await api.get<{ cv: Cv }>(`/cvs/${cv.id}`);
            setCv(r.cv);
            latest.current = r.cv;
            saved.current = r.cv;
            revision.current = r.cv.updated_at;
            setPanel(null);
            toast('Version restored');
          }}
        />
      )}
      {unsaved.dialog}
      {panel === 'tailor' && (
        <TailorPanel
          cvId={cv.id}
          initialOpp={sp.get('tailor')}
          onClose={() => {
            setPanel(null);
            if (sp.get('tailor')) {
              sp.delete('tailor');
              setSp(sp, { replace: true });
            }
          }}
          onCopy={(newId) => nav(`/app/cvs/${newId}/edit`)}
        />
      )}
    </main>
  );
}
