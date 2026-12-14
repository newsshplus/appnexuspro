# NexusPro 2027 — Auditoria e arquitectura (Etapa 1/8)

Data da auditoria: 13-12-2026  
Repositório alvo: `newsshplus/appnexuspro`  
Repositório de referência: `newsshplus/crm-be-brave`  
Tipo de trabalho: leitura do código e configuração; nenhuma alteração funcional, migração ou publicação foi executada nesta etapa.

## 1. Resultado executivo

O NexusPro já tem uma base sólida de vendas, PDV, WhatsApp, permissões e métricas operacionais. A auditoria confirma que não é necessário criar uma segunda plataforma nem duplicar a caixa WhatsApp. O CRM comercial, a telefonia SIP, a carteira persistente, o bolsão com SLA e a camada GA4 precisam de ser integrados à estrutura actual, com autorização aplicada no backend e histórico centralizado.

O BeBrave contém implementações de referência úteis para carteira, fila, SIP no navegador e relatórios GA4. A adaptação deve ser feita para Vite/React/Supabase. Não copiar directamente rotas Next.js, Prisma ou código que dependa do modelo de dados do BeBrave.

## 2. Estado actual do NexusPro

- Stack confirmada no README e package: Vite, React, TypeScript, Tailwind, shadcn/ui e Supabase.
- O projecto já possui dashboard de vendas, filtros por vendedor, atribuições de vendedores, isolamento da Nexus Intelligence, caixa WhatsApp, permissões por caixa, webhooks, handoff e eventos de métricas.
- A página `AnalyticsPage.tsx` existente é orientada a produtos, XML e IPI. Não é ainda um painel GA4.
- A caixa WhatsApp está implementada em `src/components/WhatsappInbox.tsx` e `src/pages/WhatsAppInboxPage.tsx`. As conversas já possuem campos como `assigned_to`, estado e eventos de handoff.
- Não foi encontrada, na árvore e nos pontos de entrada pesquisados, uma implementação de CRM 360 com ficha única, Kanban comercial, timeline de chamadas e tarefas integrada.
- Não foi encontrada implementação SIP no NexusPro.
- A implementação GA4 de referência está no BeBrave, não no NexusPro.
- O projecto tem migrations e funções Edge para WhatsApp e vendas que devem ser reutilizadas, não substituídas por tabelas paralelas.

## 3. Referências confirmadas no BeBrave

### Carteira e fila
- `app/lib/carteira.ts`: o primeiro atendimento atribui o lead sem responsável; um lead que já tem dono não muda de responsável por esta função.
- `app/api/fila/claim/route.ts`: o claim do bolsão é feito no servidor e a implementação de referência protege a disputa através da transição de estado.
- `app/api/fila/route.ts`: executa o processamento da fila e devolve o estado ao utilizador.
- `app/components/JornadaDoLead.tsx`, `app/components/HistoricoEstadoLead.tsx` e `app/lib/one/eventos`: referências para trajectória e eventos do lead.

### Telefonia SIP
- `app/lib/voz/sip.ts`, `app/api/voz/sip/ligar/route.ts`, `app/api/voz/sip/token/route.ts`, `app/api/voz/sip/evento/route.ts` e `app/components/voz-center/SipFone.tsx`.
- A referência usa ponte SIP externa, credenciais guardadas no servidor, token HMAC temporário, validação do webhook e ligação pelo navegador.
- O código de referência também contempla atendimento por IA. Isso fica expressamente fora do âmbito NexusPro: apenas chamadas humanas de entrada e saída, com IA limitada à produção posterior de resumo quando permitido.
- A regra de acesso actual do BeBrave permite acesso administrativo amplo em alguns caminhos. Não deve ser copiada para as gravações privadas do NexusPro.

### Gravações
- `app/api/voz/agente/gravacao/route.ts` encaminha a gravação para o serviço de chamadas e documenta a intenção de a guardar como mensagem privada na conversa.
- A implementação NexusPro deve ter autorização própria por utilizador, armazenamento privado, URLs temporárias e testes negativos entre vendedores. A simples associação ao lead partilhado não pode dar acesso à gravação.

### GA4
- `app/lib/one/anuncios/ga4.ts` implementa Google Analytics Data API com conta de serviço RS256 ou token OAuth, apenas leitura.
- `app/lib/one/anuncios/ga4-painel.ts` agrega totais, comparação de períodos, série diária, horas, países, cidades, dispositivos, origens, campanhas, landing pages e drill país → campanha → página, além de tempo real.
- O GA4 fornece dados agregados e sujeitos às limitações da propriedade, consentimento e thresholding. Não permite prometer identificação individual nem replicar exactamente a exploração de caminhos da interface GA4.

## 4. Riscos e pontos que exigem tratamento

### P0 — ficheiro de ambiente versionado
A árvore Git da branch `main` contém um ficheiro `.env` versionado, apesar de o `.gitignore` actual já declarar `.env` como ignorado. O conteúdo não foi aberto nem copiado nesta auditoria. É necessário verificar os valores em ambiente seguro, remover o ficheiro do controlo de versão numa etapa de segurança e rodar qualquer credencial que se confirme ter sido exposta. Não assumir que o ignore remove ficheiros que já estão a ser rastreados.

### P1 — autorização e separação de dados
- A caixa WhatsApp usa permissões por caixa e a migration final de WhatsApp restringe leitura e gestão de permissões. A auditoria de implementação deverá confirmar o conjunto completo de políticas activas, incluindo migrations posteriores e a configuração real do Supabase.
- Há filtros de vendedor no frontend (`useSalesFilter.tsx` e `useSellerScope.ts`). Eles não substituem RLS e validação no servidor. A propriedade permanente de leads, o bolsão e a timeline precisam de autorização no banco e nas operações de escrita.
- A gravação SIP é informação privada. A política deve negar acesso a outro vendedor mesmo que ele consiga abrir a ficha comum do lead. Acesso excepcional de administração deve ser uma regra explícita, auditada e legalmente autorizada.
- Rever funções `SECURITY DEFINER`, permissões de execução, views, Storage e políticas RLS antes de acrescentar novas tabelas ou endpoints.

### P1 — propriedade do lead e bolsão
- Separar responsável actual, histórico de responsáveis e disponibilidade temporária no bolsão.
- O timeout de 30 minutos só pode correr dentro do horário comercial configurado, com pausas em fins de semana e feriados.
- Mensagens automáticas não contam como primeira resposta humana.
- A ida ao bolsão não apaga a atribuição histórica nem apaga o lead da carteira histórica. O claim deve ser atómico e impedir dupla atribuição.
- Desactivar vendedor deve devolver os leads à fila conforme regra explícita, preservando todos os eventos.

### P1 — SIP e gravações
- Confirmar fornecedor, ponte SIP, domínio, transporte WebSocket, codecs, suporte a chamadas simultâneas e transferência entre ramais.
- Limitar cada vendedor a duas linhas/contas SIP e validar o ramal de origem e destino no servidor.
- Credenciais SIP nunca podem chegar ao browser; tokens devem ser curtos, de âmbito restrito e revogáveis.
- Validar assinatura/autenticidade de webhooks, replay, rate limit, idempotência e associação correcta da chamada ao vendedor e lead.
- Definir aviso, base legal, retenção, acesso e eliminação de gravações conforme RGPD e legislação aplicável em Portugal.

### P1 — GA4
- Configuração segura da propriedade e das credenciais no backend, com acesso somente de leitura.
- Implementar filtros e dimensões compatíveis com a Data API, documentando métricas que não estejam disponíveis.
- Trajectórias devem ser agregações aproximadas por eventos e dimensões, sem identificar visitantes individuais.

## 5. Arquitectura recomendada

1. Manter a caixa WhatsApp e os identificadores de conversa existentes como fonte de verdade para mensagens.
2. Criar uma entidade de cliente/lead canónica apenas após mapear e reconciliar os registos já existentes. Usar chaves de origem e regras de deduplicação para ligar WhatsApp, vendas, PDV, Magento e chamadas sem duplicar clientes.
3. Separar `owner_user_id` (responsável actual), histórico de atribuições e estado de disponibilidade no bolsão. Todas as transições devem ser transaccionais e auditáveis.
4. Criar timeline append-only de eventos comerciais, com actor, canal, data, entidade, origem e metadados validados.
5. Modelar SIP com linhas/ramais por vendedor, chamadas, participantes, transferências e estado. A sinalização passa pelo backend/ponte; o navegador recebe apenas sessão/token temporário.
6. Guardar gravações num bucket privado, com metadados de consentimento e retenção, e uma autorização por proprietário da chamada. Entregar playback por endpoint autenticado e URL curta.
7. Guardar resumos de chamada como conteúdo privado no chat/conversa privada do vendedor, separado do histórico comum do lead.
8. Criar integração GA4 isolada como serviço backend de leitura, com credenciais secretas e cache controlada, e uma interface própria sem misturar os indicadores de produto/stock da AnalyticsPage.
9. Reutilizar permissões e escopos existentes, reforçando RLS. Não confiar em filtros de interface como mecanismo de segurança.

## 6. Sequência de implementação

1. CRM e ficha 360: modelo de dados canónico, deduplicação, Kanban, tarefas e timeline.
2. Carteira permanente: ownership, transferência explícita, desactivação de vendedor e histórico.
3. Bolsão e SLA: calendário comercial, feriados, primeira resposta humana, claim atómico e relatórios.
4. Telefonia SIP humana: duas linhas por vendedor, ramais e transferências.
5. Gravação e resumo privado: consentimento, retenção, isolamento de acesso e testes.
6. GA4: OAuth/conta de serviço, propriedade, relatórios e tempo real.
7. Painéis e inteligência: vendedor, gestor, conversões, produtividade e validação cruzada.
8. Validação transversal, segurança, regressão, documentação e publicação controlada.

A auditoria e o desenho desta etapa não contam como implementação funcional das sete etapas seguintes; o plano original mantém oito etapas no total, com a auditoria como etapa 1.

## 7. Critérios obrigatórios de aceitação

- Nenhum lead é perdido por completar 12 meses sem actividade.
- Nenhuma transferência apaga o histórico de responsáveis.
- O timeout só decorre dentro do horário comercial e não é accionado por mensagens automáticas.
- Dois vendedores nunca conseguem reclamar simultaneamente o mesmo lead.
- Um vendedor não consegue ouvir, descarregar ou obter URL da gravação de outro vendedor.
- Chamadas são sempre atendidas por pessoas; não activar agente de voz IA.
- Cada vendedor pode ter no máximo duas contas/linhas SIP.
- Chamadas e transferências ficam ligadas ao vendedor, lead e timeline correctos.
- O GA4 apresenta apenas dados que a Data API realmente disponibiliza e não tenta identificar pessoas.
- Testes RLS cobrem utilizador proprietário, outro vendedor, gestor e utilizador sem permissão.
- Build, lint, tipos e testes passam antes de cada merge; Actions pós-merge confirmadas antes da etapa seguinte.

## 8. Estado da validação de base

No momento da auditoria, o último CI de `main` observado foi o run `49151632930`, associado ao commit `af8522f3f5b2dee5c75dd13d945cf2dc0f25cf2b`. Os dois jobs apresentados pelo GitHub estavam concluídos com sucesso: sintaxe das Edge Functions e lint/tipos/testes/build. Isto valida o commit de base, não valida alterações futuras nem prova que migrations ou serviços externos estejam publicados.

A migration `20261213220000_whatsapp_final_validation.sql` existe no repositório, mas a sua aplicação no Supabase real não foi confirmada nesta auditoria. A publicação das Edge Functions também depende dos secrets de deploy descritos em `.github/workflows/deploy-edge-functions.yml`; a presença de um workflow não prova que o deploy ocorreu.

## 9. Limites desta auditoria

A análise foi feita por leitura estática da árvore e de ficheiros seleccionados. Não foram executadas consultas na base de dados de produção, não foram testadas credenciais SIP/GA4, não foram feitas chamadas reais, não foram ouvidos ficheiros de gravação e não foi verificada a aplicação das migrations no servidor. Esses pontos ficam como validações operacionais próprias, não como funcionalidades concluídas.


## Revalidação de segurança realizada no início da etapa 2

O ficheiro `.env` versionado foi inspeccionado sem divulgar valores. Continha apenas comentários e espaços, sem variáveis activas nem credenciais configuradas. A sua remoção do controlo de versão foi incluída na etapa 2; o `.gitignore` já contém regras para impedir novo rastreio de ficheiros de ambiente. Portanto, a presença do ficheiro era uma falha de higiene do repositório, mas não foi encontrada exposição de segredo nesse ficheiro.
