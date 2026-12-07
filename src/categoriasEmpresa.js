// ─────────────────────────────────────────────────────────────────────────────
// CATEGORIAS POR EMPRESA
//
// Cada projeto tem o seu plano de contas. Vem do Categorias.xlsx que o Felipe
// mantém, e é o mesmo que está nos Fluxos Operacionais — por isso o que se
// escolhe aqui é exatamente o que aparece nas planilhas.
//
// Dois formatos, consoante o grupo:
//   LPX  — uma lista de categorias, sem subcategoria
//   HDG  — Categoria > Subcategoria (Admirable Sequence e Infinite Change)
//
// Gerado a partir de Categorias.xlsx e dos extratos dos FO (13/10/2026).
// Para mudar, mexe-se no Excel e volta-se a gerar — não se edita à mão.
//
// ACRESCENTADO À MÃO (21/10/2026), por existir na FO e faltar aqui:
//   genero    > "Blessed - Aporte/Resgate"   (linha 22 da folha Fluxo Futuro)
//   favcloset > "Outras Receitas"            (linha  6 da folha Fluxo Futuro)
//   simplify  > "Outras Receitas"            (linha  5 da folha Fluxo Futuro)
// Repara que a posição não é a mesma nas duas: na Favorite a folha põe as
// outras receitas DEPOIS da comissão, na Simplify ANTES. Aqui segue-se cada
// folha, para a lista do ecrã ler na mesma ordem que a do Excel.
// A Género e a Aura não têm esta linha nas FO delas, por isso também não a
// têm aqui.
//
// CORRIGIDO À MÃO (22/10/2026):
//   favcloset trazia a mesma rubrica escrita de duas maneiras — "Impostos e
//   taxas" no meio da lista e "Impostos e Taxas" no fim. O Felipe escolheu
//   ficar com "Impostos e Taxas", que passou a ocupar a posição da antiga.
//   Os lançamentos gravados com a grafia antiga continuam a cair nela: a
//   comparação de rubricas ignora maiúsculas e acentos.
//
// ACRESCENTADO À MÃO (19/11/2026) — Av. da Igreja 68:
//   meridiano e spiral. Partem da lista da `simplify` e trocam as duas linhas
//   de aporte dela (Blessed e Parcela Emergente, que são sócios de outros
//   projetos) pelos sócios de cada uma:
//     meridiano > LPX Private, Manga Investments, Alvorada Resiliente,
//                 e "Aporte / Resgate investida" (saídas para a Spiral)
//     spiral    > Meridiano Radioso, Empresar
//   Não vêm do Categorias.xlsx — ainda não estão lá. Quem voltar a gerar este
//   ficheiro tem de as pôr no Excel primeiro.
// Quem voltar a gerar este ficheiro a partir do Categorias.xlsx tem de as pôr
// lá primeiro, senão elas desaparecem daqui sem ninguém dar por isso — o
// teste-categorias-empresa.mjs trava essa regressão.
// ─────────────────────────────────────────────────────────────────────────────

export const CATEGORIAS_POR_EMPRESA = {
  blessed: [
    "Lpx Private - Aporte/Resgate",
    "Morning Steps - Aporte/Resgate",
    "Big Mouse- Aporte/Resgate",
    "RHCS - Aporte/Resgate",
    "Mútuo investida",
    "Aporte / Resgate investida",
    "Mútuo Terceiros",
    "Amortização",
    "Funding",
    "Development Fee (Receitas)",
    "Development Fee @ Lpx Private",
    "Development Fee @ Morning Steps",
    "Development Fee @ Big Mouse",
    "Terreno",
    "Impostos e taxas",
    "IVA",
    "Encargos financeiros",
    "Legais",
    "Marketing",
    "Projetos",
    "Obra",
    "Administrativos",
    "Fiscalização",
    "CSO",
    "Fee Gestão",
    "Juros",
    "Ajuste",
    "IVA de obra",
  ],
  enchanted: [
    "Lpx Private - Aporte/Resgate",
    "Efeito Impecável - Aporte/Resgate",
    "Morning Steps - Aporte/Resgate",
    "RHCS - Aporte/Resgate",
    "Big Mouse - Aporte/Resgate",
    "Mútuo investida",
    "Mútuo Terceiros",
    "Amortização",
    "Funding",
    "Development Fee (Receitas)",
    "Development Fee @ Efeito Impecável",
    "Development Fee @ Lpx Private",
    "Development Fee @ Morning Steps",
    "Development Fee @ Big Mouse",
    "Terreno",
    "Impostos e taxas",
    "IVA",
    "Encargos financeiros",
    "Legais",
    "Marketing",
    "Projetos",
    "Obra",
    "Administrativos",
    "Fiscalização",
    "CSO",
    "Fee Gestão",
    "Juros",
    "Ajuste",
    "IVA de obra",
  ],
  favcloset: [
    "Aporte Ideias Vidradas",
    "Aporte Parcela Emergente",
    "Aporte Magic Biz",
    "Aporte Findmore",
    "Aporte Pompous Measures",
    "Aporte Morning Steps",
    "Aporte Efeito Impecável",
    "Aporte Big Mouse",
    "Aporte Enchanted",
    "Resgate Ideias Vidradas",
    "Resgate Parcela Emergente",
    "Resgate Magic Biz",
    "Resgate Findmore",
    "Resgate Pompous Measures",
    "Resgate Morning Steps",
    "Resgate Efeito Impecável",
    "Resgate Big Mouse",
    "Resgate Enchanted",
    "Mútuo Bombastic Gadget",
    "Mútuo Vanillapotential",
    "Mútuo Fatima Serra",
    "Mútuo Findmore",
    "Mútuo Rio Capital",
    "Amortização",
    "Funding",
    "Vendas",
    "Comissão",
    "Outras Receitas",
    "Terreno",
    "Impostos e Taxas",
    "Encargos financeiros",
    "Legais",
    "Marketing",
    "Projetos",
    "Obra",
    "Administrativos",
    "Fiscalização",
    "CSO",
    "Fee Gestão",
    "Juros",
    "Ajuste",
    "IVA de obra",
  ],
  genero: [
    "Lpx - Aporte/Resgate",
    "Blessed - Aporte/Resgate",
    "Parcela Emergente - Aporte/Resgate",
    "Mútuo Lpx",
    "Mútuo Big Mouse",
    "Amortização",
    "Funding",
    "Vendas",
    "Comissão",
    "Terreno",
    "Impostos e taxas",
    "Encargos financeiros",
    "Legais",
    "Marketing",
    "Projetos",
    "Obra",
    "Administrativos",
    "Fiscalização",
    "CSO",
    "Fee Gestão",
    "Juros",
    "Ajuste",
    "IVA de obra",
    "Reservas",
  ],
  pearl: [
    "Lpx Private - Aporte/Resgate",
    "Aura Temperamental - Aporte/Resgate",
    "Mútuo Lpx",
    "Mútuo Big Mouse",
    "Amortização",
    "Funding",
    "Receitas de comissão",
    "Comissão Terceiros",
    "Comissão Interna @ Aura Temperamental",
    "Comissão Interna @ Lpx Private",
    "Comissão Interna @ XIZODIS",
    "Reservas",
    "Terreno",
    "Office",
    "Impostos e taxas",
    "Encargos financeiros",
    "Legais",
    "Google / Facebook Ads",
    "Vídeos / Fotos",
    "Marketing",
    "Novos Negócios",
    "Idealista",
    "Projetos",
    "Obra",
    "Administrativos",
    "Fiscalização",
    "CSO",
    "Fee Gestão",
    "Juros",
    "Ajuste",
  ],
  simplify: [
    "Blessed - Aporte/Resgate",
    "Parcela Emergente - Aporte/Resgate",
    "Mútuo Lpx",
    "Mútuo Big Mouse",
    "Amortização",
    "Funding",
    "Vendas",
    "Outras Receitas",
    "Comissão",
    "Terreno",
    "Impostos e taxas",
    "Encargos financeiros",
    "Legais",
    "Marketing",
    "Projetos",
    "Obra",
    "Administrativos",
    "Fiscalização",
    "CSO",
    "Fee Gestão",
    "Juros",
    "Ajuste",
    "IVA de obra",
  ],

  // ── Av. da Igreja 68 ──────────────────────────────────────────────────────
  // A Meridiano é a holding; os sócios dela entram aqui. Mantém as rubricas
  // de obra porque o custo pode passar por ela, mesmo não sendo a dona do
  // imóvel — se vier a confirmar-se que não passa, tiram-se.
  meridiano: [
    "LPX Private - Aporte/Resgate",
    "Manga Investments - Aporte/Resgate",
    "Alvorada Resiliente - Aporte/Resgate",
    // O outro lado da holding: as três linhas acima são o dinheiro que ENTRA
    // dos sócios, esta é o que SAI para a participada (a Spiral). É a mesma
    // rubrica que a Blessed usa, com a mesma grafia.
    "Aporte / Resgate investida",
    "Mútuo Lpx",
    "Mútuo Big Mouse",
    "Amortização",
    "Funding",
    "Vendas",
    "Outras Receitas",
    "Comissão",
    "Terreno",
    "Impostos e taxas",
    "Encargos financeiros",
    "Legais",
    "Marketing",
    "Projetos",
    "Obra",
    "Administrativos",
    "Fiscalização",
    "CSO",
    "Fee Gestão",
    "Juros",
    "Ajuste",
    "IVA de obra",
  ],

  // A SPV que adquire o imóvel. Os dois sócios dela são a Meridiano (50%) e
  // a Empresar (50%) — e mais nenhum, por isso as linhas da Blessed e da
  // Parcela Emergente não vêm para aqui.
  spiral: [
    "Meridiano Radioso - Aporte/Resgate",
    "Empresar - Aporte/Resgate",
    "Mútuo Lpx",
    "Mútuo Big Mouse",
    "Amortização",
    "Funding",
    "Vendas",
    "Outras Receitas",
    "Comissão",
    "Terreno",
    "Impostos e taxas",
    "Encargos financeiros",
    "Legais",
    "Marketing",
    "Projetos",
    "Obra",
    "Administrativos",
    "Fiscalização",
    "CSO",
    "Fee Gestão",
    "Juros",
    "Ajuste",
    "IVA de obra",
  ],
};

export const CAT_SUB_POR_EMPRESA = {
  adseq: {
    "Sócios": [
      "Suprimentos",
    ],
    "Vendas": [
      "Vendas",
    ],
    "Aquisição_de_Terreno": [
      "Aquisição Terreno",
      "IMT",
      "Imposto Selo",
      "Notário",
      "Outros",
    ],
    "Licenças_e_Relacionados": [
      "Advogados - Licenças",
      "Projetos de Arquitetura e Especialidades",
      "Taxas e emolumentos",
    ],
    "Obras": [
      "Buffer/Outros",
      "Demolição e Preparação",
      "Gastos com Obras",
      "Seguros",
      "Taxas (Obras)",
    ],
    "Soft_Costs": [
      // O motor do plano de obra lança CSO todos os meses, ao lado da
      // fiscalização (são as duas avenças fixas da obra). Sem o CSO aqui,
      // a fatura dele não se conseguia classificar na rubrica onde o
      // próprio plano a põe — e o plano continuava a lançá-la na mesma.
      "Fiscalização",
      "CSO",
      "Marketing e propraganda",
      "Outros - Comissões Bancárias",
      "Outros - Diversos",
      "Outros - Diversos SC",
      "Seguro de Obra",
      "Seguros diversos",
      "Setup Costs",
      "TOC (Contabilidade)",
      "Taxa de Gestão",
    ],
    "Impostos": [],
    "Intra-Group (TRF)": [
      "Intra-Group (TRF)",
    ],
    "Cartão_de_Crédito": [
      "Cartão por Classificar",
      "Outros - Diversos SC",
    ],
    "Financiamento": [
      "Inflow - Obra",
      "Inflow - Terreno",
      "Outflow - Juros",
      "Outflow - Taxas e comissões",
      "Outlow - Repagamento",
    ],
    "Outros_Diversos": [
      "Adiantamentos",
      "Black Hawk",
      "Caroline Larson",
      "Comercial",
      "Comissão s/Vendas",
      "IRC",
      "IVA",
      "Ideias Vidradas",
      "Magicbiz",
      "Não Classificado",
      "Outros custos de Estruturação",
      "Palatine Lisboa",
      "Parcela Emergente",
      "Projetos - Outros",
      "Projetos de Loteamento",
      "ROC (Auditoria)",
      "Registos",
      "Residencial",
      "Rumo Decimal",
      "Taxas de estruturação",
    ],
  },
  infinite: {
    "Sócios": [
      "Suprimentos",
    ],
    "Vendas": [],
    "Aquisição_de_Terreno": [
      "Aquisição Terreno",
      "IMT",
      "Imposto Selo",
      "Notário",
      "Outros",
    ],
    "Licenças_e_Relacionados": [
      "Advogados - Licenças",
      "Projetos de Arquitetura e Especialidades",
      "Taxas e emolumentos",
    ],
    "Obras": [
      "Buffer/Outros",
      "Demolição e Preparação",
      "Gastos com Obras",
      "Seguros",
      "Taxas (Obras)",
    ],
    "Soft_Costs": [
      // O motor do plano de obra lança CSO todos os meses, ao lado da
      // fiscalização (são as duas avenças fixas da obra). Sem o CSO aqui,
      // a fatura dele não se conseguia classificar na rubrica onde o
      // próprio plano a põe — e o plano continuava a lançá-la na mesma.
      "Fiscalização",
      "CSO",
      "Marketing e propraganda",
      "Outros - Comissões Bancárias",
      "Outros - Diversos",
      "Outros - Diversos PA",
      "Seguro de Obra",
      "Seguros diversos",
      "Setup Costs",
      "TOC (Contabilidade)",
      "Taxa de Gestão",
    ],
    "Impostos": [],
    "Intra-Group (TRF)": [],
    "Cartão_de_Crédito": [
      "Cartão por Classificar",
      "Outros - Diversos",
    ],
    "Financiamento": [
      "Inflow - Obra",
      "Inflow - Terreno",
      "Outflow - Juros",
      "Outflow - Taxas e comissões",
      "Outlow - Repagamento",
    ],
    "Outros_Diversos": [
      "Adiantamentos",
      "Comercial",
      "Comissão s/Vendas",
      "Echanted Fields",
      "ExisteNumero Invest. Imob. Lda",
      "IRC",
      "IVA",
      "Ideias Viradas",
      "Não Classificado",
      "Optimist Lion Lda",
      "Oráculo Sábio Lda",
      "Outros - Diversos",
      "Outros custos de Estruturação",
      "Projetos de Loteamento",
      "ROC (Auditoria)",
      "Registos",
      "Residencial",
      "Rui Lima Cabral Unip. Lda",
      "Taxas de estruturação",
      "Vazio Arquitectura Lda",
    ],
    "Transferências": [],
  },
  // ACRESCENTADO À MÃO (07/12/2026) — Traços e Angulos (soc. Farmacêutica).
  //
  // Pedido: "as mesmas categorias da admirable e infinite". As duas não são
  // iguais, por isso o que está aqui é o que ELAS TÊM EM COMUM: a mesma
  // estrutura de categorias e as rubricas genéricas.
  //
  // Ficaram DE FORA, de propósito, os nomes que são de cada projeto e não um
  // plano de contas: Black Hawk, Caroline Larson, Palatine Lisboa, Magicbiz,
  // Rumo Decimal, Parcela Emergente (Admirable); Echanted Fields, Optimist
  // Lion, Oráculo Sábio, ExisteNumero, Rui Lima Cabral, Vazio Arquitectura
  // (Infinite). Pô-los aqui enchia a lista da Traços de contrapartes de
  // outras obras. Se algum deles também fatura à Traços, diz-se e acrescenta-se.
  //
  // Pelo mesmo motivo "Outros - Diversos" fica sem sufixo: o SC é de Cinq
  // Etoiles e o PA de Paço D'Arcos.
  tracos: {
    "Sócios": [
      "Suprimentos",
    ],
    "Vendas": [
      "Vendas",
    ],
    "Aquisição_de_Terreno": [
      "Aquisição Terreno",
      "IMT",
      "Imposto Selo",
      "Notário",
      "Outros",
    ],
    "Licenças_e_Relacionados": [
      "Advogados - Licenças",
      "Projetos de Arquitetura e Especialidades",
      "Taxas e emolumentos",
    ],
    "Obras": [
      "Buffer/Outros",
      "Demolição e Preparação",
      "Gastos com Obras",
      "Seguros",
      "Taxas (Obras)",
    ],
    "Soft_Costs": [
      "Fiscalização",
      "CSO",
      "Marketing e propraganda",
      "Outros - Comissões Bancárias",
      "Outros - Diversos",
      "Seguro de Obra",
      "Seguros diversos",
      "Setup Costs",
      "TOC (Contabilidade)",
      "Taxa de Gestão",
    ],
    "Impostos": [],
    "Intra-Group (TRF)": [
      "Intra-Group (TRF)",
    ],
    "Cartão_de_Crédito": [
      "Cartão por Classificar",
      "Outros - Diversos",
    ],
    "Financiamento": [
      "Inflow - Obra",
      "Inflow - Terreno",
      "Outflow - Juros",
      "Outflow - Taxas e comissões",
      "Outlow - Repagamento",
    ],
    "Outros_Diversos": [
      "Adiantamentos",
      "Comercial",
      "Comissão s/Vendas",
      "IRC",
      "IVA",
      "Não Classificado",
      "Outros custos de Estruturação",
      "Projetos de Loteamento",
      "ROC (Auditoria)",
      "Registos",
      "Residencial",
      "Taxas de estruturação",
    ],
    "Transferências": [],
  },
};

// ─── Acesso ──────────────────────────────────────────────────────────────────
// As empresas que ainda não têm plano próprio (a holding, a Fluffy)
// continuam com a lista geral de src/categorias.js. É por isso que estas
// funções devolvem null em vez de uma lista vazia: null quer dizer "não tenho
// plano próprio", e quem chama sabe que há-de usar o de sempre.

export const temPlanoProprio = (empresaId) =>
  !!(CATEGORIAS_POR_EMPRESA[empresaId] || CAT_SUB_POR_EMPRESA[empresaId]);

export const usaSubcategoria = (empresaId) => !!CAT_SUB_POR_EMPRESA[empresaId];

// Comparação de rubricas à prova de espaços a mais, acentos, underscores e
// maiúsculas: "Financiamento" com um espaço à frente, vindo de uma importação,
// é a mesma rubrica — não é razão para a assinalar como estranha ao plano.
const chave = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().trim().replace(/[\s_]+/g, " ");

// As categorias de uma empresa, pela ordem do Excel. null = sem plano próprio.
//
// Sai sem duplicados: o Excel traz, na Favorite Closet, "Impostos e taxas" e
// "Impostos e Taxas" — a mesma rubrica escrita de duas maneiras. Fica a
// primeira. Se ficassem as duas, o extrato dava a escolher entre duas opções
// indistinguíveis, o Real × Orçado mostrava duas linhas (uma sempre a zero) e
// o gráfico desenhava duas barras com o mesmo nome. Esta função é a única
// fonte das rubricas em todo o sistema — extratos, Caixa Único, Fluxo Futuro,
// despesas recorrentes, cascata e Real × Orçado —, por isso é aqui que a
// limpeza se faz, e não em cada ecrã.
export function categoriasDa(empresaId) {
  const sub = CAT_SUB_POR_EMPRESA[empresaId];
  const lista = sub ? Object.keys(sub) : CATEGORIAS_POR_EMPRESA[empresaId];
  if (!lista) return null;
  const vistas = new Set();
  return lista.filter(c => {
    const k = chave(c);
    if (vistas.has(k)) return false;
    vistas.add(k);
    return true;
  });
}

// As subcategorias de uma categoria. Numa empresa sem subcategorias devolve
// uma lista vazia; numa categoria desconhecida devolve todas, para que uma
// célula nunca fique sem opções por causa de um nome fora do plano.
export function subcategoriasDa(empresaId, categoria) {
  const mapa = CAT_SUB_POR_EMPRESA[empresaId];
  if (!mapa) return [];
  const certas = mapa[categoria];
  if (certas && certas.length) return certas;
  return [...new Set(Object.values(mapa).flat())].sort();
}

// Um valor que já está gravado mas não pertence ao plano da empresa não é
// apagado nem escondido: é assinalado, para ser revisto à mão.
export function foraDoPlano(empresaId, categoria) {
  const cats = categoriasDa(empresaId);
  if (!cats || !categoria) return false;
  const k = chave(categoria);
  return !cats.some(c => chave(c) === k);
}

// Junta ao plano um valor que já esteja gravado, para a lista o poder mostrar
// sem o perder de vista.
export const comOValorAtual = (lista, atual) =>
  atual && !lista.includes(atual) ? [...lista, atual] : lista;
