import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUserMenuLayout } from "./useUserMenuLayout";
import { readMenuPreferenceCache } from "@/lib/menuPreferenceCache";

const mocks = vi.hoisted(() => ({
  upsert: vi.fn(),
  maybeSingle: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: mocks.maybeSingle }) }),
      upsert: mocks.upsert,
    }),
  },
}));
vi.mock("sonner", () => ({ toast: { error: mocks.toastError } }));

const groups = [
  { key: "vendas", items: [{ path: "/relatorios" }] },
  { key: "conta", items: [{ path: "/perfil" }] },
];
const missingTable = {
  code: "PGRST205",
  message: "Could not find the table 'public.user_menu_preferences' in the schema cache",
};

describe("useUserMenuLayout sem a tabela remota", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
    mocks.maybeSingle.mockResolvedValue({ data: null, error: missingTable });
    mocks.upsert.mockResolvedValue({ error: missingTable });
  });

  it("guarda a nova ordem neste navegador sem mostrar falha de gravação", async () => {
    const { result } = renderHook(() => useUserMenuLayout("user-1", groups));
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.reorderGroups("conta", "vendas"));

    await waitFor(() => expect(mocks.upsert).toHaveBeenCalledOnce());
    expect(readMenuPreferenceCache("user-1")).toMatchObject({ groupOrder: ["conta", "vendas"] });
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it("recupera a organização local quando a tabela ainda não existe", async () => {
    const first = renderHook(() => useUserMenuLayout("user-1", groups));
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    act(() => first.result.current.reorderGroups("conta", "vendas"));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalledOnce());
    first.unmount();

    const second = renderHook(() => useUserMenuLayout("user-1", groups));
    await waitFor(() => expect(second.result.current.layout.groupOrder).toEqual(["conta", "vendas"]));
  });
});
