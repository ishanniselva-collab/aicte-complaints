import { STATUS_COLORS, STATUS_LABELS } from '../constants';

export default function StatusBadge({ status, className = '' }) {
  const c = STATUS_COLORS[status] || { bg: 'bg-gov-mist', text: 'text-gov-muted', dot: 'bg-gov-muted', border: 'border-gov-line' };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${c.bg} ${c.text} ${c.border} ${className}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${c.dot}`} />
      {STATUS_LABELS[status] || status}
    </span>
  );
}
