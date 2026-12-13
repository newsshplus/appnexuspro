# NexusPro 2027 · Etapa 5/8 · Fundação de telefonia SIP

## Objectivo

Preparar uma camada de telefonia independente de fornecedor para chamadas humanas no navegador, até duas contas SIP por vendedor, ramais individuais e transferências autorizadas.

## Decisão preservada

O fornecedor SIP ainda não foi escolhido e a telefonia não deve ser utilizada nem activada nesta fase. O catálogo inclui opções anteriormente consideradas: SIP próprio/Asterisk/FreePBX, Linha Virtual PABX, Telnyx, Twilio, Vonage, Plivo, Zenvia, MEO/Altice, Vodafone e NOS. A presença no catálogo não significa integração confirmada.

## Segurança aplicada

- Todas as contas começam desactivadas.
- O banco impede mais de duas contas SIP activas por vendedor.
- Apenas vendedores activos com registo em `user_roles` e `seller_assignments` podem receber contas activas.
- Os segredos ficam numa tabela separada, sem permissões de leitura para `authenticated`, incluindo administradores.
- A tabela de segredos guarda apenas ciphertext, nonce e versão da chave. A cifragem AES-256-GCM deve ocorrer numa Edge Function com chave de ambiente, nunca no browser.
- A activação de um fornecedor exige validação explícita de SIP sobre WSS e de credenciais temporárias.
- A transferência só é autorizada para um ramal activo, pronto e marcado para receber transferências.
- O browser recebe apenas metadados de conta e chamadas; nunca recebe passwords SIP permanentes.
- Chamadas são humanas. A IA não atende nem fala com clientes.
- Esta etapa não guarda gravações. Gravações e resumos privados pertencem à etapa 6.

## Estruturas criadas

- `nexuspro_telephony_providers`: catálogo e estado de validação.
- `nexuspro_telephony_sip_accounts`: contas, vendedor, ramal e estado.
- `nexuspro_telephony_sip_credentials`: segredos cifrados, apenas service role.
- `nexuspro_telephony_call_sessions`: metadados de chamadas, sem áudio.
- `nexuspro_telephony_audit_events`: trilho de auditoria sem segredos.

## Limites antes de activar chamadas

Não existe ainda um fornecedor seleccionado, endpoint WSS confirmado, método de emissão de credenciais temporárias nem PBX de teste. Por isso, não instalar um cliente SIP no frontend nem simular chamadas. Depois da escolha, implementar o adapter específico, emissão de credenciais temporárias, registo SIP, chamadas WebRTC, entrada/saída e transferências, com testes contra PBX real.

## Validação

A migration é aditiva, usa nomes exclusivos `nexuspro_telephony_*`, não altera tabelas CRM/WhatsApp existentes, não apaga dados e mantém o módulo desligado por defeito.
