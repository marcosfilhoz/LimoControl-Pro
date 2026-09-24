import React from "react";
import { Navigate, useLocation } from "react-router-dom";
import { SubscriptionBlockedPage } from "../pages/SubscriptionBlockedPage";
import { useAuth } from "./AuthContext";

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { token, user, subscription, subscriptionLoading } = useAuth();
  const location = useLocation();
  if (!token) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (subscriptionLoading) {
    return <div className="grid min-h-screen place-items-center text-sm text-slate-600">Verificando acesso...</div>;
  }
  if (user?.role !== "dev" && subscription?.blocked) return <SubscriptionBlockedPage />;
  return <>{children}</>;
}
