import { Fragment, useMemo } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

interface BreadcrumbNavProps {
  items: BreadcrumbItem[];
  className?: string;
  /** Quantos níveis manter no mobile quando o caminho é longo (default: 2). */
  mobileTailCount?: number;
}

/**
 * BreadcrumbNav — trilha de navegação discreta.
 *
 * Não gerencia estado próprio: recebe itens já resolvidos pelo consumidor
 * (que lê rota / ?tab= / ?sub= como já faz hoje).
 *
 * No mobile, caminhos longos são truncados mostrando apenas os últimos
 * `mobileTailCount` níveis com "…" no início.
 */
export function BreadcrumbNav({
  items,
  className,
  mobileTailCount = 2,
}: BreadcrumbNavProps) {
  const clean = useMemo(
    () => items.filter((i) => i && i.label && i.label.trim().length > 0),
    [items],
  );

  if (clean.length === 0) return null;

  const truncated =
    clean.length > mobileTailCount ? clean.slice(-mobileTailCount) : clean;
  const showEllipsisMobile = clean.length > mobileTailCount;

  const renderItem = (item: BreadcrumbItem, isLast: boolean) => {
    const base = cn(
      "truncate max-w-[160px] sm:max-w-[220px]",
      isLast ? "text-foreground/80 font-medium" : "hover:text-foreground/80 transition-colors",
    );
    return item.href && !isLast ? (
      <Link to={item.href} className={base}>
        {item.label}
      </Link>
    ) : (
      <span className={base} aria-current={isLast ? "page" : undefined}>
        {item.label}
      </span>
    );
  };

  const Separator = () => (
    <ChevronRight
      className="w-3 h-3 shrink-0 opacity-60"
      aria-hidden
      strokeWidth={2.25}
    />
  );

  return (
    <nav
      aria-label="Breadcrumb"
      className={cn(
        "text-[11px] sm:text-xs text-muted-foreground",
        "flex items-center gap-1 sm:gap-1.5 min-w-0",
        className,
      )}
    >
      {/* Desktop / tablet: caminho completo */}
      <ol className="hidden sm:flex items-center gap-1.5 min-w-0">
        {clean.map((item, idx) => {
          const isLast = idx === clean.length - 1;
          return (
            <Fragment key={`${item.label}-${idx}`}>
              <li className="min-w-0 flex items-center">{renderItem(item, isLast)}</li>
              {!isLast && (
                <li aria-hidden className="flex items-center">
                  <Separator />
                </li>
              )}
            </Fragment>
          );
        })}
      </ol>

      {/* Mobile: só os últimos N níveis, com "…" no início se truncado */}
      <ol className="flex sm:hidden items-center gap-1 min-w-0">
        {showEllipsisMobile && (
          <>
            <li aria-hidden className="opacity-70">…</li>
            <li aria-hidden className="flex items-center">
              <Separator />
            </li>
          </>
        )}
        {truncated.map((item, idx) => {
          const isLast = idx === truncated.length - 1;
          return (
            <Fragment key={`m-${item.label}-${idx}`}>
              <li className="min-w-0 flex items-center">{renderItem(item, isLast)}</li>
              {!isLast && (
                <li aria-hidden className="flex items-center">
                  <Separator />
                </li>
              )}
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}

export default BreadcrumbNav;
