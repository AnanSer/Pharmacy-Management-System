const base = (import.meta.env.VITE_API_URL || '').replace(/\/$/,'');
const api = base + '/api';

export async function request(path, options = {}) {
  const { token, body, key, method = 'GET', download } = options;
  const response = await fetch(api + path, {
    method,
    headers: {
      ...(token && { Authorization: 'Bearer ' + token }),
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(key && { 'Idempotency-Key': key })
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (download && response.ok) {
    const url = URL.createObjectURL(await response.blob());
    const link = Object.assign(document.createElement('a'), { href:url,download });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
    return;
  }
  if (response.status === 204) return;
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || 'The API is unavailable. Check the connection and try again.');
    error.status = response.status;
    if (Array.isArray(result.details) && result.details[0]?.message) {
      error.message += ' ' + result.details[0].message;
    }
    throw error;
  }
  return result;
}

export function money(value, currency = 'ETB') {
  const amount = Number(value) / 100;
  const formatted = new Intl.NumberFormat('en-ET',{ minimumFractionDigits:2,maximumFractionDigits:2 }).format(amount);
  return currency === 'ETB' ? `Br ${formatted}` : `${currency} ${formatted}`;
}

export function minor(value) {
  if (!/^-?\d+(\.\d{1,2})?$/.test(String(value))) throw new Error('Use a monetary amount with up to two decimal places.');
  return Math.round(Number(value) * 100);
}

export function prettyDate(value, options = { day:'numeric',month:'short',year:'numeric' }) {
  return value ? new Intl.DateTimeFormat('en-GB',{ ...options,timeZone:'UTC' }).format(new Date(value)) : '—';
}

export function clockTime(value, timezone) {
  return new Intl.DateTimeFormat('en-GB',{ hour:'2-digit',minute:'2-digit',timeZone:timezone }).format(new Date(value));
}

export const sum = (rows, key) => rows.reduce((total,row) => total + Number(row[key]),0);
export const title = value => value ? value.replaceAll('_',' ').replace(/^./, first => first.toUpperCase()) : '';
export const receiptNo = value => 'RX-' + String(value).padStart(5,'0');
export const count = value => Number(value).toLocaleString('en-ET');
