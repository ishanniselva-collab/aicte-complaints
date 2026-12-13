export default function Button({
  children, variant = 'primary', size = 'md', className = '', type = 'button', ...props
}) {
  const variants = {
    primary: 'bg-gov-blue text-white border border-gov-blue hover:bg-gov-navy2 disabled:bg-[#8ba7c6] disabled:border-[#8ba7c6]',
    secondary: 'bg-white text-gov-blue border border-gov-blue hover:bg-gov-sky disabled:text-[#8ba7c6] disabled:border-[#c6d3e2]',
    ghost: 'bg-transparent text-gov-muted border border-transparent hover:bg-gov-mist hover:text-gov-navy',
    danger: 'bg-gov-red text-white border border-gov-red hover:bg-[#7f1a1a]',
  };
  const sizes = {
    sm: 'text-xs px-2.5 py-1.5',
    md: 'text-sm px-3.5 py-2',
    lg: 'text-sm px-5 py-2.5',
  };
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-1.5 rounded-btn font-medium transition-colors disabled:cursor-not-allowed ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
