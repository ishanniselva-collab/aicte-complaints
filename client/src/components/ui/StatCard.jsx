export default function StatCard({ label, value, icon: Icon, hint, tone = 'blue', active, onClick }) {
  const tones = {
    blue: 'border-l-gov-blue',
    amber: 'border-l-gov-amber',
    red: 'border-l-gov-red',
    green: 'border-l-gov-green',
    purple: 'border-l-[#4b3f86]',
  };
  const Wrapper = onClick ? 'button' : 'div';
  return (
    <Wrapper
      onClick={onClick}
      className={`w-full border border-gov-line border-l-4 bg-white px-3 py-2.5 text-left shadow-card transition-colors ${tones[tone] || tones.blue} ${onClick ? 'hover:bg-gov-sky' : ''} ${active ? 'bg-gov-sky ring-1 ring-gov-blue' : ''}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-gov-muted">{label}</span>
        {Icon && <Icon size={15} className="text-[#8ba7c6]" />}
      </div>
      <p className="mt-1 text-2xl font-semibold leading-none text-gov-navy">{value}</p>
      {hint && <p className="mt-1 text-[11px] text-gov-muted">{hint}</p>}
    </Wrapper>
  );
}
