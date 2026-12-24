import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { filterOptions } from '../../shared/suggestions';
import { ApiError } from '../lib/api';

export function cx(...c: Array<string | false | null | undefined>) {
  return c.filter(Boolean).join(' ');
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'outline' | 'danger';
type Size = 'sm' | 'md' | 'lg';

export function Button({
  variant = 'primary',
  size = 'md',
  loading,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; loading?: boolean }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      aria-busy={loading || undefined}
      className={cx('btn', `btn-${size}`, `btn-${variant}`, className)}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function ButtonLink({
  variant = 'primary',
  size = 'md',
  className,
  ...rest
}: LinkProps & { variant?: Variant; size?: Size }) {
  return <Link {...rest} className={cx('btn', `btn-${size}`, `btn-${variant}`, className)} />;
}

export function Spinner({ label = 'Loading…', className }: { label?: string; className?: string }) {
  return (
    <div className={cx('flex items-center justify-center gap-2 py-10 text-ink-500', className)} role="status">
      <Loader2 className="h-5 w-5 animate-spin text-ink-500" aria-hidden />
      <span className="text-sm">{label}</span>
    </div>
  );
}

const noteId = (id?: string) => (id ? `${id}-note` : undefined);
/** Ties an input to its hint or error, so a screen reader reads both. */
const describedBy = (id: string, hint: ReactNode, error?: string | null) =>
  hint || error ? noteId(id) : undefined;

/** Arrow keys, Home and End move between the buttons of a tab list or radio group; Tab goes past the set. */
function arrowKeys(e: ReactKeyboardEvent<HTMLElement>) {
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=tab],[role=radio]')];
  const i = all.indexOf(document.activeElement as HTMLElement);
  const last = all.length - 1;
  const to = {
    ArrowRight: i === last ? 0 : i + 1,
    ArrowDown: i === last ? 0 : i + 1,
    ArrowLeft: i <= 0 ? last : i - 1,
    ArrowUp: i <= 0 ? last : i - 1,
    Home: 0,
    End: last,
  }[e.key];
  if (i < 0 || to === undefined) return;
  e.preventDefault();
  all[to].focus();
  all[to].click();
}

export function Field({
  label,
  hint,
  error,
  children,
  className,
  htmlFor,
  groupId,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  className?: string;
  /** The input this labels. Its hint or error gets the id `<htmlFor>-note`. */
  htmlFor?: string;
  /** For a set of buttons, which a <label> cannot name: the label gets this id. */
  groupId?: string;
}) {
  const note = noteId(htmlFor ?? groupId);
  return (
    <div className={className}>
      {label &&
        (groupId ? (
          <p className="field-label" id={groupId}>
            {label}
          </p>
        ) : (
          <label className="field-label" htmlFor={htmlFor}>
            {label}
          </label>
        ))}
      {children}
      {error ? (
        <p id={note} className="mt-1 text-xs font-medium text-bad-700" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={note} className="mt-1 text-xs text-ink-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function TextInput({
  label,
  hint,
  error,
  className,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode; hint?: ReactNode; error?: string | null }) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} className={className} htmlFor={rest.id ?? id}>
      <input
        id={rest.id ?? id}
        aria-describedby={describedBy(rest.id ?? id, hint, error)}
        {...rest}
        aria-invalid={!!error || undefined}
        className={cx('input', error && 'input-error')}
      />
    </Field>
  );
}

export function TextArea({
  label,
  hint,
  error,
  className,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
}) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} className={className} htmlFor={rest.id ?? id}>
      <textarea
        id={rest.id ?? id}
        rows={5}
        aria-describedby={describedBy(rest.id ?? id, hint, error)}
        {...rest}
        aria-invalid={!!error || undefined}
        className={cx('input min-h-[110px] resize-y leading-relaxed', error && 'input-error')}
      />
    </Field>
  );
}

export function SelectInput({
  label,
  hint,
  error,
  className,
  options,
  placeholder,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  options: Array<{ value: string; label: string }>;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} className={className} htmlFor={rest.id ?? id}>
      <select
        id={rest.id ?? id}
        aria-describedby={describedBy(rest.id ?? id, hint, error)}
        {...rest}
        aria-invalid={!!error || undefined}
        className={cx('input appearance-none bg-[length:16px] pr-10', error && 'input-error')}
        style={{
          backgroundImage:
            'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 20 20%27 fill=%27%23656e83%27%3E%3Cpath d=%27M5.5 7.5l4.5 4.5 4.5-4.5%27 stroke=%27%23656e83%27 stroke-width=%271.6%27 fill=%27none%27/%3E%3C/svg%3E")',
          backgroundRepeat: 'no-repeat',
          backgroundPosition: 'right 14px center',
        }}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/**
 * Keyboard-accessible type-ahead list under an input (ARIA combobox pattern).
 * Arrow keys move, Enter picks, Escape closes; mouse picks without stealing focus.
 */
function useTypeahead(options: string[], text: string, exclude: string[], onPick: (v: string) => void) {
  const [open, setOpen] = useState(false);
  // Nothing is highlighted until the person uses the arrow keys, so Enter keeps exactly what they typed.
  const [active, setActive] = useState(-1);
  const listId = useId();
  const matches = useMemo(() => filterOptions(options, text, exclude), [options, text, exclude]);
  const shown = open && matches.length > 0;
  const pick = (v: string) => {
    onPick(v);
    setOpen(false);
    setActive(-1);
  };
  /** Handles navigation keys; returns true when the key was used. */
  const onKey = (e: ReactKeyboardEvent<HTMLInputElement>): boolean => {
    if (e.key === 'ArrowDown' && matches.length) {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (a + 1) % matches.length);
      return true;
    }
    if (e.key === 'ArrowUp' && matches.length) {
      e.preventDefault();
      setActive((a) => (a <= 0 ? matches.length - 1 : a - 1));
      return true;
    }
    if (e.key === 'Escape' && shown) {
      e.preventDefault();
      setOpen(false);
      return true;
    }
    if (e.key === 'Enter' && shown && active >= 0) {
      e.preventDefault();
      pick(matches[active]);
      return true;
    }
    return false;
  };
  const ariaProps = {
    role: 'combobox' as const,
    'aria-autocomplete': 'list' as const,
    'aria-expanded': shown,
    'aria-controls': listId,
    'aria-activedescendant': shown && active >= 0 ? `${listId}-${active}` : undefined,
  };
  const list = shown ? (
    <ul
      id={listId}
      role="listbox"
      className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-auto rounded-xl border border-line bg-white py-1 shadow-card"
    >
      {matches.map((m, i) => (
        <li
          key={m}
          id={`${listId}-${i}`}
          role="option"
          aria-selected={i === active}
          onMouseDown={(e) => {
            e.preventDefault();
            pick(m);
          }}
          onMouseEnter={() => setActive(i)}
          className={cx(
            'cursor-pointer px-3 py-2 text-[14.5px]',
            i === active ? 'bg-ink-100 text-ink' : 'text-ink-700',
          )}
        >
          {m}
        </li>
      ))}
    </ul>
  ) : null;
  const reset = () => {
    setOpen(true);
    setActive(-1);
  };
  return { ariaProps, onKey, list, open: () => setOpen(true), close: () => setOpen(false), reset };
}

/** Clickable suggestions shown under a field. */
function SuggestionChips({ items, onPick }: { items: string[]; onPick: (v: string) => void }) {
  if (!items.length) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      <span className="mr-0.5 text-[12.5px] text-ink-500">Suggested:</span>
      {items.map((s) => (
        <button
          key={s}
          type="button"
          onClick={() => onPick(s)}
          className="chip border border-ink-200 bg-white text-ink-600 transition-colors hover:border-ink-400 hover:text-ink"
        >
          + {s}
        </button>
      ))}
    </div>
  );
}

/** Chips input: Enter or comma adds; Backspace on empty removes last. Offers type-ahead and suggestions. */
export function TagInput({
  label,
  hint,
  value,
  onChange,
  placeholder = 'Type and press Enter',
  suggestions = [],
  vocabulary = [],
  max = 60,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  /** Context-aware ideas, shown as clickable chips. */
  suggestions?: string[];
  /** Everything that can be typed ahead. */
  vocabulary?: string[];
  max?: number;
}) {
  const [draft, setDraft] = useState('');
  const id = useId();
  const add = (raw: string) => {
    const parts = raw
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const next = [...value];
    for (const p of parts)
      if (!next.some((x) => x.toLowerCase() === p.toLowerCase()) && next.length < max)
        next.push(p.slice(0, 120));
    onChange(next);
    setDraft('');
  };
  const ta = useTypeahead(vocabulary, draft, value, add);
  const sugg = suggestions
    .filter((s) => !value.some((v) => v.toLowerCase() === s.toLowerCase()))
    .slice(0, 10);
  return (
    <Field label={label} hint={hint} htmlFor={id}>
      <div className="relative">
        <div className="input flex min-h-[50px] flex-wrap items-center gap-1.5 py-2">
          {value.map((t) => (
            <span key={t} className="chip bg-white text-ink-700 shadow-sm">
              {t}
              <button
                type="button"
                aria-label={`Remove ${t}`}
                className="-mr-1.5 flex h-6 w-6 items-center justify-center rounded-full text-ink-500 hover:text-bad-700"
                onClick={() => onChange(value.filter((x) => x !== t))}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
          <input
            id={id}
            aria-describedby={describedBy(id, hint)}
            value={draft}
            {...ta.ariaProps}
            onFocus={ta.open}
            onChange={(e) => {
              setDraft(e.target.value);
              ta.reset();
            }}
            onKeyDown={(e) => {
              if (ta.onKey(e)) return;
              if ((e.key === 'Enter' || e.key === ',') && draft.trim()) {
                e.preventDefault();
                add(draft);
              } else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1));
            }}
            onBlur={() => {
              ta.close();
              if (draft.trim()) add(draft);
            }}
            placeholder={value.length ? '' : placeholder}
            className="min-w-[120px] flex-1 border-0 bg-transparent p-1 text-[15px] outline-none placeholder:text-ink-500"
          />
        </div>
        {ta.list}
      </div>
      <SuggestionChips items={sugg} onPick={add} />
    </Field>
  );
}

/** Single-line text with type-ahead from a vocabulary and optional one-click suggestions. */
export function SuggestInput({
  label,
  hint,
  error,
  value,
  onChange,
  placeholder,
  vocabulary = [],
  suggestions = [],
}: {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  vocabulary?: string[];
  suggestions?: string[];
}) {
  const id = useId();
  const exclude = useMemo(() => (value ? [value] : []), [value]);
  const ta = useTypeahead(vocabulary, value, exclude, onChange);
  const sugg = value ? [] : suggestions.slice(0, 6);
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id}>
      <div className="relative">
        <input
          id={id}
          aria-describedby={describedBy(id, hint, error)}
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          aria-invalid={!!error || undefined}
          className={cx('input', error && 'input-error')}
          {...ta.ariaProps}
          onFocus={ta.open}
          onChange={(e) => {
            onChange(e.target.value);
            ta.reset();
          }}
          onKeyDown={(e) => void ta.onKey(e)}
          onBlur={ta.close}
        />
        {ta.list}
      </div>
      <SuggestionChips items={sugg} onPick={onChange} />
    </Field>
  );
}

export function ChipSelect<T extends string>({
  label,
  hint,
  options,
  value,
  onChange,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  options: Array<{ value: T; label: string }>;
  value: T[];
  onChange: (v: T[]) => void;
}) {
  const id = useId();
  return (
    <Field label={label} hint={hint} groupId={id}>
      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-labelledby={label ? id : undefined}
        aria-describedby={describedBy(id, hint)}
      >
        {options.map((o) => {
          const on = value.includes(o.value);
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
              className={cx(
                'rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors',
                on
                  ? 'border-ink bg-ink text-white'
                  : 'border-ink-200 bg-white text-ink-600 hover:border-ink-400',
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </Field>
  );
}

export function TriState({
  label,
  hint,
  value,
  onChange,
  yes = 'Yes',
  no = 'No',
}: {
  label: ReactNode;
  hint?: ReactNode;
  value: boolean | null;
  onChange: (v: boolean | null) => void;
  yes?: string;
  no?: string;
}) {
  const opts: Array<[boolean | null, string]> = [
    [true, yes],
    [false, no],
    [null, 'Not specified'],
  ];
  const id = useId();
  return (
    <Field label={label} hint={hint} groupId={id}>
      <div
        className="inline-flex rounded bg-ink-100 p-1"
        role="radiogroup"
        aria-labelledby={id}
        aria-describedby={describedBy(id, hint)}
        onKeyDown={arrowKeys}
      >
        {opts.map(([v, l]) => (
          <button
            key={String(v)}
            type="button"
            role="radio"
            aria-checked={value === v}
            tabIndex={value === v ? 0 : -1}
            onClick={() => onChange(v)}
            className={cx(
              'rounded px-3.5 py-1.5 text-sm font-medium',
              value === v ? 'bg-white text-ink shadow-sm' : 'text-ink-500 hover:text-ink',
            )}
          >
            {l}
          </button>
        ))}
      </div>
    </Field>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div>
        <label htmlFor={id} className="text-[15px] font-medium text-ink">
          {label}
        </label>
        {description && (
          <p id={noteId(id)} className="text-sm text-ink-500">
            {description}
          </p>
        )}
      </div>
      <button
        id={id}
        aria-describedby={describedBy(id, description)}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx(
          'relative h-6 w-11 flex-none rounded-full transition-colors',
          checked ? 'bg-ink' : 'bg-field',
        )}
      >
        <span
          className={cx(
            'absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform',
            checked ? 'translate-x-[22px]' : 'translate-x-0.5',
          )}
        />
      </button>
    </div>
  );
}

export function Alert({
  tone = 'info',
  title,
  children,
  className,
}: {
  tone?: 'info' | 'warn' | 'bad' | 'ok';
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const map = {
    info: ['bg-brand-50 text-brand-800', Info],
    warn: ['bg-warn-50 text-warn-700', AlertTriangle],
    bad: ['bg-bad-50 text-bad-700', XCircle],
    ok: ['bg-ok-50 text-ok-700', CheckCircle2],
  } as const;
  const [cls, Icon] = map[tone];
  return (
    <div
      className={cx('flex gap-3 rounded-xl px-4 py-3 text-sm', cls, className)}
      role={tone === 'bad' ? 'alert' : 'status'}
    >
      <Icon className="mt-0.5 h-4 w-4 flex-none" aria-hidden />
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? 'mt-0.5 opacity-90' : ''}>{children}</div>}
      </div>
    </div>
  );
}

export function ErrorAlert({ error, className }: { error: unknown; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  // The button that failed is often far below this message, so bring the message into view.
  useEffect(() => {
    if (error) box.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);
  if (!error) return null;
  const msg =
    error instanceof ApiError ? error.message : error instanceof Error ? error.message : String(error);
  const upgrade = error instanceof ApiError && error.status === 402;
  return (
    <div ref={box} role="alert" className={cx('scroll-mt-24', className)}>
      <Alert tone={upgrade ? 'warn' : 'bad'} title={upgrade ? 'Upgrade required' : undefined}>
        {msg}{' '}
        {upgrade && (
          <Link to="/pricing" className="font-semibold underline">
            Compare plans
          </Link>
        )}
      </Alert>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-ink-300 bg-white px-6 py-14 text-center">
      {icon && <div className="mb-3 text-ink-300">{icon}</div>}
      <h2 className="text-lg font-semibold text-ink">{title}</h2>
      {children && <div className="mt-1 max-w-md text-sm text-ink-500">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Progress({
  value,
  className,
  tone,
  label,
}: {
  value: number;
  className?: string;
  tone?: string;
  /** What is being measured, for screen readers. */
  label: string;
}) {
  const v = Math.max(0, Math.min(100, value));
  const color = tone ?? (v >= 80 ? 'bg-ok-500' : v >= 50 ? 'bg-ink' : v >= 25 ? 'bg-warn-500' : 'bg-bad-500');
  return (
    <div
      className={cx('h-1.5 w-full overflow-hidden rounded-full bg-ink-200', className)}
      role="progressbar"
      aria-label={label}
      aria-valuenow={v}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={cx('h-full rounded-full transition-all duration-500', color)}
        style={{ width: `${v}%` }}
      />
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-[26px] font-semibold text-ink sm:text-[30px]">{title}</h1>
        {subtitle && <p className="mt-1 text-[15px] text-ink-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: Array<{ value: T; label: ReactNode }>;
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    // The baseline is an inset shadow (not a border + negative margin) so the scroll container never overflows vertically.
    <div
      className={cx('flex gap-1 overflow-x-auto shadow-[inset_0_-1px_0_#e4e4e7]', className)}
      role="tablist"
      onKeyDown={arrowKeys}
    >
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          aria-selected={value === t.value}
          tabIndex={value === t.value ? 0 : -1}
          onClick={() => onChange(t.value)}
          className={cx(
            'whitespace-nowrap border-b-2 px-4 py-2.5 text-[14.5px] font-medium transition-colors',
            value === t.value ? 'border-ink text-ink' : 'border-transparent text-ink-500 hover:text-ink',
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]';

const openDialogs: object[] = [];

/**
 * What every full-screen panel needs for keyboard and screen-reader users: focus moves in, Tab stays inside,
 * Escape closes, and the focus goes back to where it was. Put the ref on the element with role="dialog".
 */
export function useDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  // Kept in a ref: most callers pass a new function on every render, and that must not move the focus.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const me = {};
    openDialogs.push(me);
    const onKey = (e: KeyboardEvent) => {
      // A confirmation can open on top of a dialog: only the top one reacts.
      if (openDialogs[openDialogs.length - 1] !== me) return;
      if (e.key === 'Escape') return close.current();
      if (e.key !== 'Tab' || !ref.current) return;
      // Tab stays inside the dialog.
      const all = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => el.offsetParent !== null,
      );
      const inside = ref.current.contains(document.activeElement);
      const edge = e.shiftKey ? all[0] : all[all.length - 1];
      if (
        !all.length ||
        (inside && document.activeElement !== edge && document.activeElement !== ref.current)
      )
        return;
      e.preventDefault();
      (e.shiftKey ? all[all.length - 1] : all[0]).focus();
    };
    document.addEventListener('keydown', onKey);
    // Start at the first field; a dialog without fields is announced by its title.
    const t = setTimeout(() => {
      const box = ref.current;
      if (!box || box.contains(document.activeElement)) return;
      (box.querySelector<HTMLElement>('input:not([disabled]),textarea,select') ?? box).focus();
    }, 30);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      clearTimeout(t);
      openDialogs.splice(openDialogs.indexOf(me), 1);
      if (!openDialogs.length) document.body.style.overflow = '';
      prev?.focus();
    };
  }, [open]);
  return ref;
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useDialog(open, onClose);
  const titleId = useId();
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-0 sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cx(
          'flex max-h-[92vh] w-full flex-col rounded-t-2xl border border-line bg-white shadow-paper sm:rounded-2xl',
          wide ? 'sm:max-w-3xl' : 'sm:max-w-lg',
        )}
      >
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
          <h2 id={titleId} className="text-lg font-semibold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-ink-500 hover:bg-ink-100 hover:text-ink"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-ink-100 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

/* In-page confirmation (no browser dialogs). */
export function useConfirm() {
  const [state, setState] = useState<{
    title: string;
    body: ReactNode;
    confirm: string;
    danger: boolean;
    resolve: (v: boolean) => void;
  } | null>(null);
  const confirm = useCallback(
    (title: string, body: ReactNode, opts: { confirm?: string; danger?: boolean } = {}) =>
      new Promise<boolean>((resolve) =>
        setState({ title, body, confirm: opts.confirm ?? 'Confirm', danger: !!opts.danger, resolve }),
      ),
    [],
  );
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  const dialog = (
    <Modal
      open={!!state}
      onClose={() => close(false)}
      title={state?.title ?? ''}
      footer={
        <>
          <Button variant="ghost" onClick={() => close(false)}>
            Cancel
          </Button>
          <Button variant={state?.danger ? 'danger' : 'primary'} onClick={() => close(true)}>
            {state?.confirm}
          </Button>
        </>
      }
    >
      <div className="text-[15px] text-ink-600">{state?.body}</div>
    </Modal>
  );
  return { confirm, dialog };
}

/* Toasts */
type Toast = { id: number; text: string; tone: 'ok' | 'bad' | 'info' };
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, text, tone }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 6000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div
        className="pointer-events-none fixed bottom-4 left-1/2 z-[60] flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 flex-col gap-2"
        aria-live="polite"
      >
        {items.map((t) => {
          const Icon = t.tone === 'bad' ? XCircle : t.tone === 'info' ? Info : CheckCircle2;
          return (
            <div
              key={t.id}
              className="pointer-events-auto flex items-center gap-2.5 rounded-xl bg-ink px-4 py-3 text-sm font-medium text-white shadow-paper"
            >
              <Icon
                className={cx(
                  'h-4 w-4 flex-none',
                  t.tone === 'bad' ? 'text-red-400' : t.tone === 'info' ? 'text-white/70' : 'text-green-400',
                )}
                aria-hidden
              />
              {t.text}
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/* Data loading hook */
/** Shown instead of a page that could not be loaded. */
export function LoadError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="my-6 space-y-4">
      <ErrorAlert error={error ?? 'This could not be loaded.'} />
      <Button variant="secondary" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    fn()
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { data, error, loading, reload: () => setN((x) => x + 1), setData };
}

export function Pagination({
  page,
  pages,
  onPage,
}: {
  page: number;
  pages: number;
  onPage: (p: number) => void;
}) {
  if (pages <= 1) return null;
  return (
    <nav className="mt-6 flex items-center justify-center gap-2" aria-label="Pagination">
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <span className="px-2 text-sm text-ink-500">
        Page {page} of {pages}
      </span>
      <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </nav>
  );
}
