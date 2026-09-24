import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, SubscriptionStatus } from "../lib/api";
import { clearToken, clearUser, getToken, getUser, setToken, setUser } from "../lib/storage";

type User = { id: string; name: string; email: string; role: string };

type AuthState = {
  token: string | null;
  user: User | null;
  subscription: SubscriptionStatus | null;
  subscriptionLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  refreshSubscription: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setTokenState] = useState<string | null>(() => getToken());
  const [user, setUserState] = useState<User | null>(() => getUser<User>());
  const [subscription, setSubscription] = useState<SubscriptionStatus | null>(null);
  const [subscriptionLoading, setSubscriptionLoading] = useState(() => !!getToken());

  const refreshSubscription = useCallback(async () => {
    if (!getToken()) {
      setSubscription(null);
      setSubscriptionLoading(false);
      return;
    }
    setSubscriptionLoading(true);
    try {
      setSubscription(await api.subscriptionStatus());
    } finally {
      setSubscriptionLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!token) return;
    refreshSubscription().catch(() => setSubscription(null));
  }, [token, refreshSubscription]);

  useEffect(() => {
    const handleBlocked = () => {
      refreshSubscription().catch(() => undefined);
    };
    window.addEventListener("limocontrol:subscription-blocked", handleBlocked);
    return () => window.removeEventListener("limocontrol:subscription-blocked", handleBlocked);
  }, [refreshSubscription]);

  const value = useMemo<AuthState>(
    () => ({
      token,
      user,
      subscription,
      subscriptionLoading,
      login: async (email, password) => {
        const resp = await api.login(email, password);
        setToken(resp.token);
        setTokenState(resp.token);
        setUser(resp.user);
        setUserState(resp.user);
        await refreshSubscription();
      },
      logout: () => {
        clearToken();
        clearUser();
        setTokenState(null);
        setUserState(null);
        setSubscription(null);
        setSubscriptionLoading(false);
      },
      refreshSubscription,
    }),
    [refreshSubscription, subscription, subscriptionLoading, token, user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}


