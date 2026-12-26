/**
 * Fiação do pipeline — versão do PRODUTO BASE.
 *
 * Este arquivo é exportado como `live-deps.ts` na base, via a substituição
 * declarada em `distribuicao.json`. Ver `ARCHITECTURE.md` §13.
 *
 * A diferença para a versão da Plataforma é uma só: lá, `sendDm` e
 * `privateReply` são embrulhados para trocar a URL do botão por um link
 * rastreado. Aqui o botão vai com o link fixo que a pessoa digitou.
 *
 * A bifurcação da Zernio é igual nos dois, e precisa ser: desde 09/12/2026 o
 * conector viaja também no pacote gratuito, com a tela que guarda a chave.
 *
 * Mantenha os dois em sincronia. Qualquer dependência nova do pipeline precisa
 * entrar nos dois arquivos, senão a base quebra no build do aluno.
 */
import type { ProcessDeps } from './process-event';
import { acharContaPorToken, findAccountByIgId } from './repo/accounts';
import { falaPelaMeta, hostDoDialeto, hostProvavelDoToken } from './meta/dialeto';
import { findPublishedAutomations, getAutomation } from './repo/automations';
import {
  claimDelivery,
  releaseDelivery,
  markDelivery,
  countRecentSent,
} from './repo/deliveries';
import { dadosDoContato, faltaUsername, gravarPerfilSeAusente, upsertContact } from './repo/contacts';
import { getPerfilDaConversa, segueAConta } from './meta/profile';
import { claimMessage, releaseMessage } from './repo/processed-messages';
import { publicReply, privateReply, sendDm } from './meta/messaging';
import { contaZernioDaCredencial } from './zernio/credencial';
import { credencialDaConexao } from './zernio/conexao';
import { respostaPublica, respostaPrivada, enviarDm } from './zernio/envio';
import {
  findSentDelivery,
  sentFollowUps,
  claimFollowUp,
  releaseFollowUp,
} from './repo/follow-ups';

/** Igual à da Plataforma, e pelo mesmo motivo. Ver `live-deps.ts`. */
async function hostDaConta(accountIgId: string | null, token: string): Promise<string> {
  const conta = accountIgId ? await findAccountByIgId(accountIgId) : await acharContaPorToken(token);
  if (!conta) return hostProvavelDoToken(token);
  if (!falaPelaMeta(conta.dialeto)) {
    /*
     * Não deveria chegar aqui: os três verbos leem a marca da Zernio antes de
     * perguntar endereço. Se chegou, é defeito de fiação, e o lugar de um
     * defeito de fiação é estourando com nome — não chamando a Meta com uma
     * credencial que não é da Meta.
     *
     * Até 23/12/2026 esta mensagem dizia que o pacote não leva o conector da
     * Zernio, e isso era falso desde 09/12: a frase errada defendia o estouro,
     * e quem clicava em "Passar esta conta para a Zernio" no painel gratuito
     * parava de entregar.
     */
    throw new Error(
      `A conta ${conta.igUserId} fala pela Zernio, e o envio pediu endereço da Meta.`,
    );
  }
  return hostDoDialeto(conta.dialeto);
}

/**
 * Por onde esta credencial envia: a Zernio, ou a Meta.
 *
 * Igual à da Plataforma, e pelo mesmo motivo. Ver `live-deps.ts`: lê a marca
 * antes de qualquer consulta e antes de qualquer chamada, que é o que garante
 * que a marca nunca chegue na Meta. `null` é a resposta normal, e é o caminho
 * de toda instalação conectada pela Meta.
 */
async function pelaZernio(token: string): Promise<{ conta: string; chave: string } | null> {
  const conta = contaZernioDaCredencial(token);
  if (!conta) return null;
  const chave = await credencialDaConexao();
  if (!chave) {
    throw new Error('A conta fala pela Zernio e a conexão pela Zernio não está configurada neste painel.');
  }
  return { conta, chave };
}

export const liveDeps: ProcessDeps = {
  async findAccount(igUserId) {
    const account = await findAccountByIgId(igUserId);
    if (!account) return null;
    return {
      id: account.id,
      igUserId: account.igUserId,
      accessToken: account.accessToken,
    };
  },
  findPublishedAutomations,
  claimDelivery,
  releaseDelivery,
  markDelivery,
  countRecentSent,
  claimMessage,
  releaseMessage,
  upsertContact,
  // Uma consulta ao banco por mensagem, e uma à Meta só na primeira vez que
  // aquele contato aparece sem `@`.
  segueAConta: (igUserId, token) => segueAConta(igUserId, token, hostProvavelDoToken(token)),
  async dadosDoContato(contactId) {
    const contato = await dadosDoContato(contactId);
    return { nome: contato?.nome ?? null, usuario: contato?.username ?? null };
  },
  async completarPerfil(contactId, igUserId, token) {
    if (!(await faltaUsername(contactId))) return;
    await gravarPerfilSeAusente(
      contactId,
      await getPerfilDaConversa(igUserId, token, hostProvavelDoToken(token)),
    );
  },
  // No-op de propósito. A tabela de eventos é da Plataforma e não existe na
  // instalação base; o pipeline chama isto do mesmo jeito nos dois lados, e é
  // isso que mantém process-event.ts idêntico. Ver ARCHITECTURE.md §13.
  registrarInteracao: async () => {},
  /*
   * Os três verbos leem a marca da Zernio primeiro, e só então falam.
   *
   * O `postId` entra nos dois verbos de comentário porque a Meta endereça a
   * resposta pelo comentário sozinho e a Zernio pede o post **e** o comentário.
   * O último parâmetro de cada chamada da Zernio é o `signal`: a base não tem
   * os envelopes da caixa de entrada, então vai sem ele, explícito para não
   * cair no `buscar`, que é o parâmetro de antes.
   */
  async publicReply(commentId, message, token, postId) {
    const zernio = await pelaZernio(token);
    if (zernio) {
      if (!postId) {
        throw new Error('A resposta pública pela Zernio precisa do id da publicação.');
      }
      return respostaPublica(postId, commentId, message, zernio.conta, zernio.chave, undefined, undefined);
    }
    return publicReply(commentId, message, token, await hostDaConta(null, token));
  },
  // O fromIgId existe para a Plataforma saber de quem e a DM antes de
  // despachar. A base nao rastreia link, entao ignora e repassa o resto.
  async privateReply(accountIgId, commentId, _fromIgId, text, buttons, token, _automationId, postId) {
    const zernio = await pelaZernio(token);
    if (zernio) {
      if (!postId) {
        throw new Error('A DM que responde comentário pela Zernio precisa do id da publicação.');
      }
      return respostaPrivada(
        postId,
        commentId,
        text,
        // Sem carimbo: o botão vai com o link que a pessoa digitou, que é a
        // única diferença desta fiação para a da Plataforma.
        buttons,
        zernio.conta,
        zernio.chave,
        undefined,
        undefined,
      );
    }
    return privateReply(accountIgId, commentId, text, buttons, token, await hostDaConta(accountIgId, token));
  },
  /*
   * `sendDm` do Meta já teve menos parâmetros do que a dependência declara, e
   * por isso era repassado direto. Hoje o sexto dele é a automação — que ele
   * ignora, e existe só para as duas assinaturas baterem — e o sétimo é o
   * endereço da API. Repassar direto mandaria um número no lugar da URL e
   * derrubaria toda DM desta instalação. Por isso o embrulho, mesmo sem link
   * rastreado para carimbar.
   */
  async sendDm(accountIgId, recipientIgId, text, buttons, token) {
    const zernio = await pelaZernio(token);
    if (zernio) {
      /*
       * O identificador de conversa é o IGSID de quem recebe — medido em
       * 07/12/2026, `id` igual a `participantId`. Ver `zernio/envio.ts`.
       */
      return enviarDm(recipientIgId, text, buttons, zernio.conta, zernio.chave, undefined, undefined);
    }
    return sendDm(accountIgId, recipientIgId, text, buttons, token, null, await hostDaConta(accountIgId, token));
  },
  findSentDelivery,
  findAutomationById: getAutomation,
  sentFollowUps,
  claimFollowUp,
  releaseFollowUp,
  // Resposta rotativa: sorteia entre as variações para não parecer robô.
  pick: (items) => items[Math.floor(Math.random() * items.length)],
};
