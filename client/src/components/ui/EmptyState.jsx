export default function EmptyState({ icon: Icon, title, message, action }) {
  return (
    <div className="border border-dashed border-gov-line bg-white px-6 py-12 text-center">
      {Icon && <Icon size={28} className="mx-auto mb-3 text-[#9aa8b7]" />}
      <p className="font-semibold text-gov-navy">{title}</p>
      {message && <p className="mx-auto mt-1 max-w-md text-sm text-gov-muted">{message}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
