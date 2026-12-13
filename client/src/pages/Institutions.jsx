import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getInstitutions } from '../api';
import { useAuth } from '../context/AuthContext';
import { PageHeader, Card, CardBody, Button, EmptyState, SkeletonCard } from '../components/ui';
import { Building2, Search, Plus } from 'lucide-react';

export default function Institutions() {
  const { user } = useAuth();
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const t = setTimeout(() => {
      setLoading(true);
      getInstitutions(search ? { search } : {})
        .then((r) => { setRows(r.data); setError(''); })
        .catch((err) => setError(err.response?.data?.message || 'Could not load institutions.'))
        .finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  return (
    <div>
      <PageHeader
        title="Institution Directory"
        subtitle="AICTE-registered institutions and their case history"
        breadcrumbs={[{ label: 'Home', to: '/dashboard' }, { label: 'Institutions' }]}
        actions={user?.role === 'admin' && (
          <Link to="/admin/institutions"><Button><Plus size={15} /> Add institution</Button></Link>
        )}
      />

      <div className="relative mb-3 max-w-md">
        <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gov-muted" />
        <input value={search} onChange={(e) => setSearch(e.target.value)}
          aria-label="Search institutions" placeholder="Search by name or AICTE permanent ID"
          className="w-full rounded-btn border border-gov-line py-2 pl-8 pr-3 text-sm focus:border-gov-blue focus:outline-none focus:ring-1 focus:ring-gov-blue" />
      </div>

      {error && <p className="mb-3 border-l-4 border-gov-red bg-[#fdecec] px-3 py-2 text-sm text-gov-red">{error}</p>}

      {loading ? <SkeletonCard /> : rows.length === 0 ? (
        <EmptyState icon={Building2} title="No institutions found" message="Try a different search term." />
      ) : (
        <div className="overflow-x-auto border border-gov-line bg-white">
          <table className="gov-table">
            <thead>
              <tr><th>Institution</th><th>AICTE permanent ID</th><th>Region</th><th>State</th><th>Type</th><th>Cases</th></tr>
            </thead>
            <tbody>
              {rows.map((i) => (
                <tr key={i.id}>
                  <td><Link to={`/institutions/${i.id}`} className="gov-link-plain font-medium">{i.name}</Link></td>
                  <td>{i.aicte_id}</td>
                  <td>{i.region || '—'}</td>
                  <td>{i.state || '—'}</td>
                  <td>{i.type || '—'}</td>
                  <td><Link to={`/institutions/${i.id}`} className="gov-link-plain text-xs">View profile</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-xs text-gov-muted">Showing up to 50 institutions matching your search.</p>
    </div>
  );
}
