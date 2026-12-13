import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider, useAuth } from './context/AuthContext';
import AppShell from './components/AppShell';
import ProtectedRoute from './components/ProtectedRoute';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import ComplaintsList from './pages/ComplaintsList';
import NewComplaint from './pages/NewComplaint';
import ComplaintDetail from './pages/ComplaintDetail';
import BureauCoordination from './pages/BureauCoordination';
import Bureaus from './pages/Bureaus';
import Notifications from './pages/Notifications';
import Institutions from './pages/Institutions';
import Reports from './pages/Reports';
import InstitutionProfile from './pages/InstitutionProfile';
import UserManagement from './pages/UserManagement';
import InstitutionManagement from './pages/InstitutionManagement';
import { WRITE_ROLES } from './constants';

function Root() {
  const { user, loading } = useAuth();
  if (loading) return null;
  return <Navigate to={user ? '/dashboard' : '/login'} replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Toaster
          position="top-right"
          toastOptions={{ duration: 4000, style: { fontSize: '13px', borderRadius: '2px' } }}
        />
        <AppShell>
          <Routes>
            <Route path="/" element={<Root />} />
            <Route path="/login" element={<Login />} />
            <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
            <Route path="/complaints" element={<ProtectedRoute><ComplaintsList /></ProtectedRoute>} />
            <Route path="/complaints/new" element={
              <ProtectedRoute roles={WRITE_ROLES}><NewComplaint /></ProtectedRoute>
            } />
            <Route path="/complaints/:id" element={<ProtectedRoute><ComplaintDetail /></ProtectedRoute>} />
            <Route path="/coordination" element={<ProtectedRoute><BureauCoordination /></ProtectedRoute>} />
            <Route path="/bureaus" element={<ProtectedRoute><Bureaus /></ProtectedRoute>} />
            <Route path="/notifications" element={<ProtectedRoute><Notifications /></ProtectedRoute>} />
            <Route path="/institutions" element={<ProtectedRoute><Institutions /></ProtectedRoute>} />
            <Route path="/institutions/:id" element={<ProtectedRoute><InstitutionProfile /></ProtectedRoute>} />
            <Route path="/reports" element={<ProtectedRoute><Reports /></ProtectedRoute>} />
            <Route path="/admin/users" element={<ProtectedRoute roles={['admin']}><UserManagement /></ProtectedRoute>} />
            <Route path="/admin/institutions" element={<ProtectedRoute roles={['admin']}><InstitutionManagement /></ProtectedRoute>} />
            <Route path="/overlaps" element={<Navigate to="/coordination" replace />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </AppShell>
      </BrowserRouter>
    </AuthProvider>
  );
}
