import { useState, useRef } from "react";
import { CATEGORIAS_FATURA as CATEGORIAS } from "./categorias.js";
import { categoriasDeFatura } from "./rubricas.js";
import { usaSubcategoria, subcategoriasDa, comOValorAtual } from "./categoriasEmpresa.js";
import { EMPRESAS_SIMPLE } from "./empresas.js";
import { fmtEUR, fmtTamanho } from "./formato.js";
import { MODELO_IA } from "./ia.js";
import { TAXAS_IVA, decomporPorTaxa } from "./iva.js";
import { guardarAnexo, ehPdf } from "./anexos.js";
import { supabase } from "./supabase.js";

// Lista de empresas — ver src/empresas.js
const EMPRESAS_LIST = EMPRESAS_SIMPLE;


const STATUS_LIST = ["Pendente","Aprovada","Paga","Em disputa"];

const fmt = (v) => fmtEUR(v);

function toBase64(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result.split(",")[1]);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

function toDataURL(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

async function extractFaturaWithAI(fileBase64, fileType) {
  let content;
  if (fileType === "application/pdf") {
    content = [
      { type:"document", source:{ type:"base64", media_type:"application/pdf", data:fileBase64 } },
      { type:"text", text:"Extrai todos os dados desta fatura portuguesa. Responde APENAS com JSON válido — sem markdown, sem explicações, sem texto antes ou depois." }
    ];
  } else {
    content = [
      { type:"image", source:{ type:"base64", media_type:fileType, data:fileBase64 } },
      { type:"text", text:"Extrai todos os dados desta fatura portuguesa. Responde APENAS com JSON válido — sem markdown, sem explicações, sem texto antes ou depois." }
    ];
  }

  const systemPrompt = `És um extractor especializado em faturas, recibos e documentos fiscais portugueses (SAF-T, faturas com IVA, recibos verdes, notas de crédito).

REGRAS DE FORMATAÇÃO OBRIGATÓRIAS:
- Datas: SEMPRE em ISO "YYYY-MM-DD" (converte DD/MM/AAAA → YYYY-MM-DD; ex: "15/07/2026" → "2026-07-15")
- Valores: SEMPRE número JSON (sem string, sem €, sem espaços; converte "1.234,56 €" → 1234.56; "1,234.56" → 1234.56)
- NIF/NIPC: 9 dígitos apenas (remove espaços, pontos, prefixos "PT")
- IBAN: mantém formato "PT50 XXXX XXXX XXXXXXXXXXX X" ou sem espaços
- Se um campo não existir na fatura, devolve string vazia "" para textos ou 0 para números — NUNCA null

MAPEAMENTO DE CAMPOS (reconhece variantes):
- "numero_fatura" → "Fatura Nº", "FT", "FR", "NC/", "Documento", "Nº Documento" (ex: "FT 2026/149", "FR 2026A1/52", "1234")
- "data_fatura" → "Data", "Data de emissão", "Data do documento", "Emitida em"
- "data_vencimento" → "Data de vencimento", "Vencimento", "Pagar até", "Data limite" (se ausente e houver "prazo de pagamento X dias" calcula: data_fatura + X dias; se ausente por completo, usa data_fatura)
- "fornecedor_nome" → nome da empresa emitente (topo da fatura, geralmente com Lda/SA/Unipessoal)
- "fornecedor_nif" → "NIF", "NIPC", "Contribuinte" do EMITENTE (não do cliente)
- "fornecedor_morada" → morada do emitente
- "fornecedor_email" → email do emitente
- "fornecedor_iban" → IBAN indicado para pagamento
- "descricao_servico" → descrição do serviço/produto (concatena linhas se forem várias)
- "valor_base" → subtotal antes de IVA / valor sem IVA / base tributável
- "valor_iva" → montante do IVA
- "valor_total" → total a pagar / total com IVA / total do documento
- "taxa_iva" → 23, 13, 6 ou 0 (só o número, sem %)
- "notas" → observações relevantes (referências de projeto, contratos, retenções na fonte, notas de crédito, etc.)

FORMATO DE RESPOSTA (JSON exato, mesmo se faltar informação):
{
  "numero_fatura": "",
  "data_fatura": "YYYY-MM-DD",
  "data_vencimento": "YYYY-MM-DD",
  "fornecedor_nome": "",
  "fornecedor_nif": "",
  "fornecedor_morada": "",
  "fornecedor_email": "",
  "fornecedor_iban": "",
  "descricao_servico": "",
  "valor_base": 0,
  "valor_iva": 0,
  "valor_total": 0,
  "taxa_iva": 0,
  "notas": ""
}

Responde APENAS o objeto JSON. Sem \`\`\`json, sem prefácio, sem sufixo.`;

  let response;
  try {
    response = await fetch("/.netlify/functions/ai-proxy", {
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body: JSON.stringify({
        model: MODELO_IA,
        max_tokens:2000,
        system: systemPrompt,
        messages:[{ role:"user", content }]
      })
    });
  } catch (err) {
    throw new Error("Erro de rede: " + err.message);
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    // O proxy já devolve mensagens em português para os casos conhecidos
    let msg = "";
    try { msg = JSON.parse(errText)?.error?.message || ""; } catch {}
    throw new Error(msg || `Servidor AI retornou ${response.status}: ${errText.slice(0, 200)}`);
  }

  const data = await response.json();

  // Se veio erro da API
  if (data?.error) {
    throw new Error("API Anthropic: " + (data.error.message || JSON.stringify(data.error)));
  }
  if (data?.type === "error") {
    throw new Error("API Anthropic: " + (data.error?.message || "erro desconhecido"));
  }

  // Extrai texto — pode ter markdown à volta
  const text = data.content?.find(b => b.type === "text")?.text || "";
  if (!text) {
    console.error("[extractFatura] resposta sem texto:", data);
    throw new Error("A IA respondeu vazio. Verifica a qualidade do PDF/imagem.");
  }

  // Tenta parsear — remove markdown fences e ruído antes/depois do JSON
  let cleaned = text.trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();

  // Se ainda há texto antes/depois, tenta apanhar só o primeiro objeto JSON
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }

  try {
    const parsed = JSON.parse(cleaned);
    // Normaliza: garante que campos numéricos são numbers
    ["valor_base", "valor_iva", "valor_total", "taxa_iva"].forEach(k => {
      if (typeof parsed[k] === "string") {
        parsed[k] = parseFloat(String(parsed[k]).replace(/[€\s.]/g, "").replace(",", ".")) || 0;
      } else if (parsed[k] == null) {
        parsed[k] = 0;
      }
    });
    // Se data_vencimento vazia, usa data_fatura
    if (!parsed.data_vencimento && parsed.data_fatura) {
      parsed.data_vencimento = parsed.data_fatura;
    }
    return parsed;
  } catch (err) {
    console.error("[extractFatura] JSON inválido. Texto original:", text);
    console.error("[extractFatura] Texto limpo:", cleaned);
    throw new Error("A IA respondeu num formato inválido. Tenta novamente ou preenche manualmente.");
  }
}

// ─── Fieldset styles ──────────────────────────────────────────────────────────
const inputStyle = {
  background:"#F9F5EF", border:"1px solid #EFE8DE", borderRadius:8,
  padding:"9px 12px", fontSize:13, outline:"none", color:"#23292D",
  width:"100%", boxSizing:"border-box"
};
const selectStyle = { ...inputStyle, cursor:"pointer" };
const labelStyle = {
  fontSize:10, color:"#9DA2A6", fontFamily: "var(--fonte-numero)",
  textTransform:"uppercase", letterSpacing:"0.07em", display:"block", marginBottom:4
};
const reqLabelStyle = { ...labelStyle, color:"#A8762F" };
const fieldWrap = { display:"flex", flexDirection:"column", gap:4 };

// ─── MAIN COMPONENT ──────────────────────────────────────────────────────────
export default function ImportarFatura({ onSave }) {
  const [step, setStep] = useState(0);
  const [file, setFile] = useState(null);
  const [fileDataURL, setFileDataURL] = useState("");
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState("");
  const [erro, setErro] = useState("");

  // Form state — flat, stable, never recreated
  const [empresa, setEmpresa] = useState("");
  const [categoria, setCategoria] = useState("");
  const [subcategoria, setSubcategoria] = useState("");

  // As categorias que fazem sentido NESTA empresa. `comOValorAtual` mantém
  // na lista um valor que a IA tenha extraído e que o plano não conheça, em
  // vez de o apagar em silêncio do ecrã mas o gravar na mesma.
  const opcoesCategoria = comOValorAtual(
    empresa ? categoriasDeFatura(empresa) : CATEGORIAS, categoria);
  const [projeto, setProjeto] = useState("");
  const [status, setStatus] = useState("Pendente");
  const [nFatura, setNFatura] = useState("");
  const [dataFatura, setDataFatura] = useState("");
  const [dataVenc, setDataVenc] = useState("");
  const [taxaIva, setTaxaIva] = useState("23");
  // Nem todo o pagamento dá direito a deduzir IVA: impostos e taxas da AT,
  // seguros, portagens, capital de empréstimos. Quem lança a fatura é quem
  // sabe — por isso é uma escolha explícita e não uma adivinha.
  const [deduzIva, setDeduzIva] = useState(true);
  const [fornNome, setFornNome] = useState("");
  const [fornNif, setFornNif] = useState("");
  const [fornEmail, setFornEmail] = useState("");
  const [fornIban, setFornIban] = useState("");
  const [fornMorada, setFornMorada] = useState("");
  const [valorBase, setValorBase] = useState("");
  const [valorIva, setValorIva] = useState("");
  const [valorTotal, setValorTotal] = useState("");
  const [descServico, setDescServico] = useState("");
  const [notas, setNotas] = useState("");

  // Pagamento parcelado — array editável { data, valor, obs }
  const [parcelado, setParcelado] = useState(false);
  const [parcelasArr, setParcelasArr] = useState([]); // [{data, valor, obs}]
  // controlos do gerador (apenas para pré-popular o array)
  const [genN, setGenN] = useState(2);
  const [genIntervalo, setGenIntervalo] = useState("mensal");
  const [genDias, setGenDias] = useState(30);
  const [saveResult, setSaveResult] = useState(null);
  const [saving, setSaving] = useState(false);

  // Helpers parcelas
  const fmtDate = (d) => d.toISOString().slice(0,10);
  const addStep = (d, intervalo, dias) => {
    if (intervalo === "mensal") return new Date(d.getFullYear(), d.getMonth()+1, d.getDate());
    const days = intervalo === "semanal" ? 7
              : intervalo === "quinzenal" ? 15
              : (parseInt(dias) || 30);
    return new Date(d.getTime() + days * 86400000);
  };
  const gerarParcelas = () => {
    const n = Math.max(2, Math.min(60, parseInt(genN) || 2));
    const total = parseFloat(valorTotal) || 0;
    const cents = Math.round(total * 100);
    const baseCents = Math.floor(cents / n);
    const remainder = cents - baseCents * n;
    const venc0 = dataVenc || dataFatura || new Date().toISOString().slice(0,10);
    let d = new Date(venc0 + "T00:00:00");
    const novo = [];
    for (let i = 0; i < n; i++) {
      const v = i === 0 ? (baseCents + remainder) / 100 : baseCents / 100;
      novo.push({ data: fmtDate(d), valor: v, obs: "" });
      d = addStep(d, genIntervalo, genDias);
    }
    setParcelasArr(novo);
  };
  const addParcela = () => {
    const last = parcelasArr[parcelasArr.length - 1];
    const baseDate = last?.data ? new Date(last.data + "T00:00:00") : new Date();
    const next = addStep(baseDate, genIntervalo, genDias);
    setParcelasArr([...parcelasArr, { data: fmtDate(next), valor: 0, obs: "" }]);
  };
  const removeParcela = (i) => setParcelasArr(parcelasArr.filter((_, idx) => idx !== i));
  const updateParcela = (i, patch) =>
    setParcelasArr(parcelasArr.map((p, idx) => idx === i ? { ...p, ...patch } : p));
  const totalParcelas = parcelasArr.reduce((s, p) => s + (parseFloat(p.valor) || 0), 0);

  const fileRef = useRef();

  const handleFile = async (f) => {
    if (!f) return;
    setFile(f);
    setErro("");
    const dataUrl = await toDataURL(f);
    setFileDataURL(dataUrl);
  };

  const handleAnalyse = async () => {
    if (!file) return;
    setLoading(true); setErro("");
    try {
      setLoadingMsg("A ler o ficheiro...");
      const base64 = await toBase64(file);
      setLoadingMsg("A extrair dados com IA...");
      const data = await extractFaturaWithAI(base64, file.type);
      // Populate fields
      if (data.numero_fatura)    setNFatura(data.numero_fatura);
      if (data.data_fatura)      setDataFatura(data.data_fatura);
      if (data.data_vencimento)  setDataVenc(data.data_vencimento);
      if (data.taxa_iva!=null)   setTaxaIva(String(data.taxa_iva));
      if (data.fornecedor_nome)  setFornNome(data.fornecedor_nome);
      if (data.fornecedor_nif)   setFornNif(data.fornecedor_nif);
      if (data.fornecedor_email) setFornEmail(data.fornecedor_email);
      if (data.fornecedor_iban)  setFornIban(data.fornecedor_iban);
      if (data.fornecedor_morada)setFornMorada(data.fornecedor_morada);
      if (data.valor_base!=null) setValorBase(String(data.valor_base));
      if (data.valor_iva!=null)  setValorIva(String(data.valor_iva));
      if (data.valor_total!=null)setValorTotal(String(data.valor_total));
      if (data.descricao_servico)setDescServico(data.descricao_servico);
      if (data.notas)            setNotas(data.notas);
      setStep(1);
    } catch(e) {
      setErro(e.message || "Erro ao analisar.");
    } finally {
      setLoading(false); setLoadingMsg("");
    }
  };

  // Calcula a lista de parcelas a inserir, dado o estado actual.
  // Retorna array de objectos prontos para inserir.
  const buildFaturas = (baseId = "fat_" + Date.now(), anexo = null) => {
    // O anexo entra já resolvido (nome + caminho no balde). Antes ia aqui o
    // ficheiro inteiro em base64, dentro da linha.
    const doAnexo = anexo || { anexo_nome: file?.name || "", anexo_caminho: "" };
    const venc0 = dataVenc || dataFatura || new Date().toISOString().slice(0,10);

    if (!parcelado || parcelasArr.length < 2) {
      return [{
        id: baseId,
        empresa, categoria, subcategoria, projeto, status,
        numero_fatura: nFatura, data_fatura: dataFatura,
        data_vencimento: venc0, taxa_iva: taxaIva, iva_dedutivel: deduzIva,
        fornecedor_nome: fornNome, fornecedor_nif: fornNif,
        fornecedor_email: fornEmail, fornecedor_iban: fornIban,
        fornecedor_morada: fornMorada,
        valor_base: parseFloat(valorBase) || 0,
        valor_iva: parseFloat(valorIva) || 0,
        valor_total: parseFloat(valorTotal) || 0,
        descricao_servico: descServico, notas,
        anexo_nome: doAnexo.anexo_nome,
        anexo_caminho: doAnexo.anexo_caminho || null,
      }];
    }

    // Parcelado: usa o array editável tal como está
    const n = parcelasArr.length;
    return parcelasArr.map((p, i) => ({
      id: `${baseId}_p${i+1}`,
      empresa, categoria, subcategoria, projeto, status,
      numero_fatura: nFatura ? `${nFatura} (${i+1}/${n})` : "",
      data_fatura: dataFatura,
      data_vencimento: p.data,
      taxa_iva: taxaIva, iva_dedutivel: deduzIva,
      fornecedor_nome: fornNome, fornecedor_nif: fornNif,
      fornecedor_email: fornEmail, fornecedor_iban: fornIban,
      fornecedor_morada: fornMorada,
      // Uma fatura parcelada continua a ser UMA fatura para o IVA: o valor
      // base e o IVA ficam na primeira parcela, que é a que representa o
      // documento. Repeti-los em cada parcela multiplicaria o IVA pelo número
      // de prestações.
      valor_base: i === 0 ? (parseFloat(valorBase) || 0) : 0,
      valor_iva:  i === 0 ? (parseFloat(valorIva)  || 0) : 0,
      valor_total: Math.round((parseFloat(p.valor) || 0) * 100) / 100,
      descricao_servico: descServico
        ? `${descServico} — Parcela ${i+1}/${n}${p.obs ? ` · ${p.obs}` : ""}`
        : `Parcela ${i+1}/${n}${p.obs ? ` · ${p.obs}` : ""}`,
      notas: p.obs || notas,
      // Numa fatura parcelada o documento é UM só: o anexo fica na primeira
      // parcela, como o valor base e o IVA.
      anexo_nome: i === 0 ? doAnexo.anexo_nome : "",
      anexo_caminho: i === 0 ? (doAnexo.anexo_caminho || null) : null,
    }));
  };

  const handleSave = async () => {
    if (!categoria) { setErro("A classificação é obrigatória."); return; }
    if (!empresa)   { setErro("Seleciona a empresa."); return; }
    // Nos projetos HDG é a SUBCATEGORIA que é a linha do fluxo. Sem ela a
    // fatura entra classificada só pelo bloco e nunca encontra a sua linha.
    if (usaSubcategoria(empresa) && !subcategoria) {
      setErro("Nos projetos HDG a subcategoria é obrigatória: é ela a linha do fluxo."); return; }
    if (parcelado) {
      if (parcelasArr.length < 2) { setErro("Para parcelado, indica pelo menos 2 parcelas."); return; }
      if (parcelasArr.some(p => !p.data)) { setErro("Todas as parcelas precisam de data."); return; }
      if (parcelasArr.some(p => !(parseFloat(p.valor) > 0))) { setErro("Todas as parcelas precisam de valor > 0."); return; }
    }

    setErro("");
    setSaving(true);
    try {
      // ── O ficheiro vai para o balde antes das linhas ───────────────────
      // Com o id decidido aqui, o caminho já entra na linha e grava-se uma
      // vez só. Se o envio falhar, para-se: uma fatura importada com
      // `anexo_nome` e ficheiro nenhum é pior que uma importação falhada,
      // porque parece completa.
      const baseId = "fat_" + Date.now();
      let anexo = null;
      if (file) {
        const env = await guardarAnexo({ cliente: supabase, tabela: "faturas", id: baseId, ficheiro: file });
        if (!env.ok) { setErro("Não foi possível guardar o ficheiro da fatura: " + env.erro); setSaving(false); return; }
        anexo = { anexo_nome: env.anexo_nome, anexo_caminho: env.anexo_caminho };
      }
      const arr = buildFaturas(baseId, anexo);
      const result = await onSave?.(arr);
      setSaveResult(result || { ok: true, inserted: arr.length, error: "" });
      setStep(2);
    } catch (e) {
      setSaveResult({ ok: false, inserted: 0, error: e?.message || String(e) });
      setStep(2);
    } finally {
      setSaving(false);
    }
  };

  const reset = () => {
    setStep(0); setFile(null); setFileDataURL(""); setErro("");
    setEmpresa(""); setCategoria(""); setProjeto(""); setStatus("Pendente");
    setNFatura(""); setDataFatura(""); setDataVenc(""); setTaxaIva("23"); setDeduzIva(true);
    setFornNome(""); setFornNif(""); setFornEmail(""); setFornIban(""); setFornMorada("");
    setValorBase(""); setValorIva(""); setValorTotal("");
    setDescServico(""); setNotas("");
    setParcelado(false); setParcelasArr([]); setGenN(2); setGenIntervalo("mensal"); setGenDias(30);
    setSaveResult(null);
  };

  // ── Step 0: Upload ────────────────────────────────────────────────────────
  if (step === 0) return (
    <div style={{display:"flex",flexDirection:"column",gap:20}}>
      <div>
        <div style={{fontSize:20,fontWeight:700,color:"#091C2A",fontFamily: "var(--fonte-titulo)",marginBottom:4}}>🧾 Importar Fatura</div>
        <div style={{fontSize:13,color:"#7E8388"}}>Faz upload da fatura — a IA extrai os dados automaticamente. Só precisas classificar.</div>
      </div>

      <div
        onDragOver={e=>{e.preventDefault();setDragging(true);}}
        onDragLeave={()=>setDragging(false)}
        onDrop={e=>{e.preventDefault();setDragging(false);handleFile(e.dataTransfer.files[0]);}}
        onClick={()=>fileRef.current?.click()}
        style={{border:`2px dashed ${dragging?"#091C2A":file?"#1F7A54":"#D8CCBB"}`,borderRadius:16,padding:"52px 24px",textAlign:"center",cursor:"pointer",background:file?"#EFF5F1":"#FBF7F1",transition:"all 0.2s"}}>
        <input ref={fileRef} type="file" accept=".pdf,.png,.jpg,.jpeg" style={{display:"none"}} onChange={e=>handleFile(e.target.files[0])}/>
        {file ? (
          <>
            <div style={{fontSize:40,marginBottom:10}}>✅</div>
            <div style={{fontSize:15,fontWeight:700,color:"#1F7A54"}}>{file.name}</div>
            <div style={{fontSize:12,color:"#9DA2A6",marginTop:4}}>{fmtTamanho(file.size)} · Clica para trocar</div>
          </>
        ) : (
          <>
            <div style={{fontSize:48,marginBottom:14}}>🧾</div>
            <div style={{fontSize:16,fontWeight:700,color:"#091C2A",marginBottom:8}}>Arrasta a fatura aqui</div>
            <div style={{fontSize:13,color:"#9DA2A6",marginBottom:14}}>ou clica para selecionar</div>
            <div style={{display:"flex",gap:8,justifyContent:"center",flexWrap:"wrap"}}>
              {["PDF","PNG","JPG"].map(f=><span key={f} style={{background:"#fff",border:"1px solid #DFD5C8",color:"#7E8388",fontSize:11,padding:"4px 12px",borderRadius:20,fontFamily: "var(--fonte-numero)"}}>{f}</span>)}
            </div>
          </>
        )}
      </div>

      <div style={{background:"#FBF6EC",border:"1px solid #E3CE9F",borderRadius:10,padding:"12px 16px"}}>
        <div style={{fontSize:12,color:"#7A5A22",fontWeight:600,marginBottom:4}}>💡 Dica</div>
        <div style={{fontSize:11,color:"#8A6727",lineHeight:1.7}}>
          A IA lê PDF e imagens de faturas. Apenas <strong>Empresa</strong> e <strong>Classificação</strong> são obrigatórios — o resto é preenchido automaticamente.
        </div>
      </div>

      {erro&&<div style={{background:"#FBEDEB",border:"1px solid #EFCFC9",borderRadius:10,padding:"12px 16px",color:"#A93226",fontSize:13}}>⚠️ {erro}</div>}

      <div style={{display:"flex",justifyContent:"flex-end"}}>
        <button onClick={handleAnalyse} disabled={!file||loading}
          style={{background:file&&!loading?"#091C2A":"#DFD5C8",color:file&&!loading?"#fff":"#9DA2A6",border:"none",padding:"13px 32px",borderRadius:10,fontSize:14,fontWeight:700,cursor:file&&!loading?"pointer":"default",display:"flex",alignItems:"center",gap:10}}>
          {loading?<><span style={{display:"inline-block",width:16,height:16,border:"2px solid #ffffff44",borderTopColor:"#fff",borderRadius:"50%",animation:"spin 0.8s linear infinite"}}/>{loadingMsg}</>:"🤖 Extrair dados com IA →"}
        </button>
      </div>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );

  // ── Step 1: Review ────────────────────────────────────────────────────────
  if (step === 1) return (
    <div style={{display:"flex",flexDirection:"column",gap:20}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
        <div>
          <div style={{fontSize:20,fontWeight:700,color:"#091C2A",fontFamily: "var(--fonte-titulo)",marginBottom:4}}>🧾 Rever & Classificar</div>
          <div style={{fontSize:13,color:"#7E8388"}}>Verifica os dados extraídos e preenche a classificação.</div>
        </div>
        <button onClick={reset} style={{background:"none",border:"1px solid #EFE8DE",padding:"7px 16px",borderRadius:8,fontSize:12,color:"#7E8388",cursor:"pointer"}}>← Novo upload</button>
      </div>

      <div style={{background:"#EFF5F1",border:"1px solid #C9E3D5",borderRadius:10,padding:"12px 16px",display:"flex",alignItems:"center",gap:10}}>
        <span style={{fontSize:20}}>✅</span>
        <div style={{fontSize:13,color:"#1B6A49"}}><strong>Dados extraídos!</strong> Verifica e corrige se necessário. Campos a <span style={{color:"#A8762F"}}>laranja</span> são obrigatórios.</div>
      </div>

      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:20}}>

        {/* Classificação — OBRIGATÓRIO */}
        <div style={{background:"#fff",border:"2px solid #091C2A",borderRadius:14,padding:20,display:"flex",flexDirection:"column",gap:14}}>
          <div style={{fontSize:13,fontWeight:700,color:"#091C2A",display:"flex",alignItems:"center",gap:8}}>
            <span style={{background:"#091C2A",color:"#BAA685",fontSize:10,padding:"2px 8px",borderRadius:4,fontFamily: "var(--fonte-numero)"}}>OBRIGATÓRIO</span>
            Classificação
          </div>

          <div style={fieldWrap}>
            <label style={reqLabelStyle}>Empresa *</label>
            {/* Mudar de empresa limpa a classificação: os planos de contas são
                diferentes, e uma categoria LPX escolhida antes de se trocar
                para uma empresa HDG ficava gravada sem existir no plano dela. */}
            <select value={empresa} onChange={e=>{ setEmpresa(e.target.value);
                                                  setCategoria(""); setSubcategoria(""); }}
              style={{...selectStyle,borderColor:!empresa?"#C19A4A":"#EFE8DE"}}>
              <option value="">Selecionar...</option>
              {EMPRESAS_LIST.map(e=><option key={e.id} value={e.id}>{e.nome}</option>)}
            </select>
          </div>

          <div style={fieldWrap}>
            <label style={reqLabelStyle}>Classificação / Categoria *</label>
            {/* O plano de contas é DA EMPRESA. Os projetos HDG classificam por
                categoria + subcategoria, e a subcategoria é que é a linha do
                fluxo operacional. Aqui oferecia-se a lista global, igual para
                todas: escolhia-se "Obra" numa empresa cujo plano fala de
                "Obras > Gastos com Obras", e a fatura entrava fora do plano. */}
            <select value={categoria}
              onChange={e=>{ setCategoria(e.target.value); setSubcategoria(""); }}
              style={{...selectStyle,borderColor:!categoria?"#C19A4A":"#EFE8DE"}}>
              <option value="">Selecionar...</option>
              {opcoesCategoria.map(c=><option key={c}>{c}</option>)}
            </select>
            {empresa && (
              <span style={{fontSize:10,color:"#9DA2A6"}}>
                plano de contas de {EMPRESAS_LIST.find(e=>e.id===empresa)?.nome||empresa}
              </span>
            )}
          </div>

          {usaSubcategoria(empresa) && (
            <div style={fieldWrap}>
              <label style={reqLabelStyle}>Subcategoria *</label>
              <select value={subcategoria} onChange={e=>setSubcategoria(e.target.value)}
                disabled={!categoria}
                title={categoria ? "A linha do fluxo operacional" : "Escolhe primeiro a categoria"}
                style={{...selectStyle,
                        background: categoria ? undefined : "#F2EDE5",
                        borderColor: categoria && !subcategoria ? "#C19A4A" : "#EFE8DE"}}>
                <option value="">{categoria ? "Selecionar..." : "— escolhe a categoria —"}</option>
                {comOValorAtual(subcategoriasDa(empresa, categoria), subcategoria)
                  .map(o=><option key={o}>{o}</option>)}
              </select>
              <span style={{fontSize:10,color:"#9DA2A6"}}>
                é a subcategoria que é a linha do fluxo nos projetos HDG
              </span>
            </div>
          )}

          <div style={fieldWrap}>
            <label style={labelStyle}>Projeto</label>
            <input
              type="text"
              value={projeto}
              onChange={e=>setProjeto(e.target.value)}
              style={inputStyle}
              placeholder="ex: nome do projeto"
            />
          </div>

          <div style={fieldWrap}>
            <label style={labelStyle}>Status</label>
            <select value={status} onChange={e=>setStatus(e.target.value)} style={selectStyle}>
              {STATUS_LIST.map(s=><option key={s}>{s}</option>)}
            </select>
          </div>
        </div>

        {/* Dados da Fatura — IA extraiu */}
        <div style={{background:"#fff",border:"1px solid #E7DED2",borderRadius:14,padding:20,display:"flex",flexDirection:"column",gap:14}}>
          <div style={{fontSize:13,fontWeight:700,color:"#091C2A",display:"flex",alignItems:"center",gap:8}}>
            <span style={{background:"#EFF5F1",color:"#1F7A54",fontSize:10,padding:"2px 8px",borderRadius:4,fontFamily: "var(--fonte-numero)",border:"1px solid #C9E3D5"}}>IA EXTRAIU</span>
            Dados da Fatura
          </div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
            <div style={fieldWrap}>
              <label style={labelStyle}>Nº Fatura</label>
              <input type="text" value={nFatura} onChange={e=>setNFatura(e.target.value)} style={inputStyle}/>
            </div>
            <div style={fieldWrap}>
              <label style={labelStyle}>Data da Fatura</label>
              <input type="date" value={dataFatura} onChange={e=>setDataFatura(e.target.value)} style={inputStyle}/>
            </div>
            <div style={fieldWrap}>
              <label style={labelStyle}>Data de Vencimento</label>
              <input type="date" value={dataVenc} onChange={e=>setDataVenc(e.target.value)} style={inputStyle}/>
            </div>
          </div>

          {/* IVA: deduz ou não, e a que taxa. É isto que alimenta a aba IVA. */}
          <div style={{borderTop:"1px solid #E7DED2",paddingTop:14,display:"flex",flexDirection:"column",gap:10}}>
            <label style={{display:"flex",alignItems:"center",gap:9,cursor:"pointer",userSelect:"none"}}>
              <input type="checkbox" checked={deduzIva} onChange={e=>setDeduzIva(e.target.checked)}
                style={{width:16,height:16,cursor:"pointer",accentColor:"#091C2A"}}/>
              <span style={{fontSize:13,fontWeight:600,color:"#091C2A"}}>Este pagamento deduz IVA</span>
            </label>
            <div style={{fontSize:11,color:"#8E9398",lineHeight:1.5,marginTop:-4,marginLeft:25}}>
              {deduzIva
                ? "O IVA desta fatura entra no apuramento trimestral, a abater."
                : "Impostos e taxas da AT, seguros, portagens, capital de empréstimos — a fatura entra no Contas a Pagar, mas fica fora do apuramento do IVA."}
            </div>

            {deduzIva && (
              <div>
                <label style={{...labelStyle,marginBottom:6,display:"block"}}>Taxa de IVA</label>
                <div style={{display:"flex",gap:6}}>
                  {TAXAS_IVA.map(t=>(
                    <button key={t.taxa} type="button" title={t.nota}
                      onClick={()=>{
                        setTaxaIva(String(t.taxa));
                        // Recalcula base e IVA a partir do total: é o número
                        // de que temos a certeza. Sem total, não mexe.
                        const tot = parseFloat(valorTotal);
                        if (tot > 0) {
                          const d = decomporPorTaxa(tot, t.taxa);
                          setValorBase(String(d.base));
                          setValorIva(String(d.iva));
                        }
                      }}
                      style={{flex:1,background:String(taxaIva)===String(t.taxa)?"#091C2A":"#F9F5EF",
                              color:String(taxaIva)===String(t.taxa)?"#fff":"#4A5055",
                              border:"1px solid "+(String(taxaIva)===String(t.taxa)?"#091C2A":"#E3D9CC"),
                              borderRadius:8,padding:"9px 4px",cursor:"pointer",fontWeight:700,fontSize:13}}>
                      {t.rotulo}
                      <div style={{fontSize:9,fontWeight:400,marginTop:2,
                                   color:String(taxaIva)===String(t.taxa)?"#A7AFB8":"#9DA2A6"}}>{t.nota}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Fornecedor */}
        <div style={{background:"#fff",border:"1px solid #E7DED2",borderRadius:14,padding:20}}>
          <div style={{fontSize:13,fontWeight:700,color:"#091C2A",marginBottom:14}}>🏢 Fornecedor</div>
          <div style={{display:"flex",flexDirection:"column",gap:10}}>
            <div style={fieldWrap}>
              <label style={labelStyle}>Nome</label>
              <input type="text" value={fornNome} onChange={e=>setFornNome(e.target.value)} style={inputStyle}/>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
              <div style={fieldWrap}>
                <label style={labelStyle}>NIF</label>
                <input type="text" value={fornNif} onChange={e=>setFornNif(e.target.value)} style={inputStyle}/>
              </div>
              <div style={fieldWrap}>
                <label style={labelStyle}>Email</label>
                <input type="email" value={fornEmail} onChange={e=>setFornEmail(e.target.value)} style={inputStyle}/>
              </div>
            </div>
            <div style={fieldWrap}>
              <label style={labelStyle}>IBAN</label>
              <input type="text" value={fornIban} onChange={e=>setFornIban(e.target.value)} style={inputStyle}/>
            </div>
            <div style={fieldWrap}>
              <label style={labelStyle}>Morada</label>
              <input type="text" value={fornMorada} onChange={e=>setFornMorada(e.target.value)} style={inputStyle}/>
            </div>
          </div>
        </div>

        {/* Valores */}
        <div style={{background:"#fff",border:"1px solid #E7DED2",borderRadius:14,padding:20}}>
          <div style={{fontSize:13,fontWeight:700,color:"#091C2A",marginBottom:14}}>💰 Valores</div>
          <div style={{display:"flex",flexDirection:"column",gap:10}}>
            <div style={fieldWrap}>
              <label style={labelStyle}>Valor Base (sem IVA)</label>
              <input type="number" value={valorBase} onChange={e=>setValorBase(e.target.value)}
                disabled={!deduzIva} style={{...inputStyle,...(deduzIva?{}:{color:"#B2B6B9",background:"#FBF7F1"})}}/>
            </div>
            <div style={fieldWrap}>
              <label style={labelStyle}>IVA</label>
              <input type="number" value={valorIva} onChange={e=>setValorIva(e.target.value)}
                disabled={!deduzIva} style={{...inputStyle,...(deduzIva?{}:{color:"#B2B6B9",background:"#FBF7F1"})}}/>
            </div>
            <div style={{height:1,background:"#E7DED2",margin:"4px 0"}}/>
            <div style={fieldWrap}>
              <label style={{...labelStyle,color:"#091C2A",fontWeight:700}}>Total a Pagar *</label>
              <input type="number" value={valorTotal} style={{...inputStyle,fontWeight:700,fontSize:15}}
                onChange={e=>{
                  const v = e.target.value;
                  setValorTotal(v);
                  // O total manda: se há taxa escolhida, base e IVA seguem-no.
                  const tot = parseFloat(v), tx = parseFloat(taxaIva);
                  if (deduzIva && tot > 0 && Number.isFinite(tx)) {
                    const d = decomporPorTaxa(tot, tx);
                    setValorBase(String(d.base));
                    setValorIva(String(d.iva));
                  }
                }}/>
            </div>
            {deduzIva && (() => {
              // Base + IVA tem de dar o total. Quando não dá, quase sempre é a
              // IA a ler mal uma das três — vale a pena dizer antes de gravar.
              const b = parseFloat(valorBase), i = parseFloat(valorIva), t = parseFloat(valorTotal);
              if (!(t > 0) || !Number.isFinite(b) || !Number.isFinite(i)) return null;
              const dif = Math.round((b + i - t) * 100) / 100;
              if (Math.abs(dif) <= 0.02) return null;
              return (
                <div style={{background:"#FBF6EC",border:"1px solid #E3CE9F",borderRadius:9,
                             padding:"9px 12px",fontSize:11,color:"#7A5A22",lineHeight:1.5}}>
                  Base + IVA dá {fmt(b+i)}, mas o total é {fmt(t)} ({dif>0?"+":""}{fmt(dif)}).
                  Confere os três valores — ou carrega outra vez na taxa para os recalcular a partir do total.
                </div>
              );
            })()}
            {valorTotal&&(
              <div style={{background:"#FAF6F0",borderRadius:10,padding:"10px 14px",textAlign:"center"}}>
                <div style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)",marginBottom:3}}>TOTAL</div>
                <div style={{fontSize:22,fontWeight:800,color:"#091C2A",fontFamily: "var(--fonte-numero)"}}>{fmt(parseFloat(valorTotal))}</div>
              </div>
            )}
          </div>
        </div>

        {/* Pagamento Parcelado */}
        <div style={{background:"#fff",border:`2px solid ${parcelado?"#091C2A":"#E7DED2"}`,borderRadius:14,padding:20,gridColumn:"1/-1",transition:"border-color 0.15s"}}>
          <label style={{display:"flex",alignItems:"center",gap:10,cursor:"pointer",userSelect:"none"}}>
            <input type="checkbox" checked={parcelado} onChange={e=>{
              setParcelado(e.target.checked);
              if (e.target.checked && parcelasArr.length === 0) {
                // gera 2 parcelas iguais como ponto de partida
                setTimeout(gerarParcelas, 0);
              }
            }}
              style={{width:18,height:18,accentColor:"#091C2A",cursor:"pointer"}}/>
            <span style={{fontSize:13,fontWeight:700,color:"#091C2A"}}>💳 Pagamento parcelado</span>
            <span style={{fontSize:11,color:"#7E8388"}}>Cada parcela é uma linha independente em Contas a Pagar e Fluxo Futuro.</span>
          </label>

          {parcelado && (
            <div style={{marginTop:16,display:"flex",flexDirection:"column",gap:14}}>
              {/* Gerador automático */}
              <div style={{background:"#FAF6F0",borderRadius:10,padding:12,display:"flex",flexWrap:"wrap",alignItems:"flex-end",gap:10}}>
                <div style={{fontSize:11,color:"#5C6166",fontFamily: "var(--fonte-numero)",flexBasis:"100%",marginBottom:4}}>
                  🪄 GERAR AUTOMATICAMENTE (depois podes editar tudo abaixo)
                </div>
                <div style={fieldWrap}>
                  <label style={labelStyle}>Nº parcelas</label>
                  <input type="number" min={2} max={60} value={genN}
                    onChange={e=>setGenN(parseInt(e.target.value)||2)} style={{...inputStyle,width:80}}/>
                </div>
                <div style={fieldWrap}>
                  <label style={labelStyle}>Intervalo</label>
                  <select value={genIntervalo} onChange={e=>setGenIntervalo(e.target.value)} style={{...selectStyle,width:160}}>
                    <option value="mensal">Mensal</option>
                    <option value="quinzenal">Quinzenal (15d)</option>
                    <option value="semanal">Semanal (7d)</option>
                    <option value="personalizado">Personalizado…</option>
                  </select>
                </div>
                {genIntervalo === "personalizado" && (
                  <div style={fieldWrap}>
                    <label style={labelStyle}>Dias</label>
                    <input type="number" min={1} value={genDias}
                      onChange={e=>setGenDias(parseInt(e.target.value)||30)} style={{...inputStyle,width:80}}/>
                  </div>
                )}
                <button onClick={gerarParcelas} type="button"
                  style={{background:"#091C2A",color:"#fff",border:"none",padding:"9px 16px",borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer"}}>
                  ⚡ Gerar / Refazer
                </button>
              </div>

              {/* Tabela editável */}
              {parcelasArr.length > 0 && (
                <div style={{border:"1px solid #E3D9CC",borderRadius:10,overflow:"hidden"}}>
                  <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}>
                    <thead>
                      <tr style={{background:"#FAF6F0"}}>
                        <th style={{padding:"10px 8px",textAlign:"left",color:"#7E8388",fontWeight:600,fontFamily: "var(--fonte-numero)",fontSize:10,letterSpacing:0.5,width:50}}>#</th>
                        <th style={{padding:"10px 8px",textAlign:"left",color:"#7E8388",fontWeight:600,fontFamily: "var(--fonte-numero)",fontSize:10,letterSpacing:0.5}}>Data vencimento</th>
                        <th style={{padding:"10px 8px",textAlign:"right",color:"#7E8388",fontWeight:600,fontFamily: "var(--fonte-numero)",fontSize:10,letterSpacing:0.5}}>Valor</th>
                        <th style={{padding:"10px 8px",textAlign:"left",color:"#7E8388",fontWeight:600,fontFamily: "var(--fonte-numero)",fontSize:10,letterSpacing:0.5}}>Observação</th>
                        <th style={{width:40}}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {parcelasArr.map((p, i) => (
                        <tr key={i} style={{borderTop:i>0?"1px solid #E7DED2":"none"}}>
                          <td style={{padding:"6px 8px",color:"#7E8388",fontFamily: "var(--fonte-numero)"}}>{i+1}/{parcelasArr.length}</td>
                          <td style={{padding:"6px 8px"}}>
                            <input type="date" value={p.data}
                              onChange={e=>updateParcela(i, {data: e.target.value})}
                              style={{...inputStyle,padding:"6px 8px",fontSize:12}}/>
                          </td>
                          <td style={{padding:"6px 8px"}}>
                            <input type="number" step="0.01" value={p.valor}
                              onChange={e=>updateParcela(i, {valor: e.target.value})}
                              style={{...inputStyle,padding:"6px 8px",fontSize:12,textAlign:"right",fontWeight:700,fontFamily: "var(--fonte-numero)"}}/>
                          </td>
                          <td style={{padding:"6px 8px"}}>
                            <input type="text" value={p.obs} placeholder="ex: 30% adiantado, 40% à entrega…"
                              onChange={e=>updateParcela(i, {obs: e.target.value})}
                              style={{...inputStyle,padding:"6px 8px",fontSize:12}}/>
                          </td>
                          <td style={{padding:"6px 8px",textAlign:"center"}}>
                            <button onClick={()=>removeParcela(i)} type="button"
                              style={{background:"#FBEDEB",border:"1px solid #EFCFC9",color:"#A93226",padding:"4px 8px",borderRadius:6,fontSize:11,cursor:"pointer"}}>✕</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr style={{background:"#FBF7F1",borderTop:"2px solid #E3D9CC"}}>
                        <td colSpan={2} style={{padding:"10px 8px",fontSize:11,color:"#7E8388",fontFamily: "var(--fonte-numero)"}}>
                          Σ {parcelasArr.length} parcela(s)
                          {parseFloat(valorTotal) > 0 && Math.abs(totalParcelas - parseFloat(valorTotal)) > 0.01 && (
                            <span style={{color:"#A93226",marginLeft:8}}>
                              · diferença vs total fatura: {fmt(totalParcelas - parseFloat(valorTotal))}
                            </span>
                          )}
                        </td>
                        <td style={{padding:"10px 8px",textAlign:"right",fontWeight:800,fontFamily: "var(--fonte-numero)",color:"#091C2A"}}>{fmt(totalParcelas)}</td>
                        <td colSpan={2}></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              <button onClick={addParcela} type="button"
                style={{alignSelf:"flex-start",background:"none",border:"1px dashed #BAA685",color:"#BAA685",padding:"8px 16px",borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer"}}>
                + Adicionar parcela
              </button>
            </div>
          )}
        </div>

        {/* Descrição & Notas */}
        <div style={{background:"#fff",border:"1px solid #E7DED2",borderRadius:14,padding:20,gridColumn:"1/-1"}}>
          <div style={{fontSize:13,fontWeight:700,color:"#091C2A",marginBottom:14}}>📝 Descrição & Notas</div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
            <div style={fieldWrap}>
              <label style={labelStyle}>Descrição do Serviço</label>
              <textarea value={descServico} onChange={e=>setDescServico(e.target.value)} rows={3}
                style={{...inputStyle,resize:"vertical",fontFamily:"inherit"}}/>
            </div>
            <div style={fieldWrap}>
              <label style={labelStyle}>Notas Internas</label>
              <textarea value={notas} onChange={e=>setNotas(e.target.value)} rows={3}
                style={{...inputStyle,resize:"vertical",fontFamily:"inherit"}}/>
            </div>
          </div>
        </div>

        {/* Preview do ficheiro */}
        {fileDataURL && (
          <div style={{background:"#fff",border:"1px solid #E7DED2",borderRadius:14,padding:20,gridColumn:"1/-1"}}>
            <div style={{fontSize:13,fontWeight:700,color:"#091C2A",marginBottom:12}}>📎 Documento Anexado — {file?.name}</div>
            {ehPdf(file?.name, fileDataURL)
              ? <iframe src={fileDataURL} style={{width:"100%",height:400,border:"none",borderRadius:8}}/>
              : <img src={fileDataURL} alt="Fatura" style={{maxWidth:"100%",maxHeight:400,objectFit:"contain",borderRadius:8}}/>
            }
          </div>
        )}
      </div>

      {erro&&<div style={{background:"#FBEDEB",border:"1px solid #EFCFC9",borderRadius:10,padding:"12px 16px",color:"#A93226",fontSize:13}}>⚠️ {erro}</div>}

      <div style={{display:"flex",justifyContent:"space-between"}}>
        <button onClick={reset} disabled={saving} style={{background:"none",border:"1px solid #EFE8DE",padding:"12px 24px",borderRadius:10,fontSize:14,color:"#7E8388",cursor:saving?"default":"pointer"}}>← Voltar</button>
        <button onClick={handleSave} disabled={saving} style={{background:saving?"#B2B6B9":"#091C2A",color:"#fff",border:"none",padding:"12px 36px",borderRadius:10,fontSize:14,fontWeight:700,cursor:saving?"default":"pointer"}}>
          {saving ? "⏳ A guardar..." : (parcelado ? `💾 Guardar ${parcelasArr.length} parcelas em Contas a Pagar` : "💾 Guardar & Adicionar a Contas a Pagar")}
        </button>
      </div>
    </div>
  );

  // ── Step 2: Done ────────────────────────────────────────────────────────────
  const r = saveResult || { ok: true, inserted: 1, error: "" };
  return (
    <div style={{textAlign:"center",padding:"60px 0"}}>
      <div style={{fontSize:64,marginBottom:20}}>{r.ok ? "✅" : "⚠️"}</div>
      <div style={{fontSize:22,fontWeight:700,color:r.ok?"#091C2A":"#8E2A20",fontFamily: "var(--fonte-titulo)",marginBottom:8}}>
        {r.ok ? (r.inserted > 1 ? `${r.inserted} parcelas guardadas!` : "Fatura guardada!") : "Erro a guardar"}
      </div>
      <div style={{fontSize:14,color:"#7E8388",marginBottom:12}}>
        <strong>{fornNome||"Fornecedor"}</strong> · {fmt(parcelado ? totalParcelas : (parseFloat(valorTotal)||0))}
      </div>
      <div style={{display:"inline-block",background:"#EDF1F5",color:"#2C4A63",fontSize:13,padding:"4px 16px",borderRadius:20,fontFamily: "var(--fonte-numero)",marginBottom:r.error?16:32}}>
        {categoria} · {EMPRESAS_LIST.find(e=>e.id===empresa)?.nome||empresa}
      </div>
      {r.error ? (
        <div style={{background:"#FBEDEB",border:"1px solid #EFCFC9",color:"#8E2A20",padding:"12px 16px",borderRadius:10,fontSize:12,fontFamily: "var(--fonte-numero)",marginBottom:24,maxWidth:700,marginLeft:"auto",marginRight:"auto",textAlign:"left"}}>
          {r.error}
        </div>
      ) : (
        <div style={{fontSize:13,color:"#1F7A54",marginBottom:24}}>✓ {r.inserted > 1 ? `${r.inserted} parcelas adicionadas` : "Adicionada"} às Contas a Pagar</div>
      )}
      <button onClick={reset} style={{background:"#091C2A",color:"#fff",border:"none",padding:"12px 28px",borderRadius:10,fontSize:14,fontWeight:700,cursor:"pointer"}}>
        + Importar outra fatura
      </button>
    </div>
  );
}
