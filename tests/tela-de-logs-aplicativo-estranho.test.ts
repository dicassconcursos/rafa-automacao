import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

/*
 * Teto de tempo alto, de propósito. O motivo inteiro está em
 * `tela-de-logs-caminho-da-chave.test.ts`: cada caso recompila a tela, e os 5
 * segundos padrão mediam o compilador, não o produto.
 */
vi.setConfig({ testTimeout: 30_000 });

/*
 * A tela de Logs tem de ACUSAR que os avisos da conta vão para outro
 * aplicativo, e tem de ficar calada quando não sabe de quem são.
 *
 * O arquivo é separado do que prova a função pura de propósito: aqui os módulos
 * são dublês, e a função pura não pode ser medida contra o próprio dublê.
 *
 * A medida é o texto RENDERIZADO, e não o que a função devolve: foi o texto que
 * faltou numa instalação por quatorze dias, com as duas metades do diagnóstico
 * respondendo certo sobre dois aplicativos diferentes.
 */

const {
  garantirInscricao,
  camposQueFaltam,
  assinaturaDoAplicativo,
  aplicativosEstranhos,
  getFirstAccount,
  requirePanelSession,
  listDeliveries,
  listRecentEvents,
  recebimentoPorTipo,
  diagnosticarPessoa,
} = vi.hoisted(() => ({
  garantirInscricao: vi.fn(),
  camposQueFaltam: vi.fn(),
  assinaturaDoAplicativo: vi.fn(),
  aplicativosEstranhos: vi.fn(),
  getFirstAccount: vi.fn(),
  requirePanelSession: vi.fn(),
  listDeliveries: vi.fn(),
  listRecentEvents: vi.fn(),
  recebimentoPorTipo: vi.fn(),
  diagnosticarPessoa: vi.fn(),
}));

vi.mock('../src/lib/meta/subscribe', () => ({
  garantirInscricao,
  camposQueFaltam,
  assinaturaDoAplicativo,
  aplicativosEstranhos,
}));
vi.mock('../src/lib/repo/accounts', () => ({ getFirstAccount, updateAccountToken: vi.fn() }));
vi.mock('../src/lib/auth', () => ({ requirePanelSession }));
vi.mock('../src/lib/repo/deliveries', () => ({ listDeliveries }));
vi.mock('../src/lib/repo/webhook-events', () => ({ listRecentEvents, recebimentoPorTipo }));
vi.mock('../src/lib/repo/diagnostico', () => ({ diagnosticarPessoa }));

const OUTRO = { appId: '999', nome: 'Radar antigo', campos: ['comments'] };

beforeEach(() => {
  vi.stubEnv('IG_APP_ID', '1122334455');
  getFirstAccount.mockReset().mockResolvedValue({
    id: 1,
    igUserId: '17841400000000000',
    accessToken: 'token-de-mentira',
    dialeto: 'unificado',
    tokenExpiresAt: null,
    username: 'dela',
  });
  garantirInscricao.mockReset().mockResolvedValue({
    estado: 'em-ordem',
    campos: ['comments', 'messages'],
    faltavam: [],
    aplicativos: [OUTRO],
  });
  camposQueFaltam.mockReset().mockReturnValue([]);
  assinaturaDoAplicativo.mockReset().mockResolvedValue({ estado: 'sem-credencial' });
  aplicativosEstranhos.mockReset().mockReturnValue([]);
  requirePanelSession.mockReset().mockResolvedValue(undefined);
  listDeliveries.mockReset().mockResolvedValue([]);
  listRecentEvents.mockReset().mockResolvedValue([]);
  // A forma inteira que `recebimentoPorTipo` devolve. Dublê com campo faltando
  // deixa a soma virar NaN e a comparação dar falso por acidente, e aí o teste
  // passa por um motivo que não é o do código.
  recebimentoPorTipo.mockReset().mockResolvedValue({
    comentarios: 0, entrada: 0, cliques: 0, nossos: 0, desde: null,
  });
  diagnosticarPessoa.mockReset().mockResolvedValue(null);
});

afterEach(() => vi.unstubAllEnvs());

async function abrir(): Promise<string> {
  vi.resetModules();
  const Pagina = (await import('../src/app/(painel)/logs/page')).default;
  return renderToStaticMarkup(await Pagina({ searchParams: Promise.resolve({}) }));
}

describe('os avisos indo para outro aplicativo', () => {
  it('a tela acusa, e nomeia quem recebe e qual é o deste painel', async () => {
    aplicativosEstranhos.mockReturnValue([OUTRO]);

    const html = await abrir();

    expect(html).toContain('vão para outro aplicativo');
    expect(html).toContain('Radar antigo');
    expect(html).toContain('1122334455');
  });

  it('pergunta de quem são os avisos com a identificação deste painel', async () => {
    await abrir();

    expect(aplicativosEstranhos).toHaveBeenCalledWith([OUTRO], '1122334455');
  });

  /*
   * O caso em que a Meta não disse de quem são os avisos, ou falta a
   * identificação no ambiente. Acusar aí manda religar uma conta que já está no
   * aplicativo certo.
   */
  it('fica calada quando não há aplicativo estranho a nomear', async () => {
    aplicativosEstranhos.mockReturnValue([]);

    const html = await abrir();

    expect(html).not.toContain('vão para outro aplicativo');
  });

  /*
   * O falso alarme de 27/11/2026. O mesmo aplicativo tem dois números na Meta,
   * um do Facebook e um do Instagram, e `IG_APP_ID` guarda o que a pessoa
   * copiou. Num painel que estava recebendo DM naquele minuto, a comparação
   * acusou "vai para outro aplicativo" e mandou reconectar uma conta inteira.
   * Se chegou evento aqui, a entrega chega aqui, e a acusação é falsa.
   */
  it.each([
    ['comentário', { comentarios: 4, entrada: 0, cliques: 0, nossos: 0, desde: null }],
    ['mensagem', { comentarios: 0, entrada: 1, cliques: 0, nossos: 0, desde: null }],
    ['clique', { comentarios: 0, entrada: 0, cliques: 2, nossos: 0, desde: null }],
    ['eco nosso', { comentarios: 0, entrada: 0, cliques: 0, nossos: 7, desde: null }],
  ])('fica calada quando chegou %s aqui', async (_qual, recebido) => {
    recebimentoPorTipo.mockResolvedValue(recebido);
    aplicativosEstranhos.mockReturnValue([OUTRO]);

    const html = await abrir();

    expect(html).not.toContain('vão para outro aplicativo');
    expect(aplicativosEstranhos).not.toHaveBeenCalled();
  });

  /*
   * A guarda do contrário. Sem ela, calar a acusação sempre passaria, e o caso
   * de novembro de 2026 voltaria a ficar sem tela nenhuma dizendo o que houve.
   */
  it('continua acusando quando não chegou nada', async () => {
    recebimentoPorTipo.mockResolvedValue({
      comentarios: 0, entrada: 0, cliques: 0, nossos: 0, desde: null,
    });
    aplicativosEstranhos.mockReturnValue([OUTRO]);

    expect(await abrir()).toContain('vão para outro aplicativo');
  });

  it('não acusa quando não deu para perguntar ao Instagram', async () => {
    garantirInscricao.mockResolvedValue({
      estado: 'sem-resposta',
      campos: [],
      faltavam: [],
      aplicativos: [],
    });
    aplicativosEstranhos.mockReturnValue([OUTRO]);

    const html = await abrir();

    expect(html).not.toContain('vão para outro aplicativo');
    expect(aplicativosEstranhos).not.toHaveBeenCalled();
  });
});
