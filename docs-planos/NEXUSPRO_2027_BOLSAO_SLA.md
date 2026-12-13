# NexusPro 2027 — Bolsão de atendimento e SLA (Etapa 4/8)

## Regras de atendimento

- O relógio começa na primeira mensagem recebida que ainda não teve resposta humana.
- Apenas mensagem de saída com `sent_by` preenchido por utilizador autenticado conta como resposta humana.
- Mensagens automáticas do bot e ecos de mensagens externas sem actor autenticado não encerram o SLA.
- O prazo padrão é de 30 minutos úteis, configurável pelo administrador.
- O relógio usa o fuso horário configurado (padrão `Europe/Lisbon`), os dias/horários configurados e a tabela de feriados.
- A configuração inicial é segunda a sexta, das 09:00 às 18:00; sábado e domingo fechados.
- Mensagens adicionais do cliente não reiniciam o relógio enquanto existir uma resposta pendente.
- Uma resposta humana encerra o ciclo. Uma nova mensagem do cliente depois disso inicia novo ciclo.
- Conversa fechada ou arquivada cancela o SLA pendente.

## Bolsão e carteira

- Quando o prazo vence, o estado passa a `pool`; a propriedade histórica do vendedor não é apagada.
- O vendedor original continua identificado no histórico. O acesso de leitura e a autorização de escrita são controlados separadamente.
- Qualquer vendedor activo com permissão de leitura/atendimento na caixa pode reclamar o lead.
- O claim bloqueia a linha do SLA, valida o vendedor e a permissão da caixa, muda o proprietário CRM, sincroniza a conversa WhatsApp e grava histórico/evento na mesma transacção.
- O novo responsável recebe um novo prazo de resposta. Se voltar a falhar, o lead regressa ao bolsão.
- O envio WhatsApp valida e reserva a propriedade antes de chamar o provider externo. Assim, outro vendedor não consegue enviar primeiro e só depois descobrir que o lead pertence a alguém.
- O envio humano é validado também no banco como segunda barreira. Mensagens automáticas não alteram a propriedade nem encerram o SLA.

## Relatórios

O painel apresenta eventos de entrada no bolsão, claims, responsável anterior, vendedor que recuperou, tempo até ao bolsão/recuperação e existência de oportunidade ganha depois do evento.

## Agendamento

A migration tenta configurar `pg_cron` para executar `crm_process_response_sla()` a cada minuto. O painel mostra se o agendamento foi registado e a última execução conhecida. Se `pg_cron` não estiver disponível no servidor, a migration não finge que a automação está activa: o estado fica como não confirmado e é necessário activar a extensão ou configurar um agendamento externo.

## Segurança e limites

- A tabela de estado SLA não permite escrita directa por utilizadores autenticados.
- Eventos de SLA são append-only para utilizadores autenticados.
- O claim é atómico e impede que dois vendedores assumam o mesmo lead.
- As mensagens são protegidas por autorização de caixa e validação de proprietário antes do envio.
- A migration está versionada no GitHub, mas ainda não foi aplicada no Supabase real.
- O agendador só pode ser considerado operacional depois de a migration ser aplicada e o painel mostrar execução recente.
- A integração não altera a carteira por passagem de 12 meses. O timeout de atendimento apenas disponibiliza o lead para recuperação.
