const TONES = {
  blue: 'bg-gov-sky text-gov-blue border-[#b8cde6]',
  green: 'bg-[#eaf5ef] text-gov-green border-[#b6d8c5]',
  red: 'bg-[#fdecec] text-gov-red border-[#e8b6b6]',
  amber: 'bg-[#fdf5e6] text-gov-amber border-[#e6cfa3]',
  orange: 'bg-[#fdf1e6] text-[#9a4a00] border-[#e8c7a3]',
  purple: 'bg-[#f0eef8] text-[#4b3f86] border-[#cfc7e6]',
  gray: 'bg-gov-mist text-gov-muted border-gov-line',
};

export default function Badge({ children, color = 'gray', className = '' }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${TONES[color] || TONES.gray} ${className}`}>
      {children}
    </span>
  );
}
