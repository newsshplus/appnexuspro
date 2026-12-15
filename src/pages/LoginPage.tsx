import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { Lock, Mail, Loader2 } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";

const LoginPage = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();
  const { user, loading } = useAuth();

  // A tela de login é sempre escura; a preferência de tema do usuário (nexus-theme) não é alterada
  // e é reaplicada ao sair da tela.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("light");
    root.classList.add("dark");
    return () => {
      let saved: string | null = null;
      try { saved = localStorage.getItem("nexus-theme"); } catch { /* ignora */ }
      const theme = saved === "light" ? "light" : "dark";
      root.classList.remove("light", "dark");
      root.classList.add(theme);
    };
  }, []);

  useEffect(() => {
    if (!loading && user) {
      navigate("/", { replace: true });
    }
  }, [loading, user, navigate]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        const { data: sessionData } = await supabase.auth.getSession();
        if (sessionData?.session) {
          toast({ title: "Sessão recuperada", description: "Ocorreu um aviso no banco, mas você foi autenticado." });
          return;
        }
        throw error;
      }
      toast({ title: "Login realizado", description: "Redirecionando..." });
    } catch (err: any) {
      if (err.message?.toLowerCase().includes("schema")) {
        toast({ 
          title: "Aviso de Sincronização", 
          description: "O banco de dados está sincronizando seu schema. Tente novamente em alguns instantes.", 
          variant: "destructive" 
        });
      } else {
        toast({ title: "Erro ao entrar", description: err.message, variant: "destructive" });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-6 relative overflow-hidden">
      {/* Ambient glow */}
      <div className="absolute top-[-20%] right-[-15%] w-[55%] h-[55%] bg-primary/8 rounded-full blur-[120px] animate-pulse" />
      <div className="absolute bottom-[-20%] left-[-15%] w-[55%] h-[55%] bg-accent/8 rounded-full blur-[120px] animate-pulse" style={{ animationDelay: '1.5s' }} />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[30%] h-[30%] bg-primary/4 rounded-full blur-[80px]" />

      <div className="w-full max-w-md relative z-10">
        <div className="rounded-3xl border border-border/60 bg-card/70 backdrop-blur-2xl p-10 shadow-2xl">
          
          {/* Logo */}
          <div className="flex flex-col items-center mb-10">
            <div className="relative mb-6">
              {/* Outer ring */}
              <div className="w-24 h-24 rounded-[28px] bg-gradient-to-br from-primary via-primary/80 to-accent flex items-center justify-center shadow-2xl shadow-primary/40 transform hover:scale-105 transition-transform duration-300">
                {/* Inner symbol — stylised N */}
                <svg width="44" height="44" viewBox="0 0 44 44" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path
                    d="M8 36V8L22 28V8M22 28V36H36V8"
                    stroke="white"
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              {/* Subtle halo */}
              <div className="absolute inset-0 rounded-[28px] bg-gradient-to-br from-primary/30 to-accent/30 blur-xl -z-10 scale-110" />
            </div>

            <h1 className="text-5xl font-black text-foreground tracking-tight leading-none">
              NEXUS
              <span className="text-primary">PRO</span>
            </h1>
            <p className="text-xs font-semibold text-primary/80 mt-2 tracking-[0.3em] uppercase">Inteligência Estratégica</p>
            <p className="text-muted-foreground mt-4 text-center text-sm">Entre para acessar seu painel de controle</p>
          </div>

          <form onSubmit={handleLogin} className="space-y-5">
            <div className="space-y-2">
              <label className="text-sm font-semibold text-foreground/80 ml-1">E-mail</label>
              <div className="relative group">
                <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground group-focus-within:text-primary transition-colors" />
                <Input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="exemplo@nexus.com"
                  className="pl-12 h-14 bg-secondary/30 border-border rounded-xl focus:bg-background transition-all" required />
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-semibold text-foreground/80 ml-1">Senha</label>
              <div className="relative group">
                <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground group-focus-within:text-primary transition-colors" />
                <Input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••"
                  autoComplete="current-password"
                  className="pl-12 h-14 bg-secondary/30 border-border rounded-xl focus:bg-background transition-all" required />
              </div>
            </div>
            <Button type="submit" disabled={submitting || loading} className="w-full h-14 text-base font-bold bg-gradient-to-r from-primary to-primary/80 hover:from-primary/90 hover:to-primary text-primary-foreground rounded-2xl shadow-lg shadow-primary/25 active:scale-[0.98] transition-all mt-2">
              {submitting ? <Loader2 className="w-6 h-6 animate-spin" /> : "Acessar Plataforma"}
            </Button>
          </form>

          <div className="mt-8 pt-6 border-t border-border/40 text-center">
            <p className="text-xs text-muted-foreground/70 font-medium">
              &copy; 2026 NextSolutions &bull; Sistema Protegido
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
