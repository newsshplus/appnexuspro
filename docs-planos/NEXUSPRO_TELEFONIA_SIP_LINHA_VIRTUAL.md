# NexusPro · Telefonia SIP Linha Virtual

## Implementado nesta PR
- Configuração administrativa de linhas Linha Virtual PABX atribuídas a vendedores.
- Até duas linhas não desactivadas por vendedor, limite mantido pela migração da fundação SIP.
- Credenciais cifradas com AES-256-GCM na Edge Function. O browser nunca recebe a palavra-passe SIP nem lê a tabela de segredos.
- Discador de saída no browser, recepção de chamadas e atendimento manual.
- Áudio bidireccional PCM16 pelo WebSocket da ponte SIP do BeBrave.
- Histórico/metadados das chamadas com acesso condicionado pelas políticas RLS.
- O menu Telefonia SIP fica visível aos vendedores; a configuração de linhas continua exclusiva dos administradores.
- Não existe atendimento por IA.

## Configuração obrigatória no ambiente Supabase
Definir como secrets da Edge Function:
- `SIP_BRIDGE_URL`: URL HTTPS pública da ponte SIP já instalada.
- `SIP_BRIDGE_API_KEY`: mesmo segredo `SIP_PONTE_CHAVE` configurado na ponte.
- `SIP_BRIDGE_WEBHOOK_URL`: URL pública da função `telephony-control`.
- `TELEPHONY_ENCRYPTION_KEY`: chave aleatória de 32 bytes codificada em Base64.
- `SIP_BRIDGE_WEBHOOK_SECRET`: opcional; se omitida, usa `SIP_BRIDGE_API_KEY`, que deve coincidir com a chave validada pelo cabeçalho `X-Sip-Chave` da ponte.

A ponte deve estar a correr com SIP/RTP expostos conforme a sua configuração de rede, armazenamento persistente para contas e TLS/WSS para o browser. Não colocar estes segredos no frontend.

## Migração e publicação
A migração `20261213220000_nexuspro_telephony_sip_foundation.sql` já está versionada na main, mas não é aplicada por esta PR. Aplicar a migração e publicar a Edge Function apenas no procedimento controlado de deploy do ambiente NexusPro. Não foi feita alteração de produção nem configurados segredos externos.

## Limitações ainda abertas
- O painel usa chamadas recebidas por webhook e consulta periódica para actualizar a lista.
- A ponte SIP de referência não expõe uma operação de transferência SIP/REFER nem uma API para transferir a chamada entre ramais. A transferência entre ramais exige extensão da ponte e validação no PABX; não é simulada nesta entrega.
- Gravação e resumo privado não são iniciados nesta fase.
- A confirmação visual de registo SIP do operador ainda precisa de endpoint de estado da conta na ponte; a criação da conta na ponte é confirmada, mas o registo SIP deve ser verificado no próprio PABX.
- É necessário teste real de áudio e chamadas com uma linha de homologação antes de activar utilizadores finais.

## Testes
A validação automatizada de lint, TypeScript, testes, build e sintaxe Deno é executada pela GitHub Actions desta PR.
