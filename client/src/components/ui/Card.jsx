export function Card({ children, className = '', ...props }) {
  return (
    <section className={`bg-white border border-gov-line rounded-card shadow-card ${className}`} {...props}>
      {children}
    </section>
  );
}

export function CardHeader({ children, action, className = '' }) {
  return (
    <header className={`flex items-center justify-between gap-3 border-b border-gov-line px-4 py-3 ${className}`}>
      <div className="gov-section-title">{children}</div>
      {action}
    </header>
  );
}

export function CardBody({ children, className = '' }) {
  return <div className={`px-4 py-4 ${className}`}>{children}</div>;
}

export default Card;
