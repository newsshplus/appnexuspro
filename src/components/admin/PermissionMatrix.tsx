import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { ACCESS_MENU_GROUPS, SPECIAL_PERMISSIONS, type AccessRole, presetForRole } from "@/lib/menu-registry";
import { isMenuPathAllowed } from "@/lib/menu-access";

interface Props {
  role: AccessRole;
  /** Permissões gravadas (chave ausente = nunca configurado). */
  value: Record<string, boolean>;
  customLinks?: Array<{ key: string; label: string }>;
  disabled?: boolean;
  onChange: (key: string, allowed: boolean) => void;
  onBulk: (values: Record<string, boolean>) => void;
}

/** Estado efetivo de um menu para o utilizador (considera o legado e o perfil Marketing). */
export function effectiveAllowed(key: string, value: Record<string, boolean>, role: AccessRole): boolean {
  if (key === "can_upload" || key === "can_audit_orders") return value[key] === true;
  return isMenuPathAllowed(key, value, value["can_upload"] === true, role === "marketing");
}

export function PermissionMatrix({ role, value, customLinks = [], disabled, onChange, onBulk }: Props) {
  const fullAccess = role === "admin" || role === "gerente";
  const groups = [
    ...ACCESS_MENU_GROUPS,
    ...(customLinks.length ? [{ id: "links", label: "Links externos", items: customLinks }] : []),
  ];
  const allKeys = [...groups.flatMap((g) => g.items.map((i) => i.key)), ...SPECIAL_PERMISSIONS.map((i) => i.key)];
  const setAll = (allowed: boolean) => onBulk(Object.fromEntries(allKeys.map((k) => [k, allowed])));
  const isOn = (key: string) => (fullAccess ? true : effectiveAllowed(key, value, role));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {fullAccess ? (
          <p className="text-xs text-foreground/80">{role === "admin" ? "Administrador" : "Gerente"} enxerga todo o sistema e todos os vendedores. Os menus abaixo não se aplicam.</p>
        ) : (
          <>
            <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => setAll(true)}>Liberar tudo</Button>
            <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => setAll(false)}>Bloquear tudo</Button>
            <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => onBulk({ ...presetForRole(role), ...Object.fromEntries(customLinks.map((l) => [l.key, role !== "marketing"])) })}>Padrão do perfil</Button>
          </>
        )}
      </div>

      {groups.map((group) => {
        const keys = group.items.map((i) => i.key);
        const onCount = keys.filter(isOn).length;
        return (
          <details key={group.id} className="rounded-lg border border-border bg-background/50" open={!fullAccess && onCount > 0 && onCount < keys.length}>
            <summary className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-sm font-semibold">
              <span>{group.label} <span className="font-normal text-foreground/60">({onCount}/{keys.length})</span></span>
              {!fullAccess && (
                <span className="flex gap-1.5" onClick={(e) => e.stopPropagation()}>
                  <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={disabled} onClick={() => onBulk(Object.fromEntries(keys.map((k) => [k, true])))}>Liberar grupo</Button>
                  <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={disabled} onClick={() => onBulk(Object.fromEntries(keys.map((k) => [k, false])))}>Bloquear grupo</Button>
                </span>
              )}
            </summary>
            <div className="grid grid-cols-1 gap-2 border-t border-border px-3 py-3 sm:grid-cols-2 lg:grid-cols-3">
              {group.items.map((item) => (
                <label key={item.key} className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                  <Switch checked={isOn(item.key)} disabled={disabled || fullAccess} onCheckedChange={(v) => onChange(item.key, v)} />
                  {item.label}
                </label>
              ))}
            </div>
          </details>
        );
      })}

      <div className="rounded-lg border border-border bg-background/50 px-3 py-3">
        <p className="mb-2 text-sm font-semibold">Permissões especiais</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {SPECIAL_PERMISSIONS.map((item) => (
            <label key={item.key} className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
              <Switch checked={isOn(item.key)} disabled={disabled || fullAccess} onCheckedChange={(v) => onChange(item.key, v)} />
              {item.label}
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}
