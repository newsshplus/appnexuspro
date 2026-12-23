import type { HelpTopic } from "./types";

type D = Omit<HelpTopic, "id" | "group" | "title" | "menu" | "url">;
const mk = (group: string, base: string, url: string) => (id: string, title: string, sub: string, q: string, d: D): HelpTopic => ({ id, group, title, menu: sub ? `${base} > ${sub}` : base, url: url + q, ...d });
const a = mk("WhatsApp e atendimento", "Administração > WhatsApp e Atendimento", "/atendimento");
const c = mk("Compras China e importação", "Compras China > Compras China", "/operacoes?tab=compras-china");
const e = mk("E-commerce", "Relatórios > Relatórios Avançados (E-commerce)", "/operacoes?tab=ecommerce");
const p = mk("Produtos, estoque e logística", "Produtos e Estoque > Catálogo & Estoque", "/operacoes?tab=catalogo");

export const OPERACAO: HelpTopic[] = [
  // ───────────── WhatsApp e atendimento
  a("ate-metricas", "Métricas do WhatsApp", "Métricas", "?tab=metricas", {
    also: ["/whatsapp-metrics"],
    ask: "Como está o atendimento no WhatsApp?",
    what: "Mostra quantas mensagens chegaram, quantas o robô respondeu, quantas passaram para pessoas e quantas viraram pedido pago.",
    when: "Uma vez por semana e depois de mudar as instruções do robô.",
    steps: ["Escolha 7, 30 ou 90 dias.", "Escolha uma caixa ou deixe todas.", "Compare Respostas da IA com Transferências para equipa.", "Veja Falhas registadas. Se subiu, confira a conexão da caixa.", "Leia Conversão em pedido para saber quantas conversas viraram venda."],
    read: [["Vendas autónomas", "pedidos pagos sem ajuda de uma pessoa."], ["Vendas assistidas", "pedidos pagos com participação da equipe."], ["Transferências", "vezes em que o robô passou o cliente para uma pessoa."]],
  }),
  a("ate-caixas", "Caixas e robô", "Caixas", "?tab=caixas", {
    admin: true, also: ["/whatsapp"], ask: "Como ligo um número e ensino o robô?",
    what: "Cadastro dos números de WhatsApp, vendas feitas pelo robô, respostas prontas que ele usa e campanhas para grupos de clientes.",
    when: "Ao ligar um número novo e sempre que o robô não souber responder algo.",
    steps: ["Em Nova Caixa de Entrada, dê um nome e escolha o tipo de conexão.", "Preencha os dados pedidos e toque em Vincular WhatsApp.", "Confira se a situação fica como conectada.", "Em O que o robô sabe responder, cadastre endereço, horário, garantia, troca e pagamento.", "Olhe O robô não soube responder e toque em Ensinar para cada pergunta repetida.", "Teste em Simulador antes de valer para os clientes."],
    read: [["API oficial", "conexão da própria Meta. O atendimento começa por ela, e texto livre só vale até 24 horas depois da última mensagem do cliente."], ["Evolution e outras", "conexão pelo número comum, usada quando o prazo da oficial termina."], ["Disparo em massa", "cria uma campanha em rascunho. Só sai depois que alguém confirma, entre 9h e 18h, para quem autorizou receber."]],
    problems: [["A caixa aparece desconectada", "Abra a caixa e leia o QR Code de novo com o celular do número."], ["O robô respondeu errado", "Corrija a resposta em O que o robô sabe responder. Ela vale para todas as caixas."]],
    tips: ["Nunca escreva senha ou dado de cliente nas respostas do robô."],
  }),
  a("ate-equipas", "Equipas e filas", "Equipas e Filas", "?tab=equipas", {
    also: ["/whatsapp-teams"], ask: "Como o robô sabe para quem passar o cliente?",
    what: "Cria setores, põe pessoas em cada um e define as palavras que mandam o cliente para aquela fila.",
    steps: ["Dê um nome ao setor. Exemplo: Televendas, Financeiro ou Assistência.", "Escolha a caixa ou deixe Todas as caixas.", "Escreva as palavras separadas por vírgula. Exemplo: boleto, nota, pagamento.", "Marque uma das filas como padrão.", "Toque em Criar sector e fila e adicione as pessoas."],
    problems: [["O cliente cai na fila errada", "Retire palavras muito comuns, que aparecem em qualquer conversa."]],
  }),
  a("ate-simulador", "Simulador do Chatbot", "Simulador", "?tab=simulador", {
    also: ["/whatsapp-chatbot-test"], ask: "Como testo o robô sem falar com cliente?",
    what: "Uma conversa de teste com o mesmo robô do atendimento, para ver como ele responde.",
    when: "Antes de mudar instruções e depois de cadastrar respostas novas.",
    steps: ["Escreva como se fosse um cliente.", "Teste preço, frete com CEP, foto de produto, garantia e pedido de atendente.", "Para experimentar outro jeito de falar, edite as instruções ao lado. Isso vale só neste teste.", "Toque em Limpar teste para começar de novo."],
    problems: [["O robô não acha o produto", "Confira se ele está ativo e com estoque no Magento."]],
    tips: ["Atenção: se você finalizar a compra, ele cria mesmo o carrinho e a proposta, marcada como cliente de teste.", "Nenhum WhatsApp é enviado."],
  }),
  a("ate-lista-espera", "Lista de espera", "Lista de espera", "?tab=lista-espera", {
    ask: "Quem quer ser avisado quando o produto voltar?",
    what: "Clientes que pediram aviso de produto sem estoque. Quando o Magento confirma a volta, quem pediu recebe a mensagem.",
    steps: ["Veja que produtos têm mais gente esperando.", "Use isso para priorizar a compra.", "Quando o estoque voltar, confira se o cliente foi avisado e ofereça ajuda para fechar."],
    read: [["Horário", "a conferência é feita a cada 15 minutos, entre 8h e 20h."]],
  }),
  a("ate-resumo-diario", "Resumo diário e avisos", "Resumo diário", "?tab=resumo-diario", {
    admin: true, ask: "Onde ligo ou desligo os avisos automáticos?",
    what: "Central dos envios automáticos: resumo para o gestor, chamada perdida, alerta de demora, situação do pedido, carrinho do site, pesquisa e cobrança de orçamento.",
    when: "Na implantação e sempre que quiser mudar um aviso.",
    steps: ["Em Resumo diário do gestor, escolha a caixa e os telefones e toque em Ver prévia de ontem.", "Se estiver certo, ligue Enviar automaticamente todo dia e salve.", "Em Alerta de demora, informe o limite em minutos. 5 é um bom começo.", "Em Status do pedido e rastreio, escolha a caixa principal e veja a prévia antes de salvar.", "Nos blocos de carrinho, pesquisa e cobrança, deixe 0 para ficar desligado.", "Toque em Salvar em cada bloco. Cada um é salvo separado."],
    read: [["Ver prévia (não envia)", "mostra o que sairia, sem mandar nada."], ["0", "bloco desligado."], ["Avisar cada vendedor no sino", "aviso só dentro do sistema. O cliente não recebe nada."]],
    problems: [["O resumo não chegou", "Prefira uma caixa que não seja a API oficial: nela, o gestor só recebe se tiver escrito nas últimas 24 horas."], ["O e-mail do pedido não chegou", "Quem envia é o Magento. Ative Comentários do pedido em Lojas > Configuração > Vendas > E-mails de vendas."]],
    tips: ["Se não quiser nenhum envio automático ao cliente, deixe todas as horas e dias em 0 e o aviso de pedido desligado."],
    gif: [["resumo-diario", "Onde ficam os avisos e como ver a prévia sem enviar"]],
  }),
  a("ate-pos-venda", "Pós-venda", "Pós-venda", "?tab=pos-venda", {
    ask: "O que os clientes acharam da compra?",
    what: "Notas de 1 a 5 que os clientes deram depois da compra, com os comentários.",
    steps: ["Ligue a pesquisa em Resumo diário, no bloco Pós-venda.", "Veja aqui quantos responderam e a nota média.", "Abra primeiro as notas de 1 a 3 e ligue para resolver.", "Convide quem deu 4 ou 5 para indicar, em Inteligência > Indicação e parceiros."],
    problems: [["Nenhuma pesquisa enviada", "Ela está desligada, com 0 dias, ou os clientes ainda não têm conversa na caixa escolhida."]],
  }),
  a("ate-app-cliente", "App do cliente", "App do cliente", "?tab=app-cliente", {
    admin: true, ask: "Como ofereço um aplicativo aos clientes?",
    what: "Liga e personaliza o aplicativo da loja, em que o cliente entra com o login do site, vê pedidos, monta o carrinho e recebe avisos.",
    steps: ["Escolha nome, cor, WhatsApp e frase de destaque.", "Ligue o aplicativo e toque em Salvar.", "Copie o link e abra no seu celular para testar com uma conta sua.", "Mande o link aos clientes. No Android, abre no Chrome e toca em Instalar. No iPhone, abre no Safari e usa Adicionar à Tela de Início.", "Para uma oferta, escreva título e mensagem e escolha o que abre ao tocar."],
    read: [["Clientes que autorizaram", "só eles recebem ofertas."], ["Lembrar do carrinho", "0 deixa desligado."]],
    problems: [["O cliente não consegue entrar", "É o mesmo login do site. Peça para testar primeiro na loja."]],
    tips: ["Depois de enviada, uma oferta não pode ser desfeita."],
  }),
  a("ate-chat-site", "Chat do site", "Chat do site", "?tab=chat-site", {
    admin: true, ask: "Como ponho o chat de vendas no site?",
    what: "Cria o chat que atende visitantes na loja virtual com o mesmo robô.",
    steps: ["Toque em Nova loja.", "Preencha nome, endereço da loja e aparência e salve.", "Copie o código gerado e ponha no Magento, na área de scripts do rodapé.", "Abra o site em outra janela e teste.", "Se o visitante deixar o WhatsApp, a conversa aparece na Caixa de Entrada."],
    problems: [["O chat não aparece no site", "Limpe o cache do Magento e confira se o endereço cadastrado é igual ao da loja."]],
  }),
  a("ate-telefonia", "Telefonia SIP", "Telefonia SIP", "?tab=telefonia", {
    admin: true, also: ["/telefonia?mode=admin"], ask: "Como dou um ramal a cada vendedor?",
    what: "Cadastro dos ramais usados para ligar e receber ligações pelo sistema.",
    steps: ["Escolha o usuário.", "Dê um nome à linha.", "Preencha servidor, porta, ramal e senha que a operadora de telefonia passou.", "Escolha se a pessoa recebe chamadas e se pode transferir.", "Toque em Guardar linha SIP.", "Peça para a pessoa abrir Vendas > Chamadas e fazer uma ligação de teste."],
    read: [["Limite", "até duas linhas por vendedor."]],
    problems: [["A linha não registra", "Confira servidor, ramal e senha com a operadora. Depois veja se a ponte de telefonia está ligada no Diagnóstico."]],
  }),
  // ───────────── Compras China
  c("ope-compras-china", "Painel central", "Painel central", "", {
    tab: "Painel central", ask: "Como estão as importações agora?",
    what: "Resumo da planilha de importações cruzada com catálogo, vendas e estoque: pedidos, valores pagos, o que vai faltar e o que pede atenção.",
    when: "Toda semana e antes de falar com fornecedores.",
    steps: ["Toque em Atualizar para ler a planilha mais nova.", "Confira a data da última leitura no alto.", "Leia valor total, pago 30% e 70% e saldo pendente.", "Veja Vai faltar antes do navio chegar e decida o que comprar por perto.", "Ajuste Dias do navio até poder vender conforme o seu desembaraço.", "Abra O que precisa de atenção."],
    read: [["30% / 70%", "sinal pago no pedido e saldo pago antes do embarque ou da entrega."], ["Saldo HF e Hórus", "dinheiro disponível em cada empresa, segundo a planilha."], ["Abrir planilha", "abre a planilha original em outra aba."]],
    problems: [["Os números estão antigos", "Toque em Atualizar. Se não mudar, confira se a planilha está compartilhada com o e-mail do sistema."]],
    tips: ["O painel só lê a planilha. A única parte que grava é a correção de EAN e NCM, quando você confirma."],
    gif: [["compras-china", "Passar pelas abas de Compras China"]],
  }),
  c("ch-ceo", "Visão CEO", "Visão CEO", "", {
    tab: "Visão CEO", ask: "Quanto compramos e de quem?",
    what: "Compras por mês em dólar, maiores fornecedores e o mesmo produto comprado de fornecedores diferentes.",
    steps: ["Veja a evolução mês a mês.", "Confira se há concentração em um fornecedor.", "Em Produtos similares, compare menor e maior preço.", "Use a diferença na próxima negociação."],
    read: [["Variação", "diferença entre o maior e o menor preço pago."], ["Vendas 90d", "quanto o produto vendeu no sistema."]],
  }),
  c("ch-produtos", "Produtos & cruzamento", "Produtos & cruzamento", "", {
    tab: "Produtos & cruzamento", ask: "Os produtos da planilha batem com o catálogo?",
    what: "Liga cada item comprado ao produto do catálogo pelo código (SKU) e mostra o que não encontrou par.",
    steps: ["Veja SKUs sem catálogo e Itens sem SKU.", "Corrija o código na planilha ou cadastre o produto no Magento.", "Nos ambíguos, escolha um código único para cada produto.", "Atualize e confira se o número caiu."],
    tips: ["Quanto melhor o cruzamento, melhores ficam as contas de estoque, margem e falta."],
  }),
  c("ch-embarques", "Embarques e chegadas", "Embarques", "", {
    tab: "Embarques", ask: "Quando cada contêiner chega?",
    what: "Data de embarque, previsão de chegada, dias que faltam, produtos e pagamento de cada pedido.",
    steps: ["Busque por pedido, invoice, SKU ou produto.", "Veja há quantos dias embarcou e a previsão.", "Toque em Produtos para ver o que vem dentro.", "Se está sem previsão, peça a data ao agente de carga e preencha a planilha."],
    read: [["Chegada estimada", "quando a planilha não tem data, usa o tempo dos pedidos anteriores, se houver histórico suficiente."]],
  }),
  c("ch-resultado", "Resultado de cada contêiner", "Resultado", "", {
    tab: "Resultado", ask: "Cada contêiner se pagou? O que devo repetir?",
    what: "Junta o custo de cada pedido que chegou com o que ele vendeu desde então. Mostra quanto do dinheiro voltou, em quantos dias, o que sobrou, o que falta e quando os próximos contêineres devem se pagar.",
    when: "Antes de fechar um novo pedido e uma vez por mês.",
    steps: ["Veja no alto quanto do investido já voltou e quanto está parado em estoque.", "Em Quando os próximos devem se pagar, confira a data prevista de cada contêiner a caminho.", "Leia o erro típico: ele vem de um teste com os contêineres que já se pagaram.", "Em Cada contêiner se pagou?, toque em Produtos para ver item por item e de onde veio o custo.", "Se aparecer unidade que não foi vendida nem está no estoque, confira a contagem daquele pedido.", "Em O que levar para o próximo pedido, use Repetir, Comprar menos e Não repetir assim na negociação.", "Baixe o CSV se quiser levar a lista ao fornecedor."],
    read: [["Custo", "usa o custo registrado em Compras perto da chegada. Sem ele, o valor com imposto da planilha. Sem os dois, só o preço da fábrica, e a tela avisa."], ["Dólar", "a cotação paga no pedido, quando está na planilha. Se não estiver, a de hoje."], ["Mais antigas na frente", "unidades que já estavam no estoque. Elas saem antes das do lote novo."], ["Lucro bruto", "venda sem frete menos o custo do que vendeu. Imposto e comissão saem quando informados em Lucro real. Taxas de cartão e marketplace não entram."]],
    problems: [["Um contêiner não aparece", "Falta a data de chegada no galpão, o SKU ou a quantidade na planilha, ou ele chegou antes das vendas carregadas (2 anos)."], ["O custo parece errado", "Toque em Produtos e veja a origem do número. Corrija na planilha ou em Compras e toque em Atualizar."]],
    tips: ["Esta aba só lê. Nada é gravado na planilha."],
  }),
  c("ch-ean", "EAN e NCM", "EAN e NCM", "", {
    tab: "EAN e NCM", ask: "Os códigos de barras e NCM estão certos?",
    what: "Confere os códigos da planilha e aponta os inválidos, repetidos ou diferentes do cadastro.",
    steps: ["Toque em Atualizar para ler os códigos.", "Escolha um item com problema.", "Compare com o documento do fornecedor.", "Corrija e confirme. O sistema grava só aquela célula na planilha.", "Abra a planilha e confira a primeira correção."],
    problems: [["Não consegue gravar", "Compartilhe a planilha como Editor com o e-mail mostrado no alto desta aba e ative a Google Sheets API no Google Cloud."]],
    tips: ["Se errar, use o histórico de versões da planilha para voltar."],
  }),
  c("ch-cronograma", "Cronograma", "Cronograma", "", {
    tab: "Cronograma", ask: "O que tenho de pagar e receber, e quando?",
    what: "Tabela única com todos os pedidos: pagamentos, frete, impostos, saldos e datas de logística.",
    steps: ["Filtre por fornecedor ou empresa.", "Troque entre Financeiro e Logística.", "Toque no título de uma coluna para ordenar.", "No celular, arraste a tabela para o lado para ver as outras colunas."],
  }),
  c("ch-alertas", "Alertas & erros", "Alertas & erros", "", {
    tab: "Alertas & erros", ask: "O que está errado ou atrasado na planilha?",
    what: "Confere sozinho pagamentos pendentes, datas faltando, atrasos, invoice repetida e itens sem código.",
    steps: ["Comece pelos altos.", "Leia o detalhe e a referência do pedido.", "Corrija na planilha.", "Toque em Atualizar. O aviso some quando estiver certo."],
  }),
  c("ch-fornecedor", "Por fornecedor", "Por fornecedor", "", {
    tab: "Por fornecedor", ask: "Que fornecedor cumpre o prazo?",
    what: "Nota de 0 a 10 para cada fábrica, com prazo, regularidade e devoluções, além dos pedidos pagos que já passaram do tempo normal.",
    steps: ["Leia Cobrar agora e fale com o fornecedor.", "Compare as notas antes de fechar um pedido.", "Veja Defeitos por lote para reclamar com dados.", "Baixe o CSV para levar à negociação."],
    read: [["5", "média entre os seus fornecedores."], ["Prazo", "dias do pagamento ao embarque. O tempo de navio não conta, porque não depende da fábrica."]],
  }),
  c("ch-di", "DI / Fretes / Aux", "DI / Fretes / Aux", "", {
    tab: "DI / Fretes / Aux", ask: "Onde vejo impostos, fretes e saldos?",
    what: "Dados das abas auxiliares da planilha: declarações de importação, fretes e controles de saldo.",
    steps: ["Escolha o bloco que quer consultar.", "Confira os valores com o documento.", "Se algo estiver errado, corrija na planilha e atualize."],
    problems: [["Diz que as abas não foram carregadas", "A leitura foi feita no modo simples, que só traz a aba principal. Toque em Atualizar de novo."]],
  }),
  c("ch-custos", "Custos & Histórico", "Custos & Histórico", "", {
    tab: "Custos & Histórico", ask: "O preço de compra subiu?",
    what: "Evolução do preço de cada produto e comparação entre fornecedores, sem misturar moedas.",
    steps: ["Procure o produto.", "Veja menor, maior e média.", "Leia a evolução por data.", "Compare os fornecedores antes de negociar."],
    read: [["Quantidade em falta", "a planilha não informa a quantidade, então a média não é calculada."]],
  }),
  // ───────────── Logística e importação
  p("ope-transportadoras", "Transportadoras", "", "", {
    menu: "Compras China > Transportadoras", url: "/operacoes?tab=transportadoras",
    ask: "Estamos pagando o frete certo?",
    what: "Fretes de todas as notas: valor cobrado, cotação, conferência, cobranças acima do combinado, calculadora e rastreamento.",
    when: "Toda semana e quando chegar a fatura da transportadora.",
    steps: ["Veja Frete cobrado acima da cotação.", "Abra as notas da transportadora e toque em Copiar contestação para mandar a reclamação pronta.", "Em Registros, filtre por período e transportadora.", "Em Auditoria, confira os pendentes: informe o valor pago e o número do conhecimento.", "Em Relatório, compare custo por transportadora.", "Em Histórico Edições, veja quem mudou cada registro.", "Use Calculadora Magento para simular um frete.", "Em Rastreamento, informe o link de cada empresa, usado nos avisos ao cliente."],
    read: [["CIF", "frete pago pela loja, já dentro do preço."], ["FOB", "frete pago por quem compra."], ["Cotação", "valor combinado antes do envio."], ["Diferença", "até R$ 5 ou 3% não entra na lista."]],
    problems: [["Faltam notas", "Toque em Resincronizar. Se continuar, atualize a planilha de vendas."]],
  } as D & { menu: string; url: string }),
  p("ope-importar", "Importação Inteligente", "", "", {
    menu: "Importação Inteligente", url: "/operacoes?tab=importar",
    ask: "Como trago uma planilha para o sistema?",
    what: "Lê arquivos do Excel, CSV ou Google Sheets, sugere as colunas, mostra os erros e só grava depois que você confirma.",
    steps: ["Escolha Compras (China) ou Vendas / Geral.", "Escolha o arquivo ou cole o link do Google Sheets.", "Confira que coluna corresponde a cada campo.", "Veja as linhas válidas, repetidas e com erro.", "Confirme a importação.", "Confira o resultado no Histórico de importações."],
    problems: [["Nenhuma linha válida", "Veja se a primeira linha do arquivo tem os títulos das colunas e se há data, valor e situação."], ["Google Sheets não abre", "Compartilhe a planilha com qualquer pessoa com o link, como Leitor."]],
    tips: ["O arquivo original nunca é alterado. Linhas repetidas são ignoradas.", "Metas e comissões não mudam."],
  } as D & { menu: string; url: string }),
  p("ope-catalogo", "Catálogo", "Catálogo", "&sub=catalogo", {
    ask: "Qual o preço, o estoque e o imposto de um produto?",
    what: "Lista de produtos do site com preço à vista e a prazo, estoque, NCM e IPI, cruzada com as tabelas fiscais.",
    steps: ["Busque por nome, SKU ou marca.", "Filtre por marca ou por produtos com e sem IPI.", "Compare o IPI do cadastro com o da tabela oficial.", "Toque no link para abrir o produto no site."],
    read: [["À vista", "preço no Pix ou boleto, com 10% de desconto."], ["Sem cruzamento", "produto sem dado fiscal ligado."], ["Vista s/ IPI", "preço sem o imposto."]],
    problems: [["Aparece Sem dados fiscais", "Carregue as tabelas em Fiscal > Repositório."]],
  }),
  p("cat-abandonados", "Catálogo: Abandonados", "Abandonados", "&sub=abandonados", {
    ask: "Que carrinhos foram deixados nas últimas 48 horas?",
    what: "Consulta rápida dos carrinhos mais recentes do Magento.",
    steps: ["Toque em Sincronizar.", "Busque pelo nome ou e-mail.", "Abra o carrinho e monte a proposta no PDV.", "Para a lista completa, use Vendas > Carrinhos Abandonados."],
  }),
  p("cat-historico", "Catálogo: Histórico do cliente", "Histórico", "&sub=historico", {
    ask: "O que este cliente comprou no site?",
    what: "Pedidos do site, produtos preferidos e itens relacionados, pelo e-mail do cliente.",
    steps: ["Digite o e-mail e toque em Buscar.", "Veja os pedidos e os produtos mais comprados.", "Abra Upsell / Relacionados para escolher o que oferecer.", "Para juntar telefone, WhatsApp e ligações, use Vendas > Cliente 360."],
  }),
  // ───────────── E-commerce
  e("eco-auditoria", "Auditoria do e-commerce", "Auditoria", "&sub=auditoria", {
    ask: "Que produtos do site têm problema?",
    what: "Confere o catálogo: preço zerado, sem estoque, sem promoção, link quebrado, bloqueado e outros erros.",
    steps: ["Escolha mês e ano.", "Toque em Sincronizar Magento para trazer os dados.", "Toque em Atualizar Auditoria ou Analisar Catálogo e espere terminar.", "Abra cada aba de problema, começando por Problemáticos e Preço menor ou igual a 0,01.", "Corrija no Magento e rode de novo.", "Use Exportar Análise para dividir o trabalho."],
    read: [["Demanda (30d)", "vendas esperadas em 30 dias."], ["Fim Estoque", "quando deve acabar."], ["Sugestão", "quanto repor."]],
    problems: [["Tudo zerado", "A análise ainda não foi feita. Toque em Analisar Catálogo."]],
  }),
  e("eco-ruptura", "Auditoria de ruptura", "Auditoria Ruptura", "&sub=ruptura", {
    ask: "Que produtos vão acabar?",
    what: "Usa as vendas do período para calcular em quantos dias cada produto zera.",
    steps: ["Escolha o período.", "Filtre por Crítico.", "Compare Estoque, Giro por dia e Dias restantes.", "Toque em Preço para ver o produto nos concorrentes.", "Compre primeiro os críticos que mais vendem."],
    read: [["Giro/dia", "média de unidades vendidas por dia."], ["Sem giro", "não vendeu no período."]],
  }),
  e("eco-visao", "Visão geral do e-commerce", "Visão Geral", "&sub=visao", {
    ask: "Como o site está vendendo?",
    what: "Vendas do Magento por dia, canal, forma de pagamento e situação, com cupons e pedidos recentes.",
    steps: ["Escolha mês e ano.", "Compare o gráfico com o mês anterior.", "Veja que canal e que pagamento mais vendem.", "Confira os cupons e quanto cada um trouxe.", "Toque em Análise IA para um resumo em texto."],
    read: [["Processing", "pago, em preparação."], ["Complete", "enviado ou concluído."], ["Canceled", "cancelado."]],
  }),
  e("eco-checkout", "Checkout Health", "Checkout Health", "&sub=checkout", {
    ask: "Quanto se perde na hora de pagar?",
    what: "Carrinhos parados no período, valor parado e valor médio.",
    steps: ["Toque em Sincronizar Carrinhos.", "Compare o valor retido com o mês anterior.", "Veja os clientes da lista e chame os maiores.", "Se subiu muito, teste você uma compra no site."],
  }),
  e("eco-clientes", "Clientes RFM", "Clientes RFM", "&sub=clientes", {
    ask: "Quem são meus melhores clientes?",
    what: "Classifica cada cliente por quando comprou, quantas vezes e quanto gastou, com nota de 1 a 5.",
    steps: ["Toque em um grupo para ver os clientes.", "Cuide de Em Risco e Não Posso Perdê-lo primeiro.", "Trate os Campeões com atenção especial.", "Exporte a lista para trabalhar por e-mail ou telefone."],
    read: [["R", "há quanto tempo comprou."], ["F", "quantas compras fez em 12 meses."], ["M", "quanto gastou."], ["Hibernando", "não compra há muito tempo."]],
  }),
  e("eco-estoque", "Estoque preditivo", "Estoque Preditivo", "&sub=estoque", {
    ask: "O que preciso repor?",
    what: "Dias de estoque de cada produto pelas vendas do período escolhido.",
    steps: ["Filtre Crítico e depois Atenção.", "Use Mais vendidos para garantir os campeões.", "Em Sem giro, veja o que está parado.", "Para importados, conte também o tempo do navio, em Compras China."],
  }),
  e("eco-concorrentes", "Monitor de Preços", "Monitor de Preços", "&sub=concorrentes", {
    ask: "Meu preço está acima do concorrente?",
    what: "Compara os seus preços com anúncios do Mercado Livre e do Google Shopping.",
    steps: ["Escolha Top 10 ou busque um produto.", "Espere a pesquisa e veja o menor preço encontrado.", "Abra o anúncio e confira se é o mesmo produto, com frete e condição parecidos.", "Decida o preço e altere no Magento.", "Ligue o alerta de concorrente em Painel Admin > Alertas."],
    problems: [["A busca parou de funcionar", "O Google Shopping tem limite de consultas. Use o Mercado Livre e deixe o Google para uma vez por semana."]],
  }),
];
