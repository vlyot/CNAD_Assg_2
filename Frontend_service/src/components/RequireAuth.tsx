import { Navigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';

export function RequireAuth({
  children,
  allowedRoles
}: {
  children: React.ReactNode
  allowedRoles: string[]
}) {
  const { isAuthenticated, isLoading, user } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-muted-foreground">Loading...</p>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }

  // Only redirect to home if user is authenticated but lacks the required role
  // This prevents false redirects when user role is temporarily unavailable
  if (user.role && !allowedRoles.includes(user.role)) {
    console.warn(`User role "${user.role}" not in allowed roles:`, allowedRoles);
    return <Navigate to="/" replace />;
  }

  // If user.role is undefined/null but user is authenticated, redirect to login
  // to force re-authentication and get proper user data
  if (!user.role) {
    console.warn('User authenticated but role is missing, redirecting to login');
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}
