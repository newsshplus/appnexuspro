import * as React from "react";

import { cn } from "@/lib/utils";

const BASE_INPUT =
  "flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm transition-all duration-300 ease-in-out shadow-sm focus:shadow-md";

const validDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number(v.slice(0, 4)) >= 1990 && Number(v.slice(0, 4)) <= 2100;

/**
 * Campo de data seguro para digitar o ano. O <input type="date"> nativo dispara onChange a cada dígito
 * (ano 0002, 0020, 0202…) e, quando o estado da página é atualizado a cada vez, o campo "enlouquece".
 * Aqui o que se digita fica em rascunho e só vira valor da página quando a data está completa e válida (1990–2100).
 * Ao sair do campo com data incompleta, volta para o último valor válido.
 */
const SafeDateField = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ value, onChange, onBlur, min, max, ...props }, ref) => {
    const [draft, setDraft] = React.useState(String(value ?? ""));
    React.useEffect(() => { setDraft(String(value ?? "")); }, [value]);
    return (
      <input
        {...props}
        ref={ref}
        type="date"
        min={min ?? "1990-01-01"}
        max={max ?? "2100-12-31"}
        value={draft}
        onChange={(e) => {
          const v = e.target.value;
          setDraft(v);
          if (v !== "" && validDate(v)) onChange?.(e);
        }}
        onBlur={(e) => {
          if (draft !== "" && !validDate(draft)) setDraft(String(value ?? ""));
          onBlur?.(e);
        }}
      />
    );
  },
);
SafeDateField.displayName = "SafeDateField";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    if (type === "date") return <SafeDateField ref={ref} className={cn(BASE_INPUT, className)} {...props} />;
    return (
      <input
        type={type}
        className={cn(
          "flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm transition-all duration-300 ease-in-out shadow-sm focus:shadow-md",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input, SafeDateField };
