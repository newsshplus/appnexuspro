# NexusPro 2027 · Etapa 6/8 · Gravações e resumos privados

## Objectivo

Preparar armazenamento privado de gravações de chamadas humanas, consentimento verificável, resumos e follow-ups, sem activar gravação automática nem depender de um fornecedor SIP ainda não escolhido.

## Regras obrigatórias

- Gravação desligada por defeito.
- Exigir aviso apresentado e consentimento explícito do participante interno e do participante externo antes de disponibilizar qualquer gravação.
- Recusa ou retirada de consentimento impede a disponibilização da gravação.
- O bucket Supabase é privado. O browser não recebe permissões directas de upload, download ou eliminação; o acesso futuro será feito por Edge Functions após verificar identidade, propriedade e autorização.
- O resumo e os follow-ups ficam ligados à chamada e só são legíveis pelo vendedor responsável e administradores.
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
- Testar RLS: vendedor só lê os seus registos; administrador lê todos; utilizador comum não lê áudio no Storage.
- Testar bloqueio sem consentimento, com consentimento recusado/retirado e sem política de retenção.
- Testar limite de tamanho, MIME e integridade SHA-256 no backend.
- Confirmar CI completo antes do merge.
- Não aplicar a migration em produção até a sequência de migrations e o Supabase Preview serem validados.
