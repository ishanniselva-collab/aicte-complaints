export default function Tabs({ tabs, active, onChange }) {
  return (
    <div className="border-b border-gov-line">
      <div className="flex flex-wrap gap-1" role="tablist">
        {tabs.map((t, i) => {
          const isActive = active === undefined ? i === 0 : active === i;
          return (
            <button
              key={t.label}
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange?.(i)}
              className={`-mb-px border-b-2 px-3.5 py-2 text-sm font-medium transition-colors ${
                isActive
                  ? 'border-gov-blue bg-white text-gov-blue'
                  : 'border-transparent text-gov-muted hover:text-gov-navy'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
