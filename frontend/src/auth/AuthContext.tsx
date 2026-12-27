import { createContext, useContext, useState } from 'react';
import type { ReactNode } from 'react';
import { storeToken, clearStoredToken, readStoredAuth, AUTH_STORAGE_KEY } from '../api/http';
import { ApiError } from '../api/http';
import type { AuthResponse, LoginRequest, RegisterRequest } from '../api/types';
import { useServices } from '../services';

interface AuthContextValue {
  user: AuthResponse | null;
  register(input: RegisterRequest): Promise<void>;
  login(input: LoginRequest): Promise<void>;
  logout(): void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function persistAuth(auth: AuthResponse): void {
  try {
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(auth));
  } catch {
    // ignore
  }
  storeToken(auth.token);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const services = useServices();
  const [user, setUser] = useState<AuthResponse | null>(() => readStoredAuth());

  const register = async (input: RegisterRequest): Promise<void> => {
    const result = await services.user.register(input);
    if (!result) {
      throw new ApiError(500, 'Registration failed');
    }
    persistAuth(result);
    setUser(result);
  };

  const login = async (input: LoginRequest): Promise<void> => {
    const result = await services.user.login(input);
    if (!result) {
      throw new ApiError(500, 'Login failed');
    }
    persistAuth(result);
    setUser(result);
  };

  const logout = (): void => {
    clearStoredToken();
    try {
      window.localStorage.removeItem(AUTH_STORAGE_KEY);
    } catch {
      // ignore
    }
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, register, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (context === null) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
