# NexusPro 2027 · Etapa 9 · Menu pessoal e navegação configurável

## Objectivo

Permitir que cada utilizador organize a navegação do NexusPro de acordo com a sua rotina, sem alterar a estrutura global nem as permissões definidas pela administração.

## Comportamento

- O utilizador pode activar o modo **Personalizar menu** no menu lateral, tanto no computador como no telemóvel.
- Pode arrastar grupos para mudar a ordem e também usar os controlos de mover para cima/baixo.
- Pode reorganizar submenus e criar níveis hierárquicos, escolhendo o menu pai ou regressando ao nível principal.
- A árvore é apresentada no computador e no telemóvel, com expansão dos itens que contêm submenus.
- A hierarquia impede ciclos e mantém os itens sujeitos às permissões originais.
- A ordem dos grupos, dos submenus, o estado expandido/recolhido dos grupos e o estado compacto da barra lateral ficam guardados por utilizador.
- A configuração é persistida em `public.user_menu_preferences`, associada ao ID da sessão autenticada.
- O botão **Restaurar menu** remove apenas a preferência individual e volta à ordem original definida pelo sistema.
- Os menus continuam sujeitos às permissões existentes. A personalização não concede acesso a módulos nem altera as regras de RLS.
- Grupos e itens adicionados futuramente ao sistema são acrescentados automaticamente à configuração guardada, sem apagar a organização pessoal já feita.

## Segurança e dados

- A tabela guarda apenas preferências de navegação, sem dados comerciais.
- RLS permite SELECT, INSERT, UPDATE e DELETE apenas quando `auth.uid() = user_id`.
- Não há acesso administrativo cruzado às preferências de outros utilizadores.
- A migração SQL é entregue no repositório, mas não é aplicada automaticamente em produção por esta alteração.

## Validação

- Confirmar lint, TypeScript, testes e build.
- Confirmar sintaxe e tipos das Edge Functions.
- Confirmar persistência e leitura por utilizador, isolamento por RLS e restauração.
- Confirmar que os menus continuam filtrados por `isMenuPathAllowed` e pelas regras de perfil.
- Confirmar Actions da PR e validação pós-merge na `main`.

## Hierarquia e sincronização

Os itens podem ser colocados dentro de outros itens em vários níveis. O selector de menu pai permite escolher um destino ou devolver o item ao nível principal. A configuração é sincronizada entre o menu desktop e o menu móvel e entre sessões/dispositivos através da base de dados, depois de a migração estar aplicada.
