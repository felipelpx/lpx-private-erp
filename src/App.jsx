import React, { useState, useEffect, useMemo, useRef } from "react";
import CelulaObs from "./CelulaObs.jsx";
import ImportarExtrato from "./ImportarExtrato.jsx";
import ImportarFatura from "./ImportarFatura.jsx";
import FluxoRealizado from "./FluxoRealizado.jsx";
import FluxoFuturo from "./FluxoFuturo.jsx";
import ExtratosView from "./ExtratosView.jsx";
import { useAuth, useContas, useFaturas, usePagamentosExtras, useOrcamento, useMovimentosCounts, useProfiles, useQuestionamentos, lerAnexo, lerMovimentosParaConciliar } from "./hooks.js";
import { supabase } from "./supabase.js";
import { guardarAnexo, fonteDoAnexo, ehPdf, ehImagem } from "./anexos.js";
import MigrarAnexos from "./MigrarAnexos.jsx";
import ComercialView from "./ComercialView.jsx";
import PagamentosView from "./PagamentosView.jsx";
import { CATEGORIAS_FATURA } from "./categorias.js";
import RateioFatura from "./RateioFatura.jsx";
import { conferirRateio, rateioParaGravar, temRateio, partesDaFatura } from "./rateio.js";
import { escreverTolerante, semCaracteresInvalidos } from "./escrita.js";
import { categoriasDeFatura } from "./rubricas.js";
import { usaSubcategoria, subcategoriasDa, comOValorAtual } from "./categoriasEmpresa.js";
import { EMPRESAS as EMPRESAS_ALL, BANCO_COLORS as BANCO_COLORS_CFG, GRUPOS, GRUPOS_INFO, rotuloBanco } from "./empresas.js";
const EMPRESAS = EMPRESAS_ALL;
import FotosView from "./FotosView.jsx";
import IRView from "./IRView.jsx";
import ContasReceber from "./ContasReceber.jsx";
import Questoes, { porLer } from "./Questoes.jsx";
import IVAView from "./IVAView.jsx";
import { STATUS_FATURA, STATUS_STYLES, statusFatura, faturaPaga, faturaAtrasada, faturaVencida, podeMarcarPaga, faturaTemAnexo } from "./status.js";
import AnexoLinha from "./AnexoLinha.jsx";
import LigarMovimento from "./LigarMovimento.jsx";
import VerDocumento from "./VerDocumento.jsx";
import { movimentosJaLigados } from "./conciliacao.js";
import { ordenar, proximaOrdem, seta, TIPOS } from "./ordenarTabela.js";
import { temFunding, pctFunding, valorFunding, ERRO_SEM_COLUNAS, faltamColunas } from "./funding.js";
import { TAXAS_IVA, decomporPorTaxa } from "./iva.js";
import FiltroMulti from "./FiltroMulti.jsx";
import { passaNoFiltro, comparaStatus, limparEscolhasMortas } from "./filtros.js";

// Filtros do Contas a Pagar: "Pendente atrasado" e "Pendente em dia" juntam-se
// num só botão "Pendente". Cada linha continua a mostrar se está em atraso.
const STATUS_FILTRO = (() => {
  const l = [];
  STATUS_FATURA.forEach(s => {
    const x = s.startsWith("Pendente") ? "Pendente" : s;
    if (!l.includes(x)) l.push(x);
  });
  return l;
})();
import { BRAND, VERSAO, COR, FONTE, RAIO, SOMBRA } from "./brand.js";
import Logo from "./Logo.jsx";
import CaixaUnicoView from "./CaixaUnicoView.jsx";
import { fmtEUR, fmtCompacto, fmtPct, fmtInt, fmtData } from "./formato.js";

const ROLE_LABELS = { admin: "Administrador", gestor: "Gestor", viewer: "Visualizador", investidor: "Investidor" };
const ROLE_COLORS = { admin: "#A93226", gestor: "#1F3A52", viewer: "#1F7A54", investidor: "#5A4A7A" };

// ─── EMPRESAS ────────────────────────────────────────────────────────────────
// A lista de empresas e contas vive em ./empresas.js (fonte única de verdade).


// ─── CONTAS A PAGAR ───────────────────────────────────────────────────────────
const TIPO_PROJETO = ["Residencial","Comercial","Misto","Terreno","Remodelação","CSC"];
// Estados da fatura: fonte única em status.js (igual ao ERP da Rio Capital)
const INITIAL_FATURAS = [];

// ─── HELPERS ──────────────────────────────────────────────────────────────────
const fmt = (v) => fmtEUR(v);
const fmtK = (v) => fmtCompacto(v);
// Formata "2026-04-30" → "30-04-2026". Se vier inválido, devolve string original.
const fmtDate = (s) => {
  if (!s || typeof s !== "string" || s.length < 10) return s || "";
  const m = s.substring(0,10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : s;
};
const pct = (r,o) => (!o||o===0) ? null : ((r/o)*100);

const BANCO_COLORS = { ...BANCO_COLORS_CFG, "Millennium":"#e84393","BNI":"#0057b7","NovoBanco":"#ff6200","Banco Invest":"#1e3a6e","Eurobic":"#e74c3c" };

const GRUPO_COLORS = { receita:"#1F7A54", capex:"#A93226", obra:"#96702A", opex:"#5A4A7A", resultado:"#0891b2" };

// ─── UI ATOMS ────────────────────────────────────────────────────────────────
const Chip = ({text,color}) => <span style={{background:color+"18",color,border:`1px solid ${color}33`,fontSize:10,padding:"2px 8px",borderRadius:4,fontFamily: "var(--fonte-numero)",fontWeight:500,whiteSpace:"nowrap"}}>{text}</span>;
const StatusPill = ({status}) => { const s=STATUS_STYLES[status]||{}; return <span style={{background:s.bg,color:s.text,border:`1px solid ${s.border}`,fontSize:11,padding:"3px 11px",borderRadius:20,fontFamily: "var(--fonte-numero)",fontWeight:500}}>{status}</span>; };
const BancoChip = ({banco}) => <Chip text={banco} color={BANCO_COLORS[banco]||"#7E8388"} />;
const Card = ({children,style={}}) => <div style={{background:"#fff",border:"1px solid #E7DED2",borderRadius:14,padding:20,...style}}>{children}</div>;
const SectionTitle = ({children}) => <div style={{fontSize:15,fontWeight:700,color:"#091C2A",fontFamily: "var(--fonte-titulo)",marginBottom:14}}>{children}</div>;

// ─── LOGIN ────────────────────────────────────────────────────────────────────
export function Login({onLogin}) {
  const [email,setEmail]=useState("");
  const [senha,setSenha]=useState("");
  const [erro,setErro]=useState("");
  const [loading,setLoading]=useState(false);

  // Distingue falha de credenciais de falha de ligação — uma mensagem genérica
  // faz perder tempo a mexer em passwords quando o problema é a configuração.
  const submit = async () => {
    setLoading(true); setErro("");
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password: senha });
      if (!error) return;

      const msg = (error.message || "").toLowerCase();
      if (msg.includes("invalid login credentials")) {
        setErro("Email ou senha incorretos");
      } else if (msg.includes("email not confirmed")) {
        setErro("Utilizador por confirmar. No Supabase, cria-o com 'Auto Confirm User' ligado.");
      } else if (msg.includes("failed to fetch") || msg.includes("networkerror") || error.status === 0) {
        setErro("Sem ligação à base de dados. Faltam as variáveis VITE_SUPABASE_* no Netlify, ou é preciso 'Clear cache and deploy site'.");
      } else if (error.status === 401 || msg.includes("api key")) {
        setErro("Chave do Supabase inválida. Confirma a VITE_SUPABASE_ANON_KEY (anon public, não service_role).");
      } else {
        setErro(`${error.message || "Erro desconhecido"}${error.status ? ` [${error.status}]` : ""}`);
      }
    } catch (e) {
      setErro(`Falha de ligação: ${e?.message || e}. Verifica as variáveis de ambiente no Netlify.`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{minHeight:"100vh",background:COR.navy,display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
      <div style={{background:COR.creme,borderRadius:RAIO.grande,padding:"52px 48px",width:420,maxWidth:"100%",boxShadow:SOMBRA.modal}}>
        <div style={{textAlign:"center",marginBottom:40}}>
          <Logo altura={40} cor={COR.ouro} estilo={{margin:"0 auto"}}/>
          <div style={{fontSize:9.5,color:COR.textoTenue,marginTop:18,letterSpacing:"0.22em",fontFamily:FONTE.texto,fontWeight:500}}>{BRAND.subtitulo}</div>
        </div>

        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          <div>
            <label style={{fontSize:11,color:"#9DA2A6",textTransform:"uppercase",letterSpacing:"0.07em",fontFamily: "var(--fonte-numero)"}}>Email</label>
            <input value={email} onChange={e=>setEmail(e.target.value)} onKeyDown={e=>e.key==="Enter"&&submit()} type="email"
              style={{display:"block",width:"100%",marginTop:5,background:"#F9F5EF",border:"1px solid #EFE8DE",borderRadius:10,padding:"12px 14px",fontSize:14,color:"#23292D",outline:"none",boxSizing:"border-box"}}/>
          </div>
          <div>
            <label style={{fontSize:11,color:"#9DA2A6",textTransform:"uppercase",letterSpacing:"0.07em",fontFamily: "var(--fonte-numero)"}}>Senha</label>
            <input value={senha} onChange={e=>setSenha(e.target.value)} onKeyDown={e=>e.key==="Enter"&&submit()} type="password"
              style={{display:"block",width:"100%",marginTop:5,background:"#F9F5EF",border:"1px solid #EFE8DE",borderRadius:10,padding:"12px 14px",fontSize:14,color:"#23292D",outline:"none",boxSizing:"border-box"}}/>
          </div>
          {erro&&<div style={{fontSize:12,color:"#A93226",background:"#FBEDEB",padding:"8px 12px",borderRadius:8,textAlign:"center"}}>{erro}</div>}
          <button onClick={submit} disabled={loading}
            style={{background:COR.navy,color:COR.creme,border:"none",padding:"15px",borderRadius:RAIO.medio,fontSize:13,fontWeight:500,letterSpacing:"0.06em",cursor:"pointer",marginTop:8,opacity:loading?0.6:1}}>
            {loading?"A entrar...":"Entrar"}
          </button>
          <div style={{fontSize:9,color:"#D8CCBB",textAlign:"center",fontFamily: "var(--fonte-numero)",marginTop:6}}>
            {(() => {
              const u = supabase?.supabaseUrl || "";
              if (!u || u.includes("SUBSTITUIR")) return "⚠ Supabase por configurar";
              try { return new URL(u).hostname.split(".")[0]; } catch { return ""; }
            })()}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── REAL x ORCADO ────────────────────────────────────────────────────────────
// ─── EXTRATO TABLE ────────────────────────────────────────────────────────────
function ExtratoTable({movimentos}) {
  const [desc,setDesc]=useState("");
  const [cat,setCat]=useState("");
  const [ano,setAno]=useState("Todos");
  const [perPage,setPerPage]=useState(10);
  const [page,setPage]=useState(1);

  const anos = useMemo(()=>["Todos",...[...new Set(movimentos.map(m=>m.data_str?.substring(0,4)).filter(Boolean))].sort().reverse()],[movimentos]);
  const cats = useMemo(()=>["Todos",...[...new Set(movimentos.map(m=>m.categoria).filter(Boolean))].sort()],[movimentos]);

  const filtered = useMemo(()=>movimentos.filter(m=>
    (!desc||m.movimento?.toLowerCase().includes(desc.toLowerCase()))&&
    (cat==="Todos"||m.categoria===cat)&&
    (ano==="Todos"||m.data_str?.startsWith(ano))
  ),[movimentos,desc,cat,ano]);

  const totalPages = Math.max(1,Math.ceil(filtered.length/perPage));
  const slice = filtered.slice((page-1)*perPage,page*perPage);
  const totalPeriodo = filtered.reduce((s,m)=>s+(m.valor||0),0);

  if(movimentos.length===0) return (
    <div style={{textAlign:"center",padding:"36px 0",color:"#C4C7CA"}}>
      <div style={{fontSize:28,marginBottom:8}}>📄</div>
      <div>Nenhum movimento disponível</div>
    </div>
  );

  return (
    <div>
      {/* Summary */}
      <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:10,marginBottom:14}}>
        {[
          {label:"Entradas",value:filtered.filter(m=>m.valor>0).reduce((s,m)=>s+m.valor,0),color:"#1F7A54"},
          {label:"Saídas",  value:filtered.filter(m=>m.valor<0).reduce((s,m)=>s+m.valor,0),color:"#A93226"},
          {label:"Saldo período",value:totalPeriodo,color:totalPeriodo>=0?"#1F7A54":"#A93226"},
        ].map((k,i)=>(
          <div key={i} style={{background:"#FAF6F0",borderRadius:8,padding:"10px 14px"}}>
            <div style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)",textTransform:"uppercase"}}>{k.label}</div>
            <div style={{fontSize:15,fontWeight:700,color:k.color,fontFamily: "var(--fonte-numero)"}}>{fmt(k.value)}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div style={{display:"flex",gap:8,marginBottom:12,flexWrap:"wrap"}}>
        <input value={desc} onChange={e=>{setDesc(e.target.value);setPage(1);}} placeholder="Filtrar descrição..."
          style={{flex:2,minWidth:140,background:"#F9F5EF",border:"1px solid #EFE8DE",borderRadius:8,padding:"7px 12px",fontSize:12,outline:"none"}}/>
        <select value={cat} onChange={e=>{setCat(e.target.value);setPage(1);}}
          style={{flex:1,minWidth:120,background:"#F9F5EF",border:"1px solid #EFE8DE",borderRadius:8,padding:"7px 12px",fontSize:12,outline:"none"}}>
          {cats.map(c=><option key={c}>{c}</option>)}
        </select>
        <select value={ano} onChange={e=>{setAno(e.target.value);setPage(1);}}
          style={{background:"#F9F5EF",border:"1px solid #EFE8DE",borderRadius:8,padding:"7px 12px",fontSize:12,outline:"none"}}>
          {anos.map(a=><option key={a}>{a}</option>)}
        </select>
      </div>

      <div style={{overflowX:"auto"}}>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}>
          <thead>
            <tr>
              {["Data","Descrição","Valor","Saldo","Categoria","Detalhes"].map(h=>(
                <th key={h} style={{padding:"8px 12px",textAlign:"left",color:"#9DA2A6",fontSize:10,letterSpacing:"0.08em",textTransform:"uppercase",fontFamily: "var(--fonte-numero)",borderBottom:"2px solid #E7DED2",whiteSpace:"nowrap"}}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slice.map((m,i)=>(
              <tr key={i} style={{borderBottom:"1px solid #F9F5EF"}}
                onMouseEnter={e=>e.currentTarget.style.background="#FBF7F1"}
                onMouseLeave={e=>e.currentTarget.style.background=""}>
                <td style={{padding:"9px 12px",color:"#7E8388",fontFamily: "var(--fonte-numero)",whiteSpace:"nowrap"}}>{m.data_str}</td>
                <td style={{padding:"9px 12px",color:"#23292D",maxWidth:220,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{m.movimento}</td>
                <td style={{padding:"9px 12px",fontFamily: "var(--fonte-numero)",fontWeight:600,color:m.valor>=0?"#1F7A54":"#A93226",whiteSpace:"nowrap"}}>
                  {m.valor>=0?"+":""}{fmt(m.valor)}
                </td>
                <td style={{padding:"9px 12px",color:"#4A5055",fontFamily: "var(--fonte-numero)",whiteSpace:"nowrap"}}>{fmt(m.saldo)}</td>
                <td style={{padding:"9px 12px"}}>
                  <span style={{background:"#EDF1F5",color:"#2C4A63",fontSize:10,padding:"2px 8px",borderRadius:4,fontFamily: "var(--fonte-numero)"}}>{m.categoria}</span>
                </td>
                <td style={{padding:"9px 12px",color:"#9DA2A6",fontSize:11,maxWidth:160,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{m.detalhes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"10px 0 0",borderTop:"1px solid #E7DED2",marginTop:6}}>
        <span style={{fontSize:11,color:"#9DA2A6",fontFamily: "var(--fonte-numero)"}}>{filtered.length} registos</span>
        <div style={{display:"flex",alignItems:"center",gap:8}}>
          <select value={perPage} onChange={e=>{setPerPage(+e.target.value);setPage(1);}} style={{background:"#F9F5EF",border:"1px solid #EFE8DE",borderRadius:6,padding:"3px 8px",fontSize:11}}>
            {[10,20,50,100].map(n=><option key={n}>{n}</option>)}
          </select>
          <button onClick={()=>setPage(p=>Math.max(1,p-1))} disabled={page===1} style={{background:"none",border:"1px solid #EFE8DE",borderRadius:6,padding:"3px 8px",fontSize:12,cursor:page===1?"default":"pointer",color:page===1?"#D8CCBB":"#5C6166"}}>‹</button>
          <span style={{fontSize:11,color:"#9DA2A6",fontFamily: "var(--fonte-numero)"}}>Pág. {page}/{totalPages}</span>
          <button onClick={()=>setPage(p=>Math.min(totalPages,p+1))} disabled={page===totalPages} style={{background:"none",border:"1px solid #EFE8DE",borderRadius:6,padding:"3px 8px",fontSize:12,cursor:page===totalPages?"default":"pointer",color:page===totalPages?"#D8CCBB":"#5C6166"}}>›</button>
        </div>
      </div>
    </div>
  );
}

// ─── SALDOS VIEW ─────────────────────────────────────────────────────────────
function SaldosView({extrato, caixaUnico}) {
  const [checked,setChecked]=useState([]);
  const [activeEmp,setActiveEmp]=useState(null);
  const [activeConta,setActiveConta]=useState(null);

  const toggle=(id)=>setChecked(c=>c.includes(id)?c.filter(x=>x!==id):[...c,id]);
  const openEmp=(emp)=>{ if(activeEmp?.id===emp.id){setActiveEmp(null);setActiveConta(null);}else{setActiveEmp(emp);setActiveConta(null);} };

  // Get live saldo from caixaUnico (updated by imports) or fallback to EMPRESAS static
  const getEmpSaldo = (emp) => {
    const cuContas = caixaUnico[emp.id] || [];
    if (cuContas.length > 0) return cuContas.reduce((s,c)=>s+(c.saldo||0),0);
    return emp.contas.reduce((s,c)=>s+(c.saldo||0),0);
  };
  const getContaSaldo = (emp, conta) => {
    const cuContas = caixaUnico[emp.id] || [];
    const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g,"");
    const cu = cuContas.find(c => norm(c.banco) === norm(conta.banco));
    return cu ? cu.saldo : conta.saldo;
  };
  const soma = checked.length>0 ? EMPRESAS.filter(e=>checked.includes(e.id)).reduce((s,e)=>s+getEmpSaldo(e),0) : null;

  return (
    <div style={{display:"flex",flexDirection:"column",gap:20}}>
      {soma!==null&&(
        <div style={{background:"#091C2A",borderRadius:10,padding:"12px 20px",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <span style={{color:"#9DA2A6",fontSize:13}}><strong style={{color:"#fff"}}>{checked.length}</strong> empresa(s) selecionada(s)</span>
          <div style={{display:"flex",alignItems:"center",gap:14}}>
            <span style={{color:"#BAA685",fontSize:20,fontFamily: "var(--fonte-numero)",fontWeight:700}}>Σ {fmt(soma)}</span>
            <button onClick={()=>setChecked([])} style={{background:"#ffffff22",color:"#fff",border:"none",padding:"5px 12px",borderRadius:6,fontSize:11,cursor:"pointer"}}>Limpar</button>
          </div>
        </div>
      )}

      <Card>
        <SectionTitle>Demonstrativo de Saldos Bancários</SectionTitle>
        <div style={{fontSize:12,color:"#9DA2A6",marginBottom:14,marginTop:-8}}>Clique para abrir detalhes · Marque para somar saldos</div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(210px,1fr))",gap:12}}>
          {EMPRESAS.map(emp=>{
            const total=getEmpSaldo(emp);
            const active=activeEmp?.id===emp.id;
            return (
              <div key={emp.id} onClick={()=>openEmp(emp)}
                style={{background:"#fff",border:active?"2px solid #091C2A":"1px solid #E3D9CC",borderRadius:12,padding:"14px 16px",cursor:"pointer",boxShadow:active?"0 4px 20px rgba(0,0,0,0.1)":"0 1px 4px rgba(0,0,0,0.04)",transition:"all 0.15s",position:"relative"}}
                onMouseEnter={e=>{if(!active)e.currentTarget.style.boxShadow="0 4px 16px rgba(0,0,0,0.09)";}}
                onMouseLeave={e=>{if(!active)e.currentTarget.style.boxShadow="0 1px 4px rgba(0,0,0,0.04)";}}>
                <div onClick={e=>{e.stopPropagation();toggle(emp.id);}} style={{position:"absolute",top:10,right:10,width:16,height:16,border:`2px solid ${checked.includes(emp.id)?"#091C2A":"#d0d0d0"}`,borderRadius:4,background:checked.includes(emp.id)?"#091C2A":"#fff",display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer"}}>
                  {checked.includes(emp.id)&&<span style={{color:"#fff",fontSize:10}}>✓</span>}
                </div>
                <div style={{fontSize:13,fontWeight:600,color:"#091C2A",paddingRight:22,marginBottom:2}}>{emp.nome}</div>
                <div style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)",marginBottom:1}}>NIPC: {emp.nipc}</div>
                <div style={{fontSize:10,color:"#C4C7CA",marginBottom:10}}>{emp.projeto}</div>
                <div style={{fontSize:17,fontWeight:700,fontFamily: "var(--fonte-numero)",color:total<0?"#A93226":"#1F7A54",marginBottom:8}}>{fmt(total)}</div>
                <div style={{fontSize:10,color:"#B2B6B9",fontFamily: "var(--fonte-numero)"}}>🏛 {emp.contas.length} conta(s)</div>
              </div>
            );
          })}
        </div>
      </Card>

      {activeEmp&&(
        <Card style={{border:"2px solid #091C2A"}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
            <SectionTitle>Contas Bancárias — {activeEmp.nome}</SectionTitle>
            <button onClick={()=>{setActiveEmp(null);setActiveConta(null);}} style={{background:"none",border:"none",color:"#B2B6B9",cursor:"pointer",fontSize:18}}>✕</button>
          </div>
          {activeEmp.contas.map(conta=>(
            <div key={conta.id} onClick={()=>setActiveConta(activeConta?.id===conta.id?null:conta)}
              style={{background:activeConta?.id===conta.id?"#EDF1F5":"#FBF7F1",border:activeConta?.id===conta.id?"2px solid #2C4A63":"1px solid #E7DED2",borderRadius:10,padding:"12px 16px",cursor:"pointer",marginBottom:8,transition:"all 0.15s"}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <div>
                  <div style={{marginBottom:4}}><BancoChip banco={rotuloBanco(conta.banco)}/></div>
                  <div style={{fontSize:11,color:"#B2B6B9",fontFamily: "var(--fonte-numero)"}}>{conta.iban}</div>
                  <div style={{fontSize:12,color:"#4A5055",marginTop:3}}>Saldo: <strong style={{color:getContaSaldo(activeEmp,conta)<0?"#A93226":"#091C2A"}}>{fmt(getContaSaldo(activeEmp,conta))}</strong></div>
                </div>
                <span style={{color:activeConta?.id===conta.id?"#2C4A63":"#C4C7CA",fontSize:20,transition:"transform 0.2s",transform:activeConta?.id===conta.id?"rotate(90deg)":""}}>›</span>
              </div>
            </div>
          ))}

          {activeConta&&(
            <div style={{background:"#FAF6F0",borderRadius:12,padding:20,marginTop:10}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
                <div>
                  <div style={{fontSize:13,fontWeight:700,color:"#091C2A"}}>Movimentos — {rotuloBanco(activeConta.banco)}</div>
                  <div style={{fontSize:11,color:"#9DA2A6",fontFamily: "var(--fonte-numero)",marginTop:2}}>{activeConta.iban}</div>
                </div>
                <button onClick={()=>setActiveConta(null)} style={{background:"none",border:"none",color:"#B2B6B9",cursor:"pointer",fontSize:16}}>✕</button>
              </div>
              {/* Use full extrato for Modernity/Vistas */}
              <ExtratoTable movimentos={activeConta.projeto==="vistas" ? extrato : []} />
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

// ─── CONTAS A PAGAR ────────────────────────────────────────────────────────────
export function ContasPagar({canEdit, faturas: faturasTodas, setFaturas, addFatura, updateFatura, deleteFatura, EMPRESAS: EMPRESAS_PROP, erroFaturas}) {
  // Um investidor só vê as faturas das empresas que lhe foram atribuídas.
  const EMPRESAS = EMPRESAS_PROP || EMPRESAS_ALL;
  // Uma fatura cuja empresa não corresponda a nenhuma empresa conhecida (ou que
  // ficou sem empresa) continua visível para admin e gestor — de outra forma
  // desaparecia do sistema sem qualquer aviso.
  const podeVerOrfas = canEdit;
  const faturas = EMPRESAS_PROP
    ? faturasTodas.filter(f => {
        if (EMPRESAS_PROP.some(e => e.id === f.empresa)) return true;
        const conhecida = EMPRESAS_ALL.some(e => e.id === f.empresa);
        return podeVerOrfas && !conhecida;   // órfã: empresa vazia ou desconhecida
      })
    : faturasTodas;
  const nOrfas = faturas.filter(f => !EMPRESAS_ALL.some(e => e.id === f.empresa)).length;
  // Quantas faturas o filtro de grupo está a esconder (explica o "sumiço")
  const nEscondidas = (faturasTodas?.length || 0) - faturas.length;

  const [showForm,setShowForm]=useState(false);
  const [editId,setEditId]=useState(null);
  // ── Os filtros escolhem MAIS DO QUE UM ───────────────────────────────────
  // Antes era um estado de cada vez e um projeto de cada vez: "quanto devo de
  // fiscalização nos três projetos do Amadeu?" obrigava a ver o ecrã três
  // vezes e a somar à mão. Agora são listas, e a regra é a de sempre em
  // src/filtros.js: NADA ESCOLHIDO QUER DIZER TUDO.
  //
  // Arranca com o primeiro projeto escolhido, que era o comportamento antigo
  // — abrir no inventário inteiro de todas as empresas não ajuda ninguém.
  const [fStatus,setFStatus]=useState([]);
  const [fEmps,setFEmps]=useState(()=>{
    const primeiro=(EMPRESAS_PROP && EMPRESAS_PROP[0]?.id) || EMPRESAS_ALL[0]?.id;
    return primeiro?[String(primeiro)]:[];
  });
  // Um projeto escolhido que deixe de estar à vista — porque mudou o filtro de
  // grupo lá em cima, ou porque o utilizador perdeu o acesso — ficava preso na
  // seleção: o ecrã aparecia vazio e nada no ecrã explicava porquê. Guardar um
  // filtro invisível é pior do que não ter filtro nenhum.
  useEffect(()=>{
    setFEmps(l=>limparEscolhasMortas(l,EMPRESAS.map(e=>String(e.id))));
  },[EMPRESAS]);

  const [fFornec,setFFornec]=useState("");
  // «Vencidas» não é um estado guardado na fatura — é uma condição (previsão
  // de pagamento passada e por pagar). Por isso vive à parte do fStatus, e
  // combina-se com ele: «Vencidas» + «Pagamento bloqueado» dá as bloqueadas
  // que já deviam ter sido pagas.
  const [soVencidas,setSoVencidas]=useState(false);
  // P2 · Ordenação pelo cabeçalho. Sem coluna escolhida fica a ordem natural
  // da lista (a mais recente primeiro), que é como estava.
  const [ordem,setOrdem]=useState({ coluna:null, desc:false });
  const [mapaSelected,setMapaSelected]=useState([]);
  const [viewAnexo,setViewAnexo]=useState(null);
  const [showMapa,setShowMapa]=useState(false);

  const toggleMapa=(id)=>setMapaSelected(ms=>ms.includes(id)?ms.filter(x=>x!==id):[...ms,id]);
  const exportMapaPDF=()=>{
    const sel=faturas.filter(f=>mapaSelected.includes(f.id));
    const byEmp={};
    sel.forEach(f=>{const emp=EMPRESAS.find(e=>e.id===f.empresa);const n=emp?.nome||f.empresa;if(!byEmp[n])byEmp[n]=[];byEmp[n].push(f);});
    let html=`<html><head><title>Mapa de Pagamentos</title><style>body{font-family:Arial,sans-serif;font-size:12px;padding:20px}h1{color:#091C2A;font-size:18px}h2{color:#4A5055;font-size:14px;margin-top:20px}table{width:100%;border-collapse:collapse;margin-bottom:10px}th{background:#091C2A;color:#fff;padding:6px 10px;text-align:left;font-size:11px}td{padding:6px 10px;border-bottom:1px solid #EFE8DE}tfoot td{font-weight:bold;background:#F9F5EF}.total{color:#091C2A;font-weight:bold}</style></head><body>`;
    html+=`<h1>Mapa de Pagamentos — ${BRAND.nome}</h1><p>Data: ${new Date().toLocaleDateString("pt-PT")}</p>`;
    let grand=0;
    Object.entries(byEmp).forEach(([nome,fs])=>{
      const tot=fs.reduce((s,f)=>s+f.valor,0);grand+=tot;
      html+=`<h2>${nome}</h2><table><thead><tr><th>Fatura</th><th>Fornecedor</th><th>Categoria</th><th>Vencimento</th><th>Valor</th></tr></thead><tbody>`;
      fs.forEach(f=>{html+=`<tr><td>${f.fatura||""}</td><td>${f.fornecedor||""}</td><td>${f.categoria||""}</td><td>${f.vencimento||""}</td><td style="text-align:right">${fmtEUR(f.valor)}</td></tr>`;});
      html+=`</tbody><tfoot><tr><td colspan="4">Total ${nome}</td><td style="text-align:right">${fmtEUR(tot)}</td></tr></tfoot></table>`;
    });
    html+=`<h2 style="color:#091C2A">TOTAL GERAL: ${fmtEUR(grand)}</h2></body></html>`;
    const w=window.open("","_blank");w.document.write(html);w.document.close();w.print();
  };
  const exportMapaExcel=()=>{
    const sel=faturas.filter(f=>mapaSelected.includes(f.id));
    let csv="Empresa;Fatura;Fornecedor;Categoria;Vencimento;Valor\n";
    sel.forEach(f=>{const emp=EMPRESAS.find(e=>e.id===f.empresa);csv+=`${emp?.nome||f.empresa};${f.fatura||""};${f.fornecedor||""};${f.categoria||""};${f.vencimento||""};${f.valor}\n`;});
    const blob=new Blob(["﻿"+csv],{type:"text/csv;charset=utf-8"});
    const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="mapa_pagamentos.csv";a.click();
  };
  const [form,setForm]=useState({empresa:"",projeto:"",fatura:"",fornecedor:"",categoria:"",tipo_projeto:"",valor:"",vencimento:"",previsao_pagamento:"",status:"Pendente em dia",obs:"",anexo_nome:"",anexo_b64:"",anexo_caminho:"",anexo_ficheiro:null,data_fatura:"",taxa_iva:23,iva_dedutivel:true});

  const hoje=new Date().toISOString().split("T")[0];
  const filtered=faturas.filter(f=>
    // O "Pendente" é um botão só para dois estados (em dia e atrasado): quem
    // sabe disso é o comparaStatus, para a regra viver num sítio só.
    passaNoFiltro(fStatus,statusFatura(f),comparaStatus) &&
    passaNoFiltro(fEmps,f.empresa) &&
    (fFornec===""||(f.fornecedor||"").toLowerCase().includes(fFornec.toLowerCase())) &&
    (!soVencidas || faturaVencida(f))
  );
  // P2 · O que cada coluna é, para se ordenar pelo valor certo e não pelo
  // texto que aparece no ecrã. O «Status» ordena pelo estado CALCULADO
  // (statusFatura), não pelo que está gravado, para "Pendente atrasado"
  // aparecer onde a pessoa o vê.
  const COLUNAS_FATURAS = {
    "Empresa":    { tipo: TIPOS.texto,  valor: f => EMPRESAS.find(e=>e.id===f.empresa)?.nome || f.empresa },
    "Projeto":    { tipo: TIPOS.texto,  valor: f => f.projeto },
    "Fatura":     { tipo: TIPOS.texto,  valor: f => f.fatura },
    "Fornecedor": { tipo: TIPOS.texto,  valor: f => f.fornecedor },
    "Categoria":  { tipo: TIPOS.texto,  valor: f => f.categoria },
    "Valor":      { tipo: TIPOS.numero, valor: f => f.valor },
    "Vencimento": { tipo: TIPOS.data,   valor: f => f.vencimento },
    "Prev. pagto":{ tipo: TIPOS.data,   valor: f => f.previsao_pagamento },
    "Status":     { tipo: TIPOS.texto,  valor: f => statusFatura(f) },
  };
  const filtradasOrdenadas = useMemo(
    () => ordenar(filtered, ordem, COLUNAS_FATURAS), [filtered, ordem]);   // eslint-disable-line

  // Sugestões únicas de fornecedores para o datalist
  const fornecedoresUnicos=[...new Set(faturas.map(f=>f.fornecedor).filter(Boolean))].sort();
  const kpis={
    pendente:faturas.filter(f=>!faturaPaga(f)).reduce((s,f)=>s+f.valor,0),
    // Mesma função que o filtro «Vencidas» usa — é isso que faz o cartão
    // somar exactamente o que a lista mostra.
    vencida:faturas.filter(f=>faturaVencida(f)).reduce((s,f)=>s+f.valor,0),
    paga:faturas.filter(f=>faturaPaga(f)).reduce((s,f)=>s+f.valor,0),
  };

  // Subtotal do que está filtrado no ecrã (só aparece quando há filtro ativo)
  const haFiltro = fStatus.length>0 || fEmps.length>0 || fFornec!=="" || soVencidas;
  const sub = {
    n: filtered.length,
    total: filtered.reduce((s,f)=>s+(f.valor||0),0),
    porPagar: filtered.filter(f=>!faturaPaga(f)).reduce((s,f)=>s+(f.valor||0),0),
    vencido: filtered.filter(f=>faturaVencida(f)).reduce((s,f)=>s+(f.valor||0),0),
    paga: filtered.filter(f=>faturaPaga(f)).reduce((s,f)=>s+(f.valor||0),0),
  };

  const reset=()=>{setForm({empresa:"",projeto:"",fatura:"",fornecedor:"",categoria:"",tipo_projeto:"",valor:"",vencimento:"",previsao_pagamento:"",status:"Pendente em dia",obs:"",anexo_nome:"",anexo_b64:"",anexo_caminho:"",anexo_ficheiro:null,data_fatura:"",taxa_iva:23,iva_dedutivel:true});setEditId(null);};
  const save = async () => {
    const total = parseFloat(form.valor) || 0;

    // Uma repartição que não fecha com o total faz desaparecer dinheiro do
    // Fluxo Futuro e do Real × Orçado — a fatura fica na lista com o seu
    // valor e a diferença evapora-se no meio das rubricas. Trava-se aqui.
    const conf = conferirRateio(form.rateio, total);
    if ((form.rateio || []).length && !conf.fecha) {
      alert("A repartição por categorias não fecha com o total da fatura.\n\n"
            + conf.erros.join("\n"));
      return;
    }
    // O IVA sai do total e da taxa escolhida — é a mesma conta que a aba IVA
    // faz, para que uma fatura lançada à mão e uma importada deem o mesmo.
    const deduz = form.iva_dedutivel !== false;
    const { base, iva } = decomporPorTaxa(total, deduz ? form.taxa_iva : 0);
    // ── O anexo vai para o balde ANTES de a linha ser gravada ───────────────
    // Com o id já conhecido aqui, envia-se primeiro o ficheiro e grava-se a
    // linha uma vez só, já com o caminho. Pela ordem inversa seriam duas
    // escritas, e uma falha no meio deixava a fatura a dizer que tem anexo
    // sem o ter.
    //
    // Se o envio falhar, PARA-SE. Gravar na mesma deixava uma fatura com
    // `anexo_nome` preenchido e ficheiro nenhum — e é precisamente isso que o
    // F1 (não marcar como paga sem fatura) vai passar a verificar: uma linha
    // assim passaria por boa.
    const idFat = editId || "f" + Date.now();
    let doAnexo = {};
    if (form.anexo_ficheiro) {
      const env = await guardarAnexo({ cliente: supabase, tabela: "faturas", id: idFat, ficheiro: form.anexo_ficheiro });
      if (!env.ok) { alert("Não foi possível guardar o anexo:\n\n" + env.erro + "\n\nA fatura não foi gravada."); return; }
      doAnexo = { anexo_nome: env.anexo_nome, anexo_caminho: env.anexo_caminho, anexo_b64: "" };
    }

    // `anexo_ficheiro` é o File do browser e só existe no ecrã. Se fosse no
    // payload, o PostgREST recusava a gravação inteira por coluna desconhecida.
    const { anexo_ficheiro, ...formSemFicheiro } = form;
    const fat = {
      ...formSemFicheiro, ...doAnexo, id: idFat, valor: total,
      data_fatura: form.data_fatura || form.vencimento || null,
      taxa_iva: deduz ? (Number(form.taxa_iva) || 0) : null,
      valor_base: base, valor_iva: deduz ? iva : 0,
      iva_dedutivel: deduz, iva_estimado: false,
      // Guarda-se como foi definido (valor ou %), sem os campos de trabalho
      // do ecrã. Menos de duas linhas grava vazio: isso é classificação
      // normal, não repartição.
      rateio: rateioParaGravar(form.rateio, total),
    };
    // Se a migração do IVA ainda não foi corrida, a base de dados não conhece
    // estas colunas. Em vez de a fatura se perder, grava-se sem elas e avisa-se.
    // ── Colunas que a base ainda não tem ────────────────────────────────────
    // Isto era uma lista escrita à mão com os nomes das colunas do IVA, e por
    // isso só tolerava ESSAS. Bastou acrescentar o `rateio` para uma fatura
    // inteira deixar de poder ser gravada por causa de uma coluna que ainda
    // não tinha sido criada — o PostgREST recusa o pedido todo quando não
    // conhece um campo.
    //
    // Passa a usar o detetor genérico (ver src/escrita.js): tira a coluna de
    // que a base se queixou, tenta outra vez, e no fim diz QUAIS ficaram de
    // fora. Qualquer coluna nova passa a degradar sozinha, sem ninguém ter de
    // se lembrar de a acrescentar aqui.
    const QUE_SQL = {
      rateio: "faturas-rateio.sql",
      data_fatura: "iva-1 a iva-8", taxa_iva: "iva-1 a iva-8",
      valor_base: "iva-1 a iva-8", valor_iva: "iva-1 a iva-8",
      iva_dedutivel: "iva-1 a iva-8", iva_estimado: "iva-1 a iva-8",
    };
    // Isto era uma segunda cópia do `escreverTolerante`, escrita à mão aqui.
    // Fazia o mesmo que a de src/escrita.js, menos uma coisa: não punha a
    // null as datas deixadas em branco. Resultado — uma fatura sem previsão
    // de pagamento rebentava com «invalid input syntax for type date: ""»,
    // enquanto as escritas que passavam pelo módulo partilhado funcionavam.
    // Duas cópias do mesmo conceito é como estas avarias aparecem; fica uma.
    const gravarTolerante = (escrever) => escreverTolerante(escrever, fat);
    const avisarIgnoradas = (ignoradas) => {
      if (!ignoradas?.length) return;
      const ficheiros = [...new Set(ignoradas.map(c => QUE_SQL[c]).filter(Boolean))];
      alert(`A fatura foi guardada, mas sem ${ignoradas.join(", ")}: `
        + `${ignoradas.length === 1 ? "essa coluna ainda não existe" : "essas colunas ainda não existem"} na base de dados.`
        + (ficheiros.length ? `\n\nCorre no Supabase ${ficheiros.join(" e ")} e volta a gravar esta fatura.` : ""));
    };

    if (editId) {
      const res = await gravarTolerante((c) => updateFatura?.(editId, c));
      if (res?.error) {
        alert("Erro ao guardar:\n\n" + (res.error.message || res.error));
        return;
      }
      if (!res?.data || res.data.length === 0) {
        alert("Nada foi alterado (provavelmente falta política UPDATE no RLS para 'faturas').");
        return;
      }
      avisarIgnoradas(res.ignoradas);
    } else {
      const res = await gravarTolerante((c) => addFatura?.(c));
      if (res?.error) {
        alert("Erro ao criar fatura:\n\n" + (res.error.message || res.error));
        return;
      }
      avisarIgnoradas(res.ignoradas);
    }
    setShowForm(false); reset();
  };

  // Funding bancário: a despesa é paga, mas o banco repõe o valor, por isso
  // deixa de pesar no caixa do projeto. A marcação fica na fatura e é o Fluxo
  // Futuro que gera a entrada correspondente (ver src/funding.js).
  const alternaFunding = async (f) => {
    const liga = !temFunding(f);
    const res = await updateFatura?.(f.id, {
      funding: liga,
      funding_pct: liga ? (Number(f.funding_pct) || 100) : 100,
    });
    if (res?.error) {
      alert(faltamColunas(res.error) ? ERRO_SEM_COLUNAS
        : "Erro a guardar o funding:\n\n" + (res.error.message || res.error));
    }
  };

  // Marcar como paga — duas confirmações, porque mexe com dinheiro e não tem
  // desfazer imediato.
  // F4 — marcar como paga passa por escolher o lançamento do banco.
  //
  // As duas caixas de "confirmas?" que aqui estavam saíram: duas perguntas
  // seguidas são duas perguntas a que se responde que sim sem ler. A janela
  // mostra a fatura ao lado das saídas do extrato e pede uma escolha — a
  // mesma travagem, a fazer trabalho útil.
  const [conciliar, setConciliar] = useState(null);   // { fatura, movimentos }
  const jaLigados = useMemo(() => movimentosJaLigados(faturas), [faturas]);

  const marcarPaga = async (f) => {
    if (faturaPaga(f)) return;
    // F1 — sem documento não há pagamento. A verificação é a mesma nos quatro
    // sítios que marcam como paga (ver podeMarcarPaga, em status.js).
    const pode = podeMarcarPaga(f);
    if (!pode.pode) { alert(pode.motivo + "\n\nUsa o 📎+ na linha para anexar o documento."); return; }
    // Abre já, e a lista chega a seguir: ir buscar os movimentos antes de
    // mostrar seja o que for deixava o botão sem reacção durante um segundo,
    // e quem não vê nada acontecer clica outra vez.
    setConciliar({ fatura: f, movimentos: null });
    const movs = await lerMovimentosParaConciliar(f);
    setConciliar(c => (c && c.fatura.id === f.id ? { ...c, movimentos: movs } : c));
  };

  const confirmarPagamento = async (movimentoId) => {
    const f = conciliar?.fatura;
    if (!f) return;
    const res = await updateFatura?.(f.id, { ...f, status: "Pago", movimento_id: movimentoId || null });
    if (res?.error) { alert("Erro ao marcar como paga:\n\n" + (res.error.message || res.error)); return; }
    if (!res?.data || res.data.length === 0) { alert("Nada foi alterado (provavelmente RLS)."); return; }
    setConciliar(null);
  };

  const marcarPagasSelecionadas = async () => {
    const todas = filtered.filter(f=>mapaSelected.includes(f.id) && !faturaPaga(f));
    if (!todas.length) { alert("Nao ha faturas por pagar entre as selecionadas."); return; }

    // F1 em lote. As que não têm documento ficam DE FORA, nomeadas uma a uma —
    // um aviso genérico («algumas não podem») obrigava a procurar quais à mão
    // numa lista de dezenas. E as outras seguem: travar as boas por causa das
    // más dava a quem está a trabalhar um botão que nunca funciona.
    const semDoc = todas.filter(f => !faturaTemAnexo(f));
    const alvo = todas.filter(f => faturaTemAnexo(f));
    if (semDoc.length) {
      const lista = semDoc.slice(0,10).map(f=>"  · "+(f.fornecedor||"—")+" — "+fmt(f.valor)).join("\n")
        + (semDoc.length>10 ? "\n  … e mais "+(semDoc.length-10) : "");
      if (!alvo.length) {
        alert("Nenhuma das selecionadas tem documento anexado:\n\n"+lista
          +"\n\nAnexa-o com o 📎+ na linha antes de marcar como paga.");
        return;
      }
      if (!window.confirm(semDoc.length+" fatura(s) ficam de fora por não terem documento anexado:\n\n"+lista
        +"\n\nContinuar e marcar as outras "+alvo.length+"?")) return;
    }
    const total = alvo.reduce((s,f)=>s+(f.valor||0),0);
    if (!window.confirm("Marcar " + alvo.length + " fatura(s) como PAGAS?\n\nTotal: " + fmt(total))) return;
    if (!window.confirm("Confirmas em definitivo?\n\n" + alvo.length + " fatura(s) passam a PAGA \u2014 " + fmt(total) + ".")) return;
    for (const f of alvo) {
      const res = await updateFatura?.(f.id, { ...f, status: "Pago" });
      if (res?.error) { alert("Erro na fatura de " + (f.fornecedor||"\u2014") + ":\n\n" + (res.error.message||res.error)); return; }
    }
    setMapaSelected([]);
  };

  // F is rendered inline below, not as sub-component to avoid remount on state change

  return (
    <div style={{display:"flex",flexDirection:"column",gap:20}}>
      <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:14}}>
        {[["A Pagar",kpis.pendente,"#A8762F"],["Vencido",kpis.vencida,"#A93226"],["Pago",kpis.paga,"#1F7A54"]].map(([l,v,c],i)=>(
          <div key={i} style={{background:"#fff",border:"1px solid #E7DED2",borderRadius:12,padding:"16px 18px",borderTop:`3px solid ${c}`}}>
            <div style={{fontSize:10,color:"#9DA2A6",textTransform:"uppercase",letterSpacing:"0.08em",marginBottom:6,fontFamily: "var(--fonte-numero)"}}>{l}</div>
            <div style={{fontSize:20,fontWeight:700,color:c,fontFamily: "var(--fonte-numero)"}}>{fmt(v)}</div>
          </div>
        ))}
      </div>

      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:10}}>
        <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
          {/* Os estados: botões que LIGAM E DESLIGAM, em vez de um de cada
              vez. "Todos" não é um estado — é limpar a escolha, e por isso
              acende quando não há nenhuma. */}
          <button onClick={()=>{setFStatus([]);setSoVencidas(false);}}
            title="Sem filtro de estado"
            style={{background:fStatus.length===0&&!soVencidas?"#091C2A":"#E7DED2",color:fStatus.length===0&&!soVencidas?"#fff":"#5C6166",border:"none",padding:"6px 14px",borderRadius:20,fontSize:12,cursor:"pointer"}}>
            Todos
          </button>
          {STATUS_FILTRO.map(s=>{
            const ligado=fStatus.includes(s);
            return (
              <button key={s} onClick={()=>setFStatus(l=>ligado?l.filter(x=>x!==s):[...l,s])}
                title={ligado?`A mostrar ${s} — clica para tirar`:`Juntar ${s} ao que está à vista`}
                style={{background:ligado?"#091C2A":"#E7DED2",color:ligado?"#fff":"#5C6166",border:"none",padding:"6px 14px",borderRadius:20,fontSize:12,cursor:"pointer"}}>
                {ligado?"✓ ":""}{s}
              </button>
            );
          })}
          <button onClick={()=>setSoVencidas(v=>!v)}
            title={soVencidas
              ? "A mostrar só as vencidas — clica para tirar"
              : "Previsão de pagamento anterior a hoje e ainda por pagar"}
            style={{background:soVencidas?"#A93226":"#E7DED2",color:soVencidas?"#fff":"#5C6166",
                    border:"none",padding:"6px 14px",borderRadius:20,fontSize:12,cursor:"pointer"}}>
            {soVencidas?"✓ ":""}Vencidas
          </button>

          {/* Os projetos: tantos quantos se quiser. A caixa «ver todas» que
              estava aqui era uma maneira pobre de dizer "nenhum escolhido" —
              agora isso é o próprio estado vazio do filtro. */}
          <FiltroMulti
            titulo="Projeto"
            rotuloVazio="Todos os projetos"
            singular="projeto" plural="projetos"
            escolhidos={fEmps} onMudar={setFEmps}
            opcoes={GRUPOS.filter(g=>EMPRESAS.some(e=>e.grupo===g)).flatMap(g=>
              EMPRESAS.filter(e=>e.grupo===g).map(e=>({
                valor:String(e.id), rotulo:e.nome, grupo:GRUPOS_INFO[g]?.nome||g })))}
          />
          <div style={{position:"relative",display:"flex",alignItems:"center"}}>
            <span style={{position:"absolute",left:12,fontSize:12,color:"#9DA2A6",pointerEvents:"none"}}>🔎</span>
            <input type="text" list="fornecedores-datalist" placeholder="Pesquisar fornecedor..." value={fFornec} onChange={e=>setFFornec(e.target.value)}
              style={{background:"#F9F5EF",border:"1px solid #EFE8DE",borderRadius:20,padding:"6px 14px 6px 32px",fontSize:12,outline:"none",width:220,fontFamily:"inherit"}} />
            {fFornec && (
              <button onClick={()=>setFFornec("")} title="Limpar" style={{position:"absolute",right:6,background:"#EFE8DE",border:"none",borderRadius:"50%",width:20,height:20,fontSize:10,color:"#5C6166",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}>✕</button>
            )}
            <datalist id="fornecedores-datalist">
              {fornecedoresUnicos.map(f=><option key={f} value={f} />)}
            </datalist>
          </div>
        </div>
        <div style={{display:"flex",gap:8}}>
          {mapaSelected.length>0&&(
            <div style={{display:"flex",gap:6,alignItems:"center",background:"#EFF5F1",border:"1px solid #C9E3D5",borderRadius:8,padding:"4px 10px"}}>
              <span style={{fontSize:12,color:"#1F7A54"}}>{mapaSelected.length} selecionadas</span>
              <button onClick={exportMapaPDF} style={{background:"#A93226",color:"#fff",border:"none",padding:"5px 12px",borderRadius:6,fontSize:11,cursor:"pointer",fontWeight:600}}>PDF</button>
              <button onClick={exportMapaExcel} style={{background:"#091C2A",color:"#fff",border:"none",padding:"5px 12px",borderRadius:6,fontSize:11,cursor:"pointer",fontWeight:600}}>Excel</button>
              <button onClick={()=>setMapaSelected([])} style={{background:"none",border:"none",color:"#9DA2A6",cursor:"pointer",fontSize:14}}>✕</button>
            </div>
          )}
          {canEdit&&<button onClick={()=>{reset();setShowForm(true);}} style={{background:"#091C2A",color:"#fff",border:"none",padding:"9px 20px",borderRadius:8,fontSize:13,cursor:"pointer",fontWeight:600}}>+ Nova Fatura</button>}
        </div>
      </div>

      {showForm&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.4)",zIndex:200,display:"flex",alignItems:"center",justifyContent:"center"}}
          onClick={e=>{if(e.target===e.currentTarget){setShowForm(false);reset();}}}>
          <div style={{background:"#fff",borderRadius:16,padding:32,width:620,maxWidth:"95vw",maxHeight:"90vh",overflowY:"auto",boxShadow:"0 20px 60px rgba(0,0,0,0.25)"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:24}}>
              <h2 style={{margin:0,fontSize:18,fontFamily: "var(--fonte-titulo)",color:"#091C2A"}}>{editId?"Editar Fatura":"Nova Fatura"}</h2>
              <button onClick={()=>{setShowForm(false);reset();}} style={{background:"none",border:"none",fontSize:20,cursor:"pointer",color:"#9DA2A6"}}>✕</button>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14}}>
              <div style={{display:"flex",flexDirection:"column",gap:4}}><label style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)",textTransform:"uppercase"}}>Empresa</label><select value={form.empresa||""} onChange={e=>setForm(f=>({...f,empresa:e.target.value}))} style={{background:"#F9F5EF",border:"1px solid #E3D9CC",borderRadius:8,padding:"9px 12px",fontSize:13,outline:"none"}}><option value="">Selecionar...</option>{GRUPOS.filter(g=>EMPRESAS.some(e=>e.grupo===g)).map(g=>(<optgroup key={g} label={GRUPOS_INFO[g]?.nome||g}>{EMPRESAS.filter(e=>e.grupo===g).map(o=><option key={o.id} value={o.id}>{o.nome}</option>)}</optgroup>))}</select></div>
              <div style={{display:"flex",flexDirection:"column",gap:4}}><label style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)",textTransform:"uppercase"}}>Projeto</label><input type="text" value={form.projeto||""} onChange={e=>setForm(f=>({...f,projeto:e.target.value}))} style={{background:"#F9F5EF",border:"1px solid #E3D9CC",borderRadius:8,padding:"9px 12px",fontSize:13,outline:"none"}}/></div>
              <div style={{display:"flex",flexDirection:"column",gap:4}}><label style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)",textTransform:"uppercase"}}>Nº Fatura</label><input type="text" value={form.fatura||""} onChange={e=>setForm(f=>({...f,fatura:e.target.value}))} style={{background:"#F9F5EF",border:"1px solid #E3D9CC",borderRadius:8,padding:"9px 12px",fontSize:13,outline:"none"}}/></div>
              <div style={{display:"flex",flexDirection:"column",gap:4}}><label style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)",textTransform:"uppercase"}}>Fornecedor</label><input type="text" value={form.fornecedor||""} onChange={e=>setForm(f=>({...f,fornecedor:e.target.value}))} style={{background:"#F9F5EF",border:"1px solid #E3D9CC",borderRadius:8,padding:"9px 12px",fontSize:13,outline:"none"}}/></div>
              <div style={{display:"flex",flexDirection:"column",gap:4}}><label style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)",textTransform:"uppercase"}}>Categoria</label><select value={form.categoria||""} onChange={e=>setForm(f=>({...f,categoria:e.target.value,subcategoria:""}))} style={{background:"#F9F5EF",border:"1px solid #E3D9CC",borderRadius:8,padding:"9px 12px",fontSize:13,outline:"none"}}><option value="">Selecionar...</option>{comOValorAtual(form.empresa?categoriasDeFatura(form.empresa):CATEGORIAS_FATURA, form.categoria).map(o=><option key={o}>{o}</option>)}</select>{form.empresa&&<span style={{fontSize:10,color:"#9DA2A6"}}>plano de contas de {EMPRESAS.find(e=>e.id===form.empresa)?.nome||form.empresa}</span>}</div>
              {/* Nos projetos HDG a rubrica é a SUBCATEGORIA: é ela que o fluxo
                  e as FO mostram. Sem este campo, uma fatura de uma HDG ficava
                  só com o bloco ("Obras") e nunca encontrava a sua linha. */}
              {usaSubcategoria(form.empresa) && (
                <div style={{display:"flex",flexDirection:"column",gap:4}}><label style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)",textTransform:"uppercase"}}>Subcategoria</label><select value={form.subcategoria||""} onChange={e=>setForm(f=>({...f,subcategoria:e.target.value}))} disabled={!form.categoria} title={form.categoria?"A linha do fluxo operacional":"Escolhe primeiro a categoria"} style={{background:form.categoria?"#F9F5EF":"#F2EDE5",border:"1px solid #E3D9CC",borderRadius:8,padding:"9px 12px",fontSize:13,outline:"none"}}><option value="">{form.categoria?"Selecionar...":"— escolhe a categoria —"}</option>{comOValorAtual(subcategoriasDa(form.empresa, form.categoria), form.subcategoria).map(o=><option key={o}>{o}</option>)}</select></div>
              )}
              {/* Repartir a fatura por várias categorias. Fechado por omissão;
                  quando aberto, é ele que decide por que rubricas a fatura
                  passa no fluxo — a categoria acima deixa de mandar. */}
              <RateioFatura empresa={form.empresa} total={form.valor}
                rateio={form.rateio}
                onMudar={(r) => setForm(f => ({ ...f, rateio: r }))} />
              <div style={{display:"flex",flexDirection:"column",gap:4}}><label style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)",textTransform:"uppercase"}}>Tipo de Projeto</label><select value={form.tipo_projeto||""} onChange={e=>setForm(f=>({...f,tipo_projeto:e.target.value}))} style={{background:"#F9F5EF",border:"1px solid #E3D9CC",borderRadius:8,padding:"9px 12px",fontSize:13,outline:"none"}}><option value="">Selecionar...</option>{TIPO_PROJETO.map(o=><option key={o}>{o}</option>)}</select></div>
              <div style={{display:"flex",flexDirection:"column",gap:4}}><label style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)",textTransform:"uppercase"}}>Valor (€)</label><input type="number" value={form.valor||""} onChange={e=>setForm(f=>({...f,valor:e.target.value}))} style={{background:"#F9F5EF",border:"1px solid #E3D9CC",borderRadius:8,padding:"9px 12px",fontSize:13,outline:"none"}}/></div>
              <div style={{display:"flex",flexDirection:"column",gap:4}}><label style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)",textTransform:"uppercase"}}>Vencimento</label><input type="date" value={form.vencimento||""} onChange={e=>setForm(f=>({...f,vencimento:e.target.value}))} style={{background:"#F9F5EF",border:"1px solid #E3D9CC",borderRadius:8,padding:"9px 12px",fontSize:13,outline:"none"}}/></div>
              <div style={{display:"flex",flexDirection:"column",gap:4}}><label style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)",textTransform:"uppercase"}}>Previsão de pagamento</label><input type="date" value={form.previsao_pagamento||""} onChange={e=>setForm(f=>({...f,previsao_pagamento:e.target.value}))} title="Quando tencionamos pagar — é esta data que conta no Fluxo Futuro" style={{background:"#F9F5EF",border:"1px solid #E3D9CC",borderRadius:8,padding:"9px 12px",fontSize:13,outline:"none"}}/></div>
              <div style={{display:"flex",flexDirection:"column",gap:4}}><label style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)",textTransform:"uppercase"}}>Status</label><select value={(form.status||"").startsWith("Pendente")||!form.status?"Pendente em dia":form.status} onChange={e=>{
                  // F1 — o quarto caminho para "Pago", e o que passa mais
                  // despercebido: aqui não há botão nenhum a travar.
                  const novoSt = e.target.value;
                  if (novoSt === "Pago" && !form.anexo_ficheiro && !faturaTemAnexo(form)) {
                    alert("Esta fatura não tem documento anexado.\n\nAnexa o PDF ou a imagem aqui em baixo antes de a marcares como paga.");
                    return;
                  }
                  setForm(f=>({...f,status:novoSt}));
                }} title="O atraso é calculado sozinho a partir da data" style={{background:"#F9F5EF",border:"1px solid #E3D9CC",borderRadius:8,padding:"9px 12px",fontSize:13,outline:"none"}}>{STATUS_FILTRO.map(o=><option key={o} value={o==="Pendente"?"Pendente em dia":o}>{o}</option>)}</select></div>
              <div style={{display:"flex",flexDirection:"column",gap:4}}><label style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)",textTransform:"uppercase"}}>Data da fatura (emissão)</label><input type="date" value={form.data_fatura||""} onChange={e=>setForm(f=>({...f,data_fatura:e.target.value}))} title="A data de EMISSÃO — é esta que manda no apuramento do IVA, não o vencimento nem o pagamento" style={{background:"#F9F5EF",border:"1px solid #E3D9CC",borderRadius:8,padding:"9px 12px",fontSize:13,outline:"none"}}/></div>

              {/* ── IVA ─────────────────────────────────────────────────────── */}
              <div style={{gridColumn:"1/-1",border:"1px solid #E7DED2",borderRadius:10,padding:"14px 16px",display:"flex",flexDirection:"column",gap:10}}>
                <label style={{display:"flex",alignItems:"center",gap:9,cursor:"pointer",userSelect:"none"}}>
                  <input type="checkbox" checked={form.iva_dedutivel!==false}
                    onChange={e=>setForm(f=>({...f,iva_dedutivel:e.target.checked}))}
                    style={{width:16,height:16,cursor:"pointer",accentColor:"#091C2A"}}/>
                  <span style={{fontSize:13,fontWeight:600,color:"#091C2A"}}>Este pagamento deduz IVA</span>
                </label>
                {form.iva_dedutivel!==false ? (
                  <>
                    <div style={{display:"flex",gap:6}}>
                      {TAXAS_IVA.map(t=>{
                        const sel = Number(form.taxa_iva)===t.taxa;
                        return (
                          <button key={t.taxa} type="button" title={t.nota}
                            onClick={()=>setForm(f=>({...f,taxa_iva:t.taxa}))}
                            style={{flex:1,background:sel?"#091C2A":"#F9F5EF",color:sel?"#fff":"#4A5055",
                                    border:"1px solid "+(sel?"#091C2A":"#E3D9CC"),borderRadius:8,
                                    padding:"8px 4px",cursor:"pointer",fontWeight:700,fontSize:13}}>
                            {t.rotulo}
                            <div style={{fontSize:9,fontWeight:400,marginTop:2,color:sel?"#A7AFB8":"#9DA2A6"}}>{t.nota}</div>
                          </button>
                        );
                      })}
                    </div>
                    {(parseFloat(form.valor)>0) && (()=>{
                      const d = decomporPorTaxa(parseFloat(form.valor), form.taxa_iva);
                      return (
                        <div style={{fontSize:11,color:"#7E8388",fontFamily: "var(--fonte-numero)"}}>
                          De {fmtEUR(parseFloat(form.valor))}: base {fmtEUR(d.base)} · IVA <strong style={{color:"#2C4A63"}}>{fmtEUR(d.iva)}</strong>
                        </div>
                      );
                    })()}
                  </>
                ) : (
                  <div style={{fontSize:11,color:"#8E9398",lineHeight:1.5,marginLeft:25}}>
                    Fica no Contas a Pagar, mas fora do apuramento do IVA — impostos e taxas da AT,
                    seguros, portagens, capital de empréstimos.
                  </div>
                )}
              </div>

              <div style={{gridColumn:"1/-1",display:"flex",flexDirection:"column",gap:4}}>
                <label style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)",textTransform:"uppercase"}}>Observações</label>
                <textarea value={form.obs} onChange={e=>setForm(f=>({...f,obs:e.target.value}))} rows={3} style={{background:"#F9F5EF",border:"1px solid #E3D9CC",borderRadius:8,padding:"9px 12px",fontSize:13,outline:"none",resize:"vertical",fontFamily:"inherit",width:"100%",boxSizing:"border-box"}}/>
              </div>
              <div style={{gridColumn:"1/-1",display:"flex",flexDirection:"column",gap:4}}>
                <label style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)",textTransform:"uppercase"}}>Anexar Fatura (PDF/Imagem)</label>
                <div style={{display:"flex",alignItems:"center",gap:10}}>
                  <label style={{background:"#F9F5EF",border:"1px solid #E3D9CC",borderRadius:8,padding:"9px 16px",fontSize:12,cursor:"pointer",color:"#4A5055",display:"inline-flex",alignItems:"center",gap:6}}>
                    📎 {form.anexo_nome || "Selecionar ficheiro"}
                    {/* O ficheiro fica de lado, tal e qual; vai para o balde
                        no momento de guardar. Antes era lido para base64 e
                        metido DENTRO da linha — é isso que fez a base crescer
                        e o Contas a Pagar passar do tempo. */}
                    <input type="file" accept=".pdf,.png,.jpg,.jpeg" style={{display:"none"}} onChange={e=>{
                      const f2=e.target.files[0];
                      if(!f2) return;
                      setForm(f=>({...f,anexo_nome:f2.name,anexo_ficheiro:f2,anexo_b64:"",anexo_caminho:""}));
                    }}/>
                  </label>
                  {form.anexo_nome&&<span style={{fontSize:11,color:"#1F7A54"}}>✓ {form.anexo_nome}</span>}
                  {form.anexo_nome&&<button onClick={()=>setForm(f=>({...f,anexo_nome:"",anexo_b64:"",anexo_caminho:"",anexo_ficheiro:null}))} style={{background:"none",border:"none",color:"#A93226",cursor:"pointer",fontSize:13}}>✕</button>}
                </div>
              </div>
            </div>
            <div style={{display:"flex",justifyContent:"flex-end",gap:10,marginTop:24}}>
              <button onClick={()=>{setShowForm(false);reset();}} style={{background:"#E7DED2",color:"#5C6166",border:"none",padding:"10px 20px",borderRadius:8,fontSize:13,cursor:"pointer"}}>Cancelar</button>
              <button onClick={save} style={{background:"#091C2A",color:"#fff",border:"none",padding:"10px 24px",borderRadius:8,fontSize:13,cursor:"pointer",fontWeight:600}}>Guardar</button>
            </div>
          </div>
        </div>
      )}

      {/* F4 — escolher o lançamento do banco ao marcar como paga */}
      <LigarMovimento
        aberto={!!conciliar}
        fatura={conciliar?.fatura}
        movimentos={conciliar?.movimentos || []}
        jaLigados={jaLigados}
        onFechar={()=>setConciliar(null)}
        onConfirmar={confirmarPagamento} />

      {/* O visor é o mesmo do Contas a Receber e dos mapas (VerDocumento):
          três cópias eram três sítios para corrigir a mesma coisa. */}
      <VerDocumento doc={viewAnexo} titulo={viewAnexo?.fornecedor} onFechar={()=>setViewAnexo(null)} />

      {/* A leitura falhou: dizê-lo, em vez de deixar o ecrã parecer uma base
          de dados vazia. O motivo vem do PostgREST e é o que interessa para
          perceber se é uma permissão, uma coluna que mudou, ou a rede. */}
      {erroFaturas && (
        <div style={{background:"#FBEDEB",border:"1px solid #EFCFC9",borderRadius:10,padding:"12px 16px",display:"flex",alignItems:"flex-start",gap:10,fontSize:12,color:"#8E2A20"}}>
          <span>⚠</span>
          <span>
            <strong>Não foi possível ler as faturas.</strong> O ecrã está vazio porque a
            leitura falhou, não porque não haja faturas — nada se perdeu.
            <br/><span style={{opacity:0.85,fontFamily:"ui-monospace,monospace"}}>{String(erroFaturas)}</span>
          </span>
        </div>
      )}

      {nEscondidas > 0 && (
        <div style={{background:"#FBF6EC",border:"1px solid #E3CE9F",borderRadius:10,padding:"10px 16px",display:"flex",alignItems:"center",gap:10,fontSize:12,color:"#7A5A22"}}>
          <span>ℹ</span>
          <span>
            <strong>{nEscondidas}</strong> {nEscondidas===1?"fatura está":"faturas estão"} fora deste filtro de grupo.
            Muda o grupo para <strong>Todos</strong> na barra de cima para {nEscondidas===1?"a ver":"as ver"}.
          </span>
        </div>
      )}

      {nOrfas > 0 && (
        <div style={{background:"#FBF6EC",border:"1px solid #DCBE8E",borderRadius:10,padding:"10px 16px",display:"flex",alignItems:"center",gap:10,fontSize:12,color:"#9C4A22"}}>
          <span>⚠</span>
          <span>
            <strong>{nOrfas}</strong> {nOrfas===1?"fatura sem empresa atribuída":"faturas sem empresa atribuída"}.
            Edita {nOrfas===1?"a":"as"} com o ✎ e escolhe a empresa, senão não {nOrfas===1?"entra":"entram"} nos totais por projeto.
          </span>
        </div>
      )}

      {haFiltro && (
        <div style={{background:"#fff",border:"1px solid #e8eefc",borderLeft:"3px solid #2C4A63",borderRadius:10,padding:"12px 18px",display:"flex",gap:26,flexWrap:"wrap",alignItems:"center"}}>
          <div style={{fontSize:10,color:"#2C4A63",fontFamily: "var(--fonte-numero)",textTransform:"uppercase",letterSpacing:"0.07em",fontWeight:700}}>Subtotal do filtro</div>
          <div><span style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)"}}>FATURAS </span><strong style={{fontSize:14,color:"#091C2A",fontFamily: "var(--fonte-numero)"}}>{sub.n}</strong></div>
          <div><span style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)"}}>TOTAL </span><strong style={{fontSize:14,color:"#091C2A",fontFamily: "var(--fonte-numero)"}}>{fmt(sub.total)}</strong></div>
          <div><span style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)"}}>POR PAGAR </span><strong style={{fontSize:14,color:"#A8762F",fontFamily: "var(--fonte-numero)"}}>{fmt(sub.porPagar)}</strong></div>
          {sub.vencido>0&&<div><span style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)"}}>VENCIDO </span><strong style={{fontSize:14,color:"#A93226",fontFamily: "var(--fonte-numero)"}}>{fmt(sub.vencido)}</strong></div>}
          {sub.paga>0&&<div><span style={{fontSize:10,color:"#9DA2A6",fontFamily: "var(--fonte-numero)"}}>PAGO </span><strong style={{fontSize:14,color:"#1F7A54",fontFamily: "var(--fonte-numero)"}}>{fmt(sub.paga)}</strong></div>}
          {canEdit&&mapaSelected.length>0&&(
            <button onClick={marcarPagasSelecionadas} style={{marginLeft:"auto",background:"#091C2A",color:"#fff",border:"none",padding:"7px 16px",borderRadius:8,fontSize:12,fontWeight:600,cursor:"pointer"}}>
              ✓ Marcar {mapaSelected.length} como paga{mapaSelected.length>1?"s":""}
            </button>
          )}
        </div>
      )}

      <Card style={{padding:0,overflow:"hidden"}}>
        <div style={{overflowX:"auto"}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}>
            <thead>
              <tr style={{background:"#FAF6F0"}}>
                {["","Empresa","Projeto","Fatura","Fornecedor","Categoria","Valor","🏦","Vencimento","Prev. pagto","Status","Obs.",""].map((h,i)=>{
                  const ordenavel = !!COLUNAS_FATURAS[h];
                  return (
                  <th key={h+i} onClick={ordenavel ? ()=>setOrdem(o=>proximaOrdem(o,h)) : undefined}
                    title={ordenavel ? "Ordenar por esta coluna" : undefined}
                    style={{padding:"10px 14px",textAlign:"left",
                            color: ordem.coluna===h ? "#091C2A" : "#9DA2A6",
                            fontSize:10,letterSpacing:"0.08em",textTransform:"uppercase",
                            fontFamily:"var(--fonte-numero)",borderBottom:"1px solid #E7DED2",
                            whiteSpace:"nowrap", cursor: ordenavel ? "pointer" : "default",
                            userSelect:"none",
                            fontWeight: ordem.coluna===h ? 700 : 600}}>
                    {h}{seta(ordem,h)}
                  </th>);
                })}
              </tr>
            </thead>
            <tbody>
              {filtered.length===0&&<tr><td colSpan={13} style={{textAlign:"center",padding:32,color:"#C4C7CA"}}>Nenhuma fatura encontrada</td></tr>}
              {filtradasOrdenadas.map(f=>{
                const emp=EMPRESAS.find(e=>e.id===f.empresa);
                const vencida=faturaAtrasada(f);
                const rejeitada=statusFatura(f)==="Pagamento bloqueado";
                const inMapa=mapaSelected.includes(f.id);
                return (
                  <tr key={f.id} style={{borderBottom:"1px solid #FBF7F1",background:rejeitada?"#FAF6F0":vencida?"#FDF3F1":inMapa?"#f0f9ff":"",opacity:rejeitada?0.6:1}}
                    onMouseEnter={e=>e.currentTarget.style.background=rejeitada?"#F7F2EA":vencida?"#FBEDEB":inMapa?"#e8f4ff":"#FBF7F1"}
                    onMouseLeave={e=>e.currentTarget.style.background=rejeitada?"#FAF6F0":vencida?"#FDF3F1":inMapa?"#f0f9ff":""}>
                    <td style={{padding:"11px 14px"}}>
                      {!rejeitada&&!faturaPaga(f)&&<input type="checkbox" checked={inMapa} onChange={()=>toggleMapa(f.id)} style={{cursor:"pointer",width:15,height:15}}/>}
                    </td>
                    <td style={{padding:"11px 14px"}}><div style={{fontWeight:600,color:emp?"#091C2A":"#9C4A22",fontSize:12}}>{emp?.nome||(f.empresa||"— sem empresa —")}</div><div style={{fontSize:10,color:"#B2B6B9",fontFamily: "var(--fonte-numero)"}}>{emp?`NIPC:${emp.nipc||""}`:"por atribuir"}</div></td>
                    <td style={{padding:"11px 14px",color:"#4A5055"}}>{f.projeto}</td>
                    <td style={{padding:"11px 14px",fontFamily: "var(--fonte-numero)",fontSize:11,color:"#7E8388"}}>{f.fatura}</td>
                    <td style={{padding:"11px 14px",color:"#3A4044",maxWidth:140,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{f.fornecedor}</td>
                    <td style={{padding:"11px 14px"}}>{(() => {
                      // Uma fatura repartida não tem UMA categoria: mostrar só
                      // a do campo `categoria` dizia a quem lê que o dinheiro
                      // todo vai para ali, e não vai.
                      const ps = temRateio(f) ? partesDaFatura(f) : null;
                      if (!ps) return <span style={{background:"#EDF1F5",color:"#2C4A63",fontSize:10,padding:"2px 8px",borderRadius:4,fontFamily: "var(--fonte-numero)"}}>{f.categoria}</span>;
                      return <span title={ps.map(x => `${x.subcategoria || x.categoria}: ${x.valor.toFixed(2)} €`).join("\n")}
                               style={{display:"inline-flex",flexDirection:"column",gap:2}}>
                        {ps.slice(0,2).map((x,i) => <span key={i} style={{background:"#F6ECD6",color:"#7A5A22",fontSize:10,padding:"2px 8px",borderRadius:4,fontFamily:"var(--fonte-numero)",whiteSpace:"nowrap"}}>{x.subcategoria || x.categoria}</span>)}
                        {ps.length > 2 && <span style={{fontSize:9.5,color:"#9DA2A6"}}>+{ps.length-2} rubricas</span>}
                      </span>;
                    })()}</td>
                    <td style={{padding:"11px 14px",fontFamily: "var(--fonte-numero)",fontWeight:700,whiteSpace:"nowrap",textDecoration:rejeitada?"line-through":"none"}}>{fmt(f.valor)}</td>
                    <td style={{padding:"8px 10px",whiteSpace:"nowrap"}}>
                      {canEdit ? (
                        <button onClick={()=>alternaFunding(f)}
                          title={temFunding(f)
                            ? `Financiada pelo banco a ${pctFunding(f)}% (${fmt(valorFunding(f,f.valor))}) — no Fluxo Futuro o banco repõe este valor. Clica para desligar.`
                            : "Marcar como financiada pelo banco — a saída passa a ser neutralizada no fluxo"}
                          style={{background:temFunding(f)?"#E2EFE8":"transparent",border:temFunding(f)?"none":"1px solid #EFE8DE",
                                  color:temFunding(f)?"#1B6A49":"#d4d7dd",padding:"3px 8px",borderRadius:5,fontSize:10,
                                  cursor:"pointer",fontWeight:700,fontFamily: "var(--fonte-numero)"}}>
                          {temFunding(f) ? `🏦 ${pctFunding(f)}%` : "🏦"}
                        </button>
                      ) : temFunding(f) ? (
                        <span style={{color:"#1B6A49",fontSize:10,fontFamily: "var(--fonte-numero)",fontWeight:700}}>🏦 {pctFunding(f)}%</span>
                      ) : <span style={{color:"#E3D9CC",fontSize:10}}>—</span>}
                    </td>
                    <td style={{padding:"11px 14px",fontFamily: "var(--fonte-numero)",fontSize:11,color:vencida?"#A93226":"#7E8388",fontWeight:vencida?700:400}}>{fmtDate(f.vencimento)}{vencida?" ⚠":""}</td>
                    <td style={{padding:"11px 14px",fontFamily: "var(--fonte-numero)",fontSize:11,color:f.previsao_pagamento?"#2C4A63":"#D8CCBB"}}
                      title={f.previsao_pagamento?"Data em que tencionamos pagar — é esta que conta no Fluxo Futuro":"Sem previsão: o fluxo usa o vencimento"}>
                      {f.previsao_pagamento?fmtDate(f.previsao_pagamento):"—"}
                    </td>
                    <td style={{padding:"11px 14px",whiteSpace:"nowrap"}}>
                      <StatusPill status={statusFatura(f)}/>
                      {/* F4 — paga mas sem lançamento do banco. É isto que
                          distingue "já saiu do banco" de "demos por paga". */}
                      {faturaPaga(f) && !f.movimento_id &&
                        <span title="Paga, mas ainda não ligada a um lançamento do extrato"
                          style={{marginLeft:5,fontSize:9.5,color:"#A8762F",background:"#FDF4E8",
                                  border:"1px solid #EFD9B5",borderRadius:999,padding:"1px 6px",
                                  fontFamily:"var(--fonte-numero)"}}>por conciliar</span>}
                      {faturaPaga(f) && f.movimento_id &&
                        <span title="Conciliada com o extrato" style={{marginLeft:5,fontSize:10,color:"#1B6A49"}}>⇄</span>}
                    </td>
                    {/* Cortada na tabela, inteira ao passar o rato — ver src/CelulaObs.jsx */}
                    <td style={{padding:"11px 14px",maxWidth:100}}><CelulaObs texto={f.obs} /></td>
                    <td style={{padding:"11px 14px"}}>
                      <div style={{display:"flex",gap:4}}>
                        <AnexoLinha registo={f} tabela="faturas" podeEditar={canEdit}
                          onVer={async(fx)=>{
                            // `fonte` é o que serve num <iframe>, num <img> e num
                            // <a download>, venha o anexo do balde ou da coluna antiga.
                            const comB64 = fx.anexo_caminho ? fx : {...fx, anexo_b64: await lerAnexo(fx.id)};
                            setViewAnexo({...comB64, fonte: await fonteDoAnexo(supabase, comB64)});
                          }}
                          onGuardado={(id, campos)=>updateFatura?.(id, campos)} />
                        {canEdit&&!rejeitada&&!faturaPaga(f)&&(()=>{
                          // Em vez de esconder o botão quando falta o documento,
                          // mostra-se apagado e com o motivo: escondido, quem o
                          // procurasse ficaria a pensar que o ERP tinha avariado.
                          const podeP = podeMarcarPaga(f);
                          return <button onClick={()=>marcarPaga(f)}
                            title={podeP.pode ? "Marcar como paga" : podeP.motivo}
                            style={{background:podeP.pode?"#EFF5F1":"#F5F2EE",border:"1px solid "+(podeP.pode?"#C9E3D5":"#E7DED2"),
                                    color:podeP.pode?"#1F7A54":"#B2B6B9",padding:"4px 9px",borderRadius:6,fontSize:11,
                                    cursor:podeP.pode?"pointer":"not-allowed",fontWeight:700}}>✓€</button>;
                        })()}
                        {canEdit&&<button onClick={async()=>{setForm({...f,valor:String(f.valor),anexo_nome:f.anexo_nome||"",anexo_b64:f.anexo_nome?await lerAnexo(f.id):""});setEditId(f.id);setShowForm(true);}} style={{background:"#EDF1F5",border:"none",color:"#2C4A63",padding:"4px 9px",borderRadius:6,fontSize:11,cursor:"pointer"}}>✎</button>}
                        {canEdit&&<button onClick={async ()=>{
                          if (!window.confirm(`Eliminar fatura "${f.fatura || f.id}" (${f.fornecedor || ''})?\nEsta acção não pode ser desfeita.`)) return;
                          const res = await deleteFatura?.(f.id);
                          if (res?.error) {
                            const msg = `${res.error.message || 'delete falhou'}${res.error.details ? ' · ' + res.error.details : ''}${res.error.hint ? ' · ' + res.error.hint : ''}${res.error.code ? ' ['+res.error.code+']' : ''}`;
                            alert("Erro a eliminar fatura:\n\n" + msg);
                            console.error("delete err:", res.error);
                          } else if (!res?.data || res.data.length === 0) {
                            alert("Nenhuma fatura foi eliminada.\n\nIsto costuma significar que falta uma política DELETE no Supabase para a tabela 'faturas' (RLS).\n\nVerifica em Supabase → Authentication → Policies → faturas.");
                            console.warn("delete returned no rows. Likely RLS policy missing.", res);
                          }
                        }} style={{background:"#FBEDEB",border:"none",color:"#A93226",padding:"4px 9px",borderRadius:6,fontSize:11,cursor:"pointer"}}>✕</button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

// ─── UTILIZADORES ─────────────────────────────────────────────────────────────
function Utilizadores({ currentUser }) {
  // Wrap defensivo: qualquer erro aqui devia ser apanhado para não cair a app inteira.
  try {
    return <UtilizadoresInner currentUser={currentUser} />;
  } catch (err) {
    console.error("Erro no componente Utilizadores:", err);
    return (
      <Card style={{ textAlign: "center", padding: 40 }}>
        <div style={{ fontSize: 28, marginBottom: 12 }}>⚠️</div>
        <div style={{ fontSize: 16, fontWeight: 600, color: "#091C2A" }}>Erro ao carregar a lista de utilizadores</div>
        <div style={{ color: "#7E8388", fontSize: 12, marginTop: 8, fontFamily: "var(--fonte-numero)" }}>{String(err?.message || err)}</div>
      </Card>
    );
  }
}

function UtilizadoresInner({ currentUser }) {
  const { profiles, loading } = useProfiles();
  const [savingId, setSavingId] = useState(null);
  const [feedback, setFeedback] = useState({});

  // Bloqueio para não-admins
  if (!currentUser || currentUser.role !== "admin") {
    return (
      <Card style={{ textAlign: "center", padding: 48 }}>
        <div style={{ fontSize: 28, marginBottom: 12 }}>🔒</div>
        <div style={{ fontSize: 16, fontWeight: 600, color: "#091C2A" }}>Acesso Restrito</div>
        <div style={{ color: "#9DA2A6", fontSize: 13, marginTop: 8 }}>Apenas administradores podem gerir utilizadores.</div>
      </Card>
    );
  }

  const updateField = async (id, field, value) => {
    setSavingId(id + ":" + field);
    try {
      const { data, error } = await supabase.from("profiles").update({ [field]: value }).eq("id", id).select();
      setSavingId(null);
      if (error) {
        setFeedback(f => ({ ...f, [id]: "error" }));
        alert("Erro a guardar: " + error.message);
        return;
      }
      if (!data || data.length === 0) {
        setFeedback(f => ({ ...f, [id]: "error" }));
        alert("Não foi guardado — provavelmente RLS está a bloquear UPDATE em profiles.");
        return;
      }
      setFeedback(f => ({ ...f, [id]: "saved" }));
      setTimeout(() => setFeedback(f => { const c = { ...f }; delete c[id]; return c; }), 1500);
    } catch (err) {
      setSavingId(null);
      alert("Erro inesperado: " + (err?.message || err));
    }
  };

  const safeProfiles = Array.isArray(profiles) ? profiles : [];

  // Descrição da função de cada utilizador conforme role + approval_level
  const funcaoDescricao = (u) => {
    if (!u) return "—";
    const r = u.role || "viewer";
    const lvl = u.approval_level ?? 0;
    const cria = u.can_create_mapas;
    const parts = [];
    if (r === "admin") parts.push("Gere o ERP e os utilizadores");
    else if (r === "gestor") parts.push("Edita faturas, movimentos e fluxo");
    else if (r === "investidor") {
      const n = Array.isArray(u.empresas) ? u.empresas.length : 0;
      parts.push(n
        ? `Consulta extratos, vendas e fotos de ${n} ${n === 1 ? "projeto" : "projetos"}`
        : "Investidor sem projetos atribuídos — não vê nada");
    }
    else parts.push("Apenas consulta dados");
    if (lvl === 1) parts.push("Aprova mapas em 1.º nível");
    else if (lvl === 2) parts.push("Aprova mapas em 2.º nível (final)");
    if (cria) parts.push("Pode criar mapas de pagamento");
    return parts.join(" · ");
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <SectionTitle>Gestão de Utilizadores</SectionTitle>
        <a href="https://supabase.com/dashboard/project/esymjdrvcpwsoevnqljq/auth/users" target="_blank" rel="noopener noreferrer"
          style={{ background: "#091C2A", color: "#fff", textDecoration: "none", padding: "9px 20px", borderRadius: 8, fontSize: 13, fontWeight: 600 }}>
          + Novo Utilizador (no Supabase) ↗
        </a>
      </div>

      {/* A migração dos anexos vive aqui porque é trabalho de administração e
          corre uma vez só: fica à mão de quem tem de a correr e fora do
          caminho de toda a gente. */}
      <MigrarAnexos />

      {/* Cards dos utilizadores reais */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))", gap: 14 }}>
        {loading ? (
          <div style={{ padding: 40, textAlign: "center", color: "#7E8388", gridColumn: "1 / -1" }}>A carregar utilizadores…</div>
        ) : safeProfiles.length === 0 ? (
          <div style={{ padding: 40, textAlign: "center", color: "#7E8388", gridColumn: "1 / -1" }}>Nenhum utilizador encontrado em <code>profiles</code>.</div>
        ) : safeProfiles.map(u => {
          if (!u || !u.id) return null;
          const nome = (u.nome && String(u.nome).trim()) || "(sem nome)";
          const isCurrent = u.id === currentUser.id;
          // Só quem tem approval_level >= 1 (Felipe, Henrique, Marcelo, Marcia) pode editar acessos de outros
          const podeEditarOutros = (currentUser?.approval_level ?? 0) >= 1;
          const editavel = podeEditarOutros && !isCurrent;
          const fb = feedback[u.id];
          const roleColor = u.role === "admin" ? "#A93226" : u.role === "gestor" ? "#1F3A52" : u.role === "investidor" ? "#5A4A7A" : "#1F7A54";
          const lvlColor = u.approval_level === 1 ? "#C19A4A" : u.approval_level === 2 ? "#2C4A63" : "#B2B6B9";

          return (
            <div key={u.id} style={{ background: "#fff", border: "1px solid #E7DED2", borderRadius: 12, padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
              {/* Header do card */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
                <div style={{ display: "flex", gap: 12, alignItems: "flex-start", flex: 1, minWidth: 0 }}>
                  <div style={{ width: 40, height: 40, borderRadius: "50%", background: "#091C2A", color: "#BAA685", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, fontWeight: 700, flexShrink: 0 }}>
                    {nome.charAt(0).toUpperCase()}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 700, color: "#091C2A", fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {nome}{isCurrent && <span style={{ marginLeft: 6, fontSize: 9, color: "#1F7A54", textTransform: "uppercase", fontFamily: "var(--fonte-numero)" }}>(tu)</span>}
                    </div>
                    <div style={{ fontSize: 10, color: "#B2B6B9", fontFamily: "var(--fonte-numero)", marginTop: 2 }} title={u.id}>
                      ID {String(u.id).slice(0, 8)}…
                    </div>
                  </div>
                </div>
                {fb === "saved" && <span style={{ fontSize: 9, color: "#1F7A54", fontFamily: "var(--fonte-numero)", whiteSpace: "nowrap" }}>✓ guardado</span>}
                {fb === "error" && <span style={{ fontSize: 9, color: "#A93226", fontFamily: "var(--fonte-numero)", whiteSpace: "nowrap" }}>✗ erro</span>}
              </div>

              {/* Função (descrição amigável) */}
              <div style={{ background: "#FAF6F0", borderRadius: 8, padding: "10px 12px", borderLeft: `3px solid ${roleColor}` }}>
                <div style={{ fontSize: 9, color: "#9DA2A6", textTransform: "uppercase", fontFamily: "var(--fonte-numero)", letterSpacing: "0.07em", marginBottom: 4 }}>Função</div>
                <div style={{ fontSize: 12, color: "#091C2A", lineHeight: 1.5 }}>{funcaoDescricao(u)}</div>
              </div>

              {/* Controlos */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div>
                  <div style={{ fontSize: 9, color: "#9DA2A6", textTransform: "uppercase", fontFamily: "var(--fonte-numero)", letterSpacing: "0.07em", marginBottom: 4 }}>Perfil</div>
                  <select value={u.role || "viewer"} disabled={!editavel}
                    onChange={e => updateField(u.id, "role", e.target.value)}
                    style={{ width: "100%", background: "#F9F5EF", border: `1px solid ${roleColor}40`, borderRadius: 6, padding: "6px 8px", fontSize: 11, outline: "none", cursor: editavel ? "pointer" : "not-allowed", color: roleColor, fontWeight: 600 }}>
                    <option value="investidor">Investidor</option>
                    <option value="viewer">Visualizador</option>
                    <option value="gestor">Gestor</option>
                    <option value="admin">Administrador</option>
                  </select>
                </div>
                <div>
                  <div style={{ fontSize: 9, color: "#9DA2A6", textTransform: "uppercase", fontFamily: "var(--fonte-numero)", letterSpacing: "0.07em", marginBottom: 4 }}>Aprovação</div>
                  <select value={u.approval_level ?? 0} disabled={!editavel}
                    onChange={e => updateField(u.id, "approval_level", parseInt(e.target.value))}
                    style={{ width: "100%", background: "#F9F5EF", border: `1px solid ${lvlColor}40`, borderRadius: 6, padding: "6px 8px", fontSize: 11, outline: "none", cursor: editavel ? "pointer" : "not-allowed", color: lvlColor, fontWeight: 600 }}>
                    <option value={0}>Sem aprovação</option>
                    <option value={1}>Nível 1</option>
                    <option value={2}>Nível 2 (final)</option>
                  </select>
                </div>
              </div>

              {/* Projetos visíveis — só relevante para investidores */}
              {u.role === "investidor" && (
                <div style={{ borderTop: "1px solid #F7F2EA", paddingTop: 10 }}>
                  <div style={{ fontSize: 9, color: "#9DA2A6", textTransform: "uppercase", fontFamily: "var(--fonte-numero)", letterSpacing: "0.07em", marginBottom: 6 }}>
                    Projetos a que tem acesso
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 168, overflowY: "auto" }}>
                    {EMPRESAS.map(emp => {
                      const lista = Array.isArray(u.empresas) ? u.empresas : [];
                      const marcado = lista.includes(emp.id);
                      return (
                        <label key={emp.id} style={{ display: "flex", alignItems: "center", gap: 7, cursor: editavel ? "pointer" : "not-allowed", opacity: editavel ? 1 : 0.6 }}>
                          <input type="checkbox" checked={marcado} disabled={!editavel}
                            onChange={e => {
                              const nova = e.target.checked
                                ? [...lista, emp.id]
                                : lista.filter(x => x !== emp.id);
                              updateField(u.id, "empresas", nova);
                            }}
                            style={{ width: 14, height: 14, cursor: editavel ? "pointer" : "not-allowed" }} />
                          <span style={{ fontSize: 11, color: marcado ? "#091C2A" : "#8E9398" }}>{emp.nome}</span>
                        </label>
                      );
                    })}
                  </div>
                  {(!u.empresas || u.empresas.length === 0) && (
                    <div style={{ fontSize: 10, color: "#A8762F", marginTop: 6 }}>
                      Sem projetos marcados — este utilizador não vê dados nenhuns.
                    </div>
                  )}
                </div>
              )}

              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: editavel ? "pointer" : "not-allowed", paddingTop: 4, borderTop: "1px solid #F7F2EA", opacity: editavel ? 1 : 0.6 }}>
                <input type="checkbox" checked={!!u.can_create_mapas} disabled={!editavel}
                  onChange={e => updateField(u.id, "can_create_mapas", e.target.checked)}
                  style={{ cursor: editavel ? "pointer" : "not-allowed", width: 16, height: 16 }} />
                <span style={{ fontSize: 11, color: "#5C6166" }}>Pode criar mapas de pagamento</span>
              </label>
              {!podeEditarOutros && !isCurrent && (
                <div style={{ fontSize: 9, color: "#9DA2A6", fontStyle: "italic", textAlign: "center", padding: "6px 0 0" }}>
                  🔒 Só aprovadores N1/N2 podem alterar acessos
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Legenda */}
      <Card>
        <SectionTitle>O que cada perfil pode fazer</SectionTitle>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14, marginBottom: 22 }}>
          {[
            { label: "Administrador", color: "#A93226", perms: ["Ver tudo no ERP", "Editar tudo", "Gerir utilizadores", "Aceder a dados sensíveis"] },
            { label: "Gestor", color: "#1F3A52", perms: ["Ver tudo", "Editar faturas", "Adicionar movimentos", "Exportar dados"] },
            { label: "Visualizador", color: "#1F7A54", perms: ["Ver saldos", "Ver extratos", "Ver Real×Orçado", "Sem edição"] },
            { label: "Investidor", color: "#5A4A7A", perms: ["Só os projetos marcados", "Extratos do seu projeto", "Vendas do seu projeto", "Fotos do seu projeto"] },
          ].map((p, i) => (
            <div key={i} style={{ background: "#FBF7F1", borderRadius: 10, padding: 16, borderLeft: `4px solid ${p.color}` }}>
              <div style={{ fontWeight: 700, color: "#091C2A", marginBottom: 10, fontSize: 14 }}>{p.label}</div>
              {p.perms.map(perm => (
                <div key={perm} style={{ fontSize: 12, color: "#4A5055", marginBottom: 5, display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ color: p.color }}>✓</span>{perm}
                </div>
              ))}
            </div>
          ))}
        </div>

        <SectionTitle>Níveis de aprovação para Mapas de Pagamento</SectionTitle>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
          {[
            { label: "Sem aprovação (0)", color: "#7E8388", desc: "Pode criar mapas mas não aprova. Útil para quem prepara o trabalho operacional." },
            { label: "Nível 1", color: "#C19A4A", desc: "Primeira aprovação do mapa. Verifica os itens e encaminha para o nível 2." },
            { label: "Nível 2", color: "#2C4A63", desc: "Aprovação final. Após este nível o mapa fica pronto para pagamento." },
          ].map((p, i) => (
            <div key={i} style={{ background: "#FBF7F1", borderRadius: 10, padding: 16, borderLeft: `4px solid ${p.color}` }}>
              <div style={{ fontWeight: 700, color: "#091C2A", marginBottom: 6, fontSize: 14 }}>{p.label}</div>
              <div style={{ fontSize: 12, color: "#5C6166", lineHeight: 1.5 }}>{p.desc}</div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

// ─── IMPORTAR VIEW ────────────────────────────────────────────────────────────
function ImportarView({faturas, setFaturas, caixaUnico, setCaixaUnico, setTab, addFatura, addFaturas, setLastImportedConta, grupo, setGrupo}) {
  const [subTab, setSubTab] = useState("fatura");

  const handleSaveMovimentos = async ({ empresa, banco, movimentos }) => {
    const lastSaldo = movimentos.find(m => m.saldo && m.saldo !== 0)?.saldo || 0;
    let contaIdToUpdate = null;
    let insertedCount = 0;
    let skippedCount = 0;
    let errorMsg = "";
    // Não mudamos de tab aqui — o ImportarExtrato precisa de continuar montado
    // para receber o resultado e mostrar o ecrã verde/vermelho.

    setCaixaUnico(prev => {
      const updated = JSON.parse(JSON.stringify(prev));
      if (!updated[empresa]) updated[empresa] = [];
      const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g,"");
      const contaIdx = updated[empresa].findIndex(c => norm(c.banco) === norm(banco));
      const newMovs = movimentos.map(m => ({
        data: m.data, movimento: m.movimento, valor: m.valor,
        saldo: m.saldo, categoria: m.catEditada || m.categoria || "",
        detalhes: m.detalhes || "",
      }));
      if (contaIdx >= 0) {
        const existing = updated[empresa][contaIdx].movimentos || [];
        const existingKeys = new Set(existing.map(m => m.data+"_"+m.movimento+"_"+m.valor+"_"+m.saldo));
        const toAdd = newMovs.filter(m => !existingKeys.has(m.data+"_"+m.movimento+"_"+m.valor+"_"+m.saldo));
        contaIdToUpdate = updated[empresa][contaIdx].conta_id;
        updated[empresa][contaIdx] = {
          ...updated[empresa][contaIdx],
          saldo: lastSaldo,
          movimentos: [...existing, ...toAdd],
        };
      } else {
        const contaId = empresa+"_"+banco.toLowerCase().replace(/\s/g,"");
        contaIdToUpdate = contaId;
        updated[empresa] = [...updated[empresa], {
          conta_id: contaId, banco, sheet: empresa+"-"+banco,
          saldo: lastSaldo, movimentos: newMovs,
        }];
      }
      return updated;
    });

    if (!contaIdToUpdate) {
      return { ok: false, inserted: 0, skipped: 0, error: "conta_id não resolvido" };
    }

    try {
      // Garantir que a conta existe na tabela 'contas' (caso seja uma conta nova)
      await supabase.from('contas').upsert({
        id: contaIdToUpdate,
        empresa_id: empresa,
        banco,
        saldo: lastSaldo,
        updated_at: new Date().toISOString(),
      });

      // Get current existing movimentos for this conta (fresh from Supabase)
      const { data: existing, error: selErr } = await supabase
        .from('movimentos')
        .select('data, movimento, valor, saldo')
        .eq('conta_id', contaIdToUpdate);
      if (selErr) throw selErr;

      const existingKeys = new Set((existing||[]).map(m =>
        `${m.data}_${m.movimento}_${m.valor}_${m.saldo}`
      ));

      // Get current max seq — ignora NULL (NULLS LAST), senão pode vir null e ficar maxSeq baixo
      const { data: seqData } = await supabase
        .from('movimentos')
        .select('seq')
        .eq('conta_id', contaIdToUpdate)
        .not('seq', 'is', null)
        .order('seq', { ascending: false })
        .limit(1);
      const maxSeq = (seqData?.[0]?.seq ?? 0) + 10000;

      const filtered = movimentos
        .map((m, idx) => ({ m, idx }))
        .filter(({ m }) => !existingKeys.has(`${m.data}_${m.movimento}_${m.valor}_${m.saldo}`));
      skippedCount = movimentos.length - filtered.length;

      // `semCaracteresInvalidos` é a última rede: o leitor do extrato já limpa
      // o texto, mas uma categoria escolhida à mão ou um nome de banco com
      // lixo lá dentro chegariam aqui por outro caminho. Sem isto, um único
      // caracter de controlo faz o Postgres recusar o lote inteiro [22P05] e
      // o ecrã diz "0 movimentos inseridos" sem dizer qual é a linha.
      const toInsert = filtered.map(({ m, idx }) => semCaracteresInvalidos({
          conta_id: contaIdToUpdate,
          empresa_id: empresa,
          banco,
          data: m.data,
          movimento: m.movimento,
          valor: m.valor,
          saldo: m.saldo || 0,
          categoria: m.catEditada || m.categoria || '',
          detalhes: m.detalhes || '',
          seq: maxSeq + (filtered.length - idx),
        }));

      if (toInsert.length > 0) {
        for (let i = 0; i < toInsert.length; i += 200) {
          const chunk = toInsert.slice(i, i + 200);
          const { data: insData, error: insErr } = await supabase.from('movimentos').insert(chunk).select();
          if (insErr) {
            console.error('❌ Insert movimentos error:', insErr);
            console.error('   message:', insErr.message);
            console.error('   details:', insErr.details);
            console.error('   hint:', insErr.hint);
            console.error('   code:', insErr.code);
            console.error('   payload (1ª linha):', chunk[0]);
            throw new Error(
              `${insErr.message || 'insert falhou'}${insErr.details ? ' · ' + insErr.details : ''}${insErr.hint ? ' · ' + insErr.hint : ''}${insErr.code ? ' [' + insErr.code + ']' : ''}`
            );
          }
          insertedCount += (insData?.length ?? chunk.length);
        }
        console.log(`✅ ${insertedCount} novos movimentos → Supabase (saldo=${lastSaldo})`);
      } else {
        console.log(`ℹ️ Nenhum movimento novo. ${skippedCount} já existiam.`);
      }

      // Update saldo da conta (após inserts ok)
      await supabase.from('contas')
        .update({ saldo: lastSaldo, updated_at: new Date().toISOString() })
        .eq('id', contaIdToUpdate);

      // Auto-open this conta in ExtratosView after data is in Supabase
      setLastImportedConta({ empresa, banco, contaId: contaIdToUpdate });
      return { ok: true, inserted: insertedCount, skipped: skippedCount, error: "" };
    } catch(e) {
      console.error('Supabase sync error:', e);
      errorMsg = e?.message || String(e);
      setLastImportedConta({ empresa, banco, contaId: contaIdToUpdate });
      return { ok: false, inserted: insertedCount, skipped: skippedCount, error: errorMsg };
    }
  }

  return (
    <div style={{display:"flex",flexDirection:"column",gap:20}}>
      <div style={{display:"flex",gap:4,background:"#fff",border:"1px solid #E7DED2",borderRadius:12,padding:6,width:"fit-content"}}>
        {[["fatura","🧾 Importar Fatura"],["extrato","📄 Importar Extrato"]].map(([id,label])=>(
          <button key={id} onClick={()=>setSubTab(id)}
            style={{background:subTab===id?"#091C2A":"none",color:subTab===id?"#fff":"#7E8388",border:"none",padding:"8px 20px",borderRadius:8,fontSize:13,cursor:"pointer",fontWeight:subTab===id?700:400,transition:"all 0.15s"}}>
            {label}
          </button>
        ))}
      </div>
      <div style={{background:"#fff",border:"1px solid #E7DED2",borderRadius:14,padding:28}}>
        {subTab==="fatura" && (
          <ImportarFatura onSave={async (arr) => {
            // arr é um array de objectos (1 fatura, ou N parcelas).
            // Mapeamos o schema do form para o schema da tabela `faturas`.
            const rows = arr.map(fat => ({
              id: fat.id,
              empresa: fat.empresa,
              projeto: fat.projeto || "",
              fatura: fat.numero_fatura || fat.id,
              fornecedor: fat.fornecedor_nome,
              categoria: fat.categoria,
              // Nos projetos HDG é a subcategoria que é a linha do fluxo
              // operacional ("Obras > Gastos com Obras"). Sem ela, a fatura
              // ficava com o bloco e nunca encontrava a sua linha.
              subcategoria: fat.subcategoria || "",
              tipo_projeto: "Residencial",
              valor: parseFloat(fat.valor_total) || 0,
              vencimento: fat.data_vencimento || fat.data_fatura || null,
              status: fat.status || "Pendente",
              obs: fat.descricao_servico || fat.notas || "",
              anexo_nome: fat.anexo_nome || "",
              anexo_b64: fat.anexo_b64 || "",
              // Dados de IVA: o leitor por IA já os extraía da fatura, mas eram
              // deitados fora aqui. São eles que alimentam o apuramento.
              // A data da fatura é a de EMISSÃO — não confundir com vencimento.
              data_fatura: fat.data_fatura || fat.data_vencimento || null,
              valor_base: fat.valor_base != null ? parseFloat(fat.valor_base) || 0 : null,
              valor_iva:  fat.valor_iva  != null ? parseFloat(fat.valor_iva)  || 0 : null,
              taxa_iva:   fat.taxa_iva   !== "" && fat.taxa_iva != null ? parseFloat(fat.taxa_iva) || 0 : null,
              iva_estimado: false,            // veio da fatura, não foi deduzido
              // Quem lançou a fatura disse se o pagamento deduz IVA ou não.
              iva_dedutivel: fat.iva_dedutivel !== false,
              fornecedor_nif: fat.fornecedor_nif || null,
            }));
            let { data, error } = await (addFaturas
              ? addFaturas(rows)
              : Promise.resolve({ data: null, error: new Error("addFaturas não disponível") })
            );
            // Migração do IVA ainda por correr: grava sem esses campos em vez
            // de perder a fatura, e diz-se porquê.
            if (error && /iva_dedutivel|valor_base|valor_iva|taxa_iva|data_fatura|iva_estimado|fornecedor_nif/
                  .test(`${error.message || ""} ${error.details || ""} ${error.hint || ""}`)) {
              const simples = rows.map(({ data_fatura, valor_base, valor_iva, taxa_iva,
                                          iva_estimado, iva_dedutivel, fornecedor_nif, ...r }) => r);
              ({ data, error } = await addFaturas(simples));
              if (!error) alert(
                "A fatura foi guardada, mas sem os dados de IVA: faltam as colunas na base de dados."
                + "\n\nCorre no Supabase os ficheiros iva-1 a iva-8.");
            }
            if (error) {
              const msg = `${error.message || 'insert falhou'}${error.details ? ' · ' + error.details : ''}${error.hint ? ' · ' + error.hint : ''}${error.code ? ' ['+error.code+']' : ''}`;
              return { ok: false, inserted: 0, error: msg };
            }
            // Se a fatura pertence a um grupo diferente do que está filtrado,
            // muda para "Todos" — senão ela é guardada mas fica invisível.
            const empGravada = EMPRESAS_ALL.find(e => e.id === rows[0]?.empresa);
            if (empGravada && grupo && grupo !== "Todos" && empGravada.grupo !== grupo) {
              setGrupo?.("Todos");
            }
            // Vai para Contas a Pagar após sucesso
            setTimeout(()=>setTab("pagar"), 1500);
            return { ok: true, inserted: (data?.length ?? rows.length), error: "" };
          }}/>
        )}
        {subTab==="extrato" && <ImportarExtrato onSaveMovimentos={handleSaveMovimentos} onGoToExtrato={()=>setTab("extrato")}/>}
      </div>
    </div>
  );
}

// ─── ROOT ─────────────────────────────────────────────────────────────────────
// O perfil "investidor" vê apenas Extratos, Comercial e Fotos — e, dentro
// desses, só as empresas que lhe forem atribuídas (profiles.empresas).
const TABS_CONFIG = [
  {id:"ir",        label:"Investor Relations", roles:["admin","gestor","viewer","investidor"]},
  {id:"extrato",   label:"Extratos",          roles:["admin","gestor","viewer","investidor"]},
  {id:"caixa",     label:"Caixa Único",       roles:["admin","gestor","viewer"]},
  {id:"comercial", label:"Comercial",          roles:["admin","gestor","viewer","investidor"]},
  {id:"fotos",     label:"Fotos",              roles:["admin","gestor","viewer","investidor"]},
  {id:"fluxo",     label:"Fluxo Futuro",       roles:["admin","gestor","viewer"]},
  {id:"realizado", label:"Fluxo Realizado",    roles:["admin","gestor","viewer"]},
  {id:"receber",   label:"Contas a Receber",  roles:["admin","gestor","viewer","investidor"]},
  {id:"pagar",     label:"Contas a Pagar",     roles:["admin","gestor","viewer","investidor"]},
  {id:"iva",       label:"IVA",               roles:["admin","gestor","viewer"]},
  {id:"pagamentos",label:"Pagamentos",         roles:["admin","gestor","viewer"]},
  {id:"questoes",  label:"Questões",           roles:["admin","gestor","investidor"]},
  {id:"importar",  label:"Importar",           roles:["admin","gestor"]},
  {id:"users",     label:"Utilizadores",       roles:["admin"]},
];

// ─── Error Boundary global ──────────────────────────────────────────────────
// Captura erros em runtime em qualquer subárvore para evitar a tela branca.
// Mostra mensagem útil e permite recarregar.
class TabErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { err: null }; }
  static getDerivedStateFromError(err) { return { err }; }
  componentDidCatch(err, info) { console.error("Tab error:", err, info); }
  render() {
    if (this.state.err) {
      return (
        <div style={{ background: "#fff", border: "1px solid #EFCFC9", borderRadius: 12, padding: 40, textAlign: "center" }}>
          <div style={{ fontSize: 36, marginBottom: 12 }}>⚠️</div>
          <div style={{ fontSize: 16, fontWeight: 600, color: "#091C2A" }}>Algo correu mal nesta aba</div>
          <div style={{ color: "#7E8388", fontSize: 12, marginTop: 8, fontFamily: "var(--fonte-numero)", maxWidth: 600, marginLeft: "auto", marginRight: "auto" }}>
            {String(this.state.err?.message || this.state.err)}
          </div>
          <button onClick={() => this.setState({ err: null })}
            style={{ marginTop: 18, background: "#091C2A", color: "#fff", border: "none", padding: "9px 22px", borderRadius: 8, fontSize: 13, cursor: "pointer", fontWeight: 600 }}>
            Tentar novamente
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const { user, profile, loading: authLoading, signIn, signOut } = useAuth();
  const { faturas, loading: faturasLoading, erro: erroFaturas, addFatura, addFaturas, updateFatura, deleteFatura } = useFaturas();
  const { pagamentos: pagamentosExtras, loading: pagamentosLoading, addPagamento, updatePagamento, deletePagamento, addPagamentos, apagarPagamentos } = usePagamentosExtras();
  const { contas: supaContas, updateSaldo, upsertConta } = useContas();
  const { counts: movCounts, reload: reloadMovCounts } = useMovimentosCounts();
  const { profiles } = useProfiles();
  const {
    questionamentos, loading: questoesLoading, error: questoesErro,
    addQuestionamento: inserirQuestionamento, updateQuestionamento,
    deleteQuestionamento, marcarLida,
  } = useQuestionamentos();

  const [tab, setTab] = useState("extrato");

  // ─── Notificação de questionamentos ───────────────────────────────────────
  // Quando um investidor coloca uma dúvida, todos os gestores são avisados:
  //   · contador no separador "Questões" (sempre);
  //   · aviso flutuante no ecrã de quem tem o ERP aberto (via realtime);
  //   · notificação do sistema, se o gestor tiver autorizado o browser;
  //   · email, se a função notificar-questao estiver configurada no Netlify.
  const [avisos, setAvisos] = useState([]);
  const jaAvisado = useRef(new Set());
  const abertoEm = useRef(Date.now());

  useEffect(() => {
    const role = profile?.role;
    if (role !== "admin" && role !== "gestor") return;
    const novas = (questionamentos || []).filter(q =>
      q.status === "aberto" &&
      !jaAvisado.current.has(q.id) &&
      !(Array.isArray(q.lido_por) ? q.lido_por : []).includes(user?.id) &&
      new Date(q.created_at || 0).getTime() > abertoEm.current
    );
    if (!novas.length) return;
    novas.forEach(q => jaAvisado.current.add(q.id));
    setAvisos(a => [...novas, ...a].slice(0, 4));
    try {
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        novas.forEach(q => new Notification("Nova questão de investidor", {
          body: `${q.autor_nome || "Investidor"}: ${String(q.texto || "").slice(0, 120)}`,
          tag: q.id,
        }));
      }
    } catch {}
  }, [questionamentos, profile?.role, user?.id]);

  useEffect(() => {
    if (!avisos.length) return;
    const t = setTimeout(() => setAvisos(a => a.slice(0, -1)), 14000);
    return () => clearTimeout(t);
  }, [avisos]);

  // Insere a questão e avisa os gestores por email (se estiver configurado).
  // O email é acessório: se falhar, a questão fica na mesma e o aviso in-app
  // chega à mesma pelo realtime.
  const addQuestionamento = async (q) => {
    const res = await inserirQuestionamento(q);
    if (!res?.error) {
      try {
        await fetch("/.netlify/functions/notificar-questao", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            empresa: q.empresa, autor: q.autor_nome || q.autor_email,
            texto: q.texto, mov_data: q.mov_data,
            mov_descricao: q.mov_descricao, mov_valor: q.mov_valor,
          }),
        });
      } catch (e) { console.warn("notificar-questao:", e?.message || e); }
    }
    return res;
  };

  const [extratoRefreshKey, setExtratoRefreshKey] = useState(0);
  const [lastImportedConta, setLastImportedConta] = useState(null);

  // Tema (light/dark) — persistido em localStorage e aplicado a <html data-theme="...">
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem("lpx_theme") || "light"; } catch { return "light"; }
  });
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try { localStorage.setItem("lpx_theme", theme); } catch {}
  }, [theme]);
  const toggleTheme = () => setTheme(t => t === "dark" ? "light" : "dark");

  // Grupo ativo (Todos / LPX / HDG) — filtra todos os separadores de uma vez
  const [grupo, setGrupo] = useState(() => {
    try { return localStorage.getItem("lpx_grupo") || "Todos"; } catch { return "Todos"; }
  });
  useEffect(() => {
    try { localStorage.setItem("lpx_grupo", grupo); } catch {}
  }, [grupo]);

  // caixaUnico is built from Supabase contas + local JSON for movimentos structure
  const [caixaUnico, setCaixaUnico] = useState({});

  // Load caixaUnico from JSON for movimentos structure (saldos come from Supabase)
  useEffect(() => {
    fetch("/caixa_unico_v2.json").then(r=>r.json()).then(d=>setCaixaUnico(d)).catch(()=>{});
  }, []);

  // Merge live Supabase saldos into caixaUnico — real-time
  useEffect(() => {
    if (!supaContas.length) return;
    setCaixaUnico(prev => {
      const updated = JSON.parse(JSON.stringify(prev));
      supaContas.forEach(sc => {
        if (updated[sc.empresa_id]) {
          const idx = updated[sc.empresa_id].findIndex(c => c.conta_id === sc.id || c.banco === sc.banco);
          if (idx >= 0) updated[sc.empresa_id][idx].saldo = sc.saldo;
        }
      });
      return updated;
    });
  }, [supaContas]);

  const handleSetCaixaUnico = (updater) => {
    setCaixaUnico(prev => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      return next;
    });
  };

  const handleAddFatura = async (fat) => {
    await addFatura(fat);
    setTimeout(() => setTab("pagar"), 1500);
  };

  const handleSetFaturas = (_updater) => {
    // no-op: faturas come from Supabase realtime
  };

  if (authLoading) return (
    <div style={{minHeight:"100vh",background:"#071320",display:"flex",alignItems:"center",justifyContent:"center"}}>
      <div style={{color:"#BAA685",fontSize:18,fontFamily: "var(--fonte-titulo)"}}>A carregar...</div>
    </div>
  );

  if (!user) return <Login />;

  // Build user object from Supabase profile
  const currentUser = {
    id: user.id,
    nome: profile?.nome || user.email?.split('@')[0] || 'Utilizador',
    email: user.email,
    role: profile?.role || 'viewer',
    approval_level: profile?.approval_level || 0,
    can_create_mapas: profile?.can_create_mapas || false,
    empresas: Array.isArray(profile?.empresas) ? profile.empresas : [],
  };

  const canEdit = currentUser.role === "admin" || currentUser.role === "gestor";
  const questoesPorLer = porLer(questionamentos, currentUser);
  const availTabs = TABS_CONFIG.filter(t => t.roles.includes(currentUser.role));

  // Empresas visíveis: o investidor só vê as que lhe foram atribuídas.
  // Isto é a camada de UI — o isolamento real é imposto por RLS na base de dados.
  const isInvestidor = currentUser.role === "investidor";
  const empresasDoUtilizador = isInvestidor
    ? EMPRESAS.filter(e => currentUser.empresas.includes(e.id))
    : EMPRESAS;

  // Filtro de grupo (LPX / HDG) — aplica-se a todos os separadores de uma vez.
  const gruposDisponiveis = GRUPOS.filter(g => empresasDoUtilizador.some(e => e.grupo === g));
  const empresasVisiveis = grupo === "Todos"
    ? empresasDoUtilizador
    : empresasDoUtilizador.filter(e => e.grupo === grupo);

  return (
    <div style={{minHeight:"100vh",background:COR.fundo}}>
      {/* Topbar */}
      <div style={{background:COR.navy,padding:"0 28px",position:"sticky",top:0,zIndex:50}}>
        <div style={{display:"flex",alignItems:"center",gap:18,height:60}}>
          <Logo altura={22} cor={COR.ouro}/>
          <div style={{width:1,height:24,background:"rgba(186,166,133,0.28)"}}/>
          <div style={{fontSize:13,color:COR.sobreEscuro,fontFamily:FONTE.titulo,fontWeight:300,letterSpacing:"0.02em",whiteSpace:"nowrap"}}>{BRAND.tagline}</div>

          {/* Seletor de grupo — filtra todos os separadores */}
          {gruposDisponiveis.length > 1 && (
            <div style={{display:"flex",alignItems:"center",gap:6,marginLeft:16,flex:1}}>
              <span style={{fontSize:8.5,color:COR.sobreEscuroTenue,textTransform:"uppercase",letterSpacing:"0.16em",fontWeight:500}}>Grupo</span>
              <div style={{display:"flex",background:"rgba(252,243,235,0.07)",borderRadius:RAIO.pequeno,padding:2,gap:2}}>
                {["Todos",...gruposDisponiveis].map(g=>{
                  const ativo = grupo===g;
                  return (
                    <button key={g} onClick={()=>setGrupo(g)} title={g==="Todos"?"Ver todas as empresas":GRUPOS_INFO[g]?.descricao||g}
                      style={{background:ativo?COR.ouro:"transparent",color:ativo?COR.navy:COR.sobreEscuroTenue,border:"none",padding:"5px 13px",borderRadius:4,fontSize:11,fontWeight:ativo?600:400,cursor:"pointer",letterSpacing:"0.04em"}}>
                      {g}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {gruposDisponiveis.length <= 1 && <div style={{flex:1}}/>}

          {/* User badge */}
          <div style={{display:"flex",alignItems:"center",gap:9,borderLeft:"1px solid rgba(186,166,133,0.22)",paddingLeft:16,marginLeft:8}}>
            <div style={{width:30,height:30,borderRadius:"50%",border:`1px solid ${COR.ouro}`,color:COR.ouro,display:"flex",alignItems:"center",justifyContent:"center",fontSize:12,fontWeight:500}}>
              {currentUser.nome.charAt(0).toUpperCase()}
            </div>
            <div>
              <div style={{fontSize:12,fontWeight:500,color:COR.sobreEscuro,lineHeight:1.3}}>
                {currentUser.nome}
                <span title="Versão publicada" style={{fontSize:9,color:COR.sobreEscuroTenue,fontWeight:400,marginLeft:6}}>{VERSAO}</span>
              </div>
              <div style={{display:"flex",gap:4,alignItems:"center"}}>
                <Chip text={ROLE_LABELS[currentUser.role]} color={ROLE_COLORS[currentUser.role]}/>
                {currentUser.approval_level === 1 && <Chip text="Aprovador N1" color="#C19A4A"/>}
                {currentUser.approval_level === 2 && <Chip text="Aprovador N2" color="#2C4A63"/>}
              </div>
            </div>
            <button onClick={toggleTheme} title={theme==="dark"?"Mudar para tema claro":"Mudar para tema escuro"}
              style={{background:"none",border:"1px solid rgba(186,166,133,0.30)",borderRadius:RAIO.pequeno,padding:"4px 9px",fontSize:12,color:COR.ouro,cursor:"pointer",marginLeft:4}}>
              {theme==="dark" ? "☀" : "☾"}
            </button>
            <button onClick={signOut}
              style={{background:"none",border:"1px solid rgba(186,166,133,0.30)",borderRadius:RAIO.pequeno,padding:"4px 11px",fontSize:11,color:COR.ouro,cursor:"pointer",marginLeft:4,letterSpacing:"0.04em"}}>Sair</button>
          </div>
        </div>

        {/* Segunda linha: os separadores. Com onze, numa linha só não cabem —
            e empilhados ficam a competir com a identidade. */}
        <div style={{display:"flex",gap:0,flexWrap:"wrap",borderTop:"1px solid rgba(186,166,133,0.14)"}}>
          {availTabs.map(t=>(
            <button key={t.id} onClick={()=>{
              setTab(t.id);
              if (t.id === "extrato") reloadMovCounts?.();
            }}
              style={{background:"none",color:tab===t.id?COR.creme:COR.sobreEscuroTenue,border:"none",
                      borderBottom:`2px solid ${tab===t.id?COR.ouro:"transparent"}`,
                      padding:"13px 15px 11px",fontSize:12,cursor:"pointer",
                      fontWeight:tab===t.id?500:400,whiteSpace:"nowrap",position:"relative",letterSpacing:"0.015em"}}>
              {t.label}
              {t.id==="questoes" && questoesPorLer > 0 && (
                <span title={`${questoesPorLer} questão(ões) por ler`}
                  style={{marginLeft:6,background:COR.ouro,color:COR.navy,borderRadius:20,padding:"1px 6px",fontSize:9.5,fontWeight:700,verticalAlign:"middle"}}>
                  {questoesPorLer}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      <div style={{padding:"32px 28px 56px",maxWidth:1560,margin:"0 auto"}}>
        <TabErrorBoundary key={tab}>
          {tab==="extrato"   && <ExtratosView EMPRESAS={empresasVisiveis} extrato={[]} caixaUnico={caixaUnico} setCaixaUnico={handleSetCaixaUnico} currentUser={currentUser} autoOpenConta={lastImportedConta} movCounts={movCounts} faturas={faturas} pagamentosExtras={pagamentosExtras} onUpdateFatura={updateFatura} onUpdatePagamento={updatePagamento} questionamentos={questionamentos} addQuestionamento={addQuestionamento} onVerQuestoes={()=>setTab("questoes")}/>}
          {tab==="caixa"     && <CaixaUnicoView currentUser={currentUser} empresasVisiveis={empresasVisiveis}/>}
          {tab==="comercial" && <ComercialView currentUser={currentUser} onAddFatura={addFatura} empresasVisiveis={empresasVisiveis}/>}
          {tab==="ir"        && <IRView currentUser={currentUser} empresasVisiveis={empresasVisiveis}/>}
          {tab==="fotos"     && <FotosView currentUser={currentUser} empresasVisiveis={empresasVisiveis}/>}
          {tab==="fluxo"     && <FluxoFuturo faturas={faturas} faturasLoading={faturasLoading} pagamentosExtras={pagamentosExtras} pagamentosLoading={pagamentosLoading} onAddPagamento={addPagamento} onUpdatePagamento={updatePagamento} onDeletePagamento={deletePagamento} onAddPagamentos={addPagamentos} onApagarPagamentos={apagarPagamentos} onUpdateFatura={updateFatura} onDeleteFatura={deleteFatura} currentUser={currentUser} EMPRESAS={empresasVisiveis} caixaUnico={caixaUnico}/>}
          {tab==="realizado" && <FluxoRealizado currentUser={currentUser} EMPRESAS={empresasVisiveis}/>}
          {tab==="receber"   && <ContasReceber currentUser={currentUser} empresasVisiveis={empresasVisiveis}/>}
          {tab==="pagar"     && <ContasPagar canEdit={canEdit && !isInvestidor} EMPRESAS={empresasVisiveis} erroFaturas={erroFaturas} faturas={faturas} setFaturas={handleSetFaturas} addFatura={addFatura} updateFatura={updateFatura} deleteFatura={deleteFatura}/>}
          {tab==="pagamentos"&& <PagamentosView faturas={faturas.filter(f=>empresasVisiveis.some(e=>e.id===f.empresa)||!f.empresa)} pagamentosExtras={pagamentosExtras.filter(p=>empresasVisiveis.some(e=>e.id===p.empresa)||!p.empresa)} faturasTodas={faturas} pagamentosTodos={pagamentosExtras} currentUser={currentUser} profiles={profiles}/>}
          {tab==="iva"       && <IVAView currentUser={currentUser} empresasVisiveis={empresasVisiveis}/>}
          {tab==="questoes"  && <Questoes currentUser={currentUser} questionamentos={questionamentos} loading={questoesLoading} error={questoesErro} updateQuestionamento={updateQuestionamento} deleteQuestionamento={deleteQuestionamento} marcarLida={marcarLida} empresasVisiveis={empresasVisiveis}/>}
          {tab==="users"     && <Utilizadores currentUser={currentUser}/>}
          {tab==="importar"  && <ImportarView
            faturas={faturas} setFaturas={handleSetFaturas}
            caixaUnico={caixaUnico} setCaixaUnico={handleSetCaixaUnico}
            setTab={setTab} addFatura={addFatura} addFaturas={addFaturas}
            setLastImportedConta={setLastImportedConta}
            grupo={grupo} setGrupo={setGrupo}
          />}
        </TabErrorBoundary>
      </div>

      {/* Avisos de novas questões — aparecem a quem está com o ERP aberto */}
      {avisos.length > 0 && (
        <div style={{position:"fixed",right:20,bottom:20,zIndex:300,display:"flex",flexDirection:"column",gap:10,maxWidth:340}}>
          {avisos.map(q=>(
            <div key={q.id} onClick={()=>{setTab("questoes");setAvisos(a=>a.filter(x=>x.id!==q.id));}}
              style={{background:"#091C2A",color:"#fff",borderRadius:12,padding:"13px 16px",cursor:"pointer",boxShadow:"0 8px 28px rgba(0,0,0,0.22)"}}>
              <div style={{display:"flex",justifyContent:"space-between",gap:10,alignItems:"center"}}>
                <span style={{fontSize:10,color:"#9aa4b5",fontFamily: "var(--fonte-numero)",textTransform:"uppercase",letterSpacing:"0.07em"}}>Nova questão</span>
                <span onClick={e=>{e.stopPropagation();setAvisos(a=>a.filter(x=>x.id!==q.id));}}
                  style={{color:"#6E7378",fontSize:14,lineHeight:1,cursor:"pointer"}}>×</span>
              </div>
              <div style={{fontSize:12.5,marginTop:6,lineHeight:1.45}}>{String(q.texto||"").slice(0,130)}</div>
              <div style={{fontSize:10.5,color:"#8B98A3",marginTop:6}}>
                {q.autor_nome||"Investidor"} · {EMPRESAS.find(e=>e.id===q.empresa)?.nome||q.empresa}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
