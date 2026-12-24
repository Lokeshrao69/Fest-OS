import { SINGLE_ENTRY_PASSES, SINGLE_ENTRY_ZONES, ZONE_LABEL } from '@festos/shared';
import { Download } from 'lucide-react';
import { dayShort, title } from '@/lib/format';
import type { Pass } from '@/lib/types';
import { Mark } from './brand';
import { Qr } from './Qr';
import { Button, clsx, Status } from './ui';

const BAND: Record<Pass['passType'], string> = { attendee: 'bg-[#4a3aff] text-white', vip: 'bg-[#e9a81c] text-[#14162e]', performer: 'bg-[#b5341f] text-white', speaker: 'bg-[#0b7d70] text-white', vendor: 'bg-[#8a4b12] text-white', volunteer: 'bg-[#155c2f] text-white', organiser: 'bg-[#14162e] text-white' };
/** Always light, like a printed lanyard card, so the QR keeps full contrast in dark mode. */
export function PassCard({ pass }: { pass: Pass }) {
  const once = SINGLE_ENTRY_PASSES.includes(pass.passType) ? pass.zones.filter((z) => SINGLE_ENTRY_ZONES.includes(z)).map((z) => ZONE_LABEL[z]) : [];
  return <div className="mx-auto max-w-sm"><article aria-label={`${title(pass.passType)} pass for ${pass.holderName}`} className="overflow-hidden rounded-2xl border border-[#ddd5c4] bg-[#fffdf8] text-[#14162e]"><div className={clsx('relative px-5 pt-3 pb-5', BAND[pass.passType])}><div className="mx-auto mb-3 h-2 w-14 rounded-full bg-black/25" /><div className="flex items-start justify-between"><div><p className="font-display text-3xl leading-none font-extrabold">{pass.festivalName}</p><p className="mt-1.5 text-sm opacity-90">{dayShort(pass.startsOn)} to {dayShort(pass.endsOn)}</p></div><Mark size={34} /></div></div>
    <div className="h-3.5 bg-[radial-gradient(circle_4px_at_center,#ddd5c4_98%,transparent)] bg-[length:14px_14px]" />
    <div className="px-5 pb-5 text-center"><p className="font-display text-2xl leading-tight font-bold">{pass.holderName}</p><p className="mt-0.5 font-medium">{title(pass.passType)}</p><div className="my-4 grid place-items-center">{pass.credential && pass.status !== 'expired' ? <Qr value={pass.credential} label="Pass QR code" size={228} /> : <div className="grid size-[228px] place-items-center rounded-lg bg-[#eee8db] p-6 font-medium">This pass is {pass.status}. Visit the help desk.</div>}</div><p className="font-mono text-sm">{pass.serial}</p>
      <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-dashed border-[#b9b09c] pt-4 text-left text-sm"><div><dt className="text-[#62647b]">Can enter</dt><dd><ul className="font-medium">{pass.zones.map((z) => <li key={z}>{ZONE_LABEL[z]}{pass.usedToday.includes(z) && <span className="block font-normal text-[#62647b]">Used today</span>}</li>)}</ul></dd></div><div><dt className="text-[#62647b]">Status</dt><dd data-theme="light"><Status value={pass.status} /></dd></div></dl></div></article>
    {pass.inside && <p className="mt-3 text-center text-ink-2">Checked in at {pass.inside}</p>}
    <p className="no-print mt-3 text-center text-sm text-ink-2">One QR for the whole fest. {once.length > 0 && <>You can enter {new Intl.ListFormat('en-GB').format(once)} once a day, so go in when you plan to stay. </>}The festival office can see the time and place of each scan.</p>
    <div className="no-print mt-4 flex flex-wrap justify-center gap-2"><Button tone="plain" onClick={() => window.print()}><Download className="size-4" />Print or save as PDF</Button>{pass.credential && <details className="w-full text-center"><summary className="py-2 text-sm text-ink-2">No scanner? Show the code as text</summary><code data-testid="pass-code" className="block rounded-lg bg-sunken p-3 text-xs break-all select-all">{pass.credential}</code></details>}</div></div>;
}
