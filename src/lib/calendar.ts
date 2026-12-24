import { downloadBlob } from './format';

const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
const esc = (s: string) => s.replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
/** Lines may be at most 75 bytes; longer ones continue on the next line after a space. */
const fold = (l: string) => {
  const out: string[] = [];
  for (let c = Array.from(l); c.length; c = c.slice(60)) out.push(c.slice(0, 60).join(''));
  return out.join('\r\n ');
};

/** A calendar event for a deadline, with reminders three days and one day before. */
export function deadlineIcs(o: {
  id: string;
  title: string;
  deadline: string;
  details: string;
  url: string;
}) {
  const end = new Date(o.deadline);
  const start = new Date(end.getTime() - 30 * 60_000);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Opportunity Radar//Deadlines//EN',
    'BEGIN:VEVENT',
    // The same id every time, so adding it again after an extension updates the event.
    `UID:${o.id}@opportunity-radar`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(`Deadline: ${o.title}`)}`,
    `DESCRIPTION:${esc(`${o.details}\n${o.url}`)}`,
    ...['-P3D', '-P1D'].flatMap((t) => [
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${esc(o.title)}`,
      `TRIGGER:${t}`,
      'END:VALARM',
    ]),
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .map(fold)
    .join('\r\n');
}

export function saveDeadline(o: Parameters<typeof deadlineIcs>[0]) {
  downloadBlob(new Blob([deadlineIcs(o)], { type: 'text/calendar' }), 'deadline.ics');
}
