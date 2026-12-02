export const STATUS_DE_ENTREGA = [
  'pending',
  'sent',
  'error',
  'throttled',
] as const;

export type StatusDeEntrega = (typeof STATUS_DE_ENTREGA)[number];

export const TEXTOS_DOS_STATUS: Record<StatusDeEntrega, string> = {
  pending: 'Reservada mas não concluída',
  sent: 'Enviada',
  error: 'Não enviada',
  throttled: 'Segurada pelo limite de envios da conta',
};

function statusConhecido(status: string): status is StatusDeEntrega {
  return (STATUS_DE_ENTREGA as readonly string[]).includes(status);
}

/*
 * Erro da Meta que tem conserto, com o nome da chave que falta.
 *
 * O texto cru continua na tela: ele é a prova, e a frase da Meta já diz o que
 * falta ("a empresa tem que conceder a permissão de controle de conversa"). O
 * que ela não diz é ONDE, e uma frase verdadeira sem lugar deixa a pessoa
 * sabendo do problema e sem o que fazer. Então isto ACRESCENTA, nunca
 * substitui.
 *
 * Medido na conta de uma sócia em 27/11/2026, às 17:53: a mensagem entrou, o
 * envio foi recusado por 2534037, o pedido de posse foi recusado por 2534118, e
 * as duas recusas ficaram registradas na mesma linha.
 *
 * CORRIGIDO em 30/11/2026, e o texto anterior mandava fazer o contrário.
 * Ele dizia para ligar "Assumir o controle das conversas" e para pôr o próprio
 * aplicativo como padrão de encaminhamento. As duas coisas foram feitas na
 * conta dela naquele dia e a recusa continuou. O que destravou foi o oposto:
 * desconectar a ferramenta antiga também no Facebook (só o Instagram não tira
 * o aplicativo de "Connected Apps"), e deixar o "App padrão de encaminhamento"
 * VAZIO. A instalação que sempre respondeu nunca teve app padrão, e tem a
 * chave de assumir o controle desligada. Às 11:43 daquele dia, com as duas
 * contas na mesma configuração, uma conversa nova foi respondida e lida.
 * Conversa que já existia no tempo da ferramenta antiga continuou recusada.
 *
 * ATENÇÃO, para quem mexer depois: isto é texto que descreve tela de fora, e
 * nenhum teste daqui acusa quando ela muda. O estado de cada frase, em
 * 30/11/2026, lido em print:
 *
 * - "Connected Apps" vem em inglês no meio de uma página em português, com o
 *   botão "Editar" em português e o "Save" em inglês. Quem procurar
 *   "aplicativos conectados" não acha. O diálogo tem o nome do aplicativo no
 *   título.
 * - "Encaminhamento de conversas do Instagram" fica em Configuração da Página.
 *   O bloco "App padrão de encaminhamento" tem um botão "..." com Editar e
 *   Remover; vazio, ele mostra só um botão de configurar.
 *
 * O 2534090 entrou depois, e é o caso COMUM na configuração certa. Com o app
 * padrão vazio, uma conversa antiga recusa o envio por 2534037 e o pedido de
 * posse passa a recusar por 2534090, "Conversation routing not enabled for IG
 * account", que foi o que apareceu às 11:31 depois de remover o app padrão.
 * Sem recado, a pessoa lê uma frase em inglês sobre roteamento e liga o
 * roteamento, que é exatamente o que desfaz o conserto. Já o 2534118 quase não
 * aparece mais: ele só sai com a chave de assumir o controle ligada, que é o
 * que o texto manda desligar.
 */
const RECADOS_POR_SUBCODIGO: Readonly<Record<string, string>> = {
  '2534037':
    'A conversa pertence a outro aplicativo. Se você veio de outra ferramenta de automação, desconecte nela o Instagram e também o Facebook: só o Instagram não basta, o aplicativo continua ligado à sua página enquanto o Facebook estiver lá. Depois, na sua página do Facebook, em Configuração da Página, na tela "Encaminhamento de conversas do Instagram", deixe o "App padrão de encaminhamento" vazio, pelo botão Remover. Conversa que já existia antes continua presa à ferramenta antiga; quem chegar depois entra normal.',
  '2534090':
    'Esta conversa começou no tempo da ferramenta antiga, e ela não volta: a frase em inglês sobre roteamento é esperada, e não é defeito do seu painel. Não ligue o roteamento de conversas para tentar consertar, porque é justamente o roteamento desligado que faz as conversas novas chegarem. Quem falar com você daqui para frente é respondido normalmente.',
  '2534118':
    'A Meta não deixa este painel tomar a conversa, e não há o que ligar para conseguir. Nas instalações que respondem, a chave "Assumir o controle das conversas" fica desligada: quem resolve é desconectar a ferramenta antiga, no Instagram e no Facebook, e deixar vazio o "App padrão de encaminhamento" da sua página, na tela "Encaminhamento de conversas do Instagram".',
};

/*
 * Lê o subcódigo do corpo que a Meta devolveu, e não da frase.
 *
 * O que fica guardado é `Meta respondeu 400: {…}`, com o corpo inteiro dentro,
 * e quando houve pedido de posse são dois corpos na mesma linha, separados por
 * `|`. Procurar pelo texto da mensagem quebraria no dia em que a Meta
 * reescrever a frase, ou quando ela vier em outro idioma. O número não muda.
 */
const SUBCODIGO_NO_CORPO = /"error_subcode"\s*:\s*(\d+)/g;

export function recadosDoErroDaMeta(erro: string | null | undefined): string[] {
  if (!erro) return [];
  const recados: string[] = [];
  const vistos = new Set<string>();
  for (const achado of erro.matchAll(SUBCODIGO_NO_CORPO)) {
    const codigo = achado[1];
    const recado = RECADOS_POR_SUBCODIGO[codigo];
    if (!recado || vistos.has(codigo)) continue;
    vistos.add(codigo);
    recados.push(recado);
  }
  return recados;
}

export function desfechoDaEntrega(
  status: string,
  erro: string | null,
): { rotulo: string; detalhe: string | null; recados: string[] } {
  return {
    rotulo: statusConhecido(status) ? TEXTOS_DOS_STATUS[status] : status,
    // A mensagem do Meta é evidência, não enfeite. Cortá-la pode remover
    // justamente o código ou a permissão que explica a falha.
    detalhe: status === 'error' ? erro : null,
    recados: status === 'error' ? recadosDoErroDaMeta(erro) : [],
  };
}

export function normalizarBuscaPessoa(valor: unknown): string {
  if (typeof valor !== 'string') return '';
  return valor.trim().replace(/^@+/, '').toLowerCase();
}

export function diagnosticoSemEntrega(
  temInteracao: boolean,
  temEntrega: boolean,
): string | null {
  return temInteracao && !temEntrega
    ? 'O sistema recebeu o comentário e não enviou DM. O motivo não ficou registrado.'
    : null;
}
