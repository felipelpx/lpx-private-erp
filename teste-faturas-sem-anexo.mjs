// A listagem das faturas deixou de arrastar os anexos.
//
// O Contas a Pagar lia as faturas com `select *` numa tabela onde os PDFs
// moram em base64, na coluna `anexo_b64`. Resultado: abrir o ecrã descarregava
// todos os anexos de todas as faturas para desenhar uma tabela que não os
// mostra. Com 2.000 faturas e 476 MB de anexos são 1.256 ms só de servidor,
// medidos em Postgres 16 — e foi isso que estourou o limite de tempo do
// Supabase («canceling statement due to statement timeout»).
//
// Agora lê-se de `faturas_lista`, a vista sem essa coluna (5 ms), e os bytes
// vão-se buscar com `lerAnexo(id)` quando alguém abre o anexo (3 ms).
//
// Este teste olha para o código, não para o browser: o que tem de ficar
// provado é QUE CONSULTA se faz e COM QUE COLUNA se decide mostrar o clipe.
//
//   node teste-faturas-sem-anexo.mjs
import { readFileSync } from "node:fs";

let mau = 0;
const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) mau++; };

const hooks = readFileSync("./src/hooks.js", "utf8");
const app   = readFileSync("./src/App.jsx", "utf8");
const pag   = readFileSync("./src/PagamentosView.jsx", "utf8");
const sql   = readFileSync("./supabase/faturas-rapidas.sql", "utf8");

// Só o corpo do useFaturas, para não confundir com outras leituras.
const useFaturas = hooks.slice(hooks.indexOf("export function useFaturas"),
                               hooks.indexOf("export async function lerAnexo"));

console.log("A listagem lê da vista, não da tabela:");
{
  ok(/from\('faturas_lista'\)\.select\('\*'\)/.test(useFaturas),
     "useFaturas faz from('faturas_lista').select('*')");
  ok(!/from\('faturas'\)\.select/.test(useFaturas),
     "e já não lê da tabela `faturas`");
  // O `select('*')` é de propósito: a vista é gerada a partir das colunas que
  // a base tem mesmo. Uma lista escrita à mão partiria na primeira migração
  // por correr — o `faturas-rateio.sql` ainda está na fila.
  ok(!/select\('id,\s*empresa/.test(useFaturas),
     "e não enumera colunas à mão, que partiria com uma migração por correr");
}

console.log("\nMas as escritas e o realtime continuam na tabela:");
{
  ok(/useRealtimeTable\('faturas',/.test(useFaturas),
     "o realtime escuta `faturas` (a vista não emite eventos)");
  // Cuidado com a fatia: "// ─── CONTAS" aparece ANTES do useFaturas no
  // ficheiro, e slice(inicio, antesDoInicio) devolve string vazia — os testes
  // passavam a correr contra nada. Vai-se daqui até ao fim do useFaturas.
  const ini = hooks.indexOf("export function useFaturas");
  const corpo = hooks.slice(ini, hooks.indexOf("export async function lerAnexo", ini));
  ok(corpo.length > 500, `a fatia do useFaturas tem ${corpo.length} caracteres`);
  for (const op of ["insert", "update", "delete"])
    ok(new RegExp(`from\\('faturas'\\)[\\s\\S]{0,40}\\.${op}\\(`).test(corpo),
       `o ${op} vai à tabela \`faturas\``);
  ok(!/from\('faturas_lista'\)[\s\S]{0,60}\.(insert|update|delete)\(/.test(corpo),
     "nada tenta escrever na vista");
}

console.log("\nO anexo vai-se buscar a pedido, uma fatura de cada vez:");
{
  ok(/export async function lerAnexo/.test(hooks), "existe um lerAnexo(id)");
  const f = hooks.slice(hooks.indexOf("export async function lerAnexo"));
  ok(/from\('faturas'\)\.select\('anexo_b64'\)/.test(f),
     "que pede só a coluna do anexo, à tabela");
  ok(/\.eq\('id', id\)/.test(f), "de UMA fatura");
  ok(/maybeSingle\(\)/.test(f), "e aguenta a fatura não existir");
  ok(/return ''/.test(f), "devolvendo vazio em vez de rebentar");
}

console.log("\nO clipe decide-se pelo NOME do anexo, que vem na listagem:");
{
  // Se continuasse a decidir-se por `anexo_b64`, o botão desaparecia de todas
  // as faturas no momento em que a listagem deixou de trazer os bytes.
  // O botão passou a ser um componente (AnexoLinha, no F1), que também
  // serve para anexar. O que importa continua a ser o mesmo: quem decide se
  // há anexo é o NOME, que vem na listagem, e não os bytes, que não vêm.
  ok(/<AnexoLinha\s/.test(app), "Contas a Pagar: a linha mostra o estado do anexo");
  {
    const comp = readFileSync("src/AnexoLinha.jsx", "utf8");
    ok(/faturaTemAnexo/.test(comp) && !/anexo_b64/.test(comp.replace(/anexo_b64: ''/g, "")),
       "e decide-o pelo nome/caminho, nunca pelos bytes");
  }
  ok(!/\{f\.anexo_b64&&<button/.test(app),
     "e já não depende dos bytes");
  ok(/const temAnexo = !!c\._fatura\?\.anexo_nome;/.test(pag),
     "Pagamentos (mapa): idem");
  ok(/const temAnexo = !!src\?\.anexo_nome;/.test(pag),
     "Pagamentos (detalhe): idem");
  ok(!/temAnexo = !!\(.*anexo_b64/.test(pag),
     "nenhum dos dois olha para os bytes");
}

console.log("\nQuem precisa mesmo dos bytes, pede-os:");
{
  // Isto prendia a expressão exacta de quando o anexo só podia vir da coluna
  // antiga. Agora pode vir do balde, e o que interessa continua a ser o mesmo:
  // nada é trazido enquanto ninguém clicar, e o base64 só se vai buscar quando
  // é mesmo lá que o ficheiro está.
  {
    // O clique vive agora no onVer passado ao AnexoLinha. O que interessa não
    // mudou: nada é trazido enquanto ninguém clicar, e o base64 só se vai
    // buscar quando é mesmo lá que o ficheiro está.
    const ver = (app.match(/onVer=\{async\([\s\S]{0,500}?\}\}/) || [""])[0];
    ok(/await lerAnexo\(fx\.id\)/.test(ver) && /fonteDoAnexo/.test(ver),
       "ver o anexo vai buscá-lo ao clicar");
    ok(/anexo_caminho\s*\?/.test(ver),
       "e só pede o base64 às faturas que ainda não foram migradas");
  }
  // Esta é a que faria perder dados: abrir para editar e gravar sem o anexo
  // apagava o ficheiro da fatura.
  ok(/anexo_b64:f\.anexo_nome\?await lerAnexo\(f\.id\):""/.test(app),
     "editar uma fatura recarrega o anexo antes de abrir o formulário");
  ok(/lerAnexo\(idFatura\)\.then/.test(pag),
     "e a janela de pré-visualização dos pagamentos também");
  ok(/import \{[^}]*lerAnexo[^}]*\} from "\.\/hooks\.js"/.test(app)
     && /import \{[^}]*lerAnexo[^}]*\} from "\.\/hooks\.js"/.test(pag),
     "os dois ficheiros importam o lerAnexo");
}

console.log("\nO SQL que acompanha isto faz as três coisas:");
{
  ok(/CREATE INDEX IF NOT EXISTS idx_faturas_created/.test(sql),
     "cria o índice de created_at");
  ok(/CREATE POLICY "ver_faturas"[\s\S]{0,200}SELECT public\.meu_role\(\)/.test(sql),
     "reescreve a política com a subconsulta");
  ok(/security_invoker = true/.test(sql),
     "e a vista é security_invoker — sem isto os investidores viam tudo");
  ok(/column_name <> 'anexo_b64'/.test(sql),
     "a vista é gerada excluindo só o anexo");
  ok(/NOTIFY pgrst, 'reload schema'/.test(sql),
     "e avisa o PostgREST, senão a vista só aparece ao reiniciar");
}

console.log(mau === 0 ? "\n✅ Faturas sem anexo na listagem OK" : `\n❌ ${mau} falha(s)`);
process.exit(mau ? 1 : 0);
