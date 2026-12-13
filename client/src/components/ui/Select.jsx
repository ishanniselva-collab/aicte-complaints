export default function Select({ label, children, hint, required, className = '', ...props }) {
  return (
    <label className="block">
      {label && (
        <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gov-muted">
          {label}{required && <span className="text-gov-red"> *</span>}
        </span>
      )}
      <select
        className={`w-full rounded-btn border border-gov-line bg-white px-3 py-2 text-sm text-gov-ink focus:border-gov-blue focus:outline-none focus:ring-1 focus:ring-gov-blue ${className}`}
        {...props}
      >
        {children}
      </select>
      {hint && <span className="mt-1 block text-xs text-gov-muted">{hint}</span>}
    </label>
  );
}
