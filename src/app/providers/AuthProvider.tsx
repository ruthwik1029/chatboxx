import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { UserProfile } from '@/shared/types/domain';
import {
  fetchAdminSessionStatus,
  fetchCurrentUserSession,
  loginAdminWithPin,
  loginWithUsername,
  registerWithUsername,
  signOutAdmin,
  signOutUser,
} from '@/features/auth/api/authApi';

interface AuthContextValue {
  profile: UserProfile | null;
  loading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  login: (username: string, password: string) => Promise<void>;
  register: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  loginAdmin: (pin: string) => Promise<void>;
  logoutAdmin: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([fetchCurrentUserSession(), fetchAdminSessionStatus()]).then(([user, adminOk]) => {
      if (!active) return;
      setProfile(user);
      setIsAdmin(adminOk);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const login = async (username: string, password: string) => {
    const user = await loginWithUsername(username, password);
    setProfile(user);
  };

  const register = async (username: string, password: string) => {
    const user = await registerWithUsername(username, password);
    setProfile(user);
  };

  const logout = async () => {
    await signOutUser();
    setProfile(null);
  };

  const loginAdmin = async (pin: string) => {
    await loginAdminWithPin(pin);
    setIsAdmin(true);
  };

  const logoutAdmin = async () => {
    await signOutAdmin();
    setIsAdmin(false);
  };

  return (
    <AuthContext.Provider
      value={{
        profile,
        loading,
        isAuthenticated: Boolean(profile),
        isAdmin,
        login,
        register,
        logout,
        loginAdmin,
        logoutAdmin,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
