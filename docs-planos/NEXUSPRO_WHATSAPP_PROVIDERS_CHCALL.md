# NexusPro WhatsApp · fornecedores e integração CHCall

## Modelo de configuração

Cada registo em `whatsapp_inboxes` representa uma caixa/número e guarda o fornecedor em `provider`. O estado e as permissões continuam por caixa. As chaves ficam em `whatsapp_inbox_secrets`, sem leitura directa pelo browser.

Fornecedores previstos:
- `evolution_api`: Evolution API, servidor + nome da instância + API Key.
- `go_evolution_api`: GoEvolution/Go API, servidor + instanceId/nome de instância + token.
- `astracall_api`: AstraCall/CHCall API, URL do servidor + sessão + API Key (`X-API-Key`).
- `chcall_api`: modo de integração compatível com Chatwoot do CHCall, com Account ID, Inbox ID, Access Token, Inbox Identifier e webhook da sessão.
- `meta_cloud_api`: WhatsApp Cloud API oficial, Phone Number ID, Access Token, Graph API version e verify token/webhook.

A migração `20261213230000_whatsapp_provider_expansion.sql` expande o constraint de fornecedores e cria campos reservados para a configuração CHCall. Não foi aplicada em produção.

## Referência CHCall existente no BeBrave

A implementação de referência consultada está no repositório `newsshplus/crm-be-brave`, commit `7552bd2c0a7b58043695e38df2d43fe43ba9b8ba`:
- `app/components/WhatsAppApisCard.tsx`: opções Evolution, Evolution-Go, AstraCall e Meta Cloud; estado, QR/pareamento e diagnóstico por caixa.
- `app/components/IntegracaoChcallDialog.tsx` e `app/actions-chcall.ts`: integração BeBrave API (CHCall) compatível com Chatwoot.
- `app/lib/astracall/chatwoot.ts`: geração de Account ID, Inbox ID, Access Token e Inbox Identifier estáveis por caixa; integração nasce desligada.
- `app/lib/wa/astracall.ts`: endpoints de sessão, webhook, envio de texto, mídia e mensagens interativas.

## Contrato de integração CHCall / Chatwoot

A caixa gera e fornece ao CHCall:
- URL da API compatível: `{BASE_PUBLICA}/api/chatwoot`.
- Account ID.
- Inbox ID.
- Access Token.
- Inbox Identifier.

O administrador copia estes valores para a aba `Integração CriaHubApi` do CHCall e cola no NexusPro o webhook mostrado pelo CHCall. O webhook inclui o ID da sessão, no padrão `/api/sessions/{sid}/chatwoot/webhook`.

A integração deve nascer desligada. O utilizador liga-a explicitamente depois de configurar os dois lados. Para uma caixa, usar este webhook CHCall ou o webhook normal de sessão, nunca os dois ao mesmo tempo, para evitar mensagens duplicadas.

## Endpoints AstraCall/CHCall documentados no código de referência

Base: `{SERVER_URL}/api`, cabeçalho `X-API-Key` e identificador de cliente.

- `GET /sessions` lista sessões.
- `POST /sessions` cria sessão.
- `POST /sessions/{sid}/webhook` regista webhook.
- `POST /sessions/{sid}/pair` solicita novo pareamento.
- `POST /sessions/{sid}/messages/text` envia texto; fallback legado `/messages/sendText`.
- `POST /sessions/{sid}/messages/image|video|audio|document|sticker` envia mídia.
- `POST /sessions/{sid}/messages/buttons` envia respostas rápidas.
- `POST /sessions/{sid}/messages/interactive` envia botões rápidos, URL, chamada e cópia.
- `POST /sessions/{sid}/messages/list` envia lista.
- `POST /sessions/{sid}/messages/carousel` envia carrossel.
- `POST /sessions/{sid}/messages/typing` indica que o operador está a escrever.
- `PUT /sessions/{sid}/messages/react` reage a uma mensagem.
- `PUT /sessions/{sid}/messages/edit` edita mensagem.
- `DELETE /sessions/{sid}/messages` apaga mensagem.

O adapter NexusPro nesta PR já encaminha texto e mídia para os endpoints conhecidos de AstraCall/CHCall, e encaminha payloads interativos para buttons, list, carousel e interactive. GoEvolution recebe texto e mídia. A API oficial Meta recebe texto, mídia por link/ID, botões de resposta e listas; carrosséis e CTA URL/chamada/cópia não são enviados por este adapter.

## Estado desta entrega

Implementado no código desta PR:
- expansão do modelo de fornecedores e colunas privadas para CHCall;
- adapters de envio para Evolution, GoEvolution, AstraCall/CHCall e Meta;
- passagem opcional de payload interativo à camada de envio;
- documentação dos campos e contratos de integração CHCall.

Ainda precisa de conclusão e validação:
- ecrã administrativo de configuração de cada fornecedor e lista de caixas com botões de activar/desactivar, definir padrão, testar ligação e QR;
- endpoint de entrada para webhooks AstraCall e Chatwoot/CHCall com normalização de mensagens, estados, anexos e eventos interactivos;
- interface de composição para criar botões, listas e carrosséis, incluindo validação de limites e imagens;
- validação por versão real da GoEvolution e AstraCall instaladas;
- configuração e homologação de credenciais e webhooks Meta;
- testes integrados de ida e volta com números de homologação.

Não copiar credenciais reais do BeBrave nem ativar integrações por omissão. O ambiente de produção não foi alterado.
