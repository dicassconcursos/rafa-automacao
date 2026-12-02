import { afterEach, describe, expect, it, vi } from 'vitest';
import { garantirInscricao, WEBHOOK_FIELDS } from '@/lib/meta/subscribe';

/*
 * A Meta cancela a inscrição de quem demora a responder: uma hora de entregas
 * falhando e o aplicativo sai da conta. Nada aparece em tela — o painel só
 * para de receber. A causa foi corrigida em 06/11/2026, mas corrigir a causa
 * não religa quem já foi cortado, e a inscrição só era pedida no momento de
 * conectar a conta. Quem foi cortado ficava fora até alguém mandar reconectar
 * à mão, sem ter como descobrir que era isso.
 *
 * O que estes testes prendem: o painel confere, conserta quando dá, e sabe
 * dizer quando não dá — porque "assinei e continua faltando" não é corte da
 * Meta, é campo desmarcado no portal do aplicativo, e o conserto é outro.
 */

const TODOS = WEBHOOK_FIELDS.split(',');

/**
 * O GET devolve a lista da vez; cada POST avança para a lista seguinte, que é
 * como se escreve "depois de assinar, passou a valer isto".
 *
 * A pergunta e o pedido vão para o mesmo caminho — `subscribed_apps` nos dois
 * —, então aqui se separa pelo método, não pelo endereço.
 */
function instagram(listas: readonly string[][]) {
  const chamadas = { get: 0, post: 0 };
  let atual = 0;
  const buscar = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      chamadas.post += 1;
      atual = Math.min(atual + 1, listas.length - 1);
      return Response.json({ success: true }, { status: 200 });
    }
    chamadas.get += 1;
    return Response.json({ data: [{ subscribed_fields: listas[atual] }] }, { status: 200 });
  });
  vi.stubGlobal('fetch', buscar);
  return { chamadas, buscar };
}

function recusa(quando: 'pergunta' | 'pedido') {
  const chamadas = { get: 0, post: 0 };
  const buscar = vi.fn(async (_url: string, init?: RequestInit) => {
    const ehPedido = init?.method === 'POST';
    if (ehPedido) chamadas.post += 1;
    else chamadas.get += 1;
    const recusar = quando === 'pedido' ? ehPedido : !ehPedido;
    if (recusar) {
      return Response.json({ error: { message: 'Invalid OAuth access token' } }, { status: 400 });
    }
    return Response.json({ data: [{ subscribed_fields: [] }] }, { status: 200 });
  });
  vi.stubGlobal('fetch', buscar);
  return { chamadas };
}

afterEach(() => vi.unstubAllGlobals());

describe('o painel confere a inscrição e religa sozinho', () => {
  it('inscrição completa: não pede nada de novo', async () => {
    const { chamadas } = instagram([TODOS]);

    const r = await garantirInscricao('1784', 'IGAAtoken');

    expect(r.estado).toBe('em-ordem');
    expect(r.faltavam).toEqual([]);
    expect(chamadas.post).toBe(0);
  });

  /*
   * O corte da Meta é este: a conta deixa de listar o aplicativo, e a resposta
   * vem vazia. É o estado em que ninguém recebe nada.
   */
  it('conta cortada: assina de novo e diz o que estava faltando', async () => {
    const { chamadas } = instagram([[], TODOS]);

    const r = await garantirInscricao('1784', 'IGAAtoken');

    expect(r.estado).toBe('reassinada');
    expect(r.faltavam).toEqual(TODOS);
    expect(r.campos).toEqual(TODOS);
    expect(chamadas.post).toBe(1);
    // Pergunta, pede, e confere o que passou a valer — não acredita no próprio pedido.
    expect(chamadas.get).toBe(2);
  });

  /*
   * A outra metade da entrega: o aplicativo sem o campo marcado no portal. A
   * Meta aceita o pedido, responde que deu certo, e o campo continua fora.
   * Isso não se conserta daqui, e chamar de "religado" seria mentir para quem
   * está olhando a tela.
   */
  it('campo desmarcado no aplicativo: assina, não resolve, e não finge que resolveu', async () => {
    const { chamadas } = instagram([['messages'], ['messages']]);

    const r = await garantirInscricao('1784', 'IGAAtoken');

    expect(r.estado).toBe('nao-resolveu');
    expect(r.campos).toEqual(['messages']);
    expect(r.faltavam).toEqual(TODOS.filter((c) => c !== 'messages'));
    expect(chamadas.post).toBe(1);
  });

  it('token vencido: não dá para perguntar, então não pede nada', async () => {
    const { chamadas } = recusa('pergunta');

    const r = await garantirInscricao('1784', 'IGAAvencido');

    expect(r.estado).toBe('sem-resposta');
    expect(r.campos).toEqual([]);
    expect(chamadas.post).toBe(0);
  });

  /*
   * Pedido RECUSADO não é campo desmarcado no portal, e até 27/11/2026 as duas
   * coisas devolviam `nao-resolveu`. Quem lia a tela recebia a frase do outro
   * caso e ia mexer no portal de um aplicativo que estava com tudo marcado.
   */
  it('pedido recusado: diz que não conseguiu pedir, e não que o portal está faltando campo', async () => {
    const { chamadas } = recusa('pedido');

    const r = await garantirInscricao('1784', 'IGAAtoken');

    expect(r.estado).toBe('nao-consegui-pedir');
    expect(r.faltavam).toEqual(TODOS);
    expect(chamadas.post).toBe(1);
  });

  it('e traz o motivo que a Meta deu, em vez de engolir', async () => {
    recusa('pedido');

    const r = await garantirInscricao('1784', 'IGAAtoken');

    expect(r.motivo).toContain('Invalid OAuth access token');
  });

  it('a pergunta recusada também traz o motivo', async () => {
    recusa('pergunta');

    const r = await garantirInscricao('1784', 'IGAAvencido');

    expect(r.estado).toBe('sem-resposta');
    expect(r.motivo).toContain('Invalid OAuth access token');
  });

  /*
   * Campo desmarcado no portal NÃO é recusa: a Meta aceitou o pedido. Então
   * aqui não há motivo nenhum a mostrar, e inventar um faria a tela acusar
   * recusa que não houve.
   */
  it('campo desmarcado no portal não vira motivo de recusa', async () => {
    instagram([['messages'], ['messages']]);

    const r = await garantirInscricao('1784', 'IGAAtoken');

    expect(r.estado).toBe('nao-resolveu');
    expect(r.motivo).toBeNull();
  });

  // Remendo que derruba a tela de Logs é pior do que remendo nenhum: é a tela
  // onde se vai quando já está tudo errado.
  it('rede fora: devolve resposta em vez de quebrar a tela, e pergunta uma vez só', async () => {
    const buscar = vi.fn(async () => {
      throw new Error('fetch failed');
    });
    vi.stubGlobal('fetch', buscar);

    await expect(garantirInscricao('1784', 'IGAAtoken')).resolves.toEqual({
      estado: 'sem-resposta',
      campos: [],
      faltavam: [],
      aplicativos: [],
      motivo: 'fetch failed',
    });
    // Rede fora não ganha segunda tentativa: dobrar o custo de toda falha para
    // cobrir o caso de campo recusado sairia caro na tela que mais se abre
    // quando algo já está errado.
    expect(buscar).toHaveBeenCalledTimes(1);
  });

  /*
   * O motivo vai para a tela de Logs, então ele não pode levar token.
   *
   * Esta guarda afirma o invariante em vez de contar os formatos de erro de
   * hoje: qualquer erro, da Meta ou da rede, e nenhum pedaço do token no texto.
   * Erro de rede carrega a URL às vezes, e a URL tem `access_token` na query.
   */
  it('o motivo não carrega o token, mesmo quando o erro traz a URL inteira', async () => {
    const token = 'IGAAfingindoserumtokendeverdade0123456789';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error(
          `fetch failed: https://graph.instagram.com/v23.0/1784/subscribed_apps?access_token=${token}`,
        );
      }),
    );

    const r = await garantirInscricao('1784', token);

    expect(r.motivo).not.toContain(token);
    expect(r.motivo).toContain('access_token=(omitido)');
  });

  it('nem quando a própria Meta devolve o token no corpo do erro', async () => {
    const token = 'EAAfingindoserumtokendeverdade0123456789';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ error: { message: `Invalid token ${token}` } }, { status: 400 }),
      ),
    );

    const r = await garantirInscricao('1784', token, 'https://graph.facebook.com');

    expect(r.motivo).not.toContain(token);
    expect(r.motivo).toContain('Invalid token');
  });

  it('respeita o endereço da conta, que no login unificado é outro', async () => {
    const { buscar } = instagram([[], TODOS]);

    await garantirInscricao('1784', 'EAAtoken', 'https://graph.facebook.com');

    for (const [url] of buscar.mock.calls) {
      expect(String(url)).toContain('https://graph.facebook.com/');
    }
  });
});
