import { describe, expect, it } from 'vitest';
import { resumirEntrega } from '@/lib/painel/resumo-da-entrega';

/*
 * A lista de Logs mostrava só o horário. Em outubro de 2026 uma instalação
 * passou quatro dias com eventos chegando e automação muda, e ninguém
 * conseguia dizer se o que chegava era sequer um comentário. O painel já
 * guardava o conteúdo; só não contava.
 */
const comentario = JSON.stringify({
  object: 'instagram',
  entry: [
    {
      id: '17841401359120739',
      changes: [
        {
          field: 'comments',
          value: {
            id: '17865799348089039',
            text: 'sem mensalidade',
            from: { id: '232323232', username: 'anasilvaa.digital' },
            media: { id: '123123123' },
          },
        },
      ],
    },
  ],
});

const mensagem = JSON.stringify({
  object: 'instagram',
  entry: [
    {
      id: '17841401359120739',
      messaging: [
        {
          sender: { id: '999' },
          recipient: { id: '17841401359120739' },
          message: { mid: 'm1', text: 'oi, quero saber mais' },
        },
      ],
    },
  ],
});

const respostaDeStory = JSON.stringify({
  object: 'instagram',
  entry: [
    {
      id: '17841401359120739',
      messaging: [
        {
          sender: { id: '999' },
          recipient: { id: '17841401359120739' },
          message: { mid: 'm2', text: 'quero', reply_to: { story: { id: 's1', url: 'u' } } },
        },
      ],
    },
  ],
});

describe('resumo de uma entrega', () => {
  it('conta quem comentou e o que escreveu', () => {
    expect(resumirEntrega(comentario)).toBe('comentário de @anasilvaa.digital: “sem mensalidade”');
  });

  it('distingue mensagem de resposta de Story', () => {
    expect(resumirEntrega(mensagem)).toContain('mensagem de');
    expect(resumirEntrega(respostaDeStory)).toContain('resposta de Story de');
  });

  it('sem @ no aviso, mostra o identificador em vez de mentir', () => {
    expect(resumirEntrega(mensagem)).toContain('id 999');
  });

  it('entrega que não é comentário nem mensagem diz isso, em vez de ficar muda', () => {
    const leitura = JSON.stringify({ object: 'instagram', entry: [{ id: '1', messaging: [{ read: { mid: 'x' } }] }] });
    expect(resumirEntrega(leitura)).toBe('entrega sem comentário nem mensagem · confirmação de leitura');
  });

  it('corpo recusado e payload ilegível têm cada um a sua frase', () => {
    expect(resumirEntrega('')).toBe('conteúdo não guardado');
    expect(resumirEntrega(null)).toBe('conteúdo não guardado');
    expect(resumirEntrega('isto não é json')).toBe('entrega ilegível');
  });

  it('texto comprido é cortado, para a linha caber na tela', () => {
    const longo = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '1',
          changes: [
            {
              field: 'comments',
              value: { id: 'c', text: 'a'.repeat(300), from: { id: '2', username: 'fulano' } },
            },
          ],
        },
      ],
    });
    const resumo = resumirEntrega(longo);
    expect(resumo.length).toBeLessThan(140);
    expect(resumo).toContain('…');
  });

  it('entrega com dois eventos conta os dois', () => {
    const dois = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '1',
          changes: [
            { field: 'comments', value: { id: 'c1', text: 'um', from: { id: '2', username: 'a' } } },
            { field: 'comments', value: { id: 'c2', text: 'dois', from: { id: '3', username: 'b' } } },
          ],
        },
      ],
    });
    expect(resumirEntrega(dois)).toMatch(/^2 eventos · /);
  });
});

describe('resumirEntrega diz o que o Meta mandou', () => {
  const entrega = (entry: unknown) => JSON.stringify({ object: 'instagram', entry });

  it('nomeia a confirmação de leitura, que é normal e não dispara nada', () => {
    const raw = entrega([{ messaging: [{ sender: { id: '1' }, recipient: { id: '2' }, timestamp: 1, read: { mid: 'm' } }] }]);
    expect(resumirEntrega(raw)).toBe('entrega sem comentário nem mensagem · confirmação de leitura');
  });

  it('nomeia a reação', () => {
    const raw = entrega([{ messaging: [{ sender: { id: '1' }, recipient: { id: '2' }, reaction: { emoji: '❤' } }] }]);
    expect(resumirEntrega(raw)).toContain('reação a mensagem');
  });

  it('avisa quando era comentário e o painel não soube ler, que é outra conversa', () => {
    const raw = entrega([{ changes: [{ field: 'comments', value: { verb: 'remove' } }] }]);
    expect(resumirEntrega(raw)).toContain('comentário que este painel não soube ler');
  });

  it('mostra o nome cru do campo que ainda não tem tradução', () => {
    const raw = entrega([{ changes: [{ field: 'campo_novo_do_meta', value: {} }] }]);
    expect(resumirEntrega(raw)).toContain('campo_novo_do_meta');
  });

  it('diz quando a entrega nem é do Instagram', () => {
    const raw = JSON.stringify({ object: 'page', entry: [{ changes: [{ field: 'feed' }] }] });
    expect(resumirEntrega(raw)).toBe('entrega sem comentário nem mensagem · evento de page, não do Instagram');
  });

  it('não repete o mesmo campo duas vezes', () => {
    const raw = entrega([
      { messaging: [{ sender: { id: '1' }, read: { mid: 'a' } }] },
      { messaging: [{ sender: { id: '2' }, read: { mid: 'b' } }] },
    ]);
    expect(resumirEntrega(raw)).toBe('entrega sem comentário nem mensagem · confirmação de leitura');
  });

  it('entrega vazia continua dizendo só o que dá para dizer', () => {
    expect(resumirEntrega(JSON.stringify({ object: 'instagram', entry: [] }))).toBe('entrega sem comentário nem mensagem');
  });
});

/*
 * Em 27/11/2026, numa conta real que veio do ManyChat, a mensagem escrita de
 * outra pessoa chegava e o painel registrava a entrega como "entrega sem
 * comentário nem mensagem" — a mesma linha de uma confirmação de leitura. A
 * conta pareceu, por dias, uma conta que não recebia mensagem nenhuma,
 * enquanto a Meta entregava a conversa ao aplicativo antigo e mandava para cá
 * uma cópia em `entry.standby`.
 *
 * A linha é o único lugar onde isso dá para ver, então ela precisa dizer as
 * duas coisas: que a mensagem chegou, e de quem é a conversa.
 */
describe('mensagem em espera, de conversa que é de outro aplicativo', () => {
  const emEspera = JSON.stringify({
    object: 'instagram',
    entry: [
      {
        id: '17841401359120739',
        standby: [
          {
            sender: { id: '4131157293855491' },
            recipient: { id: '17841401359120739' },
            timestamp: 1764265305000,
            message: { mid: 'm9', text: 'Oi' },
          },
        ],
      },
    ],
  });

  it('conta que a mensagem chegou e de quem é a conversa', () => {
    expect(resumirEntrega(emEspera)).toBe(
      'mensagem em espera de id 4131157293855491: “Oi” · a conversa é de outro aplicativo',
    );
  });

  it('nunca diz que a entrega foi sem mensagem, porque houve mensagem', () => {
    expect(resumirEntrega(emEspera)).not.toContain('sem comentário nem mensagem');
  });

  it('o eco em espera não se passa por mensagem de outra pessoa', () => {
    const raw = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '1',
          standby: [
            {
              sender: { id: '1' },
              recipient: { id: '2' },
              message: { mid: 'm', text: 'oi', is_echo: true },
            },
          ],
        },
      ],
    });
    expect(resumirEntrega(raw)).toContain('eco da DM que saiu daqui, em espera');
  });

  it('o que não é mensagem em espera continua com o nome que já tinha', () => {
    const raw = JSON.stringify({
      object: 'instagram',
      entry: [{ id: '1', standby: [{ sender: { id: '1' }, read: { mid: 'x' } }] }],
    });
    expect(resumirEntrega(raw)).toContain('confirmação de leitura em espera');
  });

  it('entrega que traz evento conhecido e espera junto conta os dois', () => {
    const raw = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '1',
          messaging: [
            { sender: { id: '999' }, recipient: { id: '1' }, message: { mid: 'm1', text: 'oi' } },
          ],
          standby: [
            { sender: { id: '888' }, recipient: { id: '1' }, message: { mid: 'm2', text: 'olá' } },
          ],
        },
      ],
    });
    const resumo = resumirEntrega(raw);
    expect(resumo).toContain('mensagem de id 999');
    expect(resumo).toContain('mensagem em espera de id 888');
  });
});

describe('eco da DM', () => {
  it('diz que é a própria DM voltando, em vez de "mensagem"', () => {
    const raw = JSON.stringify({
      object: 'instagram',
      entry: [{ messaging: [{ sender: { id: '1' }, recipient: { id: '2' }, message: { mid: 'm', text: 'oi', is_echo: true } }] }],
    });
    expect(resumirEntrega(raw)).toContain('eco da DM que saiu daqui');
  });
});
