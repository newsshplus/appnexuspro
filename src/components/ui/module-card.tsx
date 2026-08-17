import { forwardRef, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ModuleCardProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "title"> {
  /** Ícone Lucide renderizado no badge */
  icon: LucideIcon;
  /** Título principal (1 linha) */
  title: string;
  /** Descrição curta opcional (truncada em 1 linha) */
  description?: string;
  /** Estado ativo/selecionado (indicador + degradê sutil) */
  active?: boolean;
  /** Valor/badge numérico ou textual no canto superior direito */
  badge?: ReactNode;
  /** Handler direto (também suporta onClick nativo do button) */
  onSelect?: () => void;
}

/**
 * ModuleCard — item reutilizável de navegação (hub/aba/atalho).
 *
 * Design premium sutil:
 *  - Fundo em degradê monocromático (reaproveita a lógica de .bg-premium-gradient).
 *  - Estado ativo com borda primária translúcida + barra lateral indicadora.
 *  - Badge de ícone circular usando accent/12 (não colore o card inteiro).
 *  - Toque mínimo de 44px, foco por teclado com ring primário.
 *
 * NÃO conectado a nenhuma tela ainda — uso pontual será feito depois.
 */
export const ModuleCard = forwardRef<HTMLButtonElement, ModuleCardProps>(
  (
    {
      icon: Icon,
      title,
      description,
      active = false,
      badge,
      onSelect,
      onClick,
      className,
      type = "button",
      ...rest
    },
    ref,
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        aria-pressed={active}
        onClick={(e) => {
          onClick?.(e);
          onSelect?.();
        }}
        className={cn(
          // Layout + toque mínimo
          "group relative w-full min-h-[44px] text-left",
          "flex items-start gap-3 p-3 sm:p-4",
          "rounded-xl border overflow-hidden isolate",
          // Fundo em degradê sutil (mesma ideia de .bg-premium-gradient)
          "bg-[linear-gradient(180deg,hsl(var(--card))_0%,hsl(var(--muted)/0.4)_100%)]",
          // Borda + transições
          "border-border/70 transition-all duration-200 ease-out",
          // Hover: elevação leve, sem transform
          "hover:shadow-[var(--shadow-md)] hover:border-border",
          // Foco por teclado
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          // Estado ativo — degradê tênue + borda primária translúcida
          active && [
            "bg-[linear-gradient(180deg,hsl(var(--primary)/0.08)_0%,hsl(var(--accent)/0.05)_100%)]",
            "border-primary/35 border-[1.5px]",
            "shadow-[var(--shadow-sm)]",
          ],
          className,
        )}
        {...rest}
      >
        {/* Indicador lateral ativo */}
        {active && (
          <span
            aria-hidden
            className="absolute left-0 top-1/2 -translate-y-1/2 h-6 w-[3px] rounded-r-full bg-primary"
          />
        )}

        {/* Badge do ícone (só o badge é colorido) */}
        <span
          aria-hidden
          className={cn(
            "shrink-0 inline-flex items-center justify-center",
            "h-9 w-9 sm:h-10 sm:w-10 rounded-lg",
            "bg-[hsl(var(--accent)/0.12)] text-accent",
            "transition-colors duration-200",
            "group-hover:bg-[hsl(var(--accent)/0.18)]",
            active && "bg-[hsl(var(--primary)/0.14)] text-primary",
          )}
        >
          <Icon className="w-4 h-4 sm:w-[18px] sm:h-[18px]" strokeWidth={2} />
        </span>

        {/* Conteúdo textual */}
        <span className="min-w-0 flex-1 flex flex-col justify-center">
          <span
            className={cn(
              "block truncate text-xs sm:text-sm font-semibold tracking-tight",
              active ? "text-foreground" : "text-foreground/90",
            )}
          >
            {title}
          </span>
          {description && (
            <span className="mt-0.5 block truncate text-[11px] sm:text-xs text-muted-foreground">
              {description}
            </span>
          )}
        </span>

        {/* Badge numérico/atalho no canto */}
        {badge !== undefined && badge !== null && (
          <span
            className={cn(
              "shrink-0 self-start inline-flex items-center justify-center",
              "min-w-[20px] h-5 px-1.5 rounded-full",
              "text-[10px] sm:text-[11px] font-mono font-semibold tabular-nums",
              "bg-muted text-muted-foreground border border-border/60",
              active && "bg-primary/12 text-primary border-primary/30",
            )}
          >
            {badge}
          </span>
        )}
      </button>
    );
  },
);

ModuleCard.displayName = "ModuleCard";

export default ModuleCard;
