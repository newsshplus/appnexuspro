# Plano de Implementação: Manual de Instalação Profissional

Este plano detalha a criação de um Manual de Instalação completo e profissional para o sistema Nexus, acessível via `/manual.html` (ou `/manual/index.html`), documentando todos os requisitos, passos de configuração e o esquema do banco de dados.

## 1. Pesquisa e Extração de Dados
- Consolidar o esquema SQL a partir das migrações existentes em `supabase/migrations/`.
- Identificar todas as Edge Functions em `supabase/functions/`.
- Mapear as tabelas principais e seus relacionamentos a partir de `src/integrations/supabase/types.ts`.
- Identificar variáveis de ambiente necessárias (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, etc).

## 2. Estrutura do Manual (HTML/JS de Arquivo Único)
Vou criar um arquivo `public/manual.html` robusto e moderno utilizando Tailwind CSS via CDN, Lucide Icons e Prism.js para highlight de código.

### Seções:
1. **Página Inicial:** Nome (Nexus), Versão (1.0.0), Data, Barra de Progresso.
2. **Requisitos:** Conta Supabase, Node.js (opcional para dev), Navegador Moderno.
3. **Passo a Passo (10 Etapas):** Guia visual numerado.
4. **Configuração Supabase:** Como pegar URLs e Keys.
5. **Banco de Dados:** Descrição técnica das tabelas extraídas.
6. **SQL Completo:** Bloco de código com botão "Copiar".
7. **Edge Functions & Storage:** Listagem e configuração.
8. **Variáveis de Ambiente:** Tabela detalhada.
9. **Testes & Solução de Problemas:** FAQ e erros comuns.

## 3. Detalhes Técnicos
- O SQL será gerado concatenando os arquivos de migração.
- A interface será responsiva (Mobile-first).
- O menu lateral será interativo para navegação rápida.
- Adição de um botão de "Download PDF" (via `window.print`).

## 4. Verificação
- Acessar o manual via preview.
- Validar se o SQL gerado é coerente com o projeto.
- Garantir que todos os links internos de navegação funcionam.

O manual será salvo em `public/manual.html` para fácil acesso.
