import { useState, useEffect } from 'react';
import { getAllUsers, registerUser, updateUser, toggleUserActive, resetUserPassword } from '../api';
import { BUREAUS, REGIONS } from '../constants';
import { PageHeader, Button, Modal, Input, Select, DataTable, Badge } from '../components/ui';
import { SkeletonTable } from '../components/ui/LoadingSkeleton';
import toast from 'react-hot-toast';
import { Plus, Pencil, KeyRound, UserCheck, UserX, MoreHorizontal, Search } from 'lucide-react';
import { Menu, MenuButton, MenuItems, MenuItem, Transition } from '@headlessui/react';
import { Fragment } from 'react';

const ROLES = [
  { value: 'admin', label: 'Admin' },
  { value: 'rb_officer', label: 'RB Officer' },
  { value: 'pgrc_officer', label: 'PGRC Officer' },
  { value: 'bureau_officer', label: 'Bureau Officer' },
  { value: 'regional_officer', label: 'Regional Officer' },
  { value: 'senior_management', label: 'Senior Management' },
];

const initialForm = { name: '', email: '', password: '', role: 'rb_officer', bureau_cell: '', region: '' };

export default function UserManagement() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(initialForm);
  const [editingId, setEditingId] = useState(null);
  const [resetPwId, setResetPwId] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');

  useEffect(() => { loadUsers(); }, []);

  const loadUsers = async () => {
    try {
      const res = await getAllUsers();
      setUsers(res.data);
    } catch {
      toast.error('Failed to load users');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      if (editingId) {
        const { password, email, ...data } = form;
        await updateUser(editingId, data);
        toast.success('User updated');
      } else {
        if (!form.password || form.password.length < 6) {
          toast.error('Password must be at least 6 characters');
          return;
        }
        await registerUser(form);
        toast.success('User registered');
      }
      setShowForm(false);
      setEditingId(null);
      setForm(initialForm);
      loadUsers();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Operation failed');
    }
  };

  const handleEdit = (user) => {
    setForm({
      name: user.name, email: user.email, password: '',
      role: user.role, bureau_cell: user.bureau_cell || '', region: user.region || '',
    });
    setEditingId(user.id);
    setShowForm(true);
  };

  const handleToggle = async (id) => {
    try {
      await toggleUserActive(id);
      toast.success('User status updated');
      loadUsers();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to toggle user status');
    }
  };

  const handleResetPassword = async () => {
    try {
      await resetUserPassword(resetPwId, { password: newPassword });
      toast.success('Password reset successfully');
      setResetPwId(null);
      setNewPassword('');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Password reset failed');
    }
  };

  let filtered = filter === 'all' ? users : filter === 'active' ? users.filter((u) => u.is_active !== false) : users.filter((u) => u.is_active === false);
  if (search) {
    const q = search.toLowerCase();
    filtered = filtered.filter((u) => u.name?.toLowerCase().includes(q) || u.email?.toLowerCase().includes(q));
  }

  const activeCount = users.filter((u) => u.is_active !== false).length;
  const inactiveCount = users.filter((u) => u.is_active === false).length;

  const filters = [
    { key: 'all', label: 'All', count: users.length },
    { key: 'active', label: 'Active', count: activeCount },
    { key: 'inactive', label: 'Inactive', count: inactiveCount },
  ];

  const columns = [
    { key: 'name', label: 'Name', render: (r) => (
      <span className={`font-medium ${r.is_active === false ? 'text-slate-400' : 'text-slate-800'}`}>{r.name}</span>
    )},
    { key: 'email', label: 'Email', render: (r) => <span className="text-slate-500">{r.email}</span> },
    { key: 'role', label: 'Role', render: (r) => (
      <Badge color="indigo">{ROLES.find((rl) => rl.value === r.role)?.label || r.role}</Badge>
    )},
    { key: 'bureau_cell', label: 'Bureau', render: (r) => r.bureau_cell || '—' },
    { key: 'region', label: 'Region', render: (r) => r.region || '—' },
    { key: 'is_active', label: 'Status', render: (r) => (
      r.is_active === false
        ? <Badge color="red">Inactive</Badge>
        : <Badge color="green">Active</Badge>
    )},
    { key: 'created_at', label: 'Joined', render: (r) => (
      <span className="text-slate-400">{new Date(r.created_at).toLocaleDateString()}</span>
    )},
    { key: 'actions', label: '', sortable: false, render: (r) => (
      <Menu as="div" className="relative">
        <MenuButton className="p-1.5 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors">
          <MoreHorizontal size={16} />
        </MenuButton>
        <Transition
          as={Fragment}
          enter="transition ease-out duration-100"
          enterFrom="transform opacity-0 scale-95"
          enterTo="transform opacity-100 scale-100"
          leave="transition ease-in duration-75"
          leaveFrom="transform opacity-100 scale-100"
          leaveTo="transform opacity-0 scale-95"
        >
          <MenuItems className="absolute right-0 mt-1 w-44 bg-white rounded-lg border border-slate-200 shadow-modal z-10 overflow-hidden">
            <MenuItem>
              <button
                onClick={() => handleEdit(r)}
                className="flex items-center gap-2 w-full px-3 py-2 text-sm text-slate-700 data-[focus]:bg-slate-50"
              >
                <Pencil size={14} /> Edit
              </button>
            </MenuItem>
            <MenuItem>
              <button
                onClick={() => { setResetPwId(r.id); setNewPassword(''); }}
                className="flex items-center gap-2 w-full px-3 py-2 text-sm text-slate-700 data-[focus]:bg-slate-50"
              >
                <KeyRound size={14} /> Reset Password
              </button>
            </MenuItem>
            <MenuItem>
              <button
                onClick={() => handleToggle(r.id)}
                className={`flex items-center gap-2 w-full px-3 py-2 text-sm data-[focus]:bg-slate-50 ${
                  r.is_active === false ? 'text-emerald-600' : 'text-red-600'
                }`}
              >
                {r.is_active === false ? <><UserCheck size={14} /> Activate</> : <><UserX size={14} /> Deactivate</>}
              </button>
            </MenuItem>
          </MenuItems>
        </Transition>
      </Menu>
    )},
  ];

  return (
    <div className="max-w-6xl mx-auto animate-fade-in">
      <PageHeader
        title="User Management"
        subtitle={`${users.length} users registered`}
        actions={
          <Button onClick={() => { setShowForm(true); setEditingId(null); setForm(initialForm); }}>
            <Plus size={16} /> Add User
          </Button>
        }
      />

      <div className="flex items-center gap-3 mb-5 flex-wrap">
        <div className="flex gap-2">
          {filters.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors ${
                filter === f.key
                  ? 'bg-gov-blue text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {f.label}
              <span className={`text-xs ${filter === f.key ? 'text-brand-200' : 'text-slate-400'}`}>
                {f.count}
              </span>
            </button>
          ))}
        </div>
        <div className="relative flex-1 max-w-xs ml-auto">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search users..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-btn bg-white focus:outline-none focus:ring-2 focus:ring-gov-blue/40 focus:border-gov-blue"
          />
        </div>
      </div>

      {loading ? (
        <SkeletonTable rows={8} cols={6} />
      ) : (
        <DataTable
          columns={columns}
          data={filtered}
          pageSize={15}
          emptyTitle="No users found"
        />
      )}

      <Modal
        open={showForm}
        onClose={() => { setShowForm(false); setEditingId(null); }}
        title={editingId ? 'Edit User' : 'Register New User'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label="Full Name"
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <Input
            label="Email"
            type="email"
            required
            disabled={!!editingId}
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className={editingId ? 'opacity-60' : ''}
          />
          {!editingId && (
            <Input
              label="Password"
              type="password"
              required
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="Min 6 characters"
            />
          )}
          <div className="grid grid-cols-2 gap-4">
            <Select
              label="Role"
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value })}
            >
              {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </Select>
            <Select
              label="Bureau/Cell"
              value={form.bureau_cell}
              onChange={(e) => setForm({ ...form, bureau_cell: e.target.value })}
            >
              <option value="">None</option>
              {BUREAUS.map((b) => <option key={b} value={b}>{b}</option>)}
            </Select>
          </div>
          <Select
            label="Region"
            value={form.region}
            onChange={(e) => setForm({ ...form, region: e.target.value })}
          >
            <option value="">None</option>
            {REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </Select>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" type="button" onClick={() => { setShowForm(false); setEditingId(null); }}>
              Cancel
            </Button>
            <Button type="submit">
              {editingId ? 'Update User' : 'Register User'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!resetPwId}
        onClose={() => { setResetPwId(null); setNewPassword(''); }}
        title="Reset Password"
        size="sm"
      >
        <p className="text-sm text-slate-500 mb-4">
          For: <strong>{users.find((u) => u.id === resetPwId)?.name}</strong>
        </p>
        <Input
          type="password"
          placeholder="New password (min 6 characters)"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          className="mb-4"
        />
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={() => { setResetPwId(null); setNewPassword(''); }}>
            Cancel
          </Button>
          <Button onClick={handleResetPassword} disabled={newPassword.length < 6}>
            Reset Password
          </Button>
        </div>
      </Modal>
    </div>
  );
}
