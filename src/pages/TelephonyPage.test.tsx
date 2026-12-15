import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TelephonyPage from "./TelephonyPage";

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), toastError: vi.fn() }));
const missingTable = {
  code: "PGRST205",
  message: "Could not find the table 'public.nexuspro_telephony_sip_accounts' in the schema cache",
};

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: "user-1" }, isAdmin: false }),
}));
vi.mock("sonner", () => ({ toast: { error: mocks.toastError, success: vi.fn(), message: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: mocks.invoke },
    from: () => ({
      select: () => ({ order: async () => ({ data: null, error: missingTable }) }),
    }),
  },
}));

describe("TelephonyPage sem a estrutura instalada", () => {
  beforeEach(() => vi.clearAllMocks());

  it("não chama a Edge Function nem repete o erro genérico", async () => {
    render(<MemoryRouter><TelephonyPage /></MemoryRouter>);

    expect(await screen.findByText("Telefonia ainda não ativada neste servidor")).toBeInTheDocument();
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(mocks.toastError).not.toHaveBeenCalled();
    expect(screen.queryByText(/non-2xx status code/i)).not.toBeInTheDocument();
  });
});
