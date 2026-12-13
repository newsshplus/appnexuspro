import { describe, expect, it } from "vitest";
import { isSipProviderReady } from "./telephony-provider-gate";

describe("isSipProviderReady", () => {
  it("mantém o fornecedor bloqueado por defeito", () => {
    expect(isSipProviderReady({
      integration_status: "catalogued",
      supports_sip_wss: false,
      supports_ephemeral_credentials: false,
      is_enabled: false,
    })).toBe(false);
  });

  it("não activa fornecedor sem credenciais temporárias", () => {
    expect(isSipProviderReady({
      integration_status: "validated",
      supports_sip_wss: true,
      supports_ephemeral_credentials: false,
      is_enabled: true,
    })).toBe(false);
  });

  it("só libera fornecedor integralmente validado e activado", () => {
    expect(isSipProviderReady({
      integration_status: "validated",
      supports_sip_wss: true,
      supports_ephemeral_credentials: true,
      is_enabled: true,
    })).toBe(true);
  });
});
