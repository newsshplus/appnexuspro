// Situações do treino de vendas, usadas na tela e no servidor.
export const SCENES = [
  { id: "caro", label: "Achou caro", hint: "O cliente viu mais barato em outro lugar.", role: "Você quer o produto, mas viu mais barato em outro site e acha caro. Só aceita se entender por que vale a pena comprar aqui." },
  { id: "frete", label: "Reclama do frete", hint: "Gostou do preço, mas não quer pagar o frete.", role: "Você gostou do preço, mas acha que o frete deveria ser grátis e insiste nisso." },
  { id: "indeciso", label: "Não sabe qual escolher", hint: "Precisa de ajuda para acertar o modelo.", role: "Você não entende do produto e tem medo de comprar errado. Só conta como vai usar se perguntarem." },
  { id: "sumiu", label: "Orçamento esquecido", hint: "Recebeu o orçamento há uma semana e não respondeu.", role: "Você recebeu um orçamento há uma semana, esqueceu e está sem pressa. Responde pouco e diz que vai ver depois." },
  { id: "empresa", label: "Comprador de empresa", hint: "Quer quantidade, prazo e desconto.", role: "Você compra para uma empresa, quer várias unidades e pede desconto e boleto a prazo. É direto e tem pouco tempo." },
  { id: "bravo", label: "Cliente irritado", hint: "Teve um problema e quer solução antes de comprar de novo.", role: "Você teve um atraso em uma compra anterior e está irritado. Só volta a falar de compra se for ouvido e tiver um próximo passo claro." },
] as const;
/** As outras duas citam orçamento ou compra anterior, que o vendedor não acharia no sistema. */
export const MYSTERY_SCENES: string[] = ["caro", "frete", "indeciso", "empresa"];
export const productFacts = (product: string, price: number) => `Produto: ${product || "um produto da loja"}.${price ? ` Preço no site: R$ ${price.toFixed(2)}, em até 10x. No Pix ou boleto, 10% a menos.` : ""} O frete é calculado no site pelo CEP e a loja não tem frete grátis.`;
export const scene = (id: unknown) => SCENES.find((s) => s.id === id);
