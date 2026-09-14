# Plano de Correção e Padronização da IA (Groq)

> **Status:** Preparando implementação

O usuário relatou erros de token ("sem token") mesmo sendo administrador e tendo tokens atribuídos. Além disso, as IAs (Coach, Vendas, Fiscal) não estão funcionando como esperado ou não estão usando o provedor solicitado (**Groq**). O objetivo é forçar o uso da Groq para todas as IAs de texto e garantir que administradores não sejam bloqueados por contagem de tokens.

## Alterações Técnicas

### 1. Sistema de Tokens (`src/hooks/useAiTokens.tsx`)
- Ajustar a lógica de `consumeToken` para que, se o modelo configurado for da Groq (começar com `groq/`), o consumo de tokens Lovable seja ignorado.
- Garantir que administradores ignorem completamente a validação de `tokenData` nulo ou zerado se houver um provedor externo configurado.

### 2. Dashboard de Administração (`src/pages/AdminPage.tsx`)
- Definir o `aiModel` padrão para `groq/llama-3.3-70b-versatile`.
- Garantir que a chave da Groq seja carregada e exibida corretamente.

### 3. Página de Configurações (`src/pages/ConfiguracoesPage.tsx`)
- Adicionar a opção da **Groq** no seletor de modelos de IA, caso não esteja visível ou acessível.
- Garantir que a persistência do modelo selecionado funcione para todas as ferramentas.

### 4. Inteligência Fiscal (`supabase/functions/simulate-ipi/index.ts`)
- Ajustar a função para que, por padrão, busque o modelo da Groq se configurado.
- Adicionar logs para diagnosticar falhas de comunicação com a API da Groq.

### 5. Coach e Análise de Vendas (`supabase/functions/analyze-sales/index.ts` e `analyze-seller-pace`)
- Garantir que o `getAiConfig` priorize a Groq e que o prompt do sistema seja otimizado para o Llama 3.

## Verificação
- Testar o "Gerar Análise" no War Room.
- Testar o "Coach IA de Vendas".
- Validar se o "Clasificador IA" no Fiscal permite selecionar Groq.
- Confirmar que o usuário `naf.dpj@gmail.com` consegue usar as IAs sem erros de token.
