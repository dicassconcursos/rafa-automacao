import { describe, expect, it } from 'vitest';
import {
  STATUS_DE_ENTREGA,
  TEXTOS_DOS_STATUS,
  desfechoDaEntrega,
  diagnosticoSemEntrega,
  normalizarBuscaPessoa,
  recadosDoErroDaMeta,
} from '../src/lib/painel/entrega';

describe('desfechos de entrega', () => {
  it('todo status conhecido tem texto por extenso', () => {
    expect(STATUS_DE_ENTREGA).toEqual(['pending', 'sent', 'error', 'throttled']);
    for (const status of STATUS_DE_ENTREGA) {
      expect(TEXTOS_DOS_STATUS[status].trim()).not.toBe('');
      expect(TEXTOS_DOS_STATUS[status]).not.toBe(status);
    }
  });

  it('status desconhecido aparece cru sem derrubar o diagnóstico', () => {
    expect(desfechoDaEntrega('estado_novo', null)).toEqual({
      rotulo: 'estado_novo',
      detalhe: null,
      recados: [],
    });
  });

  it('mantém a mensagem de erro inteira', () => {
    const erro = `Meta respondeu 400: ${'detalhe '.repeat(100)}`;
    expect(desfechoDaEntrega('error', erro)).toEqual({
      rotulo: 'Não enviada',
      detalhe: erro,
      recados: [],
    });
  });
});

/*
 * Em 27/11/2026, às 17:53, na conta de uma sócia: a mensagem entrou, o envio
 * foi recusado porque a conversa era de outro aplicativo, e o pedido de posse
 * foi recusado também. A tela mostrava as duas frases da Meta, as duas
 * verdadeiras, e nenhuma delas diz o que fazer. O texto cru fica; o recado é o
 * que se faz com ele.
 *
 * O conserto só apareceu em 30/11/2026, e não era o que o recado dizia antes:
 * ligar a chave de assumir o controle e pôr o próprio aplicativo como padrão de
 * encaminhamento foi feito e não resolveu. Resolveu desconectar a ferramenta
 * antiga também no Facebook e deixar o app padrão VAZIO. Por isso o que estes
 * casos medem é que o recado NOMEIA as duas telas, e não que ele mande ligar
 * algo: errar o verbo dessa frase foi o defeito que durou três dias.
 */
describe('recado do erro da Meta', () => {
  const corpo = (mensagem: string, codigo: number, subcodigo: number) =>
    `Meta respondeu 400: ${JSON.stringify({
      error: { message: mensagem, type: 'OAuthException', code: codigo, error_subcode: subcodigo, fbtrace_id: 'A1' },
    })}`;

  const semPosse = corpo('(#100) A ação é inválida porque não é a dona do tópico', 100, 2534037);
  const posseNegada = corpo(
    '(#27) A empresa tem que conceder a permissão de controle de conversa para tomar o controle da thread.',
    27,
    2534118,
  );
  const linhaReal = `${semPosse} | pedido de posse da conversa recusado: ${posseNegada}`;

  it('nomeia a chave de que a Meta falou, para a pessoa achar a tela', () => {
    const recados = recadosDoErroDaMeta(linhaReal);
    expect(recados.some((r) => r.includes('Assumir o controle das conversas'))).toBe(true);
  });

  it('conta também de quem é a conversa, que é o que evita a próxima', () => {
    const recados = recadosDoErroDaMeta(linhaReal);
    expect(recados.some((r) => r.includes('Encaminhamento de conversas do Instagram'))).toBe(true);
  });

  /*
   * A guarda do que custou três dias. O recado de 27/11 mandava LIGAR a chave e
   * DEFINIR o aplicativo padrão, e as duas coisas foram feitas na conta da sócia
   * sem resolver. Sem este caso, um recado volta a mandar ligar, porque é o que
   * a frase da Meta parece pedir.
   */
  it('não manda ligar a chave nem definir o aplicativo padrão', () => {
    for (const recado of recadosDoErroDaMeta(linhaReal)) {
      expect(recado).not.toMatch(/ligue "Assumir o controle das conversas"/i);
      expect(recado).not.toMatch(/precisa ser o seu|coloque o seu aplicativo como padrão/i);
    }
  });

  /*
   * A linha que a configuração CERTA produz. Com o app padrão vazio, o envio
   * ainda é recusado por 2534037 numa conversa antiga e o pedido de posse passa
   * a ser recusado por 2534090, "Conversation routing not enabled for IG
   * account" — medido às 11:31 de 30/11/2026, logo depois de remover o app
   * padrão. Sem recado, a pessoa lê isso em inglês e liga o roteamento, que é o
   * que desfaz o conserto.
   */
  it('explica a recusa de roteamento, que é a da configuração certa', () => {
    const roteamentoDesligado = corpo(
      '(#10) Conversation routing not enabled for IG account to use this feature',
      10,
      2534090,
    );
    const linha = `${semPosse} | pedido de posse da conversa recusado: ${roteamentoDesligado}`;
    const recados = recadosDoErroDaMeta(linha);

    expect(recados).toHaveLength(2);
    const doRoteamento = recados.find((r) => r.includes('roteamento'));
    expect(doRoteamento).toBeDefined();
    expect(doRoteamento).toContain('não é defeito do seu painel');
    // A guarda do contrário: mandar ligar o roteamento desfaz o conserto.
    expect(doRoteamento).not.toMatch(/ligue o roteamento de conversas\./i);
  });

  /*
   * O que o conserto de 30/11/2026 exige, nas duas recusas: desconectar também
   * o Facebook da ferramenta antiga, e deixar o app padrão vazio.
   */
  it('manda desconectar o Facebook da ferramenta antiga e esvaziar o app padrão', () => {
    const recados = recadosDoErroDaMeta(linhaReal);
    expect(recados.some((r) => r.includes('Facebook'))).toBe(true);
    expect(recados.some((r) => r.includes('vazio'))).toBe(true);
  });

  it('o desfecho mostra o texto cru da Meta junto com o recado', () => {
    const desfecho = desfechoDaEntrega('error', linhaReal);
    expect(desfecho.detalhe).toBe(linhaReal);
    expect(desfecho.recados).toHaveLength(2);
  });

  /*
   * O que amarra o recado é o número, não a frase: a Meta reescreve texto e
   * manda em outro idioma, e o recado tem de continuar aparecendo.
   */
  it('acha pelo número, mesmo que a Meta reescreva a frase', () => {
    const outraFrase = corpo('(#27) Permission required to take thread control.', 27, 2534118);
    expect(recadosDoErroDaMeta(outraFrase)).toHaveLength(1);
  });

  it('não repete o recado quando o mesmo subcódigo aparece duas vezes', () => {
    expect(recadosDoErroDaMeta(`${posseNegada} | ${posseNegada}`)).toHaveLength(1);
  });

  it('erro sem subcódigo conhecido não ganha recado inventado', () => {
    expect(recadosDoErroDaMeta(corpo('(#4) Application request limit reached', 4, 1349244))).toEqual([]);
    expect(recadosDoErroDaMeta('Meta respondeu 500: erro sem corpo json')).toEqual([]);
    expect(recadosDoErroDaMeta(null)).toEqual([]);
  });

  it('entrega que não falhou não ganha recado', () => {
    expect(desfechoDaEntrega('sent', linhaReal).recados).toEqual([]);
  });
});

describe('busca por pessoa', () => {
  it.each([
    ['@Fulano', 'fulano'],
    ['Fulano', 'fulano'],
    ['  @fulano  ', 'fulano'],
    ['@9876543210', '9876543210'],
  ])('normaliza %j para %j', (entrada, esperado) => {
    expect(normalizarBuscaPessoa(entrada)).toBe(esperado);
  });
});

describe('interação sem entrega', () => {
  it('produz um único bloco com o fato e a ignorância registrada', () => {
    expect(diagnosticoSemEntrega(true, false)).toBe(
      'O sistema recebeu o comentário e não enviou DM. O motivo não ficou registrado.',
    );
  });

  it.each([
    [false, false],
    [false, true],
    [true, true],
  ])('não produz a frase para interação=%j e entrega=%j', (interacao, entrega) => {
    expect(diagnosticoSemEntrega(interacao, entrega)).toBeNull();
  });
});
