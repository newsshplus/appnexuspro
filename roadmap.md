# Roadmap
- [x] Revisar demais caminhos Magento: BI, War Room, Carrinhos e E-commerce rejeitam atualização não confirmada; processo automático compartilha a validação.
- [ ] Publicar a validação do processo automático no servidor próprio — bloqueado: sem acesso de implantação ao servidor externo.
- [x] Magento no Atualizar Tudo: exibir diagnóstico real, rejeitar sucesso falso e solicitar um lote por chamada, também no War Room.
- [ ] Magento: confirmar pedidos na loja real — bloqueado: sem sessão autenticada e sem acesso aos logs do servidor próprio.
- [x] Tema claro: compartilhar dourado dos botões e efeitos do dark, com sombras e superfícies ajustadas para leitura.
- [x] Magento: corrigir diagnóstico dos testes e impedir sucesso falso (testes passaram).
- [ ] Magento: confirmar conexão autenticada — bloqueado: acesso ao servidor externo para verificar DNS e sessão administrativa indisponível.
- [x] E-commerce: rejeitar testes simulados e avisos como sucesso confirmado.
- [x] Corrigir abertura de Compras China e erros da versão atual vinculada ao GitHub — compilação OK, 16 testes passaram.
- [ ] Validar Compras China com dados reais na sessão autenticada — bloqueado: o servidor próprio não permite obter uma sessão de teste aqui.
- [ ] PDV busca de cliente — bloqueado: publicar funções no servidor próprio (sbnexuspro)
- [ ] Score limite de 3 imagens — já corrigido no código; bloqueado: publicar no servidor

- [x] Corrigir todos os erros de compilação atuais — pré-visualização build OK; 127 testes passaram.
- [x] Vendas Google Sheets: botão Atualizar dos relatórios agora lê a planilha configurada e aguarda recarga; importação vazia não retorna sucesso (4 testes).
- [ ] Vendas Google Sheets: confirmar atualização real e chave de pedidos com vários SKUs — bloqueado: sem sessão autenticada do servidor próprio e sem conexão Google Sheets acessível.
- [x] Menu personalizado: organização mantida por usuário neste navegador quando a tabela remota não existe; menu móvel e desktop usam a mesma correção (testes passaram).
- [x] Chamadas: leitura não depende mais da Edge Function, erro genérico repetido removido e ações de telefonia na Caixa de Entrada passaram a expor o motivo real (testes passaram).
- [ ] Servidor próprio: instalar as migrações do menu e das três etapas de telefonia — bloqueado: o servidor confirmou PGRST205 para essas tabelas e não há acesso administrativo ao banco para aplicar DDL; necessário para sincronizar o menu entre dispositivos e ativar chamadas/gravações.
