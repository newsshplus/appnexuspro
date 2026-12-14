# Nexus Pro (Next)

Plataforma de vendas, PDV assistido, WhatsApp CRM e integração Magento.

## Desenvolvimento

```sh
npm install
npm run dev      # http://localhost:8080
npm run build
npm test
```

Stack: Vite, React, TypeScript, Tailwind, shadcn/ui, Supabase (banco + edge functions).

## Publicação

O repositório é sincronizado com o projecto Lovable ligado ao GitHub. A publicação da aplicação deve ser acompanhada e executada no próprio Lovable.

Este repositório não utiliza publicação por SSH, VPS ou Supabase self-hosted. As alterações de Edge Functions e migrações devem seguir o fluxo de backend associado ao projecto Lovable; a conclusão do CI do GitHub, por si só, não significa que essas alterações já estejam publicadas no backend.

Planos e notas técnicas ficam em `docs-planos/`.
