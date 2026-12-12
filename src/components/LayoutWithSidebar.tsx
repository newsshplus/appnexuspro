import { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import AppSidebar from "@/components/AppSidebar";
import AppTopbar from "@/components/AppTopbar";
import { useAuth } from "@/hooks/useAuth";
import { Loader2 } from "lucide-react";
import PdvApprovalWatcher from "@/components/PdvApprovalWatcher";

interface ProtectedLayoutProps {
  children?: ReactNode;
}

const ProtectedLayout = ({ children }: ProtectedLayoutProps) => {
  const { user, loading, accessReady } = useAuth();
  const location = useLocation();

  if (loading || (user && !accessReady)) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!user && location.pathname !== "/login") {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="flex h-screen min-w-0 overflow-hidden bg-background">
      <AppSidebar />
      <PdvApprovalWatcher />
      <main className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto bg-background">
        <AppTopbar />
        {children || <Outlet />}
      </main>
    </div>
  );
};

export default ProtectedLayout;