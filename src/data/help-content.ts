import { EXTRA_TOPICS, MEDIA_BY_TOPIC } from "./help-content-extra";
export interface HelpTopic {
  id: string;
  category: HelpCategory;
  title: string;
  purpose: string;         // O que é / para que serve
  howTo: string;           // Resumo de como usar (linha única)
  supportTip: string;      // Dica para atendimento ao cliente
  steps?: string[];        // Passo a passo detalhado
  filters?: string[];      // Filtros disponíveis e como aplicá-los
  updates?: string;        // Como os dados são atualizados / periodicidade
  troubleshooting?: { problem: string; solution: string }[]; // Problemas comuns
  shortcuts?: string[];    // Atalhos / botões importantes
  routes?: string[];       // Rotas onde o tópico aparece (destaque contextual)
  summary?: string;        // Resumo em 1-2 linhas (mostrado fechado, na busca e no resumo geral)
  media?: HelpMedia[];     // Imagens, GIFs e vídeos (arquivos em public/help/)
}

export interface HelpMedia {
  type: "image" | "gif" | "video";
  src: string;             // ex.: "/help/compras-china.svg" ou "/help/videos/compras-china.mp4"
  caption: string;
}

export type HelpCategory =
  | "Primeiros Passos"
  | "Dashboard & War Room"
  | "Vendas & Comissão"
  | "Fiscal"
  | "Operações"
  | "E-commerce"
  | "IA & Conteúdo"
  | "Alertas & Automação"
  | "WhatsApp & Atendimento"
  | "Compras & Importação"
  | "Conta, Acesso & Sistema"
  | "Solução de Problemas";

export const HELP_CATEGORIES: HelpCategory[] = [
  "Primeiros Passos",
  "Dashboard & War Room",
  "Vendas & Comissão",
  "Fiscal",
  "Operações",
  "E-commerce",
  "IA & Conteúdo",
  "Alertas & Automação",
  "WhatsApp & Atendimento",
  "Compras & Importação",
  "Conta, Acesso & Sistema",
  "Solução de Problemas",
];

const BASE_TOPICS: HelpTopic[] = [
  // ─────────────────── PRIMEIROS PASSOS ───────────────────
  {
    id: "intro-visao-geral",
    category: "Primeiros Passos",
    title: "Visão geral do Nexus",
    purpose:
      "Nexus é a central operacional da NextSolutions: unifica vendas (planilha oficial), Magento (e-commerce), fiscal (NCM/TIPI), IA (conteúdo, score, coach) e alertas em uma única interface.",
    howTo:
      "A navegação é feita pela sidebar à esquerda, organizada em Hubs: Vendas, Operações, IA, Fiscal, Conta.",
    supportTip:
      "Se um usuário não vê determinado menu, é permissionamento (Admin → Controle de Acesso). Admin sempre vê tudo.",
    steps: [
      "Faça login com o e-mail cadastrado (Google OAuth ou senha).",
      "A tela inicial é o War Room — visão executiva do dia.",
      "Use a sidebar para ir aos Hubs. Cada Hub tem abas internas (ex.: Vendas → Relatórios / Metas / Pagamento).",
      "O botão 'Atualizar Tudo' (topo do Dashboard) força ressincronização de planilha, Magento e feed.",
      "O botão de ajuda (?) no canto abre esta central; ela destaca automaticamente os tópicos da tela atual.",
    ],
    shortcuts: [
      "Ícone ? no canto → Central de Ajuda contextual",
      "Sol/Lua no rodapé da sidebar → alternar tema",
      "Botão 'Atualizar Tudo' → força sync global",
    ],
  },
  {
    id: "intro-fontes-dados",
    category: "Primeiros Passos",
    title: "De onde vem cada dado",
    purpose:
      "Entender as fontes evita confusão quando os números divergem entre telas.",
    howTo:
      "Cada módulo consome uma fonte diferente; sempre confira qual está em uso.",
    supportTip:
      "Regra de ouro: Vendas/Comissão = planilha oficial (status 'Faturada' + coluna Y 'Valor s/Frete'). E-commerce = Magento REST. Fiscal = Google Merchant XML.",
    steps: [
      "Planilha Google (vendas oficiais) → Relatórios, Metas, Comissão, War Room.",
      "Magento REST API → Auditoria comercial, checkout health, RFM, estoque preditivo, monitor de preços.",
      "Google Merchant Feed (XML) → Repositório fiscal, NCM Auditor, produtos.",
      "TIPI oficial (Receita Federal) → verificação semanal de alíquotas NCM.",
      "APIs externas → BrasilAPI/ReceitaWS (CNPJ), Mercado Livre (concorrência), câmbio (EUR/BRL).",
    ],
    updates:
      "Automático a cada 1h via cron interno + manual via botão 'Atualizar Tudo'. Verificação TIPI é semanal.",
  },

  // ─────────────────── DASHBOARD & WAR ROOM ───────────────────
  {
    id: "war-room",
    category: "Dashboard & War Room",
    title: "War Room — Painel Executivo",
    purpose:
      "Visão consolidada do dia: venda do dia, metas, comissão, ranking de vendedores e saúde do negócio.",
    howTo:
      "Use os filtros de período no topo. Clique num ponto do gráfico para filtrar tudo por aquele dia; clique de novo para limpar.",
    supportTip:
      "Se o cliente diz que 'os números não batem', 90% dos casos é filtro de período errado ou vendas ainda não 'Faturadas' na planilha.",
    steps: [
      "Ao abrir, o card 'Venda de Hoje' já mostra a data atual.",
      "No card, clique no ícone de calendário para escolher outro dia — o detalhamento por vendedor/setor acompanha.",
      "Card 'Saúde do Negócio' combina Comercial (metas), E-commerce (checkout/estoque), Câmbio (EUR) e Fiscal (NCM). Clique para expandir.",
      "Gráfico de evolução: clique num ponto para aplicar filtro de dia global; clique de novo para remover.",
      "Ranking de vendedores considera comissão por faixa (Start/Média/Top/Bônus).",
    ],
    filters: [
      "Período: Hoje / 7 dias / 30 dias / Personalizado.",
      "Vendedor: seleção múltipla no seletor lateral.",
      "Setor: filtro global via seletor 'Setor' no topo.",
      "Dia específico: clique num ponto do gráfico OU no calendário do card 'Venda de Hoje'.",
    ],
    updates:
      "Refresh automático a cada 1h + a cada clique em 'Atualizar Tudo'. Quando qualquer setor ou usuário atualiza, todas as telas recebem os dados novos sozinhas, sem novo clique.",
    troubleshooting: [
      { problem: "Venda do dia zerada mesmo tendo vendido", solution: "A planilha só entra quando a NF é emitida (status 'Faturada'). Clique em 'Atualizar Tudo' após o faturamento." },
      { problem: "Números diferem do Relatório", solution: "Confirme que o período é o mesmo e que o filtro de vendedor/setor está sincronizado." },
    ],
    routes: ["/", "/war-room"],
  },
  {
    id: "saude-negocio",
    category: "Dashboard & War Room",
    title: "Card 'Saúde do Negócio'",
    purpose:
      "Índice único (0-10) que combina Comercial (atingimento de metas), E-commerce (checkout + estoque), Câmbio (variação EUR) e Reputação (Reclame Aqui + reclamações internas).",
    howTo:
      "Aparece no topo do War Room. Clique para expandir cada dimensão e ver o valor bruto.",
    supportTip:
      "Um score baixo em 'Reputação' indica que há SKUs com menções em reclamações — clique para ver quais.",
    steps: [
      "Pesos ajustáveis via Admin → Configurações do Sistema (tabela system_settings).",
      "Reputação combina nota Reclame Aqui + volume de menções + NPS interno.",
      "E-commerce considera taxa de abandono de checkout e cobertura de estoque.",
    ],
    updates: "Recalculado a cada sync (1h) e ao carregar a página.",
  },

  // ─────────────────── VENDAS & COMISSÃO ───────────────────
  {
    id: "vendas-relatorios",
    category: "Vendas & Comissão",
    title: "Detalhamento de Vendas (NF)",
    purpose:
      "Lista todas as notas fiscais faturadas por período/vendedor, com validação humana e comentários do pedido.",
    howTo:
      "Abas: 'Para Validar' (60 dias) · 'Validados' (60 dias) · 'Todos' (500 últimos). Clique numa linha para abrir o Detalhamento do Pedido.",
    supportTip:
      "Linhas em amarelo/verde-limão têm comentário do cliente. Linhas em verde-esmeralda já foram validadas — o tooltip mostra quem validou.",
    steps: [
      "Escolha a aba conforme a intenção: validar novos, revisar validados ou consultar tudo.",
      "Use os filtros de vendedor + período no topo.",
      "Clique em uma linha para abrir o pedido: NF, cliente, itens, comentário Magento e código do pedido (ex.: '212').",
      "Clique em 'Validar' para marcar como conferido — a linha muda para verde e registra usuário + data.",
      "Exporte via PDF/Imprimir no topo direito (respeita o filtro atual).",
    ],
    filters: [
      "Vendedor (multi-seleção)",
      "Período (últimos 60d nas abas de validação; 500 registros em 'Todos')",
      "Busca livre por número da NF, cliente ou SKU",
    ],
    updates:
      "Sincroniza da planilha automaticamente a cada 1h e ao clicar em 'Atualizar Tudo'. Validações são gravadas em tempo real.",
    troubleshooting: [
      { problem: "Não consigo validar — aparece 'já validado'", solution: "É uma condição de corrida de sessão; recarregue a página. Foi corrigido com upsert." },
      { problem: "Comentário do pedido não aparece", solution: "Alguns pedidos não têm comentário; a busca segue: order_comment → checkout_comment → customer_note → status_histories → códigos históricos ('212')." },
    ],
    routes: ["/vendas?tab=relatorios", "/relatorios"],
  },
  {
    id: "vendas-metas",
    category: "Vendas & Comissão",
    title: "Metas & Plano IA",
    purpose:
      "Definição de metas por vendedor + plano de ação coaching gerado por IA, com cálculo de 'ritmo necessário'.",
    howTo:
      "Ajuste metas individualmente ou em massa. Clique em 'Gerar Plano IA' para receber recomendações personalizadas.",
    supportTip:
      "O plano IA consome tokens de IA — se estiver bloqueado, é o token expirado (Admin → renovar).",
    steps: [
      "Escolha o vendedor no seletor superior.",
      "Digite a meta do mês; use 'Aplicar em massa' para atualizar vários de uma vez.",
      "Verifique o cálculo 'Ritmo necessário': quanto precisa vender por dia útil vs média dos últimos 7 dias.",
      "Clique 'Gerar Plano IA' — retorna diagnóstico + ações estruturadas.",
      "O plano é coaching: foca no que fazer, não em 'realizado x meta' (isso já aparece em outros cards).",
    ],
    updates:
      "Metas persistem no perfil. Ritmo recalcula ao carregar. Plano IA é sob demanda (não fica salvo).",
    routes: ["/vendas?tab=metas", "/metas"],
  },
  {
    id: "vendas-pagamento",
    category: "Vendas & Comissão",
    title: "Relatório de Pagamento (Comissão)",
    purpose:
      "Cálculo automático da comissão do vendedor por faixa: Start 60% · Média 80% · Top 100% · Bônus 101%.",
    howTo:
      "Selecione vendedor + mês, ajuste deduções manuais (NF + valor) e exporte PDF para pagamento.",
    supportTip:
      "Devoluções e frete já são descontados automaticamente. Se contestarem valor, verifique a lista de deduções no rodapé do PDF.",
    steps: [
      "Selecione o mês de referência (padrão: mês corrente).",
      "Selecione o vendedor. A tela mostra: faturamento faturado, % atingimento, faixa aplicada, comissão bruta.",
      "Adicione deduções manuais: informe número da NF + valor a deduzir. Elas ficam listadas em 'Deduções'.",
      "Clique 'Exportar PDF' — gera relatório oficial com todas as linhas e o valor líquido final.",
      "PDF respeita margens de 8mm; use data-pdf-section para páginas quebradas corretamente.",
    ],
    filters: ["Vendedor", "Mês de referência", "Filtro de status = apenas 'Faturada'"],
    updates:
      "Números vêm da mesma sync da planilha (1h). Deduções manuais são gravadas na hora.",
    routes: ["/vendas?tab=pagamento", "/pagamento"],
  },
  {
    id: "vendas-carrinhos",
    category: "Vendas & Comissão",
    title: "Carrinhos Abandonados",
    purpose: "Pedidos que iniciaram checkout mas não converteram — base para campanhas de recuperação.",
    howTo: "Filtre por período. Exporte para campanha de e-mail/WhatsApp.",
    supportTip: "Dados vêm do Magento; se zerado, confira Conta → Integração e o log da API.",
    filters: ["Período (7/30/60/90 dias)", "Valor mínimo do carrinho", "Cliente identificado vs anônimo"],
    updates: "Sync horário via Magento REST (1000 itens/página).",
    routes: ["/vendas?tab=carrinhos", "/abandoned-carts"],
  },
  {
    id: "vendas-catalogo",
    category: "Vendas & Comissão",
    title: "Catálogo de Produtos",
    purpose:
      "Base de produtos com preços reverse-engineered (Vista s/IPI, Prazo s/IPI, margens).",
    howTo: "Busque por SKU/descrição. Clique para ver composição de preço, IPI e concorrência.",
    supportTip:
      "Preços 'sem IPI' = base para B2B; 'com IPI' = preço final B2C. Não é cadastro de clientes.",
    filters: ["SKU", "Categoria", "Fornecedor", "Faixa de margem"],
    routes: ["/vendas?tab=clientes", "/clientes"],
  },

  // ─────────────────── FISCAL ───────────────────
  {
    id: "fiscal-ncm-auditor",
    category: "Fiscal",
    title: "Auditor NCM",
    purpose:
      "Compara NCM cadastrado × NCM sugerido pela IA + TIPI para identificar erros de classificação fiscal.",
    howTo:
      "Rode 'Auditoria em Massa' ou audite produto individual. Justificativas seguem a NESH.",
    supportTip:
      "Sugestões são consultivas — decisão final é do responsável fiscal. Salve a justificativa antes de alterar no ERP.",
    steps: [
      "Aba 'Auditor NCM' no Hub Fiscal.",
      "Clique 'Auditoria em Massa' para processar todos os SKUs do repositório (leva alguns minutos).",
      "Ou busque um SKU e clique 'Auditar' individualmente.",
      "A IA retorna: NCM atual, NCM sugerido, TIPI alíquota, justificativa NESH.",
      "Aceite/rejeite. Justificativas aceitas ficam salvas para histórico.",
    ],
    filters: ["SKU", "Divergência (só mostrar diferentes)", "Categoria fiscal"],
    updates:
      "Base TIPI é conferida semanalmente com a Receita Federal — alíquotas divergentes geram alerta 'ncm_aliquota_alterada'.",
    routes: ["/fiscal"],
  },
  {
    id: "fiscal-simulador",
    category: "Fiscal",
    title: "Simulador de IPI e Impacto de Câmbio",
    purpose:
      "Engenharia reversa do impacto do IPI no preço final + histórico de impacto do câmbio em produtos importados.",
    howTo:
      "Informe preço base, alíquota e regime. Veja também o histórico de recálculos de custo por variação cambial.",
    supportTip:
      "Não substitui parecer contábil. SC usa ICMS 17% interno ou 12%/7% interestadual.",
    steps: [
      "Preencha: preço base, IPI %, regime (Simples/Lucro Real).",
      "O sistema calcula: preço pós-IPI, margem líquida, preço de venda sugerido.",
      "Aba 'Impacto do Câmbio': lista snapshots de custo dos produtos marcados como 'importados', com data e cotação EUR/BRL.",
      "Novo snapshot é gerado automaticamente quando o câmbio varia acima do threshold.",
    ],
    routes: ["/fiscal"],
  },
  {
    id: "fiscal-classificador",
    category: "Fiscal",
    title: "Classificador de Produtos por IA",
    purpose: "Classifica NCM a partir de imagem ou descrição textual usando IA.",
    howTo: "Envie foto ou descrição. IA retorna NCM sugerido + justificativa NESH.",
    supportTip: "Sempre valide com a TIPI vigente. Imagem clara e descrição objetiva melhoram a acurácia.",
    routes: ["/fiscal"],
  },
  {
    id: "fiscal-repositorio",
    category: "Fiscal",
    title: "Repositório Fiscal (Google Feed)",
    purpose: "Fonte oficial de produtos e NCMs, importada do XML do Google Merchant.",
    howTo: "Admin sincroniza via botão 'Sync Google Feed'. Base para todo o módulo fiscal.",
    supportTip: "Se um produto não aparece em outras telas, provavelmente não está no XML de origem.",
    updates: "Manual pelo Admin ou automático se agendado. Colunas fixas: Y=Valor s/Frete, V=Transportadora.",
    routes: ["/fiscal"],
  },
  {
    id: "fiscal-tipi",
    category: "Fiscal",
    title: "Verificação semanal da TIPI",
    purpose:
      "Compara alíquotas oficiais da Receita Federal com as cadastradas no sistema; divergências geram alerta.",
    howTo: "Automático — nenhuma ação necessária. Alertas aparecem na Central de Alertas.",
    supportTip: "Se aparecer alerta 'ncm_aliquota_alterada', valide com o contador antes de propagar.",
    updates: "Cron semanal (domingo madrugada). Log em tipi_change_log.",
  },

  // ─────────────────── OPERAÇÕES ───────────────────
  {
    id: "op-estoque",
    category: "Operações",
    title: "Estoque (Inventory)",
    purpose: "Dashboard de estoque com alertas de ruptura, cobertura em dias e menções em reclamações.",
    howTo:
      "Filtre por categoria/fornecedor. Ordene por 'cobertura em dias' para priorizar compras.",
    supportTip:
      "Badge 'Mencionado em reclamações' indica SKUs que aparecem no Reclame Aqui — tooltip mostra os casos.",
    filters: [
      "Categoria",
      "Fornecedor",
      "Cobertura mínima (dias)",
      "Estoque zerado (toggle)",
      "Com menções em reclamações (toggle)",
    ],
    updates: "Sync horário do ERP; divergência de minutos é normal após emitir NF.",
    routes: ["/operacoes?tab=estoque", "/inventory"],
  },
  {
    id: "op-importar",
    category: "Operações",
    title: "Importar Dados",
    purpose: "Hub para importações manuais (planilhas, XML, CSV).",
    howTo:
      "Escolha o tipo, arraste o arquivo e valide o preview antes de confirmar.",
    supportTip: "Importações são upsert (não duplicam). Guarde o arquivo original como backup.",
    routes: ["/operacoes?tab=importar", "/import"],
  },
  {
    id: "op-analise-produtos",
    category: "Operações",
    title: "Análise de Produtos",
    purpose: "Composição de preço (Vista s/IPI, Prazo s/IPI), margens e concorrência por SKU.",
    howTo: "Busque o SKU. Veja composição de preço, margem, IPI e concorrentes.",
    supportTip: "Sem IPI = base B2B. Com IPI = final B2C.",
    routes: ["/operacoes?tab=analise", "/analysis"],
  },
  {
    id: "op-transportadoras",
    category: "Operações",
    title: "Transportadoras",
    purpose: "Ranking e histórico de transportadoras + casos 'Via Cliente' (frete pago pelo cliente).",
    howTo: "Filtre por período e transportadora. Ordene por volume ou prazo médio.",
    supportTip: "Coluna V da planilha é a fonte. Vazia → 'Não informada'.",
    routes: ["/operacoes?tab=transportadoras", "/transportadoras"],
  },
  {
    id: "op-intranet",
    category: "Operações",
    title: "Intranet Busca",
    purpose: "Busca unificada em documentos e páginas internas.",
    howTo: "Digite palavra-chave; resultados rankeados por relevância.",
    supportTip: "Indexação diária. Documentos novos podem levar até 24h.",
    routes: ["/operacoes?tab=intranet", "/intranet-busca"],
  },

  // ─────────────────── E-COMMERCE ───────────────────
  {
    id: "ec-visao-geral",
    category: "E-commerce",
    title: "E-commerce → Visão Geral",
    purpose: "Dashboard IA de vendas, estoque e previsão de demanda do Magento (consolidado).",
    howTo: "Sub-aba 'Visão Geral' dentro de Operações → E-commerce. Atualize via 'Atualizar Tudo'.",
    supportTip: "Substitui as antigas telas 'Magento BI' e 'Magento Relatórios' — tudo unificado.",
    routes: ["/operacoes?tab=ecommerce", "/ecommerce-health"],
  },
  {
    id: "ec-auditoria",
    category: "E-commerce",
    title: "E-commerce → Auditoria Comercial",
    purpose: "KPIs comerciais Magento: faturamento, ticket médio, abandono e cupons.",
    howTo: "Sub-aba 'Auditoria'. Compare períodos com o seletor do topo.",
    supportTip: "Valores em BRL, com e sem cupons aplicados. Taxa de abandono = carrinhos abandonados ÷ pedidos.",
    filters: ["Período", "Com/sem cupom", "Canal (site/marketplace)"],
  },
  {
    id: "ec-cupons",
    category: "E-commerce",
    title: "Desempenho de Cupons",
    purpose: "Análise unificada de cupons: uso, receita gerada, ticket médio e conversão por código.",
    howTo: "Sub-aba 'Cupons' dentro de E-commerce. Todos os módulos usam o mesmo hook (useCouponPerformance).",
    supportTip: "Se números divergirem entre telas, é bug — abra chamado. Fonte única de verdade.",
  },
  {
    id: "ec-checkout",
    category: "E-commerce",
    title: "E-commerce → Checkout Health",
    purpose: "Diagnóstico do funil de checkout: onde a maior parte dos clientes desiste.",
    howTo: "Sub-aba 'Checkout Health'. Foque em etapas com >30% de abandono.",
    supportTip: "Melhorias em etapas críticas costumam trazer o maior ROI.",
  },
  {
    id: "ec-rfm",
    category: "E-commerce",
    title: "Clientes RFM (Recência, Frequência, Valor)",
    purpose: "Segmentação de clientes para priorizar campanhas de retenção e reativação.",
    howTo: "Sub-aba 'Clientes RFM'. Foque em Champions (VIP) e At-Risk (reativação).",
    supportTip: "Recalculado a cada sync. Mudanças rápidas indicam sazonalidade real, não bug.",
  },
  {
    id: "ec-estoque-preditivo",
    category: "E-commerce",
    title: "Estoque Preditivo",
    purpose: "Previsão de ruptura por SKU com base na velocidade de venda dos últimos 30 dias.",
    howTo: "Sub-aba 'Estoque Preditivo'. Ordene por cobertura crescente.",
    supportTip: "Produtos novos (<30 dias) podem ter previsão imprecisa.",
  },
  {
    id: "ec-precos",
    category: "E-commerce",
    title: "Monitor de Preços (Concorrência)",
    purpose:
      "Compara preços de SKUs com concorrentes. Duas fontes: Mercado Livre (grátis, diária) e Google Shopping (via SerpAPI, sob demanda).",
    howTo:
      "Sub-aba 'Monitor de Preços'. Clique no ícone de olho para abrir a página do concorrente.",
    supportTip:
      "Badge mostra a fonte: 'ML' (Mercado Livre free) ou 'Google' (custa créditos SerpAPI). Prefira ML sempre que possível.",
    filters: ["SKU", "Diferença de preço mínima", "Fonte (ML/Google)"],
    updates: "ML: automático 1x/dia via pg_cron para top SKUs. Google: manual, sob demanda.",
    troubleshooting: [
      { problem: "Link do concorrente é bloqueado pelo Google", solution: "Corrigido: usamos synthetic anchor click com rel=noopener; sem tbm=shop." },
    ],
  },

  // ─────────────────── IA & CONTEÚDO ───────────────────
  {
    id: "ia-hub",
    category: "IA & Conteúdo",
    title: "Hub de IA — Visão Geral",
    purpose: "Reúne Estúdio, Títulos Virais, Blog/eBook, Conteúdo (SocialPost), Score, Reclame Aqui.",
    howTo: "Sidebar → IA. Cada aba é uma ferramenta independente.",
    supportTip: "Política Free-First: modelos gratuitos vêm marcados; pagos exigem confirmação por diálogo.",
    routes: ["/ia"],
  },
  {
    id: "ia-estudio",
    category: "IA & Conteúdo",
    title: "Estúdio Criativo",
    purpose: "Geração de imagens e criativos para campanhas.",
    howTo:
      "Descreva o criativo. Modelos gratuitos vêm marcados 'Free'; pagos abrem aviso de custo.",
    supportTip:
      "Se cliente reclamar de cobrança, verifique se selecionou um modelo pago sem querer.",
    steps: [
      "Aba 'Estúdio'.",
      "Descreva a imagem no prompt (seja específico: público, cores, estilo).",
      "Escolha o modelo — badge 'Free' vs 'Pago' + custo estimado.",
      "Ao clicar em modelo pago, aparece diálogo de confirmação.",
      "Imagem gerada pode ser baixada ou reutilizada nas outras ferramentas.",
      "Seção 'Sugestões baseadas em dados': mostra 3 produtos alta margem × baixa saída dos últimos 30 dias para inspirar conteúdo.",
    ],
    routes: ["/ia?tab=estudio", "/estudio-criativo"],
  },
  {
    id: "ia-titulos",
    category: "IA & Conteúdo",
    title: "Títulos Virais",
    purpose: "Gerador de títulos e headlines otimizados para conversão (variações A/B).",
    howTo: "Informe tema + público. IA sugere variações.",
    supportTip: "Nicho > genérico. Quanto mais específico o público, melhor a saída.",
    routes: ["/ia?tab=titulos", "/titulos-virais"],
  },
  {
    id: "ia-blog",
    category: "IA & Conteúdo",
    title: "Blog & eBook",
    purpose: "Redação assistida por IA para blog e materiais ricos.",
    howTo: "Escolha template, preencha briefing e revise antes de publicar.",
    supportTip: "IA pode inventar dados — revisão humana é obrigatória.",
    routes: ["/ia?tab=blog", "/blog-vendas"],
  },
  {
    id: "ia-conteudo",
    category: "IA & Conteúdo",
    title: "Hub de Conteúdo (SocialPost)",
    purpose: "Consolida geração de post, imagem e roteiro em uma UI só.",
    howTo: "Selecione a aba (post/imagem/vídeo) e siga o fluxo.",
    supportTip: "Idiomas: PT / EN / ES apenas. Outros idiomas retornam erro amigável.",
    routes: ["/ia?tab=conteudo", "/criativos"],
  },
  {
    id: "ia-score",
    category: "IA & Conteúdo",
    title: "Score de Crédito + Carteira de Risco",
    purpose:
      "Análise de risco por CNPJ (BrasilAPI + ReceitaWS + IA analista sênior). Cada análise fica salva na 'Carteira de Risco'.",
    howTo:
      "Cole o CNPJ ou envie documento (CSV/imagem). Recebe score 1-5 estrelas + parecer.",
    supportTip: "Advisory, não substitui análise humana. Score baseado em dados públicos + heurística IA.",
    steps: [
      "Aba 'Score' → cole CNPJ ou envie arquivo.",
      "Sistema consulta BrasilAPI + ReceitaWS para dados cadastrais reais.",
      "IA gera parecer com persona 'analista sênior'.",
      "Resultado é salvo automaticamente na tabela credit_analyses.",
      "Aba 'Carteira de Risco': lista histórico completo com filtro por CNPJ, data ou faixa de score.",
    ],
    updates: "Cada análise é on-demand. Dados cadastrais são consultados no momento.",
    routes: ["/ia?tab=score", "/score"],
  },
  {
    id: "ia-reclame",
    category: "IA & Conteúdo",
    title: "Reclame Aqui — Análise",
    purpose: "Consulta e análise de reputação: nota, volume de reclamações, temas recorrentes.",
    howTo: "Busque por marca ou CNPJ. Métricas atualizadas periodicamente via scraping direto.",
    supportTip: "Se números parecerem defasados, é sincronização — não é ao vivo.",
    updates: "Scraping periódico (não em tempo real). Base alimenta a 'Saúde Reputacional' no War Room.",
    routes: ["/ia?tab=reclame", "/reclame-aqui"],
  },
  {
    id: "ia-coach",
    category: "IA & Conteúdo",
    title: "AI Sales Coach",
    purpose: "Estratégias por nicho e canal com viés de neurovendas.",
    howTo: "Aparece dentro do Hub de Vendas. Cada canal tem separador visual próprio.",
    supportTip: "Focado em técnica de venda, não em dados operacionais.",
  },
  {
    id: "ia-consultor-social",
    category: "IA & Conteúdo",
    title: "Consultor Social (Multi-Vídeo)",
    purpose: "Gera planos multi-vídeo com roteiros detalhados (limite 6000 tokens).",
    howTo: "Descreva a campanha; IA retorna estrutura de vídeos + roteiros.",
    supportTip: "Melhor para campanhas de médio prazo (4-8 vídeos).",
  },

  // ─────────────────── ALERTAS & AUTOMAÇÃO ───────────────────
  {
    id: "alerta-central",
    category: "Alertas & Automação",
    title: "Central de Alertas",
    purpose:
      "Regras de alerta configuráveis que rodam periodicamente (cron 3h) e disparam WhatsApp.",
    howTo:
      "Admin → Central de Alertas. Cada regra tem: tipo, condição, destinatário, ativa/pausada.",
    supportTip:
      "Tipos hoje: estoque_critico, rfm_em_risco, cambio_impacto_produtos, ncm_aliquota_alterada.",
    steps: [
      "Admin → Central de Alertas.",
      "Clique 'Nova Regra' e escolha o tipo.",
      "Defina os thresholds (ex.: cobertura estoque < X dias).",
      "Adicione destinatário (WhatsApp).",
      "Ative. A checagem roda a cada 3h via pg_cron.",
      "Para pausar temporariamente, use o toggle sem apagar a regra.",
    ],
    updates: "Cron a cada 3h. WhatsApp usa módulo _shared/whatsapp.ts (centralizado).",
    troubleshooting: [
      { problem: "Não recebo o WhatsApp", solution: "Confira o número em Admin → Conexões WhatsApp. Verifique se a instância está online." },
    ],
  },
  {
    id: "auto-atualizar-tudo",
    category: "Alertas & Automação",
    title: "Botão 'Atualizar Tudo'",
    purpose:
      "Força ressincronização global: planilha de vendas, Magento, Google Feed, câmbio.",
    howTo:
      "Botão no topo do Dashboard. Uso quando os números parecerem desatualizados.",
    supportTip:
      "Vale para o sistema inteiro: ao terminar, todos os setores recarregam sozinhos (lib/data-refresh.ts). Não é preciso clicar de novo em cada tela.",
    steps: [
      "Clique 'Atualizar Tudo'.",
      "O sistema dispara sincronizações em paralelo (planilha via syncFromSheet, Magento, feed, câmbio).",
      "As telas recarregam assim que a planilha e os pedidos entram, e de novo ao final; pode trocar de setor enquanto isso.",
      "Sync automática já roda a cada 1h — o botão é para forçar antes disso.",
    ],
    troubleshooting: [
      { problem: "Botão parece não atualizar nada", solution: "Confirme que o token de IA não expirou (Admin). Verifique log em Admin → Logs de Atividade." },
      { problem: "Demora muito", solution: "Sync pesada pode levar até 60s. Não clique novamente até terminar." },
    ],
  },
  {
    id: "auto-cron",
    category: "Alertas & Automação",
    title: "Sincronizações Automáticas (pg_cron)",
    purpose: "Rodam mesmo com o sistema fechado, no servidor.",
    howTo: "Configuração via Admin (não altere sem entender impacto).",
    supportTip:
      "Frequências: sync geral 1h · alertas 3h · câmbio 24/7 · concorrência ML 1x/dia · TIPI 1x/semana.",
  },

  // ─────────────────── CONTA, ACESSO & SISTEMA ───────────────────
  {
    id: "conta-configuracoes",
    category: "Conta, Acesso & Sistema",
    title: "Configurações Gerais",
    purpose: "Preferências, tema, permissões e opções avançadas do sistema.",
    howTo: "Aba 'Configurações' dentro de Conta & Sistema.",
    supportTip: "Alterações de permissão só afetam não-admin. Admin sempre vê tudo.",
    routes: ["/admin?tab=configuracoes", "/configuracoes"],
  },
  {
    id: "conta-acesso",
    category: "Conta, Acesso & Sistema",
    title: "Controle de Acesso (RBAC granular)",
    purpose:
      "Admin controla quais botões e menus cada usuário vê — granularidade por elemento da UI.",
    howTo:
      "Admin → Controle de Acesso. Marque/desmarque itens por usuário.",
    supportTip:
      "Se o cliente diz 'sumiu um botão', 99% é permissão retirada — não bug.",
  },
  {
    id: "conta-links",
    category: "Conta, Acesso & Sistema",
    title: "Links Customizados na Sidebar",
    purpose: "Admin adiciona links externos (ex.: ERP, ferramentas) direto na sidebar.",
    howTo:
      "Admin → Links Customizados. Escolha nome, URL e ícone (Lucide icon map).",
    supportTip:
      "Links iframe têm proteção anti-loop (mesma origem). Se um site bloqueia iframe (X-Frame-Options), abre em nova aba.",
  },
  {
    id: "conta-integracao",
    category: "Conta, Acesso & Sistema",
    title: "Integração E-commerce (Magento)",
    purpose: "Credenciais Magento REST API.",
    howTo: "Informe URL da loja, usuário e chave. Teste antes de salvar.",
    supportTip: "Erro 401/403 = credenciais inválidas. Erro CORS = URL sem HTTPS.",
    routes: ["/admin?tab=integracao", "/ecommerce-integracao"],
  },
  {
    id: "conta-tema",
    category: "Conta, Acesso & Sistema",
    title: "Alternar Tema (Claro/Escuro)",
    purpose: "Troca instantânea entre modo claro e escuro.",
    howTo: "Botão no rodapé da sidebar (ícone Sol/Lua).",
    supportTip: "Preferência salva no navegador — trocar dispositivo redefine para padrão do sistema.",
  },
  {
    id: "conta-logs",
    category: "Conta, Acesso & Sistema",
    title: "Logs de Atividade",
    purpose:
      "Rastreia ações críticas: exportação PDF, impressão, uso de IA — não rastreia navegação.",
    howTo: "Admin → Logs. Filtre por usuário, ação ou período.",
    supportTip:
      "Se auditoria pedir 'quem exportou o relatório X', o log responde. Navegação não é logada por privacidade.",
  },
  {
    id: "conta-tokens-ia",
    category: "Conta, Acesso & Sistema",
    title: "Gestão de Tokens de IA",
    purpose:
      "IA usa tokens; quando expiram, funções IA ficam bloqueadas até renovação manual pelo Admin.",
    howTo: "Admin → Tokens de IA. Renove pelo botão 'Renovar'.",
    supportTip: "Bloqueio é intencional (custo). Cliente não pode renovar sozinho.",
  },
  {
    id: "conta-pdf",
    category: "Conta, Acesso & Sistema",
    title: "Exportação PDF / Impressão",
    purpose:
      "Gera PDFs de relatórios com html2canvas + jspdf; usa data-pdf-section para paginação correta.",
    howTo:
      "Botão 'PDF' ou 'Imprimir' no topo direito da tela. Margens fixas 8mm.",
    supportTip:
      "Se a página cortar no meio de um card, é falta do atributo data-pdf-section — reporte.",
  },

  // ─────────────────── SOLUÇÃO DE PROBLEMAS ───────────────────
  {
    id: "trouble-numeros",
    category: "Solução de Problemas",
    title: "Números divergem entre telas",
    purpose: "Guia rápido de diagnóstico.",
    howTo: "Sempre confirme fonte + filtro + status antes de reportar bug.",
    supportTip: "Checklist antes de abrir chamado.",
    steps: [
      "Fonte é a mesma? (planilha vs Magento vs feed).",
      "Período é idêntico nas duas telas?",
      "Filtro de vendedor/setor está igual?",
      "Status 'Faturada' já foi aplicado na planilha?",
      "Clicou em 'Atualizar Tudo' recentemente?",
      "Se tudo bate e ainda diverge, abra chamado com prints das duas telas.",
    ],
  },
  {
    id: "trouble-chunk",
    category: "Solução de Problemas",
    title: "Erro 'Failed to fetch dynamically imported module'",
    purpose:
      "Erro clássico de deploy: navegador tem cache de chunks antigos que não existem mais.",
    howTo:
      "Sistema já tem recuperação automática: stub JS emite recarregamento forçado.",
    supportTip: "Se persistir: Ctrl+Shift+R (hard reload) ou limpar cache do navegador.",
  },
  {
    id: "trouble-ia-500",
    category: "Solução de Problemas",
    title: "Edge Function retorna 500 / 546 / 504",
    purpose: "Erros de runtime nas funções IA.",
    howTo: "Verifique tokens em Admin. Se persistir, abra chamado com log.",
    supportTip:
      "500 = DNS AI gateway (usar o endereço do gateway de IA configurado, sem hífen). 546 = limite de recursos. 504 = timeout. Todos com correção implementada.",
  },
  {
    id: "trouble-magento",
    category: "Solução de Problemas",
    title: "Magento não sincroniza",
    purpose: "Diagnóstico rápido.",
    howTo: "Conta → Integração → Testar conexão.",
    supportTip: "401 = credencial. CORS = URL sem HTTPS. Timeout = loja fora do ar ou API pesada (tentar novamente).",
  },
  {
    id: "trouble-sync-vendas",
    category: "Solução de Problemas",
    title: "Vendas do dia não aparecem",
    purpose: "Passos para destravar.",
    howTo: "1) NF já foi emitida na planilha com status 'Faturada'? 2) Clique 'Atualizar Tudo'. 3) Aguarde ~60s.",
    supportTip:
      "Sync automático é horário; se acabou de faturar, o botão 'Atualizar Tudo' força imediatamente.",
  },

  // ─────────────────── NOVAS FUNCIONALIDADES (Feature Flags) ───────────────────
  {
    id: "feature-flags-ai-insights",
    category: "IA & Conteúdo",
    title: "AI Insights",
    purpose:
      "Painel avançado de IA que gera KPIs, diagnósticos e recomendações automáticas baseadas em seus dados de vendas e marketing.",
    howTo:
      "Admin → Configurações → Feature Flags → Ative 'AI Insights'. O painel aparece no menu principal.",
    supportTip:
      "Requer: Tokens de IA ativos. Dados sincronizados (planilha + Magento).",
    steps: [
      "Admin → Configurações → Feature Flags.",
      "Ative o toggle 'AI Insights'.",
      "Os tokens de IA devem estar renovados (Admin → Tokens de IA).",
      "O painel aparece na sidebar como 'AI Insights'.",
      "Use os filtros de período e KPI para explorar.",
    ],
    filters: ["Período (7/30/60 dias)", "KPI específico", "Vendedor"],
    updates: "Recalculado a cada 1h + ao clicar em 'Atualizar Tudo'.",
    routes: ["/ai-insights"],
  },
  {
    id: "feature-flags-whatsapp",
    category: "Alertas & Automação",
    title: "WhatsApp Integration",
    purpose:
      "Canal de mensagens centralizado: recebimento via webhook, envio automático de notificações (pedidos, carrinhos abandonados) e bot de atendimento.",
    howTo:
      "Admin → Configurações → Feature Flags → Ative 'WhatsApp Integration'. Configure Evolution API em Conta → Integrações.",
    supportTip:
      "Para receber mensagens: webhook registrado no Evolution API. Para enviar: URL da API + token + instância (system_settings).",
    steps: [
      "Admin → Configurações → Feature Flags → Ative 'WhatsApp Integration'.",
      "Admin → Integrações → Evolution API (URL, token, instância).",
      "Webhook do Evolution aponta para: `/api/whatsapp-inbox?inbox={id}&secret={secret}`.",
      "Mensagens chegam e são salvas em `whatsapp_conversations` + `whatsapp_messages`.",
      "Notificações automáticas usam `send-whatsapp-cambio` e funções similares.",
    ],
    updates: "Webhook em tempo real. Notificações disparadas via edge functions.",
    troubleshooting: [
      { problem: "Não recebo mensagens no WhatsApp", solution: "Verifique webhook registrado no Evolution API. Confirme URL base + caminho `/api/whatsapp-inbox`." },
      { problem: "Não consigo enviar mensagens", solution: "Confirme evolution_api_url, evolution_api_key e evolution_instance em system_settings." },
    ],
    routes: ["/whatsapp", "/admin?tab=integracao"],
  },
  {
    id: "feature-flags-audit-tools",
    category: "Alertas & Automação",
    title: "Audit Tools",
    purpose:
      "Ferramentas de auditoria: logs de performance, histórico de chamadas de API, rastreamento de erros e diagnóstico de sincronização.",
    howTo:
      "Admin → Configurações → Feature Flags → Ative 'Audit Tools'. Acesse Admin → Audit Tools.",
    supportTip:
      "Use para investigar problemas: 'Por que não sincronizou?' 'Qual erro interrompeu o sync?'.",
    steps: [
      "Admin → Configurações → Feature Flags → Ative 'Audit Tools'.",
      "Admin → Audit Tools → veja logs de sincronização, erros, chamadas de API.",
      "Use filtros por período, usuário ou ação.",
      "Exporte logs em CSV para análise externa.",
    ],
    filters: ["Período", "Tipo de evento (sync/error/api)", "Usuário", "Status (success/failed)"],
    updates: "Logs gravados em tempo real. Retenção configurável via system_settings.",
    routes: ["/admin?tab=audit"],
  },
];

export const HELP_TOPICS: HelpTopic[] = [
  ...BASE_TOPICS.map(t => ({ ...t, media: t.media ?? MEDIA_BY_TOPIC[t.id] })),
  ...EXTRA_TOPICS,
];
