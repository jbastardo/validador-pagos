import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { queryClient } from "@/lib/queryClient";

interface AuthUser {
  id: number;
  nombre: string;
  email: string;
  rol: string;
  solicitudes?: boolean;
}

interface AuthContextType {
  user: AuthUser | null;
  isLoading: boolean;
  permissions: Record<string, boolean>;
  hasPermission: (pagina: string) => boolean;
  login: (user: AuthUser, permissions: Record<string, boolean>) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  isLoading: true,
  permissions: {},
  hasPermission: () => false,
  login: () => {},
  logout: () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { credentials: "include" });
        if (!res.ok) return;
        const u: AuthUser = await res.json();
        if (!u?.email || !active) return;

        let permsMap: Record<string, boolean> = {};
        try {
          const permsRes = await fetch(`/api/permisos-roles?rol=${encodeURIComponent(u.rol)}`, { credentials: "include" });
          if (permsRes.ok) {
            const rows: Array<{ pagina: string; permitido: string }> = await permsRes.json();
            for (const row of rows) permsMap[row.pagina] = row.permitido === "true";
          }
        } catch {}

        if (active) {
          setUser(u);
          setPermissions(permsMap);
        }
      } catch {
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const login = (u: AuthUser, perms: Record<string, boolean>) => {
    setUser(u);
    setPermissions(perms);
  };

  const logout = () => {
    fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
    queryClient.clear();
    setUser(null);
    setPermissions({});
  };

  // admin always has access to everything regardless of DB values
  const hasPermission = (pagina: string): boolean => {
    if (!user) return false;
    if (user.rol === "admin") return true;
    return permissions[pagina] === true;
  };

  return (
    <AuthContext.Provider value={{ user, isLoading, permissions, hasPermission, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
