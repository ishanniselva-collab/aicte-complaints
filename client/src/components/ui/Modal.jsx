import { useEffect } from 'react';
import { X } from 'lucide-react';

export default function Modal({ open, onClose, title, children, footer, width = 'max-w-lg' }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4">
      <div className={`mt-16 w-full ${width} border border-gov-line bg-white shadow-panel`} role="dialog" aria-modal="true">
        <div className="flex items-center justify-between border-b border-gov-line bg-gov-sky px-4 py-2.5">
          <h2 className="text-sm font-semibold text-gov-navy">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="text-gov-muted hover:text-gov-navy">
            <X size={16} />
          </button>
        </div>
        <div className="px-4 py-4 text-sm">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-gov-line bg-gov-mist px-4 py-3">{footer}</div>}
      </div>
    </div>
  );
}
