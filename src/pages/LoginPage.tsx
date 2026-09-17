import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { Lock, Mail, Loader2, ShieldCheck } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";

const LoginPage = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();
  const { user, loading } = useAuth();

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
        // Fallback: em alguns casos de erro no schema de banco recém-conectado, a sessão pode ser criada.
        const { data: sessionData } = await supabase.auth.getSession();
        if (sessionData?.session) {
          toast({ title: "Sessão recuperada", description: "Ocorreu um aviso no banco, mas você foi autenticado." });
          return; // O useEffect de redirecionamento vai atuar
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
      {/* Decorative background elements */}
      <div className="absolute top-[-10%] right-[-10%] w-[40%] h-[40%] bg-primary/5 rounded-full blur-3xl" />
      <div className="absolute bottom-[-10%] left-[-10%] w-[40%] h-[40%] bg-accent/5 rounded-full blur-3xl" />
      
      <div className="w-full max-w-md relative z-10">
        <div className="rounded-3xl border border-border bg-card/80 backdrop-blur-xl p-10 shadow-2xl transition-all duration-500 hover:shadow-primary/5">
          <div className="flex flex-col items-center mb-10">
            <div className="w-20 h-20 rounded-[24px] bg-primary flex items-center justify-center mb-6 shadow-xl shadow-primary/20 transform hover:scale-105 transition-transform duration-300">
              <ShieldCheck className="w-10 h-10 text-primary-foreground" />
            </div>
            <h1 className="text-4xl font-bold text-foreground tracking-tight">NEXUS</h1>
            <p className="text-sm font-medium text-primary mt-1 tracking-widest uppercase">Inteligência Estratégica</p>
            <p className="text-muted-foreground mt-4 text-center">Entre para acessar seu painel de controle</p>
          </div>

          <form onSubmit={handleLogin} className="space-y-6">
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
            <Button type="submit" disabled={submitting || loading} className="w-full h-14 text-lg font-bold bg-primary hover:bg-primary/90 text-primary-foreground rounded-2xl shadow-lg shadow-primary/20 active:scale-[0.98] transition-all">
              {submitting ? <Loader2 className="w-6 h-6 animate-spin" /> : "Acessar Plataforma"}
            </Button>
          </form>

          <div className="mt-10 pt-6 border-t border-border/50 text-center">
            <p className="text-xs text-muted-foreground font-medium">
              &copy; 2026 NextSolutions &bull; Sistema Protegido
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
