export function formatCurrency(amount: number, currency = 'NGN'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat(currency === 'NGN' ? 'en-NG' : 'en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(safe);
  } catch {
    return `${currency} ${safe.toLocaleString()}`;
  }
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatTimeAgo(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)}d ago`;
  return formatShortDate(iso);
}

export function formatMessageStatus(status: string, readStatusAvailable?: boolean, isSimulated?: boolean): string {
  const baseMap: Record<string, string> = {
    draft: 'Draft',
    awaiting_approval: 'Awaiting approval',
    queued: 'Queued',
    submitted: 'Submitted',
    sent: 'Sent',
    delivered: readStatusAvailable === false ? 'Delivered · Read status unavailable' : 'Delivered',
    read: 'Read',
    failed: 'Failed',
    undeliverable: 'Undeliverable',
    cancelled: 'Cancelled',
  };
  const label = baseMap[status] || status;
  return isSimulated ? `${label} (Demo)` : label;
}

export function formatConsentLabel(status: string): string {
  switch (status) {
    case 'opted_in':
      return 'Opted in';
    case 'opted_out':
      return 'Opted out';
    case 'pending':
      return 'Pending verification';
    default:
      return 'Not recorded';
  }
}

export function leadTemperature(score: number): { label: string; colorClass: string } {
  if (score >= 70) return { label: 'Hot', colorClass: 'text-rose-600 dark:text-rose-400' };
  if (score >= 40) return { label: 'Warm', colorClass: 'text-amber-600 dark:text-amber-400' };
  return { label: 'Cool', colorClass: 'text-slate-500 dark:text-slate-400' };
}

export function titleCase(str: string): string {
  return str
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const escape = (val: string | number | null | undefined) => {
    const s = String(val ?? '');
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
