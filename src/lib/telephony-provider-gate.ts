export interface TelephonyProviderCapability {
  integration_status: string;
  supports_sip_wss: boolean;
  supports_ephemeral_credentials: boolean;
  is_enabled: boolean;
}

/**
 * Um fornecedor só pode receber tráfego quando o protocolo SIP WSS e
 * credenciais temporárias tiverem sido validados explicitamente.
 */
export function isSipProviderReady(provider: TelephonyProviderCapability): boolean {
  return provider.integration_status === "validated" &&
    provider.supports_sip_wss === true &&
    provider.supports_ephemeral_credentials === true &&
    provider.is_enabled === true;
}
