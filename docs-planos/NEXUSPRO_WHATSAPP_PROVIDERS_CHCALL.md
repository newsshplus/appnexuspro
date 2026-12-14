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

## GoEvolution: contrato de ligação e webhook

A integração GoEvolution usa a instalação e a instância já existentes. O identificador da instância é enviado no cabeçalho `instanceId` quando tem formato UUID; o token é enviado em `apikey`.

Rotas confirmadas na implementação de referência BeBrave:
- `GET /instance/status`: consulta `data.Connected` e `data.LoggedIn`.
- `POST /instance/connect`: inicia/reconecta a instância existente e pode receber `webhookUrl`, `subscribe: ["MESSAGE", "READ_RECEIPT"]` e `immediate: true`.
- `GET /instance/qr`: obtém `data.qrcode` e/ou `data.pairingCode` depois do pedido de ligação.

O NexusPro não chama rotas de criação de instância. A configuração do webhook e o pareamento operam sobre o `instanceId` informado. O webhook universal valida o segredo da caixa, normaliza eventos `MESSAGE` e `READ_RECEIPT`, ignora grupos e eventos não suportados e encaminha mensagens e recibos para o fluxo comum.

A homologação final depende de executar diagnóstico e teste de ida/volta contra a versão GoEvolution realmente instalada, com credenciais autorizadas. A existência destas rotas na referência BeBrave não substitui esse teste real.

## Estado desta entrega

Implementado no código desta PR:
- expansão do modelo de fornecedores e colunas privadas para CHCall;
- adapters de envio para Evolution, GoEvolution, AstraCall/CHCall e Meta;
- passagem opcional de payload interativo à camada de envio;
- documentação dos campos e contratos de integração CHCall.

Estado actualizado após a revisão de 14/12/2026:

Implementado no código:
- ecrã administrativo para criar caixas por fornecedor e configurar credenciais por caixa; configuração CHCall com geração de Account ID, Inbox ID, Access Token e Inbox Identifier, campo de webhook e activação/desactivação explícita;
- endpoint Chatwoot/CHCall em `chcall-chatwoot`, com autenticação por caixa, resolução de contacto/conversa, entrada de mensagens e anexos e encaminhamento para o motor de atendimento;
- compositor no Inbox para botões de resposta, listas e carrosséis, com limites de quantidade, campos obrigatórios e validação HTTPS das imagens e destinos;
- testes do adapter para botões Meta, carrossel AstraCall/CHCall e bloqueio explícito de mensagens interactivas GoEvolution ainda não homologadas.

Ainda pendente:
- completar o ciclo de estados de entrega, eventos interactivos recebidos e webhook nativo AstraCall, para além do endpoint Chatwoot/CHCall;
- completar ferramentas administrativas de diagnóstico/teste de ligação e QR/pareamento por fornecedor;
- executar teste de ida e volta e homologar GoEvolution e AstraCall contra as versões realmente instaladas;
- configurar e homologar credenciais, assinatura e webhooks Meta;
- executar testes integrados de ida e volta com números de homologação.

Não copiar credenciais reais do BeBrave nem activar integrações por omissão. O ambiente de produção não foi alterado.

## Etapa 4: regressão automatizada dos adapters

Foi acrescentada cobertura automatizada com fetch simulado para os fluxos de envio de texto e mídia AstraCall e GoEvolution. Os testes verificam endpoint, autenticação, identificação da sessão existente e conteúdo do payload. Estes testes protegem o contrato implementado, mas não simulam uma sessão WhatsApp real nem substituem o teste de ida e volta no servidor instalado.

A homologação real continua pendente até ser possível executar o diagnóstico e enviar/receber mensagens com uma caixa e um número de teste autorizados. Não criar sessões, não reinstalar serviços e não copiar credenciais do BeBrave.
