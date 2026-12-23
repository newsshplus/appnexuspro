/** Um tutorial da Central de Ajuda. As imagens ficam em public/help/telas e os vídeos curtos em public/help/gif. */
export interface HelpTopic {
  id: string;
  group: string;
  title: string;
  /** Pergunta que a tela responde. */
  ask?: string;
  /** Caminho no menu, como a pessoa lê na tela. */
  menu: string;
  /** Endereço da tela. Sem ele, o tópico é geral. */
  url?: string;
  /** Texto da aba interna que fica aberta quando o tópico vale, para telas em que ela não muda o endereço. */
  tab?: string;
  /** Outros endereços em que o tópico também conta como "desta página". */
  also?: string[];
  admin?: boolean;
  what: string;
  when?: string;
  steps: string[];
  /** Significado de cada número, coluna ou botão. */
  read?: [name: string, meaning: string][];
  problems?: [problem: string, solution: string][];
  tips?: string[];
  /** Nomes das imagens. Sem informar, usa a imagem com o mesmo nome do id. */
  img?: [file: string, caption: string][];
  gif?: [file: string, caption: string][];
}
