/**
 * Normaliza un número mexicano a formato 52XXXXXXXXXX (12 dígitos).
 * Acepta: 5512345678, +52 55 1234 5678, 525512345678, 5215512345678, 0445512345678.
 * Devuelve null si no parece un número mexicano válido.
 */
export function normalizeMxPhone(input: string): string | null {
  if (typeof input !== 'string') return null;
  let d = input.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 13 && d.startsWith('044')) d = d.slice(3);
  if (d.length === 13 && d.startsWith('045')) d = d.slice(3);
  if (d.length === 13 && d.startsWith('521')) d = '52' + d.slice(3);
  if (d.length === 10) d = '52' + d;
  if (d.length !== 12 || !d.startsWith('52')) return null;
  if (d[2] === '0') return null; // las ladas no empiezan con 0
  return d;
}
