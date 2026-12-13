# NexusPro 2027 · Etapa 6/8 · Gravações e resumos privados

## Objectivo

Preparar armazenamento privado de gravações de chamadas humanas, consentimento verificável, resumos e follow-ups, sem activar gravação automática nem depender de um fornecedor SIP ainda não escolhido.

## Regras obrigatórias

- Gravação desligada por defeito.
- Exigir aviso apresentado e consentimento explícito do participante interno e do participante externo antes de disponibilizar qualquer gravação.
- Recusa ou retirada de consentimento impede a disponibilização da gravação.
- O bucket Supabase é privado. O browser não recebe permissões directas de upload, download ou eliminação; o acesso futuro será feito por Edge Functions após verificar identidade, propriedade e autorização.
- O resumo e os follow-ups ficam ligados à chamada e só são legíveis pelo vendedor responsável. Administradores não têm acesso implícito.
- A IA não inicia chamadas, não grava chamadas e não fala com clientes.
- A política de retenção tem de ser activada e configurada explicitamente por administrador. Não foi inventado um prazo legal ou comercial.
- Os ficheiros aceites têm limite de 100 MB e tipos de áudio definidos na migration.
- A gravação só passa de quarentena para disponível depois de validar consentimento dos dois participantes, política activa, integridade SHA-256 e prazo de retenção.

## Estruturas

- `nexuspro_telephony_recording_consents`: estado e datas de consentimento por chamada.
- `nexuspro_telephony_recordings`: metadados, hash, estado e prazo de retenção.
- `nexuspro_telephony_call_summaries`: resumo, pontos-chave e tarefas de seguimento.
- `nexuspro_telephony_recording_policy`: activação e retenção configuradas pelo administrador.
- Bucket privado `nexuspro-private-call-recordings`.

## Limites técnicos preservados

O fornecedor SIP continua por escolher e não existe PBX de teste. Esta etapa prepara a camada de privacidade e armazenamento, mas não simula chamadas, não inicia gravações e não cria uma integração de áudio fictícia. A captura real, geração de resumo e emissão de URLs assinados serão ligadas ao adapter do fornecedor depois da validação técnica.

## Validação necessária

- Confirmar migration aditiva e ausência de alterações às tabelas CRM/WhatsApp.
- Testar RLS: vendedor só lê os seus registos; administrador não tem acesso implícito; uma concessão temporária permite apenas o acesso ao áudio autorizado; utilizador comum não lê áudio no Storage.
- Testar bloqueio sem consentimento, com consentimento recusado/retirado e sem política de retenção.
- Testar limite de tamanho, MIME e integridade SHA-256 no backend.
- Confirmar CI completo antes do merge.
- Não aplicar a migration em produção até a sequência de migrations e o Supabase Preview serem validados.


## Runtime privado integrado na conversa existente

O runtime foi acrescentado numa migration complementar compatível com as tabelas base desta etapa. A chamada é associada manualmente à conversa WhatsApp existente do mesmo contacto, desde que o vendedor responsável tenha acesso à caixa e o número coincida exactamente. O resumo aparece nessa conversa como nota privada, não como mensagem WhatsApp e nunca é enviado ao contacto. Não foi criado um chat ou painel de histórico separado. O aviso e o consentimento dos dois participantes também são registados no contexto dessa conversa enquanto a chamada está activa.

A execução inclui consentimento separado para origem e destino, ingestão autenticada por segredo, validação de hash e política, URLs assinadas de curta duração, concessões administrativas temporárias e auditadas, resumos gerados sem persistir a transcrição e limpeza de ficheiros expirados ou com consentimento retirado.

O acesso administrativo não é implícito: a leitura de gravações exige ser o vendedor responsável ou receber uma concessão temporária. Os resumos permanecem exclusivos do vendedor responsável. O bucket continua privado e o browser não tem acesso directo.

A integração real continua bloqueada até a política de gravação ser configurada, o segredo TELEPHONY_RECORDING_WEBHOOK_SECRET ser definido e o fornecedor SIP/ponte de gravação ser validado. A transcrição automática ainda depende do fornecedor SIP/transcrição: nesta fase, o vendedor fornece o texto da transcrição para gerar o resumo; esse texto é processado e não é persistido. A rotina de limpeza está disponível por Edge Function administrativa, mas ainda precisa de agendamento operacional.
