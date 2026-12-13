export default function DataTable({ columns, data, emptyTitle = 'No records', emptyMessage, pageSize = 20 }) {
  if (!data || data.length === 0) {
    return (
      <div className="border border-gov-line bg-white px-4 py-10 text-center">
        <p className="text-sm font-semibold text-gov-navy">{emptyTitle}</p>
        {emptyMessage && <p className="mt-1 text-sm text-gov-muted">{emptyMessage}</p>}
      </div>
    );
  }
  const rows = data.slice(0, pageSize);
  return (
    <div className="overflow-x-auto border border-gov-line bg-white">
      <table className="gov-table">
        <thead>
          <tr>
            {columns.map((c) => <th key={c.key}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.id ?? i}>
              {columns.map((c) => (
                <td key={c.key}>{c.render ? c.render(row) : row[c.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {data.length > pageSize && (
        <p className="border-t border-gov-line px-3 py-2 text-xs text-gov-muted">
          Showing first {pageSize} of {data.length} rows. Export for the full list.
        </p>
      )}
    </div>
  );
}
