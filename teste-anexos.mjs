// F5 — os anexos saem de dentro da base e vão para o Storage.
//
// Durante a migração uma fatura pode ter o anexo num de dois sítios. A
// pergunta «onde está este anexo?» tem de ter UMA resposta só, senão cada ecrã
// responde à sua maneira — é a classe de erro que já nos mordeu três vezes.
//
// E a migração mexe em ficheiros de faturas: se a ordem dos passos estiver
// trocada, uma falha a meio não deixa um erro, deixa uma fatura SEM anexo.
// Isso não se descobre no dia; descobre-se seis meses depois, quando alguém
// precisa dela para a contabilidade.
//
//   node teste-anexos.mjs
import { readFileSync } from "node:fs";
import {
  origemDoAnexo, temAnexo, ehPdf, ehImagem, nomeSeguro, caminhoDoAnexo,
  dataUrlParaBlob, tipoPeloNome, migrarAnexo, guardarAnexo, fonteDoAnexo,
} from "./src/anexos.js";

let mau = 0;
const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) mau++; };

// Um data: URL verdadeiro, de um PDF minúsculo.
const PDF_B64 = "data:application/pdf;base64," + Buffer.from("%PDF-1.4\n1 0 obj\n").toString("base64");

console.log("Onde está o anexo — uma resposta só:");
{
  ok(origemDoAnexo({ anexo_nome: "f.pdf", anexo_caminho: "faturas/1/f.pdf" }).tipo === "storage",
    "com caminho → está no balde");
  ok(origemDoAnexo({ anexo_nome: "f.pdf", anexo_b64: PDF_B64 }).tipo === "embutido",
    "só com base64 → está na linha, à moda antiga");
  ok(origemDoAnexo({ anexo_nome: "f.pdf" }).tipo === "nenhum",
    "com nome mas sem ficheiro → não há anexo");
  ok(origemDoAnexo({}).tipo === "nenhum" && origemDoAnexo(null).tipo === "nenhum",
    "linha vazia ou inexistente não rebenta");

  // O instante do meio da migração: os dois sítios preenchidos.
  const meio = { anexo_nome: "f.pdf", anexo_caminho: "faturas/1/f.pdf", anexo_b64: PDF_B64 };
  ok(origemDoAnexo(meio).tipo === "storage",
    "com os dois preenchidos ganha o balde (é o instante do meio da migração)");
}

console.log("\nÉ PDF? — decide-se pelo nome, não pelos bytes:");
{
  // A armadilha: depois de migrado, a fonte é "https://…", e quem perguntasse
  // aos bytes ("data:application/pdf…") passava a responder «não é PDF» a
  // TODOS os PDFs migrados, e metia-os dentro de um <img> partido.
  ok(ehPdf("fatura.pdf", "https://xyz.supabase.co/storage/v1/object/sign/anexos/…"),
    "PDF no balde continua a ser PDF (o teste antigo dizia que não)");
  ok(ehPdf("", PDF_B64), "PDF antigo sem nome ainda é reconhecido pelos bytes");
  ok(!ehPdf("recibo.png", "https://…"), "um PNG não é PDF");
  ok(ehImagem("recibo.JPEG", ""), "imagem reconhecida com extensão em maiúsculas");
  // Um URL assinado traz "?token=…" atrás do nome.
  ok(ehPdf("fatura.pdf?token=abc"), "o ?token do URL assinado não estraga a extensão");
}

console.log("\nO nome do ficheiro, limpo para servir de chave:");
{
  const n = nomeSeguro("Fatura Nº 23 – Água & Luz (Março).pdf");
  ok(!/[^a-zA-Z0-9._-]/.test(n), `sem acentos nem símbolos: ${n}`);
  ok(n.endsWith(".pdf"), "a extensão sobrevive — é ela que escolhe <iframe> ou <img>");
  ok(!nomeSeguro("../../etc/passwd").includes("/"),
    "uma barra no nome não cria pastas por baixo do balde");
  ok(!nomeSeguro(".oculto.pdf").startsWith("."),
    "não começa por ponto (ficheiro escondido)");
  const comprido = nomeSeguro("a".repeat(300) + ".pdf");
  ok(comprido.length <= 80 && comprido.endsWith(".pdf"),
    "nome muito comprido é cortado MAS mantém a extensão");
  ok(nomeSeguro("") === "anexo" && nomeSeguro("———") === "anexo",
    "nome vazio ou só com símbolos não dá chave vazia");

  ok(caminhoDoAnexo("faturas", "f_123", "Fatura Março.pdf") === "faturas/f_123/Fatura-Marco.pdf",
    "o caminho leva o id pelo meio, para duas faturas com «fatura.pdf» não se pisarem");
}

console.log("\nDo base64 para ficheiro:");
{
  const b = dataUrlParaBlob(PDF_B64);
  ok(b && b.size > 0, `o base64 vira um ficheiro de ${b?.size} bytes`);
  ok(b.type === "application/pdf", "e leva o tipo certo");

  // Um base64 que passou pela base vem com quebras de linha pelo meio. `atob`
  // rebenta com elas; se não se limpasse, a migração morria na primeira fatura.
  const sujo = PDF_B64.replace(",", ",\n").replace(/(.{10})/g, "$1\n");
  ok(dataUrlParaBlob(sujo)?.size === b.size,
    "base64 com quebras de linha (como vem da base) descodifica na mesma");

  ok(dataUrlParaBlob("https://exemplo/x.pdf") === null, "um URL não é um data: URL");
  ok(dataUrlParaBlob("") === null && dataUrlParaBlob(null) === null, "vazio devolve null, não rebenta");
  ok(tipoPeloNome("a.JPG") === "image/jpeg", "o tipo MIME sai do nome");
}

/* ───────────────────────────────────────────────────────────────────────────
 * A ORDEM DOS PASSOS DA MIGRAÇÃO
 * ─────────────────────────────────────────────────────────────────────────── */
console.log("\nA migração, passo a passo:");

// Um cliente de mentira que regista o que lhe fizeram e sabe falhar quando se
// quer. `falharNo` diz em que passo parar: 'upload', 'caminho' ou 'b64'.
function clienteFalso({ falharNo = null, escritaRecusada = false } = {}) {
  const diario = [];
  return {
    diario,
    storage: {
      from: () => ({
        upload: async (caminho) => {
          diario.push(`upload:${caminho}`);
          return falharNo === "upload" ? { error: { message: "sem rede" } } : { error: null };
        },
        createSignedUrl: async (c) => ({ data: { signedUrl: `https://sig/${c}` }, error: null }),
      }),
    },
    from: () => ({
      update: (campos) => ({
        eq: () => ({
          select: async () => {
            const qual = "anexo_caminho" in campos ? "caminho" : "b64";
            diario.push(`update:${qual}`);
            if (falharNo === qual) return { data: null, error: { message: "falhou" } };
            // Recusa pelas políticas: lista vazia e erro NULO.
            if (escritaRecusada) return { data: [], error: null };
            return { data: [{ id: "f1" }], error: null };
          },
        }),
      }),
    }),
  };
}

const linha = { id: "f1", anexo_nome: "fatura.pdf", anexo_b64: PDF_B64 };

{
  const c = clienteFalso();
  const r = await migrarAnexo(c, linha);
  ok(r.ok, "corre do princípio ao fim");
  ok(c.diario.join(" → ") === "upload:faturas/f1/fatura.pdf → update:caminho → update:b64",
    "pela ordem certa: ficheiro, depois caminho, só então largar o base64");
}
{
  // Se o base64 se largasse ANTES de o caminho estar gravado, esta falha
  // deixava a fatura sem anexo nenhum. Pela ordem certa, deixa-a com dois.
  const c = clienteFalso({ falharNo: "b64" });
  const r = await migrarAnexo(c, linha);
  ok(!r.ok, "falha no último passo é reportada");
  ok(c.diario.includes("update:caminho"),
    "mas o caminho já lá ficou — a fatura tem anexo, não perdeu nada");
}
{
  const c = clienteFalso({ falharNo: "upload" });
  const r = await migrarAnexo(c, linha);
  ok(!r.ok && !c.diario.some(d => d.startsWith("update")),
    "se o envio falhar, NÃO se toca na linha");
}
{
  // PostgREST: escrita recusada pelas políticas devolve [] com error NULO.
  // Sem olhar para isto, a migração dizia «200 feitas» e não mudava nada.
  const c = clienteFalso({ escritaRecusada: true });
  const r = await migrarAnexo(c, linha);
  ok(!r.ok && /permiss/i.test(r.erro),
    "escrita recusada em silêncio (lista vazia, erro nulo) é apanhada");
}
{
  const c = clienteFalso();
  const r = await migrarAnexo(c, { id: "f2", anexo_nome: "x.pdf", anexo_caminho: "faturas/f2/x.pdf" });
  ok(r.ok && r.saltou && c.diario.length === 0,
    "uma fatura já migrada é saltada — a migração pode correr duas vezes");
}

console.log("\nGuardar um anexo novo:");
{
  const c = clienteFalso();
  const r = await guardarAnexo({ cliente: c, id: "f9", ficheiro: new File(["x"], "Recibo Nº5.pdf") });
  ok(r.ok && r.anexo_caminho === "faturas/f9/Recibo-N-5.pdf", "vai para o balde com a chave limpa");
  ok(r.anexo_nome === "Recibo Nº5.pdf", "mas o nome bonito é o que fica para mostrar");
  ok(r.anexo_b64 === "",
    "e larga o base64 antigo — senão substituir um anexo deixava a linha a pesar o mesmo");
}

console.log("\nA fonte para o visor, venha de onde vier:");
{
  const c = clienteFalso();
  ok((await fonteDoAnexo(c, { anexo_nome: "f.pdf", anexo_caminho: "faturas/1/f.pdf" })).startsWith("https://"),
    "do balde vem um URL assinado");
  ok(await fonteDoAnexo(c, { anexo_nome: "f.pdf", anexo_b64: PDF_B64 }) === PDF_B64,
    "da linha antiga vem o próprio base64");
  ok(await fonteDoAnexo(c, { anexo_nome: "f.pdf" }) === "",
    "sem anexo vem vazio — e quem chama mostra «sem anexo», não um visor partido");
}

/* ───────────────────────────────────────────────────────────────────────────
 * E NINGUÉM FICOU PARA TRÁS
 * ─────────────────────────────────────────────────────────────────────────── */
console.log("\nTodos os sítios que leem anexos passam pela definição única:");
{
  const app = readFileSync("src/App.jsx", "utf8");
  const pag = readFileSync("src/PagamentosView.jsx", "utf8");
  const imp = readFileSync("src/ImportarFatura.jsx", "utf8");

  // A pergunta antiga — "começa por data:application/pdf?" — não pode sobrar
  // em lado nenhum, porque responde mal a tudo o que esteja migrado.
  const resto = [["App.jsx", app], ["PagamentosView.jsx", pag]]
    .filter(([, t]) => /startsWith\(["']data:application\/pdf/.test(t))
    .map(([n]) => n);
  ok(resto.length === 0,
    resto.length ? `ainda decide pelos bytes em: ${resto.join(", ")}` : "ninguém decide o tipo pelos bytes");

  ok(/from ["']\.\/anexos\.js["']/.test(app), "App.jsx usa o módulo dos anexos");
  ok(/from ["']\.\/anexos\.js["']/.test(pag), "PagamentosView.jsx também");
  ok(/from ["']\.\/anexos\.js["']/.test(imp), "ImportarFatura.jsx também");

  // O form de fatura tem de ENVIAR o ficheiro, não guardá-lo como base64.
  ok(/guardarAnexo/.test(app), "o formulário de fatura envia para o balde");
}

console.log(mau === 0 ? "\n✓ tudo certo\n" : `\n✗ ${mau} problema(s)\n`);
process.exit(mau === 0 ? 0 : 1);
