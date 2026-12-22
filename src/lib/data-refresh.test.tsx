import { act, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ value: 1, reads: 0, user: "a", fail: false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getSession: async () => ({ data: { session: { user: { id: db.user } } } }) },
  from: () => ({ select: () => ({ order: () => ({ range: async (from: number) => {
    if (from === 0) db.reads++;
    if (db.fail) return { data: null, error: new Error("rede") };
    return { data: from === 0 ? [{ valor: db.value }] : [], error: null };
  } }) }) }),
} }));

import { useCachedData } from "@/hooks/useCachedData";
import { TabActiveContext, notifyDataChanged, startLoading, useOnDataChanged } from "./data-refresh";
import { loadAllSales } from "./shared-sales";

const Sector = ({ name }: { name: string }) => {
  const { data } = useCachedData<any[]>(`t_${name}`, () => loadAllSales<any>());
  return <p>{name}:{data?.[0]?.valor ?? "-"}</p>;
};
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

describe("aviso único de dados novos", () => {
  beforeEach(async () => { db.value = 1; db.fail = false; notifyDataChanged(); await wait(80); db.reads = 0; });

  it("um aviso atualiza todos os setores abertos com uma única leitura das vendas", async () => {
    render(<><Sector name="vendas" /><Sector name="dashboard" /></>);
    await screen.findByText("vendas:1"); await screen.findByText("dashboard:1");
    expect(db.reads).toBe(1);
    db.value = 2; notifyDataChanged("sync"); notifyDataChanged("sync");
    await screen.findByText("vendas:2"); await screen.findByText("dashboard:2");
    expect(db.reads).toBe(2);
  });

  it("setor fechado na hora do aviso abre já com o valor novo", async () => {
    const first = render(<Sector name="metas" />); await screen.findByText("metas:1"); await wait(5); first.unmount();
    db.value = 3; notifyDataChanged("sync"); await wait(80);
    render(<Sector name="metas" />);
    await screen.findByText("metas:3");
  });

  it("falha na leitura não fica guardada e outro usuário não reaproveita as vendas", async () => {
    db.fail = true; await expect(loadAllSales()).rejects.toThrow("rede");
    db.fail = false; expect(await loadAllSales()).toEqual([{ valor: 1 }]);
    const before = db.reads; db.user = "b"; await loadAllSales(); expect(db.reads).toBe(before + 1); db.user = "a";
  });

  it("aba escondida espera a visível, e atualiza na hora se for aberta antes", async () => {
    const run = vi.fn();
    const Tab = () => { useOnDataChanged(run); return null; };
    const ui = (on: boolean) => <TabActiveContext.Provider value={on}><Tab /></TabActiveContext.Provider>;
    const r = render(ui(false));
    notifyDataChanged(); await wait(150); expect(run).not.toHaveBeenCalled();
    r.rerender(ui(true)); expect(run).toHaveBeenCalledTimes(1);
    await wait(1700); expect(run).toHaveBeenCalledTimes(1);
    r.rerender(ui(false)); notifyDataChanged(); await waitFor(() => expect(run).toHaveBeenCalledTimes(2), { timeout: 3000 });
  });

  it("a atualização automática não troca os dados por um carregando", async () => {
    let reload = () => {};
    const Screen = () => {
      const [loading, setLoading] = useState(false);
      reload = () => setLoading(startLoading());
      useOnDataChanged(reload);
      return <p>{loading ? "carregando" : "dados"}</p>;
    };
    render(<Screen />);
    notifyDataChanged(); await wait(150); expect(screen.getByText("dados")).toBeTruthy();
    act(() => reload()); expect(screen.getByText("carregando")).toBeTruthy();
  });
});
