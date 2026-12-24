import { Camera, CameraOff } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { Button, Field, Input } from './ui';

export function Qr({ value, label, size = 240 }: { value: string; label: string; size?: number }) {
  const [svg, setSvg] = useState('');
  useEffect(() => { let on = true; void QRCode.toString(value, { type: 'svg', margin: 2, errorCorrectionLevel: 'M', color: { dark: '#14162e', light: '#ffffff' } }).then((s) => { if (on) setSvg(s); }); return () => { on = false; }; }, [value]);
  return <div role="img" aria-label={label} data-qr={label} style={{ width: size, height: size }} className="max-w-full shrink-0 overflow-hidden rounded-lg bg-white" dangerouslySetInnerHTML={{ __html: svg }} />;
}
/** The camera starts only when asked. Typing or pasting the code always works, for desktops and denied permissions. */
export function Scanner({ onCode, label, placeholder, disabled }: { onCode: (code: string) => void; label: string; placeholder?: string; disabled?: boolean }) {
  const video = useRef<HTMLVideoElement>(null); const handler = useRef(onCode); const [on, setOn] = useState(false); const [error, setError] = useState(''); const [text, setText] = useState('');
  useEffect(() => { handler.current = onCode; });
  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | undefined; let frame = 0; let stopped = false; let last = ''; let lastAt = 0; let tickAt = 0; const canvas = document.createElement('canvas');
    void (async () => {
      try {
        if (!navigator.mediaDevices) throw new Error('insecure');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        const { default: jsQR } = await import('jsqr'); const v = video.current!; v.srcObject = stream; await v.play();
        const loop = (now: number) => {
          if (stopped) return; frame = requestAnimationFrame(loop);
          if (now - tickAt < 120 || v.readyState < 2) return; tickAt = now;
          const scale = Math.min(1, 640 / v.videoWidth); canvas.width = v.videoWidth * scale; canvas.height = v.videoHeight * scale; const g = canvas.getContext('2d', { willReadFrequently: true })!; g.drawImage(v, 0, 0, canvas.width, canvas.height);
          const hit = jsQR(g.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data;
          if (hit && (hit !== last || now - lastAt > 3000)) { last = hit; lastAt = now; navigator.vibrate?.(40); handler.current(hit); }
        };
        frame = requestAnimationFrame(loop);
      } catch (e) { setOn(false); setError((e as Error).name === 'NotAllowedError' ? 'Camera permission was refused. Enter the code instead.' : (e as Error).message === 'insecure' ? 'The camera needs HTTPS. Enter the code instead.' : 'No usable camera was found. Enter the code instead.'); }
    })();
    return () => { stopped = true; cancelAnimationFrame(frame); stream?.getTracks().forEach((t) => t.stop()); };
  }, [on]);
  return <div className="space-y-3">
    {on ? <div className="relative overflow-hidden rounded-xl bg-night"><video ref={video} muted playsInline className="aspect-square max-h-[50dvh] w-full object-cover" /><div className="pointer-events-none absolute inset-[18%] rounded-2xl border-4 border-white/85" /><Button tone="plain" size="sm" className="absolute right-3 bottom-3" onClick={() => setOn(false)}><CameraOff className="size-4" />Stop camera</Button></div>
      : <Button tone="plain" size="lg" className="w-full" disabled={disabled} onClick={() => { setError(''); setOn(true); }}><Camera className="size-5" />Scan with camera</Button>}
    {error && <p role="alert" className="text-sm text-bad">{error}</p>}
    <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onCode(text.trim()); setText(''); } }}><Field label={label} className="min-w-0 flex-1"><Input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} autoComplete="off" spellCheck={false} disabled={disabled} className="font-mono text-sm" /></Field><Button type="submit" disabled={disabled || !text.trim()}>Submit</Button></form>
  </div>;
}
