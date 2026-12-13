import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

export default function PageHeader({ title, subtitle, breadcrumbs, actions }) {
  return (
    <div className="mb-4">
      {breadcrumbs?.length > 0 && (
        <nav aria-label="Breadcrumb" className="mb-2 flex flex-wrap items-center gap-1 text-xs text-gov-muted">
          {breadcrumbs.map((b, i) => (
            <span key={i} className="flex items-center gap-1">
              {b.to ? <Link to={b.to} className="gov-link-plain">{b.label}</Link> : <span>{b.label}</span>}
              {i < breadcrumbs.length - 1 && <ChevronRight size={12} className="text-[#9aa8b7]" />}
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b-2 border-gov-blue pb-2">
        <div>
          <h1 className="text-xl font-semibold text-gov-navy">{title}</h1>
          {subtitle && <p className="mt-0.5 text-sm text-gov-muted">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
