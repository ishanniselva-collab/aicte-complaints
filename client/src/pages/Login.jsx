import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Button, Input } from '../components/ui';
import { ShieldCheck } from 'lucide-react';

export default function Login() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  if (user) return <Navigate to="/dashboard" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.email || !form.password) return setError('Enter your official email and password.');
    setLoading(true);
    try {
      await login(form.email, form.password);
      navigate('/dashboard');
    } catch (err) {
      setError(err.response?.data?.message || 'Sign in failed. Check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-gov-mist">
      <div className="bg-gov-navy text-white">
        <div className="gov-container flex h-8 items-center justify-between text-[11px]">
          <p>भारत सरकार &nbsp;|&nbsp; Government of India</p>
          <p className="hidden sm:block">Ministry of Education</p>
        </div>
      </div>

      <div className="gov-container flex flex-1 items-center justify-center py-10">
        <div className="grid w-full max-w-4xl overflow-hidden border border-gov-line bg-white shadow-panel md:grid-cols-2">
          <div className="bg-gov-blue px-6 py-8 text-white">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full border-2 border-white/70 text-lg font-bold">
              AICTE
            </div>
            <h1 className="text-xl font-semibold leading-snug text-white">
              Grievance &amp; Case Monitoring Portal
            </h1>
            <p className="mt-1 text-sm text-white/85">All India Council for Technical Education</p>
            <ul className="mt-6 space-y-2 text-sm text-white/90">
              <li>· Institution-wise consolidated case register</li>
              <li>· RB and PGRC coordination on overlapping cases</li>
              <li>· Deadline monitoring and escalation</li>
              <li>· Status-wise reporting for management</li>
            </ul>
            <p className="mt-8 flex items-start gap-2 border-t border-white/25 pt-4 text-xs text-white/80">
              <ShieldCheck size={16} className="mt-0.5 shrink-0" />
              Access is restricted to authorised AICTE officers. All actions are recorded in the case audit trail.
            </p>
          </div>

          <form onSubmit={submit} className="px-6 py-8">
            <h2 className="text-lg font-semibold text-gov-navy">Officer sign in</h2>
            <p className="mb-5 text-sm text-gov-muted">Use the email address issued to you by AICTE.</p>

            {error && (
              <p className="mb-4 border-l-4 border-gov-red bg-[#fdecec] px-3 py-2 text-sm text-gov-red">{error}</p>
            )}

            <div className="space-y-4">
              <Input
                label="Official email"
                type="email"
                autoComplete="username"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                required
              />
              <Input
                label="Password"
                type="password"
                autoComplete="current-password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                required
              />
              <Button type="submit" size="lg" className="w-full" disabled={loading}>
                {loading ? 'Signing in...' : 'Sign in'}
              </Button>
            </div>

            <p className="mt-6 border-t border-gov-line pt-4 text-xs text-gov-muted">
              Forgot your password? Contact the AICTE system administrator. Do not share credentials.
            </p>
          </form>
        </div>
      </div>

      <div className="border-t border-gov-line bg-white py-3">
        <div className="gov-container text-[11px] text-gov-muted">
          Content owned by AICTE · For official use only
        </div>
      </div>
    </div>
  );
}
