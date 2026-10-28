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

## Deploy

Frontend: `npm run build` e publicar `dist/`. Backend: `supabase db push` e `supabase functions deploy <nome>`.
Planos e notas técnicas ficam em `docs-planos/`.
