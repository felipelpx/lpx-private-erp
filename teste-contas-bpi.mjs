// O BPI na Favorite Closet e na LPX Private.
//
// Uma conta bancária vive em dois sítios que têm de concordar: a lista
// `bancos` da empresa em src/empresas.js (é ela que põe o banco nos menus) e
// a tabela `contas` na base de dados (é ela que recebe os movimentos). Subir
// um sem o outro dá sempre meio trabalho — o banco aparece no menu sem conta
// onde importar, ou a conta existe sem aparecer em lado nenhum.
//
// Este teste guarda o lado do código e confere que o SQL que o acompanha fala
// das mesmas contas, com os mesmos ids.
//
//   node teste-contas-bpi.mjs
import { readFileSync } from "node:fs";
import { EMPRESAS, buildContaId } from "./src/empresas.js";

let mau = 0;
const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) mau++; };
// Atenção à forma: o EMPRESAS exportado NÃO tem `bancos` — tem `contas`, já
// com o id construído pelo buildContaId. Da primeira vez li `e.bancos`, que é
// undefined, e a verificação de duplicados passou alegremente com "0 bancos,
// 0 distintos" — um ✓ que não verificava nada.
const contasDe = (id) => EMPRESAS.find(e => e.id === id)?.contas || [];
const bancosDe = (id) => contasDe(id).map(c => c.banco);

console.log("As duas empresas passam a ter BPI:");
{
  ok(bancosDe("favcloset").includes("BPI"), `favcloset: ${bancosDe("favcloset").join(", ")}`);
  ok(bancosDe("lpx").includes("BPI"), `lpx: ${bancosDe("lpx").join(", ")}`);
}

console.log("\nSem perder os bancos que já tinham:");
{
  for (const b of ["BCP", "RED"])
    ok(bancosDe("favcloset").includes(b), `favcloset continua com ${b}`);
  for (const b of ["BCP", "Revolut", "CGD"])
    ok(bancosDe("lpx").includes(b), `lpx continua com ${b}`);
}

console.log("\nE mais ninguém ganhou BPI sem se pedir:");
{
  const comBpi = EMPRESAS.filter(e => bancosDe(e.id).includes("BPI")).map(e => e.id);
  ok(comBpi.length === 2 && comBpi.includes("favcloset") && comBpi.includes("lpx"),
     `só ${comBpi.join(" e ")}`);
}

console.log("\nNenhuma empresa tem o mesmo banco duas vezes:");
{
  for (const e of EMPRESAS) {
    const b = (e.contas || []).map(c => c.banco);
    // `b.length > 0` para isto não ser um ✓ vazio se o campo mudar de nome.
    ok(b.length > 0 && new Set(b).size === b.length,
       `${e.id}: ${b.length} bancos, ${new Set(b).size} distintos`);
  }
}

console.log("\nO id que o código gera é o que o SQL insere:");
{
  // É aqui que os dois lados se encontram. Se a convenção do buildContaId
  // mudasse, a app procuraria uma conta que a base não tem.
  ok(buildContaId("favcloset", "BPI") === "favcloset_bpi",
     `buildContaId("favcloset","BPI") = ${buildContaId("favcloset", "BPI")}`);
  ok(buildContaId("lpx", "BPI") === "lpx_bpi",
     `buildContaId("lpx","BPI") = ${buildContaId("lpx", "BPI")}`);
  for (const [emp, cid] of [["favcloset", "favcloset_bpi"], ["lpx", "lpx_bpi"]])
    ok(contasDe(emp).some(c => c.id === cid && c.banco === "BPI"),
       `a empresa ${emp} tem a conta ${cid}`);
}

console.log("\nE o SQL cria exactamente essas:");
{
  // A convenção é <id da empresa>_<banco em minúsculas>. Se os dois lados
  // divergirem, a app procura uma conta que a base não tem.
  const sql = readFileSync("./supabase/contas-bpi.sql", "utf8");
  for (const id of ["favcloset_bpi", "lpx_bpi"])
    ok(sql.includes(`'${id}'`), `o SQL insere ${id}`);
  ok(/INSERT INTO contas[\s\S]{0,400}'BPI'[\s\S]{0,200}'BPI'/.test(sql),
     "as duas linhas com banco 'BPI'");
  // O saldo e o IBAN não podem vir preenchidos daqui.
  ok(/'favcloset_bpi'[^\n]*'', 0\)/.test(sql) && /'lpx_bpi'[^\n]*'', 0\)/.test(sql),
     "as duas entram com IBAN vazio e saldo zero");
  // E uma segunda passagem não pode apagar o que o Felipe já lá puser.
  ok(/ON CONFLICT \(id\) DO UPDATE/.test(sql), "é repetível (ON CONFLICT)");
  ok(!/DO UPDATE SET[\s\S]{0,200}\b(saldo|iban)\s*=/.test(sql),
     "e a repetição não mexe no saldo nem no IBAN");
}

console.log(mau === 0 ? "\n✅ Contas do BPI OK" : `\n❌ ${mau} falha(s)`);
process.exit(mau ? 1 : 0);
