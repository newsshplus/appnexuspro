-- Rode somente depois de a ponte SIP responder (passo 4 do PONTE_SIP_NEXUSPRO.md).
UPDATE public.nexuspro_telephony_providers
   SET integration_status = 'validated',
       supports_sip_wss = TRUE,
       supports_ephemeral_credentials = TRUE,
       is_enabled = TRUE,
       updated_at = NOW()
 WHERE provider_key = 'linha_virtual';
