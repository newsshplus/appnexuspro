# NexusPro 2027 · Etapa 7/8 · Google Analytics 4

## Objectivo

Ligar a propriedade GA4 ao NexusPro através da Google Analytics Data API v1, com consultas somente de leitura e credenciais mantidas exclusivamente nas Edge Functions Supabase.

## Implementação

- Edge Function `ga4-analytics`, protegida por autenticação administrativa.
- Autenticação Google por conta de serviço e JWT RS256, com token OAuth temporário em cache na instância da função.
- Consultas agregadas para utilizadores, sessões, novos utilizadores, visualizações, eventos, receita, evolução diária, canais, campanhas, páginas de entrada, países e dispositivos.
- Interface própria em `/ga4`; não reutiliza nem altera o Analytics legado de produtos, XML e IPI.
- Períodos de 7, 30, 90, 180 ou 365 dias, terminando no dia anterior para evitar dados incompletos do dia corrente.
- Apenas métricas e dimensões predefinidas no backend; não aceita nomes arbitrários enviados pelo browser.
- Sem escrita de eventos no GA4, sem alteração da configuração de tracking e sem identificação individual de visitantes.

## Configuração necessária no Supabase

Adicionar os seguintes secrets às Edge Functions do projecto:

- `GA4_SERVICE_ACCOUNT_JSON`: JSON integral da conta de serviço Google Cloud.
- `GA4_PROPERTY_ID`: ID numérico da propriedade GA4.

A conta de serviço deve ser adicionada à propriedade GA4 com permissão de leitura e a Google Analytics Data API deve estar activada no projecto Google Cloud. Nunca colocar o JSON, a chave privada ou tokens no frontend, em migrations ou no Git.

## Limites e validação operacional

- O CI valida sintaxe, tipos, lint, testes e build, mas não consegue confirmar credenciais ou acesso à propriedade Google.
- A consulta real só pode ser validada depois de os secrets serem configurados no ambiente Supabase.
- A API respeita a identidade de relatórios, limites de privacidade e eventuais thresholding/amostragem da propriedade.
- Esta etapa não altera a propriedade GA4 nem instala tags de tracking no website.
