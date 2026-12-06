import type { PaymentReceipt } from '../domain/models';
import { formatCop } from '../domain/money';
import { formatBogotaDateTime } from '../domain/bogota-date';

/** Ancho de una impresora térmica de 58 mm con la fuente A: 32 caracteres. */
const LINE_WIDTH = 32;

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

/** Las impresoras baratas no traen tildes en su tabla por defecto: se escribe sin diacríticos. */
function plain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7e]/g, '?');
}

function wrap(text: string): string[] {
  const words = plain(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > LINE_WIDTH) {
      if (current) lines.push(current);
      current = word.slice(0, LINE_WIDTH);
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function pair(label: string, value: string): string[] {
  const left = plain(label);
  const right = plain(value);
  if (left.length + right.length + 1 <= LINE_WIDTH) {
    return [left + ' '.repeat(LINE_WIDTH - left.length - right.length) + right];
  }
  return [left, ...wrap(right)];
}

/** Construye los bytes ESC/POS del recibo (RF-16 / RF-17). */
export function buildReceiptBytes(receipt: PaymentReceipt): Uint8Array {
  const bytes: number[] = [];
  const raw = (...values: number[]) => bytes.push(...values);
  const text = (value: string) => {
    for (const char of plain(value)) bytes.push(char.charCodeAt(0));
    bytes.push(LF);
  };
  const center = () => raw(ESC, 0x61, 1);
  const left = () => raw(ESC, 0x61, 0);
  const bold = (on: boolean) => raw(ESC, 0x45, on ? 1 : 0);
  const rule = () => text('-'.repeat(LINE_WIDTH));

  raw(ESC, 0x40); // inicializar
  center();
  bold(true);
  for (const line of wrap(receipt.businessName)) text(line);
  bold(false);
  text('RECIBO DE PAGO');
  text(receipt.receiptNumber);
  rule();
  left();
  for (const line of pair('Fecha', formatBogotaDateTime(receipt.paidAt))) text(line);
  for (const line of pair('Cliente', receipt.clientName)) text(line);
  for (const line of pair('Cuota', receipt.installmentLabel)) text(line);
  for (const line of pair('Medio', receipt.method)) text(line);
  for (const line of pair('Cobrador', receipt.collectorName)) text(line);
  rule();
  bold(true);
  for (const line of pair('VALOR', formatCop(receipt.amountCop))) text(line);
  bold(false);
  for (const line of pair('Saldo', formatCop(receipt.balanceCop))) text(line);
  rule();
  center();
  text('Gracias por su pago');
  text('Cobranzas - Arkatech Solutions');
  raw(LF, LF, LF); // avance de papel
  raw(GS, 0x56, 0x00); // corte (se ignora si la impresora no tiene cuchilla)

  return Uint8Array.from(bytes);
}
