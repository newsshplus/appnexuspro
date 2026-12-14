# NexusPro 2027 — Carteira permanente dos vendedores (Etapa 3/8)

## Regras implementadas

- `crm_contacts.assigned_to` é o responsável actual e não expira por inactividade.
- Não existe rotina de 12 meses, 365 dias ou qualquer temporizador que remova o responsável.
- Conversas WhatsApp novas e actualizadas são ligadas à ficha CRM por organização e telefone normalizado.
- A atribuição já existente na ficha CRM prevalece sobre alterações comuns na conversa WhatsApp.
- A primeira atribuição recebida da caixa WhatsApp só é aceite quando o utilizador tem papel `seller` e uma atribuição comercial activa.
- Alterações directas ao campo `assigned_to` são bloqueadas por trigger. A transferência passa pela RPC validada `crm_transfer_contact`.
- A transferência é administrativa, explícita, exige vendedor de destino activo e grava responsável anterior, novo responsável, actor, data e motivo.
- Todas as conversas WhatsApp ligadas ao contacto são sincronizadas com o novo responsável na mesma transacção.
- A remoção/alteração do papel `seller`, a remoção da última atribuição comercial ou a eliminação da conta em Supabase Auth liberta a carteira e mantém o histórico.
- Os identificadores de antigos responsáveis são guardados sem FK para que não desapareçam quando uma conta é eliminada. A ficha com histórico de propriedade não pode ser apagada em cascata.
- Existe a RPC administrativa `crm_release_seller_contacts` para fluxos de desactivação que não removam o papel nem a última atribuição.
- O responsável anterior mantém acesso de leitura ao registo e ao histórico de propriedade. A escrita continua limitada ao responsável actual ou administrador.
- A libertação coloca o contacto sem responsável. A sua distribuição/claim no bolsão será concluída na etapa 4.

## Tabelas e funções

- `crm_contact_ownership_history`: histórico append-only de atribuições, transferências e libertações.
- `crm_transfer_contact(contact_id, new_owner, reason)`: transferência administrativa validada.
- `crm_release_seller_contacts(seller_id, reason)`: libertação administrativa da carteira.
- `crm_sync_whatsapp_contact_owner()`: sincronização de conversas e proprietário canónico.
- `crm_protect_contact_owner()`: impede alterações directas ao responsável.

## Segurança e limites

- O browser não pode alterar directamente o responsável.
- A função de transferência valida administrador e vendedor de destino com papel `seller` e registo em `seller_assignments`.
- As funções internas de libertação não têm execução concedida a utilizadores autenticados.
- A migration está versionada, mas ainda não foi aplicada no Supabase real.
- O repositório não apresentou, nesta análise, um único campo universal de estado activo para todas as contas. Por isso, a desactivação é detectada pela remoção/alteração do papel `seller` ou pela remoção da última atribuição. Outros fluxos de desactivação devem chamar `crm_release_seller_contacts` antes de bloquear a conta.
- A fila e a distribuição automática dos contactos libertados serão ligadas na etapa 4.

## Verificações funcionais a executar após aplicar a migration

1. Atribuir um contacto a um vendedor e avançar a data de última actividade em mais de 12 meses: o responsável deve permanecer igual.
2. Alterar `whatsapp_conversations.assigned_to` para outro utilizador enquanto o contacto já tem proprietário: a conversa deve continuar com o proprietário CRM.
3. Transferir por `crm_transfer_contact`: CRM, conversas e histórico devem mostrar o novo proprietário.
4. Tentar alterar `crm_contacts.assigned_to` directamente com utilizador autenticado: a operação deve falhar.
5. Remover o papel `seller` ou a última atribuição comercial: a carteira deve ficar sem responsável e o histórico anterior deve permanecer.
6. Confirmar que utilizadores sem permissão não conseguem consultar os contactos ou canais fora do seu âmbito.
