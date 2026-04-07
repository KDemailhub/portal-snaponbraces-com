import { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { useRole, AppRole } from '@/hooks/useRole';

interface Props {
  children: ReactNode;
  requireAdmin?: boolean;
  allowedRoles?: AppRole[];
}

export default function ProtectedRoute({ children, requireAdmin, allowedRoles }: Props) {
  const { user, loading: authLoading } = useAuth();
  const { isAdmin, role, loading: roleLoading } = useRole();

  if (authLoading || roleLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-pulse text-muted-foreground">Loading...</div>
      </div>
    );
  }

  if (!user) return <Navigate to="/auth" replace />;
  if (requireAdmin && !isAdmin) return <Navigate to="/" replace />;
  if (allowedRoles && role && !allowedRoles.includes(role) && !isAdmin) return <Navigate to="/" replace />;

  return <>{children}</>;
}
