import type { HelpTopic } from "./types";

type D = Omit<HelpTopic, "id" | "group" | "title" | "menu" | "url">;
const mk = (group: string, base: string, url: string, admin?: boolean) => (id: string, title: string, sub: string, q: string, d: D): HelpTopic => ({ id, group, title, menu: sub ? `${base} > ${sub}` : base, url: url + q, ...(admin ? { admin } : {}), ...d });
const f = mk("Fiscal", "Administração > Fiscal", "/fiscal?tab=");
const i = mk("Ferramentas de IA, crédito e SEO", "Administração > Ferramentas IA", "/ia?tab=");
const s = mk("Ferramentas de IA, crédito e SEO", "Produtos e Estoque > Auditoria SEO / Catálogo IA", "/ia?tab=seo");
const n = mk("Relatórios e auditoria", "", "");
const d = mk("Painel Admin", "Administração > Painel Admin", "/admin?tab=", true);
const g = mk("Configurações", "Administração > Configurações", "/admin?tab=configuracoes", true);

export const GESTAO: HelpTopic[] = [
  // ───────────── Fiscal
  f("fis-ncm", "NCM Auditor", "NCM Auditor", "ncm", {
    ask: "O NCM e o IPI dos produtos estão certos?",
    what: "Compara a sua planilha de produtos com o feed do site e a tabela oficial do IPI.",
    steps: ["Separe uma planilha com as colunas CDITEM, DEITEM, PERIPI e NCM.", "Toque em Selecionar Planilha.", "Espere o cruzamento.", "Veja as diferenças e corrija no cadastro.", "Na dúvida, fale com o contador antes de mudar."],
    problems: [["Colunas não reconhecidas", "Use exatamente os nomes CDITEM, DEITEM, PERIPI e NCM na primeira linha."]],
  }),
  f("fis-simulador", "Simulador IPI", "Simulador IPI", "simulador", {
    ask: "E se o IPI ou o desconto mudar?",
    what: "Simula o preço e o ganho de um produto com outra alíquota de IPI ou outro desconto.",
    steps: ["Busque o produto.", "Escolha à vista ou a prazo.", "Informe IPI e desconto.", "Toque em Simular ganho estratégico.", "Compare a situação atual com a simulada."],
    tips: ["Nenhum preço muda sozinho. É só uma conta."], img: [["p-fiscal", "Simulador com o produto e as condições"]],
  }),
  f("fis-comparador", "Comparador", "Comparador", "comparador", {
    ask: "Qual produto tem o melhor resultado fiscal?",
    what: "Põe dois ou mais produtos lado a lado, com preço e imposto.",
    steps: ["Digite o primeiro e o segundo SKU.", "Use Adicionar SKU para incluir outros.", "Escolha à vista ou a prazo.", "Toque em Analisar produtos com IA e leia a comparação."],
  }),
  f("fis-classificador", "Classificador IA", "Classificador IA", "classificador", {
    ask: "Qual é o NCM deste produto?",
    what: "Sugere o NCM a partir de foto, código de barras ou descrição, com a explicação.",
    steps: ["Digite o EAN ou SKU, se tiver.", "Cole uma foto com Ctrl+V ou escolha o arquivo.", "Descreva material, uso e medidas.", "Toque em Auditar e classificar produto.", "Leia a justificativa e confirme com o contador."],
    problems: [["Nenhum modelo cadastrado", "Configure a chave de IA em Painel Admin > IA e Tokens."]],
    tips: ["A resposta é uma sugestão. Quem decide a classificação é o responsável fiscal."],
  }),
  f("fis-repositorio", "Repositório fiscal", "Repositório", "repositorio", {
    ask: "Onde carrego as tabelas fiscais?",
    what: "Guarda as tabelas usadas nos cálculos: produtos, preços do Google, TIPI, NESH e TEC.",
    steps: ["Toque em Atualizar tabelas fiscais para buscar as oficiais.", "Para enviar um arquivo, arraste para o quadro certo e confira o formato aceito.", "Espere aparecer o total de registros e a data.", "Em Links e agenda, defina de onde cada tabela é atualizada."],
    read: [["TIPI", "tabela oficial do IPI por NCM."], ["NESH", "notas que explicam cada código."], ["TEC", "imposto de importação."]],
  }),
  f("fis-compliance", "Compliance", "Compliance", "compliance", {
    ask: "Que produtos estão com cadastro fiscal incompleto?",
    what: "Dá nota de 0 a 100 a cada produto: 40 pontos pelo NCM, 30 pelo IPI e 30 pela descrição.",
    steps: ["Veja quantos estão críticos.", "Filtre por Críticos.", "Leia a lista do que falta em cada um.", "Corrija no cadastro e atualize."],
  }),
  // ───────────── IA
  i("ia-estudio", "Estúdio Criativo", "Estúdio Criativo", "estudio", {
    ask: "Como transformo uma ideia em plano?",
    what: "Você escreve uma ideia solta e recebe um plano de conteúdo ou campanha.",
    steps: ["Escolha o idioma.", "Escreva a ideia com público, produto e objetivo.", "Toque em Gerar Plano de Ação Ideal.", "Revise antes de usar. Confira preço, prazo e promessa."],
  }),
  i("ia-titulos", "Títulos Virais", "Títulos Virais", "titulos", {
    ask: "Preciso de um título que chame atenção",
    what: "Cria títulos e frases para posts, e-mails e anúncios.",
    steps: ["Escolha o idioma.", "Escreva o tema ou produto.", "Toque em Gerar Ideias Virais.", "Escolha os melhores e adapte para a sua marca."],
  }),
  i("ia-blog", "Blog & eBook", "Blog & eBook", "blog", {
    ask: "Onde acho textos de venda prontos?",
    what: "Material de apoio com frases, explicação e exemplo de uso.",
    steps: ["Leia as frases e a explicação de cada uma.", "Troque o que está entre colchetes pelo seu produto.", "Teste na conversa e veja quais funcionam."],
  }),
  i("ia-conteudo", "Hub Conteúdo: Conteúdo", "Hub Conteúdo > Conteúdo", "conteudo", {
    tab: "Conteúdo", ask: "Como planejo posts para as redes?",
    what: "Gera capas, roteiros e sugestões visuais para Instagram, Facebook e TikTok.",
    steps: ["Escolha o modelo de IA. O gratuito serve para começar.", "Escolha a rede e o formato.", "Descreva a ideia, o público e o tom.", "Toque em Gerar Plano de Conteúdo Completo.", "Revise e copie."],
  }),
  i("ct-estudio", "Hub Conteúdo: Estúdio", "Hub Conteúdo > Estúdio", "conteudo", {
    tab: "Estúdio", ask: "Como crio uma campanha completa?",
    what: "Cria uma campanha em três passos: cliente, público e tipo de post.",
    steps: ["Escolha o cliente.", "Escreva o objetivo.", "Defina idade, local, interesses e tom de voz.", "Escolha o tipo de post e toque em Próximo.", "Revise o resultado."],
  }),
  i("ct-copy", "Hub Conteúdo: Copy & Voz", "Hub Conteúdo > Copy & Voz", "conteudo", {
    tab: "Copy & Voz", ask: "Como faço texto e locução?",
    what: "Escreve variações de texto de venda e transforma em áudio.",
    steps: ["Em Briefing, explique produto, público e objetivo.", "Gere as variações em Agentes.", "Junte as melhores partes em Mixagem.", "Ajuste em Editor.", "Crie a narração em Áudio."],
  }),
  i("ct-viral", "Hub Conteúdo: Viral", "Hub Conteúdo > Viral", "conteudo", {
    tab: "Viral", ask: "Como faço um vídeo com chance de viralizar?",
    what: "Guia de oito etapas, da tendência ao roteiro final.",
    steps: ["Informe nicho, público e objetivo.", "Toque em Analisar Tendências Virais.", "Escolha uma ideia e siga as etapas.", "Grave usando o roteiro e revise o que promete."],
  }),
  i("ct-videos", "Hub Conteúdo: Vídeos", "Hub Conteúdo > Vídeos", "conteudo", {
    tab: "Vídeos", ask: "Como gero roteiro para vídeo com IA?",
    what: "Escreve roteiros divididos em cenas de 8 segundos, prontos para uma ferramenta de vídeo.",
    steps: ["Escreva o tema.", "Escolha duração, idioma e estilo.", "Toque em Gerar Scripts Veo 3.", "Copie cada cena para a ferramenta de vídeo."],
    tips: ["Aqui sai o roteiro. O vídeo é feito em outra ferramenta."],
  }),
  i("ia-score", "Score: Resumo de Análise", "Score Crédito > Resumo de Análise", "score", {
    tab: "Resumo de Análise", ask: "Posso vender a prazo para esta empresa?",
    what: "Consulta o CNPJ ou CPF, lê os documentos que você envia (Boa Vista, Serasa, quadro de sócios, orçamento) e sugere uma decisão com motivo.",
    when: "Antes de toda venda a prazo para empresa.",
    steps: ["Escolha CNPJ ou CPF, digite o número e toque em Consultar.", "Confira nome, situação e sócios.", "Informe o valor do pedido, a entrada e o número de parcelas.", "Anexe os documentos ou cole a imagem com Ctrl+V. Espere todos carregarem.", "Peça a análise e leia o resultado, a ideia de crédito e os motivos.", "Confira o limite sugerido.", "Decida. A análise ajuda, mas a palavra final é da empresa."],
    read: [["Score", "de 0 a 1000. Quanto maior, menor o risco."], ["Aprovado com ressalvas", "venda possível com condição, como entrada maior."], ["Em atenção", "peça mais documentos ou garantia."]],
    problems: [["CNPJ não encontrado", "Confira os números e tente de novo em alguns minutos. A consulta pública pode estar fora do ar."], ["A análise não começa", "Espere todos os anexos terminarem de carregar."]],
    tips: ["Os documentos têm dados sigilosos. Não mande por WhatsApp nem deixe em computador compartilhado."],
    gif: [["score", "Passar pelo resumo, pela carteira de risco e pelos limites"]],
  }),
  i("sc-score", "Score: Score Crédito", "Score Crédito > Score Crédito", "score", {
    tab: "Score Crédito", ask: "Por que a empresa recebeu esta nota?",
    what: "Mostra o que somou e o que tirou pontos da empresa consultada.",
    steps: ["Faça primeiro a consulta em Resumo de Análise.", "Abra esta aba.", "Leia cada critério e o peso dele.", "Use os pontos fracos para pedir documento ou garantia."],
    problems: [["Nenhum dado disponível", "Toque em Ir para Consulta e pesquise um CNPJ."]],
  }),
  i("sc-carteira", "Score: Carteira de Risco", "Score Crédito > Carteira de Risco", "score", {
    tab: "Carteira de Risco", ask: "Que empresas já analisei?",
    what: "Lista de todas as análises, com nota, resultado e data.",
    steps: ["Filtre pelo resultado.", "Abra uma empresa para rever a análise.", "Refaça as antigas antes de aumentar o limite.", "Toque em Atualizar para ver as novas."],
  }),
  i("sc-limites", "Score: Limites sugeridos", "Score Crédito > Limites sugeridos", "score", {
    tab: "Limites sugeridos", admin: true, ask: "Quanto posso liberar a prazo para cada cliente?",
    what: "Sugere um limite para cada empresa, com base nas notas dela nos últimos 12 meses.",
    steps: ["Busque a empresa.", "Toque em Ver as notas e confira o total.", "Se ela já atrasou, marque o atraso. O limite cai.", "Compare com a última análise de crédito.", "Use o valor como teto e registre a sua decisão."],
    read: [["Conta", "parte de dois meses da compra média, sem passar de 1,5 vez a maior compra do ano."], ["Análise e bureau", "só diminuem o valor, nunca aumentam."]],
    tips: ["Esta lista não desconta o que está em Contas a receber. Por isso é importante marcar quem atrasou.", "Marketplace e pessoa física ficam fora."],
  }),
  i("ia-reclame", "Reclame Aqui", "Reclame Aqui", "reclame", {
    ask: "Como está a reputação da empresa?",
    what: "Busca nota, reclamações e respostas de uma empresa no Reclame Aqui.",
    steps: ["Digite o nome como aparece no site do Reclame Aqui.", "Escolha o ano e a fonte.", "Toque em Buscar.", "Leia as reclamações mais recentes e responda no site.", "Compare com concorrentes, se quiser."],
    problems: [["A busca falhou", "O site às vezes bloqueia consultas. Espere alguns minutos ou troque a fonte."]],
  }),
  s("ia-seo", "SEO: Geração com IA", "Geração com IA", "", {
    tab: "Geração com IA", also: ["/catalog-ai"], ask: "Como melhoro o texto de vários produtos?",
    what: "Escreve título, descrição e textos de busca para os produtos do Magento.",
    steps: ["Ordene por mais vendidos, pararam de vender ou sem SEO.", "Marque alguns produtos. Comece com cinco.", "Toque em Gerar IA.", "Leia e corrija cada texto. Confira medidas, voltagem e garantia.", "Toque em Atualizar Magento para publicar."],
    problems: [["Não atualizou no site", "Veja o Log de Execução no fim da página. O motivo mais comum é permissão da integração no Magento."]],
    tips: ["Depois de atualizar, o Google pode levar dias para mostrar o texto novo."],
  }),
  s("seo-auditoria", "Auditoria de SEO", "Auditoria SEO", "", {
    tab: "Auditoria SEO", also: ["/operacoes?tab=catalogo&sub=seo"], ask: "Que páginas de produto devo melhorar primeiro?",
    what: "Pesquisa o que as pessoas digitam no Google, no Shopping e na loja, dá nota à página e propõe um texto só com dados reais do produto.",
    when: "Toda semana, cinco produtos por vez.",
    steps: ["Escolha a lista: Mais vendidos, Pararam de vender, Menos vendidos, SKUs ou Aleatório.", "Escolha a quantidade e toque em Analisar.", "Compare o texto atual com o novo.", "Leia a nota antes e depois.", "Aprove o que estiver certo. Só então o site muda.", "Volte depois de algumas semanas para ver o efeito."],
    tips: ["Os que você já melhorou ficam fora da próxima lista."],
    gif: [["seo", "Escolher a lista de produtos para melhorar"]],
  }),
  s("seo-visitas", "Visitas × vendas", "Visitas × vendas", "", {
    tab: "Visitas × vendas", admin: true, ask: "Que páginas têm visita e não vendem?",
    what: "Cruza as visitas do Google Analytics com os pedidos do site.",
    steps: ["Conecte o Google Analytics em Configurações.", "Escolha 30, 90 ou 180 dias.", "Nas páginas com visita e sem venda, confira preço, foto, frete e estoque.", "Nas que vendem bem e têm pouca visita, melhore o SEO.", "Baixe o CSV para acompanhar."],
    problems: [["Pede para conectar", "Toque em Colocar as credenciais do GA4 e siga os quatro passos da tela."]],
  }),
  // ───────────── Relatórios
  n("p-ga4", "Google Analytics 4", "Relatórios > Google Analytics 4", "/ga4", {
    admin: true, menu: "Relatórios > Google Analytics 4", ask: "Quanta gente visita o site e de onde vem?",
    what: "Visitas, origem, páginas mais vistas e conversões, direto do Google Analytics.",
    steps: ["Na primeira vez, siga os passos da tela para conectar.", "Escolha o período.", "Compare os canais: busca, anúncio, redes e acesso direto.", "Veja as páginas mais visitadas.", "Cruze com as vendas em Visitas × vendas."],
    problems: [["A conta de serviço não tem acesso", "No Google Analytics, em Gerenciamento de acesso à propriedade, adicione o e-mail da conta de serviço como Leitor."]],
  } as D & { menu: string }),
  n("p-aiins", "AI Insights", "", "/ai-insights", {
    menu: "Administração > AI Insights / Auditoria", ask: "O que mudou nas vendas?",
    what: "Compara faturamento, pedidos, ticket e devoluções com outro período e explica as mudanças com regras simples.",
    steps: ["Escolha 7, 30, 60 dias ou o mês atual.", "Escolha comparar com o período anterior ou com o ano passado.", "Leia as leituras automáticas.", "Veja desempenho por vendedor e canal.", "Toque em Perguntar ao Nexus para aprofundar."],
  } as D & { menu: string }),
  n("p-audit", "Audit Tools", "", "/audit-tools", {
    admin: true, menu: "Administração > AI Insights / Auditoria > Auditoria", ask: "Quem liberou desconto e o que foi feito no sistema?",
    what: "Histórico de liberações de desconto do PDV e de atividades do sistema.",
    steps: ["Em Liberações de Desconto PDV, veja quem pediu, quem liberou e o valor.", "Em Atividade do Sistema, veja erros e sincronizações.", "Use junto com a análise Descontos."],
  } as D & { menu: string }),
  // ───────────── Painel Admin
  d("adm-users", "Usuários", "Usuários", "users", {
    ask: "Como crio e controlo os usuários?",
    what: "Cria pessoas, escolhe o perfil, liga ao nome da planilha e define que menus cada uma vê.",
    when: "Quando alguém entra, sai ou muda de função.",
    steps: ["Para criar os vendedores de uma vez, use Criar os vendedores da planilha: marque os nomes, preencha um e-mail para cada e toque em Criar e vincular.", "Guarde as senhas mostradas e entregue a cada pessoa.", "Para criar uma pessoa, use Criar Novo Usuário com nome, e-mail, senha e perfil.", "Ligue o usuário ao nome exato que está na planilha.", "Em cada grupo de menu, use Liberar grupo ou Bloquear grupo.", "Ajuste as permissões especiais, como importar planilhas.", "Em Tokens de IA, defina quanto a pessoa pode usar por mês.", "Peça para a pessoa entrar e abrir Meu dia."],
    read: [["Administrador", "vê e altera tudo."], ["Financeiro", "vê as vendas de todos, sem gerenciar usuários."], ["Vendedor", "vê só as próprias vendas e clientes."]],
    problems: [["A pessoa não vê as próprias vendas", "O nome ligado ao usuário precisa ser igual ao da planilha, letra por letra."], ["Um menu sumiu", "Foi bloqueado nas permissões. Abra o usuário e libere o grupo."]],
    gif: [["usuarios", "Onde criar vendedores e ajustar permissões"]],
  }),
  d("adm-ia", "IA e Tokens", "IA e Tokens", "ia", {
    ask: "Onde ponho a chave de IA?",
    what: "Chaves, modelos e que IA cuida de cada tarefa, com teste de imagem e PDF.",
    steps: ["Cole a chave do provedor. O Groq aceita até três.", "Toque em Testar Conexão e Validar Modelos.", "Em Roteamento por Caso de Uso, escolha o provedor e o modelo de cada tarefa.", "Rode o teste de leitura de imagem e PDF.", "Toque em Salvar."],
    problems: [["As ferramentas de IA dão erro", "A chave venceu, o crédito acabou ou o modelo foi retirado. Teste a conexão e atualize os modelos."], ["Um vendedor não consegue usar", "A cota do mês acabou. Aumente em Usuários > Tokens de IA."]],
    tips: ["Nunca mande a chave por mensagem. Cole direto na tela."],
  }),
  d("adm-ecommerce", "E-commerce (Magento)", "E-commerce", "ecommerce", {
    ask: "Onde ponho o acesso do Magento?",
    what: "Dados de acesso ao Magento usados para catálogo, pedidos, estoque e carrinhos.",
    steps: ["No Magento, crie uma integração em Sistema > Integrações.", "Copie endereço, chaves e token.", "Cole nos campos desta tela.", "Toque em Testar Integração.", "Se der certo, toque em Salvar Credenciais."],
    problems: [["Erro 401", "Chave ou token errado, ou a integração não foi ativada."], ["Tempo esgotado", "O site está lento ou fora do ar. Tente de novo em alguns minutos."]],
  }),
  d("adm-integracao", "Integração", "Integração", "integracao", {
    ask: "Como conecto outra loja virtual?",
    what: "Conexão com WooCommerce ou Magento, com registro das sincronizações.",
    steps: ["Escolha a plataforma e a loja.", "Preencha endereço e chaves.", "Toque em Testar Conexão e depois em Salvar Configuração.", "Toque em Sincronizar Agora e acompanhe os registros.", "Em Monitoramento da API, veja erros e tempo de resposta."],
    tips: ["O endereço precisa começar com https."],
  }),
  d("adm-mercadolivre", "Mercado Livre", "Mercado Livre", "mercadolivre", {
    ask: "Como ligo a conta do Mercado Livre?",
    what: "Autoriza as contas oficiais do Mercado Livre.",
    steps: ["No site Mercado Livre Developers, crie um aplicativo.", "Copie o Redirect URI desta tela e cadastre lá, exatamente igual.", "Cole App ID e Secret Key aqui e guarde.", "Toque em Ligar conta Mercado Livre e autorize.", "Para a segunda conta, saia do Mercado Livre ou use uma janela anônima e repita."],
    problems: [["Erro ao voltar da autorização", "O endereço cadastrado no aplicativo está diferente do mostrado aqui."]],
  }),
  d("adm-cambio", "Câmbio", "Câmbio", "cambio", {
    ask: "Como sou avisado quando o câmbio muda?",
    what: "Define a variação do euro que gera aviso na tela e no WhatsApp.",
    steps: ["Informe o limite de variação em reais.", "Ligue o aviso na tela, se quiser.", "Para receber no WhatsApp, ligue e preencha os dados.", "Toque em Salvar Configurações."],
    tips: ["Para o efeito do dólar nos produtos, use Inteligência > Gestão > Dólar."],
  }),
  d("adm-whatsapp", "WhatsApp no Admin", "WhatsApp", "whatsapp", {
    ask: "Onde configuro o WhatsApp pelo Admin?",
    what: "O mesmo painel de Caixas: números, respostas do robô, vendas do robô e campanhas.",
    steps: ["Confira se cada caixa está conectada.", "Cadastre as respostas do robô.", "Para os avisos automáticos, vá a WhatsApp e Atendimento > Resumo diário."],
  }),
  d("adm-transportadoras", "Cadastro de Transportadoras", "Transportadoras", "transportadoras", {
    ask: "Como cadastro uma transportadora?",
    what: "Lista de transportadoras usada no módulo de fretes, com o link de rastreamento de cada uma.",
    steps: ["Digite o nome e toque em Cadastrar.", "Ou toque em Sincronizar das NFs para trazer as que já aparecem nas notas.", "Preencha o link de rastreamento da empresa.", "Teste com um código real."],
    problems: [["A mesma empresa aparece duas vezes", "O nome está escrito de dois jeitos na planilha. Padronize lá."]],
  }),
  d("adm-repositorio", "Repositório no Admin", "Repositório", "repositorio", {
    ask: "Como atualizo os preços do feed do Google?",
    what: "Endereço do feed do Google Shopping e as tabelas fiscais.",
    steps: ["Cole o endereço do arquivo XML do feed.", "Toque em Salvar Link.", "Toque em Sincronizar Feed.", "Confira o total de registros."],
    tips: ["A sincronização troca os dados antigos do feed pelos novos."],
  }),
  d("adm-colunas", "Colunas da planilha", "Colunas", "colunas", {
    ask: "A planilha mudou. Como aviso o sistema?",
    what: "Diz que coluna da planilha corresponde a cada campo do sistema.",
    when: "Só quando alguém mudar os títulos ou a ordem das colunas.",
    steps: ["Deixe em Auto o que já funciona.", "No campo errado, escolha a coluna certa.", "Toque em Salvar.", "Toque em Atualizar Tudo e confira uma venda conhecida.", "Se piorar, toque em Resetar."],
    read: [["Valor S/Frete", "é a coluna que vale para resultado e metas. Mude só com certeza."]],
  }),
  d("adm-links", "Links personalizados", "Links", "links", {
    also: ["/link"], ask: "Como ponho outro sistema no menu?",
    what: "Cria botões no menu lateral para outros sites ou sistemas.",
    steps: ["Escolha um ícone.", "Digite o nome e o endereço completo, com https.", "Toque em Adicionar.", "Abra pelo menu para testar."],
    problems: [["A página abre em branco", "O outro site não permite ser mostrado dentro do sistema. Use abrir em nova aba."]],
  }),
  d("adm-notifications", "Notificações", "Notificações", "notifications", {
    ask: "Como mando um aviso para a equipe?",
    what: "Envia uma mensagem para o sino de todos ou de pessoas escolhidas.",
    steps: ["Escreva título e mensagem.", "Escolha Todos ou Específicos.", "Toque em Enviar.", "Confira no histórico."],
    tips: ["O aviso fica só dentro do sistema. Cliente não recebe."],
  }),
  d("adm-alertas", "Central de Alertas", "Alertas", "alertas", {
    ask: "Como recebo aviso quando algo sai do normal?",
    what: "Liga ou desliga cada alerta e define que telefones recebem.",
    steps: ["Leia o que cada alerta confere.", "Ligue os que interessam.", "Informe os telefones com DDI e DDD, separados por vírgula.", "Toque em Verificar agora para testar.", "Se vierem avisos demais, desligue os menos úteis."],
    read: [["Concorrente mais barato", "avisa quando o concorrente fica 10% ou mais abaixo do seu preço à vista."], ["Estoque", "produtos com menos de 7 dias de cobertura."], ["Vendas fora do normal", "compara os últimos 7 dias com as 4 semanas anteriores."], ["Caixa ou sincronização parada", "WhatsApp desconectado ou fonte parada há mais de 24 horas."]],
    problems: [["Não recebo o alerta", "Confira o telefone e se a caixa do WhatsApp está conectada."], ["Só aparece o título e o botão", "Os alertas ainda não foram criados no banco. Avise quem cuida do sistema."]],
  }),
  d("adm-flags", "Módulos", "Módulos", "flags", {
    ask: "Como escondo um módulo de todos?",
    what: "Liga ou desliga módulos inteiros para todos os usuários.",
    steps: ["Escolha o módulo.", "Ligue ou desligue.", "Toque em Salvar alterações.", "Peça para a equipe recarregar a página."],
    tips: ["Para esconder só de uma pessoa, use as permissões em Usuários."],
  }),
  d("adm-logs", "Logs", "Logs", "logs", {
    ask: "Quem fez o quê no sistema?",
    what: "Registro de atividades dos usuários e do sistema.",
    steps: ["Procure pela data ou pessoa.", "Leia a ação e o detalhe.", "Se for um erro, copie a mensagem e mande para quem cuida do sistema."],
  }),
  d("adm-health", "Diagnóstico", "Diagnóstico", "health", {
    ask: "Está tudo funcionando?",
    what: "Confere sincronizações, WhatsApp, telefonia, filas, tabelas e funções.",
    when: "Quando algo parar e uma vez por semana.",
    steps: ["Espere o diagnóstico terminar.", "Leia primeiro os erros, em vermelho.", "Depois os avisos, em amarelo.", "Se houver SQL faltando, toque em Copiar e rode no Supabase.", "Toque em atualizar para conferir de novo.", "Se continuar, copie o resultado e mande para quem cuida do sistema."],
    read: [["OK", "funcionando."], ["Aviso", "funciona, mas merece atenção."], ["Timeout", "demorou mais de 5 segundos. Pode ser normal em sincronização pesada."], ["Ainda não rodou", "a rotina automática nunca foi executada."]],
  }),
  // ───────────── Configurações
  g("adm-configuracoes", "Configurações: Geral", "Geral", "", {
    tab: "Geral", ask: "Onde mudo o nome da empresa, a moeda e o idioma?",
    what: "Dados básicos do sistema e versão instalada.",
    steps: ["Preencha nome, fuso, moeda e idioma.", "Toque em Salvar Configurações.", "Recarregue a página."],
    tips: ["O fuso certo é importante: ele define a que dia cada venda pertence."],
  }),
  g("cfg-seguranca", "Configurações: Segurança", "Segurança", "", {
    tab: "Segurança", ask: "Como troco a minha senha?",
    what: "Troca a senha de quem está logado.",
    steps: ["Digite a senha nova duas vezes.", "Use pelo menos 12 caracteres, com letras e números.", "Toque em Alterar Senha.", "Saia e entre de novo para testar."],
    tips: ["Não use a mesma senha do e-mail."],
  }),
  g("cfg-integracoes", "Configurações: Integrações", "Integrações", "", {
    tab: "Integrações", ask: "Que sistemas estão ligados?",
    what: "Atalho para as integrações disponíveis.",
    steps: ["Toque em Configurar no item desejado.", "Preencha os dados.", "Teste antes de salvar."],
  }),
  g("cfg-magento", "Configurações: Magento 2", "Magento 2", "", {
    tab: "Magento 2", ask: "Como ligo estoque, pedidos e carrinhos do site?",
    what: "Conexão com o Magento e o que deve ser sincronizado.",
    steps: ["Preencha endereço, token e chaves.", "Ligue Estoque, Pedidos e Carrinhos Abandonados.", "Toque em Testar Conexão.", "Toque em Salvar Configurações.", "Toque em Atualizar Tudo e confira se os pedidos de hoje chegaram."],
    problems: [["Pedidos chegam e carrinhos não", "Confira a chave Carrinhos Abandonados e a permissão da integração no Magento."]],
  }),
  g("cfg-ga4", "Configurações: Google Analytics 4", "Google Analytics 4", "", {
    tab: "Google Analytics 4", ask: "Onde ponho as credenciais do Google Analytics?",
    what: "Conecta o Google Analytics para as telas de visitas.",
    steps: ["No Google Cloud, ative a Google Analytics Data API.", "Em IAM e administrador, crie uma conta de serviço e baixe a chave em JSON.", "No Google Analytics, em Administrador > Gerenciamento de acesso à propriedade, adicione o e-mail dessa conta como Leitor.", "Em Detalhes da propriedade, copie o ID, que tem só números.", "Volte aqui, escolha o arquivo JSON e cole o ID.", "Toque em Testar e salvar."],
    problems: [["Sem acesso à propriedade", "O e-mail da conta de serviço não foi adicionado no Google Analytics."], ["ID inválido", "Use o ID da propriedade, só com números. Não é o código que começa com G-."]],
    tips: ["Não mande o arquivo JSON para ninguém. Ele dá acesso aos dados."],
  }),
  g("cfg-cnpja", "Configurações: CNPJá", "CNPJá (empresas novas)", "", {
    tab: "CNPJá (empresas novas)", ask: "Como ligo a busca de empresas novas?",
    what: "Guarda a chave da CNPJá, usada para achar empresas recém-abertas e completar cadastros.",
    steps: ["Crie a conta em cnpja.com.", "Copie a chave de API.", "Cole aqui e toque em Testar e salvar.", "Toque em Abrir Empresas recém-abertas e faça uma busca pequena."],
    tips: ["Depois de salva, a chave não aparece mais na tela."],
  }),
  g("cfg-aparencia", "Configurações: Aparência", "Aparência", "", {
    tab: "Aparência", ask: "Como mudo para claro, escuro ou compacto?",
    what: "Tema, espaço entre os elementos e animações.",
    steps: ["Ligue ou desligue Modo Escuro.", "Use Vista Compacta para caber mais na tela.", "Desligue as animações se o computador for lento.", "Toque em Salvar Configurações."],
    tips: ["O botão de lua ou sol, no alto da página, também troca o tema."],
  }),
  g("cfg-iahub", "Configurações: IA Hub", "IA Hub", "", {
    tab: "IA Hub", ask: "Onde ficam as instruções da IA?",
    what: "Idioma, chaves, modelos e textos de instrução usados pela IA, inclusive na análise de crédito.",
    steps: ["Escolha o idioma padrão.", "Confira chaves e modelos.", "Ajuste as instruções com cuidado e guarde uma cópia do texto antigo.", "Salve e teste com um caso conhecido."],
  }),
  g("cfg-outras", "Configurações: Módulos, Notificações e Fiscal", "Feature Flags, Notificações e Fiscal", "", {
    ask: "Para que servem as outras seções?",
    what: "Feature Flags liga recursos, Notificações escolhe os avisos e Fiscal guarda os padrões de imposto.",
    steps: ["Abra a seção na lista do lado esquerdo.", "Mude só o que precisa.", "Toque em Salvar Configurações.", "Se algo parar de aparecer, volte e religue o recurso."], img: [["adm-configuracoes", "Lista de seções à esquerda"]],
  }),
];

const base = (id: string, title: string, menu: string, x: D & { url?: string }): HelpTopic => ({ id, group: "Primeiros passos", title, menu, ...x });
const erro = (id: string, title: string, x: D & { url?: string }): HelpTopic => ({ id, group: "Resolver problemas", title, menu: "Vale para todo o sistema", ...x });
export const GERAIS: HelpTopic[] = [
  base("inicio", "Conheça o sistema", "Vale para todo o sistema", {
    ask: "Por onde eu começo?",
    what: "O sistema junta vendas, atendimento, estoque, compras, fiscal e IA em um lugar só. O menu fica à esquerda; no celular, no botão do alto.",
    steps: ["Entre com o seu e-mail e senha.", "Abra o menu e toque no grupo desejado.", "Dentro de Vendas, Operações, WhatsApp e Atendimento e Ferramentas IA, use o seletor do alto para trocar de tela.", "Para ir direto a um módulo, aperte Ctrl+K no Windows ou Cmd+K no Mac e digite o nome.", "Em qualquer tela, toque no botão ? para ver a ajuda daquela página."],
    read: [["Vendedor", "comece por Vendas > Meu dia."], ["Gestão", "comece pelo Dashboard Executivo e pelo Painel do dono."], ["Atendimento", "comece por Vendas > Caixa de Entrada."]],
    img: [["p-dash", "Dashboard Executivo"]], gif: [["navegar", "Procurar um módulo pelo teclado e abrir a ajuda da página"]],
  }),
  base("rotina", "Rotina sugerida", "Vale para todo o sistema", {
    ask: "Que telas devo usar todo dia?",
    what: "Um roteiro simples para tirar resultado do sistema sem abrir todas as telas.",
    steps: ["Manhã, 5 minutos: toque em Atualizar Tudo e leia o Dashboard.", "Vendedor: resolva o Meu dia de cima para baixo.", "Vendedor: feche com Lista única e registre cada contato em Como foi?.", "Gestão: leia Painel do dono e Fora do normal.", "Quem despacha: confira Conferir pedidos e Despacho parado.", "Sexta: prepare a Pauta da semana e veja Próximas 4 semanas.", "Fim do mês: Previsão da meta, Lucro real e Relatório de Pagamento."],
    tips: ["As análises aprendem com o registro dos contatos. Sem registro, não dá para saber o que vende."], img: [["ven-meu-dia", "Meu dia: a lista de trabalho do vendedor"]],
  }),
  base("fontes", "De onde vem cada dado", "Vale para todo o sistema", {
    ask: "Por que dois números podem ser diferentes?",
    what: "Cada tela usa uma fonte. Saber qual é evita confusão.",
    steps: ["Veja qual é a tela.", "Confira a fonte abaixo.", "Compare sempre o mesmo período e o mesmo vendedor."],
    read: [["Planilha de vendas", "notas faturadas. Vale para Relatórios, Metas, Pagamento e Dashboard."], ["Magento", "pedidos, produtos, estoque e carrinhos do site. Vale para E-commerce e análises de produto."], ["PDV", "orçamentos e propostas."], ["WhatsApp e telefonia", "conversas, tempo de resposta e ligações."], ["Planilha de importações", "Compras China."], ["Google", "visitas, feed de preços e buscas."]],
    img: [["i-qualidade", "Qualidade dos dados: mostra até quando cada fonte está atualizada"]],
  }),
  base("atualizar", "Botão Atualizar Tudo", "Alto da maioria das páginas > Atualizar Tudo", {
    ask: "Como trago os dados mais novos?",
    what: "Atualiza vendas, Magento, Compras China, transportadoras, feed e câmbio. Vale para o sistema inteiro.",
    steps: ["Toque em Atualizar Tudo uma vez.", "Deixe a janela Log de Sincronização aberta. Ela mostra cada fonte e se deu certo.", "Quando terminar, feche a janela. Todas as telas recarregam sozinhas."],
    problems: [["Demora", "Pode levar alguns minutos quando há muitos pedidos. Não toque de novo antes de terminar."], ["Uma fonte falhou", "A janela mostra qual. Veja Painel Admin > Diagnóstico."]],
    tips: ["O sistema também atualiza sozinho ao longo do dia."], img: [["p-dash", "O botão fica no alto, à direita"]], gif: [["atualizar-tudo", "Atualizar todas as fontes"]],
  }),
  base("contato", "Botões de contato com o cliente", "Cartões de cliente em Inteligência de Vendas", {
    ask: "O que faz cada botão do cartão do cliente?",
    what: "Os mesmos botões aparecem em quase todas as análises. O sistema prepara o contato, e quem envia é a pessoa.",
    steps: ["Leia o motivo no cartão.", "Abra Ver roteiro da ligação.", "Use E-mail ou Ligar.", "Registre em Como foi?.", "Use Lembrar se combinou uma data."],
    read: [["E-mail", "abre o e-mail pronto no seu programa."], ["Ligar", "abre a ligação."], ["Lembrar", "cria tarefa em Meu dia."], ["Como foi?", "guarda o resultado."], ["Passar para...", "entrega a um vendedor, com aviso no sino."], ["CSV", "baixa a lista para o Excel."]],
    problems: [["Botão cinza", "Falta telefone ou e-mail no cadastro do cliente."]],
    img: [["i-lista", "Cartões com os botões de contato"]], gif: [["lista-unica", "Usar os botões na Lista única"]],
  }),
  base("permissoes", "Quem vê o quê", "Administração > Painel Admin > Usuários", {
    url: "/admin?tab=users", ask: "Por que não vejo uma tela?",
    what: "Cada pessoa tem um perfil e permissões. O vendedor vê os próprios clientes e vendas; o administrador vê tudo.",
    steps: ["Se falta um menu, peça ao administrador para liberar.", "O administrador abre Usuários, escolhe a pessoa e libera o grupo.", "A pessoa recarrega a página."], img: [["adm-users", "Perfis e permissões"]],
    tips: ["Na Central de Ajuda, a etiqueta Administrador marca as telas restritas."],
  }),
  base("celular", "Usar no celular", "Vale para todo o sistema", {
    ask: "Como uso bem no telefone?",
    what: "Todas as telas funcionam no celular. Algumas tabelas largas rolam para o lado.",
    steps: ["Abra o sistema no navegador do celular.", "Use o botão do alto para abrir o menu.", "Arraste as tabelas para o lado.", "Adicione à tela inicial pelo menu do navegador para abrir como aplicativo."], img: [],
  }),
  base("pdf", "PDF, impressão e planilha", "Botões PDF, Imprimir ou CSV da própria tela", {
    ask: "Como levo um relatório para fora do sistema?",
    what: "Muitas telas têm botão para gerar PDF, imprimir ou baixar em CSV, que abre no Excel.",
    steps: ["Escolha os filtros antes de exportar.", "Toque no botão da tela.", "No PDF, escolha Salvar como PDF na janela de impressão.", "Confira o arquivo antes de enviar."],
    tips: ["Listas têm dados de clientes. Guarde com cuidado."], img: [["ven-pagamento", "Relatório de Pagamento, com os botões de impressão"]],
  }),
  erro("e-numeros", "Os números são diferentes entre telas", {
    ask: "Qual número está certo?",
    what: "Quase sempre é período, vendedor ou fonte diferente.",
    steps: ["Confira se as duas telas usam o mesmo mês e o mesmo vendedor.", "Veja se uma mostra faturado (planilha) e a outra pedido (Magento).", "Toque em Atualizar Tudo.", "Para resultado e comissão, vale o Faturamento válido."], img: [["ven-relatorios", "Faturamento total e válido no mesmo relatório"]],
  }),
  erro("e-venda", "A venda de hoje não aparece", {
    ask: "Vendi e não entrou. O que faço?",
    what: "A venda entra quando a nota é emitida e a planilha é lida.",
    steps: ["Confira se a nota foi emitida.", "Veja na planilha se a linha está como Faturada e com data e valor.", "Toque em Atualizar Tudo.", "Procure em Vendas > Relatórios pelo número da nota.", "Se continuar, veja se o mapa de colunas mudou, em Painel Admin > Colunas."], img: [],
  }),
  erro("e-carregar", "A tela não abre ou fica em branco", {
    ask: "Apareceu erro ao abrir o módulo",
    what: "Costuma acontecer logo depois de uma atualização do sistema, com a versão antiga ainda no navegador.",
    steps: ["Aperte Ctrl+Shift+R no Windows ou Cmd+Shift+R no Mac.", "No celular, feche a aba e abra de novo.", "Se continuar, saia e entre outra vez.", "Se ainda falhar, copie o detalhe técnico e mande para quem cuida do sistema."], img: [],
  }),
  erro("e-ia", "A IA não responde", {
    ask: "As ferramentas de IA deram erro",
    what: "A chave pode estar vencida, a cota acabou ou o serviço está cheio.",
    steps: ["Tente de novo depois de um minuto.", "Envie menos produtos ou arquivos menores.", "O administrador testa a chave em Painel Admin > IA e Tokens.", "Se for a cota da pessoa, aumente em Usuários."], img: [["adm-ia", "Teste da chave e dos modelos"]],
  }),
  erro("e-magento", "O Magento não sincroniza", {
    ask: "Pedidos ou carrinhos do site estão parados",
    what: "Pode ser acesso, site fora do ar ou rotina automática parada.",
    steps: ["Abra a loja no navegador e veja se está no ar.", "Vá a Painel Admin > E-commerce e toque em Testar Integração.", "Erro 401 é chave errada. Tempo esgotado é site lento.", "Veja em Diagnóstico a data da última sincronização.", "Toque em Atualizar Tudo."], img: [["adm-ecommerce", "Tela para testar a integração"]],
  }),
  erro("e-whats", "Mensagens do WhatsApp não chegam ou não saem", {
    ask: "O WhatsApp parou",
    what: "Na maioria das vezes o número foi desconectado ou o prazo de 24 horas da API oficial terminou.",
    steps: ["Abra WhatsApp e Atendimento > Caixas e veja a situação.", "Se estiver desconectada, leia o QR Code de novo.", "Na API oficial, espere o cliente escrever ou use a outra caixa.", "Mande uma mensagem de teste do seu próprio número.", "Ligue o alerta de caixa desconectada em Painel Admin > Alertas."], img: [["ate-caixas", "Situação das caixas"]],
  }),
];
