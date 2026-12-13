export default function Input({ label, hint, error, required, className = '', ...props }) {
  return (
    <label className="block">
      {label && (
        <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gov-muted">
          {label}{required && <span className="text-gov-red"> *</span>}
        </span>
      )}
      <input
        className={`w-full rounded-btn border bg-white px-3 py-2 text-sm text-gov-ink placeholder:text-[#93a1b1] focus:border-gov-blue focus:outline-none focus:ring-1 focus:ring-gov-blue ${error ? 'border-gov-red' : 'border-gov-line'} ${className}`}
        {...props}
      />
      {hint && !error && <span className="mt-1 block text-xs text-gov-muted">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-gov-red">{error}</span>}
    </label>
  );
}
