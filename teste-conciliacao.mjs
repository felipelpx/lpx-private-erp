// F4/X2 — que lançamento do banco pagou esta fatura.
//
// Sugerir uma correspondência errada com ar de certeza é pior que não
// sugerir nada: quem está a conciliar confia na ordem da lista. Este teste
// existe sobretudo para as três maneiras de pôr lá em cima uma dupla errada —
// a entrada que tem o valor da fatura, a saída da OUTRA sociedade do grupo, e
// o movimento que já paga outra fatura.
//
//   node teste-conciliacao.mjs
import { parecenca, daFatura, doMovimento } from "./src/parecenca.js";
import { sugerirMovimentos, previsoesJaPagas, movimentosJaLigados, forca, LIMIAR }
  from "./src/conciliacao.js";

let mau = 0;
const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) mau++; };

const mov = (id, valor, data, texto, empresa = "favcloset") =>
  ({ id, valor, data, movimento: texto, empresa_id: empresa, banco: "BCP" });

const FAT = { id: "f1", empresa: "favcloset", valor: 1200, previsao_pagamento: "2026-12-10",
              fornecedor: "EDP Comercial", fatura: "FT 2026/451" };

console.log("Encontra o pagamento certo:");
{
  const movs = [
    mov("m1", -1200,   "2026-12-10", "PAG EDP COMERCIAL FT451"),
    mov("m2",  -340.5, "2026-12-09", "COMPRA CONTINENTE"),
    mov("m3", -1200,   "2026-06-01", "TRANSF DIVERSOS"),
  ];
  const s = sugerirMovimentos(FAT, movs);
  ok(s[0]?.movimento.id === "m1", "a saída da EDP, no dia, pelo valor, vem em primeiro");
  ok(forca(s[0]) === "muito provável", `e é dada como certa (${s[0].score.toFixed(2)} — ${forca(s[0])})`);
  ok(/valor igual/.test(s[0].motivos.join(", ")) && /mesma data/.test(s[0].motivos.join(", ")),
    `e diz porquê: ${s[0].motivos.join(", ")}`);
  ok(!s.some(x => x.movimento.id === "m2"), "a compra no Continente nem aparece");
}

console.log("\nAs três maneiras de sugerir mal:");
{
  // 1 — a ENTRADA com o valor certo. Valor igual, data igual: pontuação
  // altíssima, e é dinheiro a entrar. Uma fatura não se paga com um recebimento.
  const s1 = sugerirMovimentos(FAT, [mov("e1", +1200, "2026-12-10", "RECEBIMENTO EDP")]);
  ok(s1.length === 0, "uma ENTRADA de 1.200 € não é sugerida para uma fatura de 1.200 €");

  // 2 — a saída igual, mas da OUTRA sociedade. Mesma avença, mesmo dia, mesmo
  // valor: acontece todos os meses no grupo. Conciliar cruzado estraga as duas.
  const s2 = sugerirMovimentos(FAT, [mov("o1", -1200, "2026-12-10", "PAG EDP COMERCIAL", "infinite")]);
  ok(s2.length === 0, "a saída idêntica da OUTRA empresa do grupo não é sugerida");

  // 3 — o movimento que já paga outra fatura. A base recusa-o (índice único);
  // oferecê-lo era oferecer um erro.
  const m = mov("m1", -1200, "2026-12-10", "PAG EDP COMERCIAL");
  const s3 = sugerirMovimentos(FAT, [m], { jaLigados: new Set(["m1"]) });
  ok(s3.length === 0, "um movimento que já paga outra fatura não volta a ser oferecido");
  ok(movimentosJaLigados([{ movimento_id: "m1" }, { movimento_id: null }, {}]).has("m1"),
    "e saber-se quais são é ler as faturas, não adivinhar");
}

console.log("\nQuando a fatura não tem empresa, não se filtra por empresa:");
{
  // Há faturas antigas sem empresa atribuída. Filtrar por um campo vazio
  // deixava-as sem sugestão nenhuma, para sempre.
  const semEmp = { ...FAT, empresa: "" };
  const s = sugerirMovimentos(semEmp, [mov("x", -1200, "2026-12-10", "PAG EDP", "infinite")]);
  ok(s.length === 1, "mais vale sugerir de mais que não sugerir nada");
}

console.log("\nNão inventa certezas:");
{
  // Valor parecido mas longe, texto nenhum em comum: não chega ao limiar.
  const s = sugerirMovimentos(FAT, [mov("d", -1190, "2026-03-02", "DEBITO DIRETO XPTO")]);
  ok(s.length === 0, `uma saída vagamente parecida e de há 9 meses fica de fora (limiar ${LIMIAR})`);

  const quase = sugerirMovimentos(FAT, [mov("q", -1200, "2026-12-13", "PAGAMENTO SERVICOS")]);
  ok(quase.length === 1 && quase[0].score < 0.9,
    `valor e data certos mas sem o nome: aparece como "${forca(quase[0])}"`);
}

console.log("\nOs valores comparam-se em absoluto:");
{
  // A saída é −1.200 e a fatura é 1.200. Sem o absoluto, NENHUMA fatura casava
  // com NENHUM pagamento — exactamente o caso para que isto serve.
  const r = parecenca(daFatura(FAT), doMovimento(mov("m", -1200, "2026-12-10", "EDP")));
  ok(r.difRel < 0.005, "−1.200 do banco e 1.200 da fatura são o mesmo valor");
}

console.log("\nX2 — previsões vencidas que já estão pagas:");
{
  const hoje = "2026-12-29";
  const prev = [
    { id: "p1", empresa: "favcloset", valor: 4312.8, data: "2026-11-30", descricao: "Empreitada Benfica pintura" },
    { id: "p2", empresa: "favcloset", valor: 900,    data: "2027-02-10", descricao: "Seguro multirriscos" },
    { id: "p3", empresa: "favcloset", valor: 150,    data: "2026-10-01", descricao: "Despesa qualquer" },
  ];
  const movs = [
    mov("mA", -4312.8, "2026-12-02", "TRF EMPREITADA BENFICA PINTURA LDA"),
    mov("mB", -2000,   "2026-12-05", "LEVANTAMENTO"),
  ];
  const r = previsoesJaPagas(prev, movs, { hoje });

  ok(r.length === 1, "só devolve as que têm mesmo candidato, não uma lista de «talvez»");
  ok(r[0].previsao.id === "p1" && r[0].movimento.id === "mA", "encontra a empreitada já paga");
  ok(!r.some(x => x.previsao.id === "p2"), "e não olha para as que ainda não venceram");
  ok(!r.some(x => x.previsao.id === "p3"), "nem inventa par para a que não tem nenhum");
}

console.log("\nE a conta é a MESMA dos mapas:");
{
  // Se divergir, a mesma dupla aparece no topo num ecrã e a meio noutro.
  const { pontuar } = await import("./src/ocorrenciasMapa.js");
  const p = { valor: 1200, data: "2026-12-10", descricao: "EDP Comercial" };
  const viaMapa = pontuar(p, FAT);
  const viaNucleo = parecenca({ valor: p.valor, data: p.data, texto: p.descricao }, daFatura(FAT));
  ok(Math.abs(viaMapa.score - viaNucleo.score) < 1e-12,
    "os mapas e a conciliação pontuam pela mesma função");
}

console.log(mau === 0 ? "\n✓ tudo certo\n" : `\n✗ ${mau} problema(s)\n`);
process.exit(mau === 0 ? 0 : 1);
