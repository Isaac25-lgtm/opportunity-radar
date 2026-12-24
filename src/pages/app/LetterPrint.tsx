import { Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { letterName } from '../../../shared/letter';
import { Button, ErrorAlert, Spinner } from '../../components/ui';
import { LetterDocument, PlainPageStyle } from '../../cv/plain';
import { api } from '../../lib/api';
import { letterLabel, type Letter } from './CoverLetter';

/** Print-ready A4 letter with page numbers. */
export default function LetterPrint() {
  const { id } = useParams();
  const [letter, setLetter] = useState<Letter | null>(null);
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    api
      .get<{ letters: Letter[] }>('/cover-letters')
      .then((r) => {
        if (!active) return;
        const found = r.letters.find((x) => x.id === id);
        if (!found) throw new Error('Cover letter not found.');
        setLetter(found);
        document.title = [letterName(found.body), letterLabel(found.title)].filter(Boolean).join(' — ');
        timer = setTimeout(() => window.print(), 700);
      })
      .catch((e) => active && setErr(e));
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [id]);
  if (err)
    return (
      <div className="p-6">
        <ErrorAlert error={err} />
      </div>
    );
  if (!letter) return <Spinner className="min-h-screen" />;
  return (
    <main id="main" tabIndex={-1} className="min-h-screen bg-ink-100 py-6 print:bg-white print:py-0">
      <PlainPageStyle name={letterName(letter.body)} label={letterLabel(letter.title)} />
      <div className="no-print mx-auto mb-4 flex max-w-[794px] flex-wrap items-center gap-3 justify-between px-2">
        <p className="text-sm text-ink-600">
          In the print dialog choose <strong>Save as PDF</strong> and paper size A4.
        </p>
        <Button onClick={() => window.print()}>
          <Printer className="h-4 w-4" /> Print / Save PDF
        </Button>
      </div>
      {/* The sheet keeps its real width; on a small screen only the sheet scrolls sideways. */}
      <div
        className="overflow-x-auto print:overflow-visible"
        role="region"
        aria-label="Your letter"
        tabIndex={0}
      >
        <div className="mx-auto w-[794px] shadow-paper print:w-auto print:shadow-none">
          <LetterDocument body={letter.body} />
        </div>
      </div>
    </main>
  );
}
