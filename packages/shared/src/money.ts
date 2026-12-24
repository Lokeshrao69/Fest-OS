/** Money is always an integer number of paise. These helpers are the only place rupees appear. */
export function rupeesToPaise(input: string | number): number {
  const text = String(input).trim();
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(text)) throw new RangeError('Enter an amount like 250 or 250.50');
  const [whole, frac = ''] = text.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}
export function formatPaise(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(paise));
  const whole = Math.floor(abs / 100).toLocaleString('en-IN');
  const frac = abs % 100;
  return `${sign}₹${whole}${frac ? `.${String(frac).padStart(2, '0')}` : ''}`;
}
export function cartTotal(lines: { pricePaise: number; quantity: number }[]): number {
  let total = 0;
  for (const l of lines) {
    if (!Number.isSafeInteger(l.pricePaise) || !Number.isSafeInteger(l.quantity) || l.pricePaise <= 0 || l.quantity <= 0)
      throw new RangeError('Invalid order line');
    total += l.pricePaise * l.quantity;
  }
  if (!Number.isSafeInteger(total)) throw new RangeError('Order total too large');
  return total;
}
