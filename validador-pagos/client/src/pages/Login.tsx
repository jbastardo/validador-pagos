import { useState } from "react";
import { ShieldCheck, Eye, EyeOff, LogIn, KeyRound, Copy, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { apiRequest } from "@/lib/queryClient";

export default function Login() {
  const { login } = useAuth();
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);

  const [step, setStep] = useState<"LOGIN" | "2FA_SETUP" | "2FA_VERIFY">("LOGIN");
  const [totpSecret, setTotpSecret] = useState("");
  const [otpauthUri, setOtpauthUri] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [copied, setCopied] = useState(false);

  const completeSession = async (data: any) => {
    let permsMap: Record<string, boolean> = {};
    try {
      const permsRes = await apiRequest("GET", `/api/permisos-roles?rol=${encodeURIComponent(data.rol)}`);
      if (permsRes.ok) {
        const rows: Array<{ pagina: string; permitido: string }> = await permsRes.json();
        for (const row of rows) {
          permsMap[row.pagina] = row.permitido === "true";
        }
      }
    } catch {}
    login(data, permsMap);
    toast({ title: `Bienvenido, ${data.nombre}` });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) { toast({ title: "Campos requeridos", variant: "destructive" }); return; }
    setLoading(true);
    try {
      const res = await apiRequest("POST", "/api/auth/login", { email, password });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message ?? "Credenciales incorrectas");

      if (data?.require2faSetup) {
        setTotpSecret(data.secret || "");
        setOtpauthUri(data.otpauthUri || "");
        setOtpCode("");
        setStep("2FA_SETUP");
        return;
      }
      if (data?.require2faVerify) {
        setOtpCode("");
        setStep("2FA_VERIFY");
        return;
      }

      await completeSession(data);
    } catch (err: any) {
      toast({ title: err.message ?? "Credenciales incorrectas", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleVerify2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = otpCode.replace(/\D/g, "");
    if (clean.length !== 6) {
      toast({ title: "Ingresa el código de 6 dígitos", variant: "destructive" });
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest("POST", "/api/auth/2fa/verify", { code: clean });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message ?? "Código 2FA inválido");
      await completeSession(data);
    } catch (err: any) {
      toast({ title: err.message ?? "Código 2FA inválido", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleCopySecret = async () => {
    if (!totpSecret) return;
    try {
      await navigator.clipboard.writeText(totpSecret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <div className="flex justify-center">
            <div className="flex items-center justify-center w-16 h-16 rounded-2xl bg-primary shadow-lg">
              <ShieldCheck className="w-8 h-8 text-primary-foreground" />
            </div>
          </div>
          <h1 className="text-2xl font-bold">Validador de Pagos</h1>
          <p className="text-sm text-muted-foreground">OnProtec · Gestión y conciliación</p>
        </div>
        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="text-lg">
              {step === "LOGIN" && "Iniciar sesión"}
              {step === "2FA_SETUP" && "Configurar Autenticación 2FA"}
              {step === "2FA_VERIFY" && "Verificación en 2 Pasos (2FA)"}
            </CardTitle>
            <CardDescription>
              {step === "LOGIN" && "Ingresa tus credenciales corporativas para acceder"}
              {step === "2FA_SETUP" && "Escanea el QR en Google Authenticator o Authy e ingresa el código de 6 dígitos"}
              {step === "2FA_VERIFY" && "Abre tu app autenticadora e ingresa el código de 6 dígitos"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {step === "LOGIN" && (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="email">Correo electrónico</Label>
                  <Input id="email" type="email" placeholder="usuario@onprotec.com"
                    value={email} onChange={e => setEmail(e.target.value)} data-testid="input-email" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="password">Contraseña</Label>
                  <div className="relative">
                    <Input id="password" type={showPass ? "text" : "password"} placeholder="••••••••"
                      value={password} onChange={e => setPassword(e.target.value)} className="pr-10" data-testid="input-password" />
                    <button type="button" onClick={() => setShowPass(!showPass)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <Button type="submit" className="w-full gap-2" disabled={loading} data-testid="button-login">
                  {loading ? <span className="animate-spin h-4 w-4 border-2 border-current border-t-transparent rounded-full" /> : <LogIn className="w-4 h-4" />}
                  {loading ? "Ingresando..." : "Ingresar"}
                </Button>
              </form>
            )}

            {step === "2FA_SETUP" && (
              <form onSubmit={handleVerify2fa} className="space-y-4">
                {otpauthUri && (
                  <div className="flex flex-col items-center gap-3 p-3 rounded-lg border bg-white">
                    <img
                      src={`https://api.qrserver.com/v1/create-qr-code/?size=190x190&data=${encodeURIComponent(otpauthUri)}`}
                      alt="QR 2FA Google Authenticator"
                      className="w-44 h-44"
                    />
                  </div>
                )}
                {totpSecret && (
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Clave manual (si no puedes escanear el QR)</Label>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 px-2.5 py-1.5 rounded bg-muted font-mono text-xs break-all select-all">
                        {totpSecret}
                      </code>
                      <Button type="button" variant="outline" size="sm" onClick={handleCopySecret}>
                        {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      </Button>
                    </div>
                  </div>
                )}
                <div className="space-y-2">
                  <Label htmlFor="otp-setup">Código de 6 dígitos</Label>
                  <Input
                    id="otp-setup"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    maxLength={6}
                    placeholder="000000"
                    className="text-center font-mono text-xl tracking-widest"
                    value={otpCode}
                    onChange={e => setOtpCode(e.target.value.replace(/\D/g, ""))}
                  />
                </div>
                <Button type="submit" className="w-full gap-2" disabled={loading || otpCode.length < 6}>
                  <KeyRound className="w-4 h-4" />
                  {loading ? "Verificando..." : "Activar 2FA e Ingresar"}
                </Button>
                <Button type="button" variant="ghost" className="w-full" onClick={() => setStep("LOGIN")} disabled={loading}>
                  Volver
                </Button>
              </form>
            )}

            {step === "2FA_VERIFY" && (
              <form onSubmit={handleVerify2fa} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="otp-verify">Código de seguridad (6 dígitos)</Label>
                  <Input
                    id="otp-verify"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    maxLength={6}
                    placeholder="000000"
                    className="text-center font-mono text-xl tracking-widest"
                    value={otpCode}
                    onChange={e => setOtpCode(e.target.value.replace(/\D/g, ""))}
                  />
                </div>
                <Button type="submit" className="w-full gap-2" disabled={loading || otpCode.length < 6}>
                  <KeyRound className="w-4 h-4" />
                  {loading ? "Verificando..." : "Verificar Código"}
                </Button>
                <Button type="button" variant="ghost" className="w-full" onClick={() => setStep("LOGIN")} disabled={loading}>
                  Volver
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
