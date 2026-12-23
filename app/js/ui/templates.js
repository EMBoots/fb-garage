// Note templates (request 54): a few ready-made pages to start a note from, plus any note of yours tagged #template. They're
// offered on an empty note (ui/notes.js) and in the / menu (ui/noteeditor.js). {{date}}, {{car}} and {{odometer}} are filled in.
import { milesOf } from '../num.js';
import { car, ws } from '../main.js';

const BUILT_IN = [
  { name: 'Job write-up', words: 'job work repair writeup log', body: `## The job
- **Date:** {{date}}
- **Odometer:** {{odometer}}
- **Time it took:**

## What I did
1.

## Parts and supplies
| Part | Part # | Price |
| --- | --- | --- |
|  |  |  |

## Torque specs used
-

> [!tip]
> Next time: ` },
  { name: 'Diagnosis log', words: 'diagnose troubleshoot problem symptom codes', body: `## Symptom
What it does, and when (cold or hot, speed, weather):

## Codes
-

## Checks
- [ ]
- [ ]

## What I found

## The fix` },
  { name: 'Parts run', words: 'shopping store buy list errand', body: `## Parts run · {{date}}
- [ ]
- [ ]

> [!info]
> Bring the old part along to match it.` },
  { name: 'Road test', words: 'drive test check shakedown', body: `## Road test · {{date}} · {{odometer}}
- [ ] Cold start
- [ ] Idle
- [ ] Brakes: pull, noise, pedal feel
- [ ] Steering: pull, play
- [ ] Shifts
- [ ] Noises over bumps
- [ ] Gauges and warning lights

## Notes
` },
];

const odo = () => { const n = milesOf(car?.mileage); return n ? `${n.toLocaleString()} mi` : ''; };

/** a template's text with today's date, the car and its odometer filled in */
export function fill(body) {
  const date = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  return body.replace(/\{\{\s*date\s*\}\}/gi, date).replace(/\{\{\s*car\s*\}\}/gi, car?.name || '').replace(/\{\{\s*odometer\s*\}\}/gi, odo());
}
const isTemplate = (n) => (n.tags || []).some(t => t.toLowerCase() === 'template') || /(^|\s)#template\b/i.test(n.body || '');

/** [{ name, words, body, own?, id? }]: the built-in ones, then notes tagged #template (without the tag) */
export function templates() {
  const own = (ws?.notes || []).filter(isTemplate).map(n => ({ name: n.title || 'Untitled template', words: 'template', own: true, id: n.id,
    body: String(n.body || '').replace(/(^|[ \t])#template\b[ \t]*/gi, '$1').replace(/\n{3,}/g, '\n\n').trim() }));
  return [...BUILT_IN, ...own];
}
/** the note title a template gives an untitled note */
export const titleFor = (t) => `${t.name} · ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
