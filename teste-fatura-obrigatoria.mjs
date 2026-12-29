// F1 — não se marca como paga uma fatura sem documento.
//
// A regra é de uma linha. O risco não é a regra, são os SÍTIOS: há quatro
// caminhos para pôr uma fatura em "Pago" — o botão de uma, o botão das
// selecionadas, o Fluxo Futuro e o seletor do formulário. Uma regra escrita
// em três deles é uma regra que não existe, e quem a contorna nem dá por isso.
//
// E há uma armadilha do lado de cá: a listagem lê a vista `faturas_lista`,
// que NÃO traz o `anexo_b64`. Uma fatura antiga, ainda não migrada, chega ao
// ecrã com o nome do ficheiro e mais nada. Se a pergunta «tem anexo?» olhasse
// para os bytes, as faturas todas de antes do v165 ficavam impossíveis de
// pagar — o ERP inteiro travado por uma regra nova.
//
//   node teste-fatura-obrigatoria.mjs
import { readFileSync } from "node:fs";
import { podeMarcarPaga, faturaTemAnexo } from "./src/status.js";

let mau = 0;
const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) mau++; };

const app = readFileSync("src/App.jsx", "utf8");
const fluxo = readFileSync("src/FluxoFuturo.jsx", "utf8");

console.log("A regra:");
{
  ok(!podeMarcarPaga({ id: "f1", status: "Pendente em dia" }).pode,
    "sem documento não passa a paga");
  ok(/não tem o documento/i.test(podeMarcarPaga({ id: "f1" }).motivo || ""),
    "e diz porquê, em português, em vez de não fazer nada");
  ok(podeMarcarPaga({ id: "f1", anexo_caminho: "faturas/f1/x.pdf" }).pode,
    "com documento no balde, passa");
}

console.log("\nA fatura antiga, que ainda não foi migrada:");
{
  // Como ela chega do `faturas_lista`: nome sim, bytes não, caminho ainda não.
  const antiga = { id: "f9", status: "Pendente em dia", anexo_nome: "fatura-2024.pdf" };
  ok(faturaTemAnexo(antiga),
    "tem anexo — o nome basta, porque a listagem não traz os bytes");
  ok(podeMarcarPaga(antiga).pode,
    "e pode ser paga: a regra nova não pode travar tudo o que é anterior a ela");

  // O contrário: sem nome nenhum, não há documento.
  ok(!faturaTemAnexo({ id: "f8", anexo_nome: "" }), "sem nome nem caminho, não há documento");
  ok(!faturaTemAnexo({}) && !faturaTemAnexo(null), "e isto não rebenta com uma linha vazia");
}

console.log("\nO que já está pago fica como está:");
{
  // Há faturas em "Pago" sem anexo, de antes desta regra. A regra é sobre a
  // PASSAGEM; aplicá-la ao estado punha meio Contas a Pagar em erro e não
  // corrigia nada — ninguém vai desfazer um pagamento que já aconteceu.
  ok(podeMarcarPaga({ id: "f7", status: "Pago" }).pode,
    "uma fatura já paga sem documento não fica em erro");
}

console.log("\nOs QUATRO caminhos para «Pago» estão todos travados:");
{
  // 1 — o botão de uma fatura
  const umaFn = (app.match(/const marcarPaga[\s\S]{0,1200}?\n  \};/) || [""])[0];
  ok(/podeMarcarPaga/.test(umaFn), "1. o botão ✓€ de uma fatura");
  // As duas caixas de "confirmas?" saíram com o F4 — agora abre-se a janela
  // que escolhe o lançamento do banco. A intenção não mudou: travar ANTES de
  // perguntar seja o que for, em vez de recusar no fim.
  ok(umaFn.indexOf("podeMarcarPaga") < umaFn.indexOf("setConciliar"),
    "   e trava ANTES de abrir a janela — não se pede trabalho para depois recusar");

  // 2 — o botão das selecionadas
  const loteFn = (app.match(/const marcarPagasSelecionadas[\s\S]{0,2200}?\n  \};/) || [""])[0];
  ok(/faturaTemAnexo/.test(loteFn), "2. o botão das selecionadas");
  ok(/semDoc/.test(loteFn) && /slice\(0,\s*10\)/.test(loteFn),
    "   e nomeia as que ficam de fora, em vez de um «algumas não podem»");
  ok(/Continuar e marcar as outras/.test(loteFn),
    "   deixando seguir as que têm documento");

  // 3 — o Fluxo Futuro
  const ffFn = (fluxo.match(/const handleMarkFaturaPaid[\s\S]{0,700}?\n  \};/) || [""])[0];
  ok(/podeMarcarPaga/.test(ffFn), "3. o Fluxo Futuro");
  ok(ffFn.indexOf("podeMarcarPaga") < ffFn.indexOf("onUpdateFatura(fat.id"),
    "   e trava antes de escrever na base");

  // 4 — o seletor do formulário, o menos óbvio: aqui não há botão nenhum.
  const sel = (app.match(/\{\s*\/\/ F1 — o quarto caminho[\s\S]{0,700}?\}\}/) || [""])[0];
  ok(/faturaTemAnexo/.test(sel) && /"Pago"/.test(sel), "4. o seletor de status do formulário");
  ok(/anexo_ficheiro/.test(sel),
    "   contando o ficheiro acabado de escolher, que ainda não foi enviado");
}

console.log("\nE dá-se maneira de resolver, não só o travão:");
{
  ok(/AnexoLinha/.test(app), "a linha tem botão para anexar o documento");
  const comp = readFileSync("src/AnexoLinha.jsx", "utf8");
  ok(/📎\+/.test(comp), "📎+ quando falta");
  ok(/⇄/.test(comp), "e ⇄ para substituir um errado");
  ok(/e\.target\.value = ''/.test(comp),
    "o input limpa-se, senão escolher o MESMO ficheiro outra vez não fazia nada");
  ok(/guardado, mas a fatura não ficou atualizada/.test(comp),
    "e se o ficheiro subir mas a linha não aceitar, diz — não volta calado ao estado anterior");

  // O travão tem de dizer para onde ir.
  ok(/📎\+/.test(app), "e as mensagens de recusa apontam para esse botão");
}

console.log(mau === 0 ? "\n✓ tudo certo\n" : `\n✗ ${mau} problema(s)\n`);
process.exit(mau === 0 ? 0 : 1);
