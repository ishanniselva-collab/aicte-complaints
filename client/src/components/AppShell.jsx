import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getNotifications } from '../api';
import GovHeader from './GovHeader';
import GovFooter from './GovFooter';

export default function AppShell({ children }) {
  const { user } = useAuth();
  const location = useLocation();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (!user) return;
    getNotifications({ unread_only: true })
      .then((r) => setUnread(r.data.length))
      .catch(() => setUnread(0));
  }, [user, location.pathname]);

  if (!user) return children;

  return (
    <div className="flex min-h-screen flex-col bg-gov-mist">
      <a href="#main-content" className="skip-link">Skip to main content</a>
      <GovHeader unread={unread} />
      <main id="main-content" className="gov-container w-full flex-1 py-5">
        {children}
      </main>
      <GovFooter />
    </div>
  );
}
