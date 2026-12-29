import { useState, useMemo, useEffect } from "react";
import { origemDoAnexo, fonteDoAnexo, ehPdf, ehImagem } from "./anexos.js";
import { useMapasPagamento, useMapaItens, lerAnexo,
         useItensEmMapa, usePrevisoesBaixas, useDespesasRecorrentes } from "./hooks.js";
import { supabase } from "./supabase.js";
import { fmtEUR, fmtDataHora } from "./formato.js";
import { statusFatura, faturaPaga } from "./status.js";
import { ocorrenciasParaMapa, partirOcorrenciaId, pontuar } from "./ocorrenciasMapa.js";
import { ocorrenciasDe } from "./recorrentes.js";
import { EMPRESAS } from "./empresas.js";

const fmtFull = (v) => fmtEUR(v);
const fmtDate = (s) => {
  if (!s || typeof s !== "string" || s.length < 10) return s || "—";
  const m = s.substring(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : s;
};
const fmtDateTime = (s) => {
  if (!s) return "—";
  const d = new Date(s);
  if (isNaN(d.getTime())) return s;
  return fmtDataHora(d);
};

// Texto que vai para dentro do HTML do mapa impresso.
//
// Aqui entra texto escrito por pessoas — a observação de uma fatura, o nome
// de um fornecedor. Trocar só o "<" deixava passar o "&", e um fornecedor
// escrito "Silva & Filhos" saía do PDF com entidades meias feitas. Trata-se
// dos cinco de uma vez.
const escapar = (t) => String(t ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const STATUS_INFO = {
  pendente_nivel_1: { label: "Pendente N1", color: "#C19A4A", bg: "#F6ECD6" },
  pendente_nivel_2: { label: "Pendente N2", color: "#2C4A63", bg: "#E0E9F0" },
  aprovado:         { label: "Aprovado",     color: "#1F7A54", bg: "#E2EFE8" },
  recusado:         { label: "Recusado",     color: "#A93226", bg: "#F6DED9" },
};

// `faturas` e `pagamentosExtras` vêm filtrados pelo grupo escolhido no topo
// da app (LPX / HDG) — é o que deve alimentar a escolha do que se vai pagar.
// `faturasTodas` e `pagamentosTodos` vêm sem filtro nenhum, e servem só para
// um mapa já gravado conseguir reler as suas próprias linhas: um mapa tem
// linhas dos dois grupos e não pode perder metade por causa de um filtro.
export default function PagamentosView({ faturas, pagamentosExtras,
  faturasTodas, pagamentosTodos, currentUser, profiles = [] }) {
  const { mapas, loading: mapasLoading, addMapa, updateMapa, deleteMapa } = useMapasPagamento();
  const [view, setView] = useState("lista");  // 'lista' | 'novo' | 'detalhe'
  const [activeMapaId, setActiveMapaId] = useState(null);

  // permissões
  const canCreate = currentUser?.can_create_mapas || currentUser?.role === "admin";
  // Hierarquia: quem aprova ao nível 2 também aprova ao nível 1.
  // (Antes era igualdade exata, e um aprovador de nível 2 ficava sem poder
  //  aprovar mapas parados no nível 1.)
  const isN1 = (currentUser?.approval_level || 0) >= 1;
  const isN2 = (currentUser?.approval_level || 0) >= 2;

  const profileById = useMemo(() => {
    const map = {};
    (profiles || []).forEach(p => { map[p.id] = p; });
    return map;
  }, [profiles]);
  const nomeUser = (id) => profileById[id]?.email || profileById[id]?.nome || id || "—";

  // KPIs
  const kpis = useMemo(() => {
    const m = mapas || [];
    return {
      total: m.length,
      pendN1: m.filter(x => x.status === "pendente_nivel_1").length,
      pendN2: m.filter(x => x.status === "pendente_nivel_2").length,
      aprovados: m.filter(x => x.status === "aprovado").length,
      recusados: m.filter(x => x.status === "recusado").length,
    };
  }, [mapas]);

  if (view === "novo") {
    return <NovoMapa
      faturas={faturas}
      currentUser={currentUser}
      onCancel={() => setView("lista")}
      onCreated={async (mapa, itens) => {
        const res = await addMapa(mapa, itens);
        if (res.error) {
          alert("Erro ao criar mapa:\n\n" + (res.error.message || res.error));
          return;
        }
        setView("lista");
      }}
    />;
  }

  if (view === "detalhe" && activeMapaId) {
    return <DetalheMapa
      mapaId={activeMapaId}
      mapas={mapas}
      currentUser={currentUser}
      profileById={profileById}
      faturas={faturas}
      pagamentosExtras={pagamentosExtras}
      faturasTodas={faturasTodas}
      pagamentosTodos={pagamentosTodos}
      onClose={() => { setActiveMapaId(null); setView("lista"); }}
      onUpdate={updateMapa}
      onDelete={async (id) => {
        if (!confirm("Eliminar este mapa? Esta ação é irreversível.")) return;
        const res = await deleteMapa(id);
        if (res.error) { alert("Erro: " + (res.error.message || res.error)); return; }
        setActiveMapaId(null); setView("lista");
      }}
    />;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, fontFamily: "var(--fonte-titulo)" }}>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 style={{ margin: 0, fontFamily: "var(--fonte-titulo)", fontSize: 22, color: "#091C2A" }}>Mapas de Pagamento</h2>
        {canCreate && (
          <button onClick={() => setView("novo")}
            style={{ background:"#091C2A", color: "#fff", border: "none", padding: "9px 20px", borderRadius: 8, fontSize: 13, cursor: "pointer", fontWeight: 700 }}>
            + Novo Mapa
          </button>
        )}
      </div>

      {/* KPIs */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 12 }}>
        {[
          { label: "Total Mapas", value: kpis.total, color: "#091C2A" },
          { label: "Pendente N1", value: kpis.pendN1, color: "#C19A4A" },
          { label: "Pendente N2", value: kpis.pendN2, color: "#2C4A63" },
          { label: "Aprovados", value: kpis.aprovados, color: "#1F7A54" },
          { label: "Recusados", value: kpis.recusados, color: "#A93226" },
        ].map((k, i) => (
          <div key={i} style={{ background: "#fff", borderRadius: 10, padding: "14px 16px", boxShadow: "0 1px 3px rgba(0,0,0,0.05)", borderTop: `3px solid ${k.color}` }}>
            <div style={{ fontSize: 10, color: "#9DA2A6", textTransform: "uppercase", fontFamily: "var(--fonte-numero)", marginBottom: 4 }}>{k.label}</div>
            <div style={{ fontSize: 24, fontWeight: 700, color: k.color, fontFamily: "var(--fonte-numero)" }}>{k.value}</div>
          </div>
        ))}
      </div>

      {/* Tabela de mapas */}
      <div style={{ background: "#fff", borderRadius: 10, overflow: "hidden", boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid #E7DED2", fontWeight: 600, fontSize: 14, color: "#091C2A" }}>
          Lista de Mapas
        </div>
        {mapasLoading ? (
          <div style={{ padding: 32, textAlign: "center", color: "#7E8388" }}>A carregar…</div>
        ) : (!mapas || mapas.length === 0) ? (
          <div style={{ padding: 32, textAlign: "center", color: "#7E8388" }}>
            Ainda não há mapas de pagamento. {canCreate && "Clica em '+ Novo Mapa' para criar o primeiro."}
          </div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead>
              <tr style={{ background: "#FBF7F1", textAlign: "left" }}>
                <th style={{ padding: "10px 16px", fontWeight: 600, color: "#5C6166", textTransform: "uppercase", fontSize: 10, fontFamily: "var(--fonte-numero)" }}>Nº</th>
                <th style={{ padding: "10px 16px", fontWeight: 600, color: "#5C6166", textTransform: "uppercase", fontSize: 10, fontFamily: "var(--fonte-numero)" }}>Descrição</th>
                <th style={{ padding: "10px 16px", fontWeight: 600, color: "#5C6166", textTransform: "uppercase", fontSize: 10, fontFamily: "var(--fonte-numero)" }}>Criado por</th>
                <th style={{ padding: "10px 16px", fontWeight: 600, color: "#5C6166", textTransform: "uppercase", fontSize: 10, fontFamily: "var(--fonte-numero)" }}>Data</th>
                <th style={{ padding: "10px 16px", fontWeight: 600, color: "#5C6166", textTransform: "uppercase", fontSize: 10, fontFamily: "var(--fonte-numero)", textAlign: "right" }}>Total</th>
                <th style={{ padding: "10px 16px", fontWeight: 600, color: "#5C6166", textTransform: "uppercase", fontSize: 10, fontFamily: "var(--fonte-numero)" }}>Estado</th>
              </tr>
            </thead>
            <tbody>
              {mapas.map(m => {
                const st = STATUS_INFO[m.status] || { label: m.status, color: "#7E8388", bg: "#EFE8DE" };
                return (
                  <tr key={m.id}
                    onClick={() => { setActiveMapaId(m.id); setView("detalhe"); }}
                    style={{ borderBottom: "1px solid #F7F2EA", cursor: "pointer" }}
                    onMouseOver={e => e.currentTarget.style.background = "#FBF7F1"}
                    onMouseOut={e => e.currentTarget.style.background = "transparent"}>
                    <td style={{ padding: "10px 16px", fontFamily: "var(--fonte-numero)", color: "#091C2A", fontWeight: 600 }}>{m.numero || m.id?.slice(0, 8)}</td>
                    <td style={{ padding: "10px 16px" }}>{m.descricao || "—"}</td>
                    <td style={{ padding: "10px 16px", color: "#5C6166", fontSize: 11 }}>{nomeUser(m.created_by)}</td>
                    <td style={{ padding: "10px 16px", color: "#5C6166", fontSize: 11 }}>{fmtDateTime(m.created_at)}</td>
                    <td style={{ padding: "10px 16px", textAlign: "right", fontFamily: "var(--fonte-numero)", fontWeight: 600 }}>{fmtFull(m.total_valor)}</td>
                    <td style={{ padding: "10px 16px" }}>
                      <span style={{ background: st.bg, color: st.color, padding: "3px 8px", borderRadius: 4, fontSize: 10, fontFamily: "var(--fonte-numero)", fontWeight: 700 }}>
                        {st.label}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Info de permissões */}
      <div style={{ background: "#EDF1F5", border: "1px solid #CBDAE5", borderRadius: 8, padding: "10px 14px", fontSize: 11, color: "#2C4A63" }}>
        <strong>O teu nível:</strong> {isN1 ? "Aprovador Nível 1" : isN2 ? "Aprovador Nível 2" : "Sem aprovação"}
        {canCreate && " · Podes criar mapas"}
      </div>
    </div>
  );
}

// ─── Componente: criar novo mapa ─────────────────────────────────────────────
function NovoMapa({ faturas, currentUser, onCancel, onCreated }) {
  const [previewItem, setPreviewItem] = useState(null);   // { item, src }
  const hoje = new Date().toISOString().slice(0, 10);
  const [descricao, setDescricao] = useState(`Mapa de ${hoje.split("-").reverse().join("-")}`);
  const [selected, setSelected] = useState({});  // key -> true
  const [filtro, setFiltro] = useState("");
  const [filtroEmpresa, setFiltroEmpresa] = useState("");
  const [filtroFornecedor, setFiltroFornecedor] = useState("");
  const [filtroVencDe, setFiltroVencDe] = useState("");
  const [filtroVencAte, setFiltroVencAte] = useState("");

  // Candidatos ao mapa: SÓ faturas de Contas a Pagar que continuam por pagar.
  const candidatos = useMemo(() => {
    const out = [];

    // 1. Faturas (Contas a Pagar) — só as que continuam por pagar.
    //    Comparar com a string "Paga" já não chega: depois da migração v7 os
    //    estados passaram a ser "Pago" e "Lançado no banco", e as faturas
    //    liquidadas voltavam a aparecer aqui para seleção.
    (faturas || []).forEach(f => {
      if (faturaPaga(f)) return;                              // Pago / Lançado no banco
      if (!statusFatura(f).startsWith("Pendente")) return;    // exclui bloqueadas
      out.push({
        key: `fatura:${f.id}`,
        tipo_origem: "fatura",
        origem_id: f.id,
        descricao: f.fatura || "(sem fatura)",
        fornecedor: f.fornecedor || "",
        empresa: f.empresa || "",
        categoria: f.categoria || "",
        valor: parseFloat(f.valor) || 0,
        vencimento: f.vencimento,
        _label: "Fatura",
        // Quem monta o mapa tem de ver o que está a escolher: a observação
        // escrita na fatura e o próprio documento, sem sair deste ecrã.
        obs: f.obs || f.observacoes || "",
        _fatura: f,
      });
    });

    // As previsões do Fluxo Futuro NÃO entram no mapa de pagamento.
    // Um mapa autoriza pagamentos a fornecedores, e isso só existe depois de
    // haver fatura em Contas a Pagar. Previsões são estimativas — quando a
    // fatura chega, converte-se a previsão e a fatura passa a estar disponível
    // aqui automaticamente.

    // As comissões de vendas também não entram diretamente: só chegam aqui
    // depois de virarem fatura. Na aba Comercial, o botão 🤝 de cada venda
    // gera a fatura da comissão em Contas a Pagar — e a partir daí aparece
    // nesta lista como qualquer outra. Evita que a mesma comissão seja paga
    // duas vezes, uma pelo mapa e outra pela fatura gerada.

    // Ordenar por data de vencimento (mais antigo primeiro)
    out.sort((a, b) => (a.vencimento || "9999").localeCompare(b.vencimento || "9999"));
    return out;
  }, [faturas]);

  // Listas únicas para dropdowns
  const empresasUnicas = useMemo(() => {
    const set = new Set();
    candidatos.forEach(c => { if (c.empresa) set.add(c.empresa); });
    return [...set].sort();
  }, [candidatos]);

  const fornecedoresUnicos = useMemo(() => {
    const set = new Set();
    candidatos.forEach(c => { if (c.fornecedor) set.add(c.fornecedor); });
    return [...set].sort();
  }, [candidatos]);

  const candidatosFiltrados = useMemo(() => {
    return candidatos.filter(c => {
      // Texto
      if (filtro) {
        const f = filtro.toLowerCase();
        if (
          !(c.descricao || "").toLowerCase().includes(f) &&
          !(c.fornecedor || "").toLowerCase().includes(f) &&
          !(c.empresa || "").toLowerCase().includes(f) &&
          !(c.categoria || "").toLowerCase().includes(f) &&
          !(c.obs || "").toLowerCase().includes(f)   // a observação também se procura
        ) return false;
      }
      // Empresa
      if (filtroEmpresa && c.empresa !== filtroEmpresa) return false;
      // Fornecedor
      if (filtroFornecedor && c.fornecedor !== filtroFornecedor) return false;
      // Vencimento de/até
      if (filtroVencDe && (!c.vencimento || c.vencimento < filtroVencDe)) return false;
      if (filtroVencAte && (!c.vencimento || c.vencimento > filtroVencAte)) return false;
      return true;
    });
  }, [candidatos, filtro, filtroEmpresa, filtroFornecedor, filtroVencDe, filtroVencAte]);

  const totalSelecionado = useMemo(() => {
    return candidatos.filter(c => selected[c.key]).reduce((s, c) => s + c.valor, 0);
  }, [candidatos, selected]);

  const nSelecionados = Object.values(selected).filter(Boolean).length;

  const toggleAll = () => {
    if (nSelecionados === candidatosFiltrados.length) {
      setSelected({});
    } else {
      const all = {};
      candidatosFiltrados.forEach(c => all[c.key] = true);
      setSelected(all);
    }
  };

  const submit = async () => {
    if (nSelecionados === 0) { alert("Seleciona pelo menos uma linha"); return; }
    const itens = candidatos.filter(c => selected[c.key]).map(c => ({
      tipo_origem: c.tipo_origem,
      origem_id: c.origem_id,
      descricao: c.descricao,
      fornecedor: c.fornecedor,
      empresa: c.empresa,
      categoria: c.categoria,
      valor: c.valor,
      vencimento: c.vencimento || null,
      // A descrição do gasto fica GRAVADA no mapa, não só apontada.
      // O mapa é o documento que autoriza o pagamento: se a fatura for
      // apagada ou arquivada daqui a seis meses, o mapa tem de continuar a
      // dizer o que foi pago. Precisa da coluna `obs` em
      // mapas_pagamento_itens (ver supabase/mapa-obs.sql); sem ela a
      // escrita ignora o campo e o ecrã continua a ler da fatura viva.
      obs: c.obs || "",
    }));
    const mapa = {
      descricao,
      status: "pendente_nivel_1",
      total_valor: totalSelecionado,
      created_by: currentUser?.id || null,
      // numero: vai ser preenchido por um trigger ou inferido depois (deixa null por agora)
    };
    await onCreated(mapa, itens);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, fontFamily: "var(--fonte-titulo)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 style={{ margin: 0, fontFamily: "var(--fonte-titulo)", fontSize: 22, color: "#091C2A" }}>Novo Mapa de Pagamento</h2>
        <button onClick={onCancel} style={{ background: "#E7DED2", color: "#5C6166", border: "none", padding: "9px 20px", borderRadius: 8, cursor: "pointer", fontSize: 13 }}>← Voltar</button>
      </div>

      {/* Header form */}
      <div style={{ background: "#fff", borderRadius: 10, padding: 16, boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
        <div style={{ fontSize: 10, color: "#7E8388", textTransform: "uppercase", fontFamily: "var(--fonte-numero)", marginBottom: 5 }}>Descrição do mapa</div>
        <input value={descricao} onChange={e => setDescricao(e.target.value)}
          style={{ width: "100%", padding: "9px 12px", border: "1px solid #E3D9CC", borderRadius: 6, fontSize: 13, fontFamily: "inherit" }} />
      </div>

      {/* Tabela de candidatos */}
      <div style={{ background: "#fff", borderRadius: 10, overflow: "hidden", boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
        <div style={{ padding: "12px 18px", borderBottom: "1px solid #E7DED2", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div style={{ fontWeight: 600, fontSize: 14, color: "#091C2A" }}>
            Itens disponíveis ({candidatosFiltrados.length}{candidatosFiltrados.length !== candidatos.length ? ` de ${candidatos.length}` : ""}) · <span style={{ color: "#1F7A54" }}>{nSelecionados} selecionados</span>
          </div>
          <input value={filtro} onChange={e => setFiltro(e.target.value)} placeholder="Pesquisa livre…"
            style={{ padding: "6px 10px", border: "1px solid #E3D9CC", borderRadius: 6, fontSize: 12, fontFamily: "inherit", width: 200 }} />
        </div>
        {/* Filtros estruturados */}
        <div style={{ padding: "10px 18px", borderBottom: "1px solid #E7DED2", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", background: "#FBF7F1" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: 10, color: "#7E8388", textTransform: "uppercase", fontFamily: "var(--fonte-numero)" }}>Empresa:</span>
            <select value={filtroEmpresa} onChange={e => setFiltroEmpresa(e.target.value)}
              style={{ padding: "5px 8px", border: "1px solid #E3D9CC", borderRadius: 6, fontSize: 11, fontFamily: "inherit", background: "#fff" }}>
              <option value="">Todas</option>
              {empresasUnicas.map(e => <option key={e} value={e}>{e}</option>)}
            </select>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: 10, color: "#7E8388", textTransform: "uppercase", fontFamily: "var(--fonte-numero)" }}>Fornecedor:</span>
            <select value={filtroFornecedor} onChange={e => setFiltroFornecedor(e.target.value)}
              style={{ padding: "5px 8px", border: "1px solid #E3D9CC", borderRadius: 6, fontSize: 11, fontFamily: "inherit", background: "#fff", maxWidth: 200 }}>
              <option value="">Todos</option>
              {fornecedoresUnicos.map(f => <option key={f} value={f}>{f}</option>)}
            </select>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: 10, color: "#7E8388", textTransform: "uppercase", fontFamily: "var(--fonte-numero)" }}>Vencimento de:</span>
            <input type="date" value={filtroVencDe} onChange={e => setFiltroVencDe(e.target.value)}
              style={{ padding: "4px 6px", border: "1px solid #E3D9CC", borderRadius: 6, fontSize: 11, fontFamily: "var(--fonte-numero)" }} />
            <span style={{ fontSize: 10, color: "#7E8388", textTransform: "uppercase", fontFamily: "var(--fonte-numero)" }}>até:</span>
            <input type="date" value={filtroVencAte} onChange={e => setFiltroVencAte(e.target.value)}
              style={{ padding: "4px 6px", border: "1px solid #E3D9CC", borderRadius: 6, fontSize: 11, fontFamily: "var(--fonte-numero)" }} />
          </div>
          {(filtro || filtroEmpresa || filtroFornecedor || filtroVencDe || filtroVencAte) && (
            <button onClick={() => { setFiltro(""); setFiltroEmpresa(""); setFiltroFornecedor(""); setFiltroVencDe(""); setFiltroVencAte(""); }}
              title="Limpar todos os filtros"
              style={{ background: "#F6DED9", color: "#A93226", border: "none", padding: "4px 10px", borderRadius: 6, fontSize: 10, cursor: "pointer", fontWeight: 600 }}>
              ✕ Limpar filtros
            </button>
          )}
        </div>
        <div style={{ maxHeight: 500, overflowY: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
            <thead style={{ background: "#FBF7F1", position: "sticky", top: 0 }}>
              <tr>
                <th style={{ padding: "8px 12px", textAlign: "center", width: 30 }}>
                  <input type="checkbox" checked={candidatosFiltrados.length > 0 && nSelecionados === candidatosFiltrados.length} onChange={toggleAll} />
                </th>
                <th style={{ padding: "8px 12px", fontWeight: 600, color: "#5C6166", textTransform: "uppercase", fontSize: 9, fontFamily: "var(--fonte-numero)", textAlign: "left" }}>Tipo</th>
                <th style={{ padding: "8px 12px", fontWeight: 600, color: "#5C6166", textTransform: "uppercase", fontSize: 9, fontFamily: "var(--fonte-numero)", textAlign: "left" }}>Vencimento</th>
                <th style={{ padding: "8px 12px", fontWeight: 600, color: "#5C6166", textTransform: "uppercase", fontSize: 9, fontFamily: "var(--fonte-numero)", textAlign: "left" }}>Descrição</th>
                <th style={{ padding: "8px 12px", fontWeight: 600, color: "#5C6166", textTransform: "uppercase", fontSize: 9, fontFamily: "var(--fonte-numero)", textAlign: "left" }}>Empresa</th>
                <th style={{ padding: "8px 12px", fontWeight: 600, color: "#5C6166", textTransform: "uppercase", fontSize: 9, fontFamily: "var(--fonte-numero)", textAlign: "left" }}>Categoria</th>
                <th style={{ padding: "8px 12px", fontWeight: 600, color: "#5C6166", textTransform: "uppercase", fontSize: 9, fontFamily: "var(--fonte-numero)", textAlign: "right" }}>Valor</th>
                <th style={{ padding: "8px 12px", fontWeight: 600, color: "#5C6166", textTransform: "uppercase", fontSize: 9, fontFamily: "var(--fonte-numero)", textAlign: "center" }}>Fatura</th>
              </tr>
            </thead>
            <tbody>
              {candidatosFiltrados.map(c => {
                const isSel = !!selected[c.key];
                return (
                  <tr key={c.key}
                    onClick={() => setSelected(s => ({ ...s, [c.key]: !s[c.key] }))}
                    style={{ borderBottom: "1px solid #F7F2EA", cursor: "pointer", background: isSel ? "#EFF5F1" : "transparent" }}>
                    <td style={{ padding: "8px 12px", textAlign: "center" }}>
                      <input type="checkbox" checked={isSel} readOnly />
                    </td>
                    <td style={{ padding: "8px 12px", color: "#7E8388", fontSize: 10, fontFamily: "var(--fonte-numero)" }}>{c._label}</td>
                    <td style={{ padding: "8px 12px", fontFamily: "var(--fonte-numero)", fontSize: 10 }}>{fmtDate(c.vencimento)}</td>
                    <td style={{ padding: "8px 12px" }}>
                      <div>{c.fornecedor && <span style={{ color: "#7E8388", marginRight: 6 }}>{c.fornecedor} ·</span>}{c.descricao || "—"}</div>
                      {c.obs && (
                        <div style={{ fontSize: 10, color: "#7E8388", marginTop: 3, fontStyle: "italic", lineHeight: 1.4 }}>
                          💬 {c.obs}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: "8px 12px", color: "#5C6166", fontSize: 10 }}>{c.empresa || "—"}</td>
                    <td style={{ padding: "8px 12px", color: "#5C6166" }}><span style={{ background: "#F6ECD6", color: "#7A5A22", padding: "1px 6px", borderRadius: 3, fontSize: 9, fontFamily: "var(--fonte-numero)" }}>{c.categoria || "—"}</span></td>
                    <td style={{ padding: "8px 12px", textAlign: "right", fontFamily: "var(--fonte-numero)", fontWeight: 600, color: "#A93226" }}>{fmtFull(c.valor)}</td>
                    <td style={{ padding: "8px 12px", textAlign: "center" }}
                        onClick={e => { e.stopPropagation(); setPreviewItem({ item: c, src: c._fatura }); }}>
                      {(() => {
                        const temAnexo = !!c._fatura?.anexo_nome;   // o nome vem na listagem; os bytes só ao abrir
                        return (
                          <button title={temAnexo ? `Ver anexo (${c._fatura.anexo_nome})` : "Ver detalhes da fatura"}
                            style={{ background: temAnexo ? "#E0E9F0" : "#F7F2EA", color: temAnexo ? "#2C4A63" : "#7E8388",
                                     border: "none", padding: "4px 10px", borderRadius: 6, fontSize: 10,
                                     fontWeight: 600, cursor: "pointer", fontFamily: "var(--fonte-numero)" }}>
                            {temAnexo ? "📎 Ver" : "ℹ️ Info"}
                          </button>
                        );
                      })()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Footer com total e botão */}
      <div style={{ background: "#091C2A", color: "#fff", borderRadius: 10, padding: "14px 20px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <span style={{ color: "#9DA2A6", fontSize: 11, fontFamily: "var(--fonte-numero)", textTransform: "uppercase", marginRight: 10 }}>Total selecionado</span>
          <span style={{ fontFamily: "var(--fonte-numero)", fontSize: 18, fontWeight: 700, color: "#BAA685" }}>{fmtFull(totalSelecionado)}</span>
          <span style={{ color: "#9DA2A6", marginLeft: 12, fontSize: 11 }}>({nSelecionados} itens)</span>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button onClick={onCancel} style={{ background: "#3a3a4e", color: "#fff", border: "none", padding: "10px 20px", borderRadius: 8, cursor: "pointer", fontSize: 13 }}>Cancelar</button>
          <button onClick={submit}
            disabled={nSelecionados === 0}
            style={{ background: nSelecionados === 0 ? "#4A5055" : "#091C2A", color: "#fff", border: "none", padding: "10px 24px", borderRadius: 8, cursor: nSelecionados === 0 ? "default" : "pointer", fontSize: 13, fontWeight: 700 }}>
            Criar mapa e enviar para aprovação N1 →
          </button>
        </div>
      </div>

      <PreviewFatura previewItem={previewItem} onFechar={() => setPreviewItem(null)} />
    </div>
  );
}

// ─── Pré-visualização de uma fatura ──────────────────────────────────────────
// O anexo e as observações da fatura, no mesmo sítio. Serve o detalhe de um
// mapa e também a montagem de um mapa novo: quem está a escolher o que pagar
// precisa de ver o que está a escolher, não só o número da fatura.
function PreviewFatura({ previewItem, onFechar }) {
  // A listagem já não traz os bytes do anexo (ver useFaturas) — traz o nome.
  // Quando alguém abre esta janela é que se vai buscar o ficheiro, uma fatura
  // de cada vez. O `hooks` chama-se aqui dentro e não no sítio que abre a
  // janela para os dois botões que levam aqui não terem de o fazer cada um à
  // sua maneira.
  // Agora há dois sítios de onde o anexo pode vir — o balde ou a coluna antiga
  // — e `fonteDoAnexo` é quem decide, uma vez só, para todos os ecrãs. Aqui
  // pede-se a fonte e mostra-se; este ecrã não sabe nem precisa de saber de
  // onde ela veio.
  const [fonte, setFonte] = useState("");
  const idFatura = previewItem?.src?.id;
  const caminho = previewItem?.src?.anexo_caminho || "";
  const jaTem = !!previewItem?.src?.anexo_b64;
  const temNome = !!previewItem?.src?.anexo_nome;
  useEffect(() => {
    let vivo = true;
    setFonte("");
    const src = previewItem?.src;
    if (!src || origemDoAnexo(src).tipo === "nenhum") {
      // A listagem não traz os bytes: uma fatura com nome mas sem caminho tem
      // o anexo à moda antiga e é preciso ir buscá-lo.
      if (idFatura && temNome) lerAnexo(idFatura).then(b64 => {
        if (vivo) fonteDoAnexo(supabase, { ...src, anexo_b64: b64 }).then(f => { if (vivo) setFonte(f); });
      });
    } else {
      fonteDoAnexo(supabase, src).then(f => { if (vivo) setFonte(f); });
    }
    return () => { vivo = false; };
  }, [idFatura, temNome, jaTem, caminho]);

  if (!previewItem) return null;
        const src = previewItem.src;
        const it = previewItem.item;
        const nome = src?.anexo_nome || "";
        const b64 = fonte;
        const obs = src?.obs || src?.observacoes || "";
        const isPdf = ehPdf(nome, b64);
        const isImg = ehImagem(nome, b64);
        return (
          <div onClick={() => onFechar()}
            style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.65)", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
            <div onClick={e => e.stopPropagation()}
              style={{ background: "#fff", borderRadius: 12, width: "min(1000px, 100%)", maxHeight: "92vh", display: "flex", flexDirection: "column", overflow: "hidden", boxShadow: "0 20px 60px rgba(0,0,0,0.4)" }}>

              {/* Header */}
              <div style={{ padding: "16px 22px", borderBottom: "1px solid #EFE8DE", display: "flex", justifyContent: "space-between", alignItems: "center", background: "#FBF7F1" }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: "#091C2A", fontFamily: "var(--fonte-titulo)" }}>
                    {src?.fornecedor || "—"} · {src?.fatura || it.descricao}
                  </div>
                  <div style={{ fontSize: 11, color: "#7E8388", marginTop: 3, fontFamily: "var(--fonte-numero)" }}>
                    {it.empresa?.toUpperCase() || "—"} · Vencimento: {fmtDate(src?.vencimento || it.vencimento)} · <b>{fmtFull(src?.valor || it.valor)}</b>
                  </div>
                </div>
                <button onClick={() => onFechar()}
                  style={{ background: "#F7F2EA", border: "none", padding: "6px 14px", borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
                  ✕ Fechar
                </button>
              </div>

              {/* Observações */}
              {obs && (
                <div style={{ padding: "12px 22px", borderBottom: "1px solid #E7DED2", background: "#FBF6EC" }}>
                  <div style={{ fontSize: 10, color: "#7A5A22", fontWeight: 700, textTransform: "uppercase", fontFamily: "var(--fonte-numero)", letterSpacing: 0.5, marginBottom: 4 }}>💬 Observações</div>
                  <div style={{ fontSize: 13, color: "#091C2A", lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{obs}</div>
                </div>
              )}

              {/* Preview */}
              <div style={{ flex: 1, overflow: "auto", background: "#F7F2EA", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, minHeight: 300 }}>
                {b64 ? (
                  isPdf ? (
                    <iframe src={b64} title={nome} style={{ width: "100%", height: "70vh", border: "none", background: "#fff", borderRadius: 6 }} />
                  ) : isImg ? (
                    <img src={b64} alt={nome} style={{ maxWidth: "100%", maxHeight: "70vh", objectFit: "contain", background: "#fff", padding: 10, borderRadius: 6, boxShadow: "0 2px 8px rgba(0,0,0,0.1)" }} />
                  ) : (
                    <div style={{ textAlign: "center", color: "#7E8388" }}>
                      <div style={{ fontSize: 40, marginBottom: 8 }}>📄</div>
                      <div style={{ fontSize: 13, marginBottom: 12 }}>Formato não pré-visualizável</div>
                      <a href={b64} download={nome} style={{ display: "inline-block", background: "#2C4A63", color: "#fff", padding: "8px 16px", borderRadius: 6, textDecoration: "none", fontSize: 12, fontWeight: 600 }}>⬇ Descarregar {nome}</a>
                    </div>
                  )
                ) : (
                  <div style={{ textAlign: "center", color: "#9DA2A6", padding: 40 }}>
                    <div style={{ fontSize: 32, marginBottom: 8 }}>📎</div>
                    <div style={{ fontSize: 13 }}>Esta fatura não tem anexo importado.</div>
                    {obs && <div style={{ fontSize: 11, marginTop: 6 }}>Vê as observações acima.</div>}
                  </div>
                )}
              </div>

              {/* Footer com download */}
              {b64 && (
                <div style={{ padding: "12px 22px", borderTop: "1px solid #EFE8DE", background: "#FBF7F1", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ fontSize: 11, color: "#7E8388", fontFamily: "var(--fonte-numero)" }}>{nome}</div>
                  <a href={b64} download={nome} style={{ background: "#091C2A", color: "#fff", padding: "6px 14px", borderRadius: 6, textDecoration: "none", fontSize: 11, fontWeight: 600, fontFamily: "var(--fonte-numero)" }}>
                    ⬇ Descarregar
                  </a>
                </div>
              )}
            </div>
          </div>
        );
}

// ─── Componente: detalhe de um mapa ──────────────────────────────────────────
const ROTULO_EMPRESA = (id) =>
  (EMPRESAS.find(e => e.id === id)?.nome) || id || "";

// ── M6 · Escolher a fatura que corresponde a um custo previsto ──────────────
// O mesmo custo entra no ERP por dois caminhos: como previsão (avença ou
// pagamento manual) e, mais tarde, como fatura. Enquanto os dois estiverem de
// pé, o mês conta o custo a dobrar.
//
// A lista vem ordenada pelo que mais se parece — valor, data, palavras em
// comum — mas quem decide é sempre quem está a ver. O `pontuar` ordena; não
// escolhe.
function LigarFaturaAoItem({ alvo, faturas = [], excluir, onLigar, onFechar }) {
  const [pesquisa, setPesquisa] = useState("");
  const [aGravar, setAGravar] = useState(false);
  const jaLigadas = excluir instanceof Set ? excluir : new Set();

  const ordenadas = useMemo(() => {
    const ref = { descricao: alvo?.descricao || "",
                  valor: parseFloat(alvo?.valor) || 0, data: alvo?.data };
    return (faturas || [])
      .filter(f => !faturaPaga(f))
      .filter(f => !jaLigadas.has(String(f.id)))
      // Empresa diferente é quase sempre engano, e um pagamento trocado entre
      // sociedades do grupo é dos erros mais caros de desfazer.
      .filter(f => !alvo?.empresa || !f.empresa || f.empresa === alvo.empresa)
      .map(f => ({ f, ...pontuar(ref, f) }))
      .sort((a, b) => b.score - a.score);
  }, [faturas, alvo]);   // eslint-disable-line react-hooks/exhaustive-deps

  const visiveis = ordenadas.filter(({ f }) => {
    if (!pesquisa) return true;
    const q = pesquisa.toLowerCase();
    return [f.fatura, f.fornecedor, f.categoria, ROTULO_EMPRESA(f.empresa)]
      .some(x => (x || "").toLowerCase().includes(q));
  }).slice(0, 60);

  return (
    <div onClick={onFechar}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.65)", zIndex: 10001,
               display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div onClick={e => e.stopPropagation()}
        style={{ background: "#fff", borderRadius: 12, width: "min(760px, 100%)", maxHeight: "86vh",
                 display: "flex", flexDirection: "column", overflow: "hidden",
                 boxShadow: "0 20px 60px rgba(0,0,0,0.4)" }}>
        <div style={{ padding: "18px 22px 14px", borderBottom: "1px solid #E7DED2" }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: "#091C2A", fontFamily: "Georgia,serif" }}>
            Ligar a fatura a este custo
          </div>
          <div style={{ fontSize: 12, color: "#6E7378", marginTop: 5, lineHeight: 1.5 }}>
            <strong style={{ color: "#23292D" }}>{alvo?.descricao}</strong> · {fmtFull(alvo?.valor)}
            {" · "}{fmtDate(alvo?.data)}{alvo?.empresa ? ` · ${ROTULO_EMPRESA(alvo.empresa)}` : ""}
            <br />Ao ligar, a previsão sai do Fluxo Futuro para o custo não contar duas vezes.
          </div>
          <input value={pesquisa} onChange={e => setPesquisa(e.target.value)}
            placeholder="Procurar fatura ou fornecedor…"
            style={{ marginTop: 12, width: "100%", boxSizing: "border-box", padding: "9px 12px",
                     border: "1px solid #D8CCBB", borderRadius: 8, fontSize: 13, outline: "none" }} />
        </div>

        <div style={{ flex: 1, overflowY: "auto", padding: "6px 12px" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
            <tbody>
              {visiveis.map(({ f, score, motivos }) => {
                const dif = (parseFloat(f.valor) || 0) - (parseFloat(alvo?.valor) || 0);
                return (
                  <tr key={f.id} style={{ borderBottom: "1px solid #F1E9DE" }}>
                    <td style={{ padding: "9px 10px" }}>
                      <div style={{ color: "#23292D" }}>
                        {f.fornecedor || "—"}{f.fatura ? ` · ${f.fatura}` : ""}
                      </div>
                      <div style={{ fontSize: 10, color: "#9DA2A6", fontFamily: "var(--fonte-numero)", marginTop: 2 }}>
                        {fmtDate(f.previsao_pagamento || f.vencimento)}
                        {f.categoria ? ` · ${f.categoria}` : ""}
                        {motivos.length ? ` · ${motivos.join(" · ")}` : ""}
                      </div>
                    </td>
                    <td style={{ padding: "9px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
                      <div style={{ fontFamily: "var(--fonte-numero)", fontWeight: 700, color: "#23292D" }}>
                        {fmtFull(f.valor)}
                      </div>
                      {Math.abs(dif) > 0.005 && (
                        <div style={{ fontSize: 9.5, fontFamily: "var(--fonte-numero)",
                                      color: dif > 0 ? "#A93226" : "#1F7A54" }}>
                          {dif > 0 ? "+" : ""}{fmtFull(dif)}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: "9px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
                      {score >= 0.8 && (
                        <span style={{ background: "#EAF3EE", color: "#1F7A54", fontSize: 9,
                                       padding: "2px 7px", borderRadius: 4,
                                       fontFamily: "var(--fonte-numero)", marginRight: 6 }}>provável</span>
                      )}
                      <button disabled={aGravar}
                        onClick={async () => { setAGravar(true); const ok = await onLigar(f);
                                               setAGravar(false); if (ok) onFechar(); }}
                        style={{ background: "#091C2A", color: "#FCF3EB", border: "none",
                                 padding: "6px 13px", borderRadius: 7, fontSize: 11,
                                 cursor: aGravar ? "default" : "pointer", fontWeight: 600 }}>
                        Ligar
                      </button>
                    </td>
                  </tr>
                );
              })}
              {!visiveis.length && (
                <tr><td colSpan={3} style={{ padding: 36, textAlign: "center", color: "#9DA2A6", fontSize: 12 }}>
                  {pesquisa ? "Nenhuma fatura corresponde à pesquisa."
                            : "Nenhuma fatura por pagar para esta empresa. Lança-a primeiro no Contas a Pagar."}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div style={{ padding: "13px 22px", borderTop: "1px solid #E7DED2",
                      display: "flex", justifyContent: "flex-end" }}>
          <button onClick={onFechar}
            style={{ background: "#F1E9DE", border: "none", color: "#5C6166", padding: "9px 18px",
                     borderRadius: 8, fontSize: 12.5, cursor: "pointer" }}>Fechar</button>
        </div>
      </div>
    </div>
  );
}

// ── M1 · Editar uma linha do mapa ───────────────────────────────────────────
// Altera SÓ o que vai para aprovação. A fatura ou a previsão de origem ficam
// como estão — é isso que permite corrigir um valor combinado com o
// fornecedor sem mexer no documento que lhe deu origem.
function EditarItemMapa({ item, onGuardar, onFechar }) {
  const [valor, setValor] = useState(String(item.valor ?? ""));
  const [vencimento, setVencimento] = useState(item.vencimento || "");
  const [descricao, setDescricao] = useState(item.descricao || "");
  const [aGravar, setAGravar] = useState(false);
  const inp = { width: "100%", background: "#FDFAF6", border: "1px solid #E7DED2", borderRadius: 8,
                padding: "9px 12px", fontSize: 13, outline: "none", boxSizing: "border-box", color: "#23292D" };
  const lbl = { fontSize: 10, color: "#6E7378", fontFamily: "var(--fonte-numero)",
                textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 4, display: "block" };

  const guardar = async () => {
    const v = parseFloat(String(valor).replace(/\s/g, "").replace(",", "."));
    if (!Number.isFinite(v) || v <= 0) return alert("Valor inválido.");
    setAGravar(true);
    const ok = await onGuardar({ valor: Math.round(v * 100) / 100,
                                 vencimento: vencimento || null, descricao });
    setAGravar(false);
    if (ok) onFechar();
  };

  return (
    <div onClick={onFechar}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.65)", zIndex: 10000,
               display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div onClick={e => e.stopPropagation()}
        style={{ background: "#fff", borderRadius: 12, padding: 24, width: "min(460px, 100%)",
                 boxShadow: "0 20px 60px rgba(0,0,0,0.4)" }}>
        <div style={{ fontSize: 16, fontWeight: 700, fontFamily: "Georgia,serif", color: "#091C2A" }}>
          Editar pagamento no mapa
        </div>
        <div style={{ fontSize: 12, color: "#6E7378", marginBottom: 16 }}>
          {item.fornecedor || item.tipo_origem}
        </div>
        <div style={{ display: "grid", gap: 12 }}>
          <div><label style={lbl}>Descrição</label>
            <input value={descricao} onChange={e => setDescricao(e.target.value)} style={inp} /></div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div><label style={lbl}>Valor (€)</label>
              <input value={valor} onChange={e => setValor(e.target.value)}
                     style={{ ...inp, fontFamily: "var(--fonte-numero)" }} /></div>
            <div><label style={lbl}>Data</label>
              <input type="date" value={vencimento || ""}
                     onChange={e => setVencimento(e.target.value)} style={inp} /></div>
          </div>
        </div>
        <div style={{ fontSize: 11, color: "#7A5A22", background: "#FBF6EC", border: "1px solid #E3CE9F",
                      borderRadius: 8, padding: "8px 12px", marginTop: 14, lineHeight: 1.5 }}>
          Altera só o que vai para aprovação neste mapa. A fatura ou o pagamento de origem ficam como estão.
        </div>
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 16 }}>
          <button onClick={onFechar}
            style={{ background: "#F1E9DE", border: "none", color: "#5C6166", padding: "9px 18px",
                     borderRadius: 8, fontSize: 12, cursor: "pointer" }}>Cancelar</button>
          <button onClick={guardar} disabled={aGravar}
            style={{ background: "#091C2A", border: "none", color: "#FCF3EB", padding: "9px 18px",
                     borderRadius: 8, fontSize: 12, cursor: "pointer", fontWeight: 600 }}>
            {aGravar ? "A guardar…" : "Guardar"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── M2 · Acrescentar pagamentos a um mapa já criado ─────────────────────────
// Três fontes: faturas por pagar, previsões manuais e ocorrências de despesas
// recorrentes. O que já está noutro mapa por aprovar NÃO aparece — senão era
// pago duas vezes, e essa é a única forma de isso acontecer sem ninguém dar
// por ela.
function AdicionarAoMapa({ faturas, pagamentosExtras, jaNoMapa, onAdicionar, onFechar }) {
  const { chaves: emQualquerMapa } = useItensEmMapa();
  const { recorrentes } = useDespesasRecorrentes();
  const { baixas } = usePrevisoesBaixas();
  const [sel, setSel] = useState({});
  const [pesquisa, setPesquisa] = useState("");
  const [aGravar, setAGravar] = useState(false);
  // Um mapa é quase sempre de um tipo só: ou se pagam faturas que chegaram,
  // ou se cobre o forecast do mês. Tudo misturado não se encontra nada.
  const [fTipos, setFTipos] = useState(() => new Set(["fatura", "pagamento_extra", "recorrente"]));
  const [fEmpresa, setFEmpresa] = useState("");
  const alterna = (v) => setFTipos(a => { const n = new Set(a); n.has(v) ? n.delete(v) : n.add(v); return n; });

  const candidatos = useMemo(() => {
    const out = [];
    (faturas || []).forEach(f => {
      if (faturaPaga(f)) return;
      const estado = statusFatura(f);
      if (estado === "Pagamento bloqueado") return;      // bloqueadas não entram em mapas
      out.push({ key: `fatura:${f.id}`, tipo_origem: "fatura", origem_id: f.id,
        descricao: f.fatura || "(sem fatura)", fornecedor: f.fornecedor || "",
        empresa: f.empresa || "", categoria: f.categoria || "",
        valor: parseFloat(f.valor) || 0, vencimento: f.vencimento,
        previsao: f.previsao_pagamento || null, estado, _label: "Fatura" });
    });
    (pagamentosExtras || []).forEach(p => {
      if (["Paga", "Pago", "Convertida"].includes(p.status) || p.tipo === "entrada") return;
      out.push({ key: `pagamento_extra:${p.id}`, tipo_origem: "pagamento_extra", origem_id: p.id,
        descricao: p.descricao || "", fornecedor: "", empresa: p.empresa || "",
        categoria: p.categoria || "", valor: parseFloat(p.valor) || 0,
        vencimento: p.data_inicio, previsao: null, estado: null, _label: "Previsão" });
    });
    // A avença paga-se no dia certo, tenha ou não chegado a fatura. As que já
    // têm fatura não entram aqui: entra a fatura, pelo Contas a Pagar.
    ocorrenciasParaMapa({ recorrentes, baixas, ocorrenciasDe }).forEach(oc => {
      out.push({ key: `recorrente:${oc.ocorrenciaId}`, tipo_origem: "recorrente",
        origem_id: oc.ocorrenciaId, descricao: oc.descricao, fornecedor: "",
        empresa: oc.empresa, categoria: oc.categoria || "", valor: oc.valor,
        vencimento: oc.data, previsao: oc.data, estado: null, _label: "Recorrente" });
    });
    return out
      .filter(c => { const k = `${c.tipo_origem}:${c.origem_id}`;
                     return !jaNoMapa.has(k) && !emQualquerMapa.has(k); })
      .sort((a, b) => (a.previsao || a.vencimento || "9999")
        .localeCompare(b.previsao || b.vencimento || "9999"));
  }, [faturas, pagamentosExtras, recorrentes, baixas, jaNoMapa, emQualquerMapa]);

  const empresasDisponiveis = useMemo(() =>
    [...new Set(candidatos.map(c => c.empresa).filter(Boolean))]
      .sort((a, b) => ROTULO_EMPRESA(a).localeCompare(ROTULO_EMPRESA(b))), [candidatos]);
  const contaPorTipo = useMemo(() => {
    const m = { fatura: 0, pagamento_extra: 0, recorrente: 0 };
    candidatos.forEach(c => { if (m[c.tipo_origem] != null) m[c.tipo_origem]++; });
    return m;
  }, [candidatos]);

  const visiveis = candidatos.filter(c => {
    if (!fTipos.has(c.tipo_origem)) return false;
    if (fEmpresa && c.empresa !== fEmpresa) return false;
    if (pesquisa) {
      const q = pesquisa.toLowerCase();
      if (![c.descricao, c.fornecedor, c.categoria, ROTULO_EMPRESA(c.empresa)]
            .some(x => (x || "").toLowerCase().includes(q))) return false;
    }
    return true;
  });
  const escolhidos = candidatos.filter(c => sel[c.key]);
  const visiveisKeys = new Set(visiveis.map(c => c.key));
  // Quem filtra depois de escolher não pode perder escolhas sem saber.
  const nEscondidosEscolhidos = escolhidos.filter(c => !visiveisKeys.has(c.key)).length;
  const total = escolhidos.reduce((t, c) => t + c.valor, 0);

  const adicionar = async () => {
    setAGravar(true);
    const ok = await onAdicionar(escolhidos);
    setAGravar(false);
    if (ok) onFechar();
  };

  const chip = (ligado) => ({
    background: ligado ? "#091C2A" : "#E7DED2", color: ligado ? "#FCF3EB" : "#5C6166",
    border: "none", padding: "5px 12px", borderRadius: 20, fontSize: 11.5, cursor: "pointer" });

  return (
    <div onClick={onFechar}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.65)", zIndex: 10000,
               display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div onClick={e => e.stopPropagation()}
        style={{ background: "#fff", borderRadius: 12, width: "min(900px, 100%)", maxHeight: "88vh",
                 display: "flex", flexDirection: "column", overflow: "hidden",
                 boxShadow: "0 20px 60px rgba(0,0,0,0.4)" }}>
        <div style={{ padding: "18px 22px 12px", borderBottom: "1px solid #E7DED2" }}>
          <div style={{ fontSize: 16, fontWeight: 700, fontFamily: "Georgia,serif", color: "#091C2A" }}>
            Adicionar pagamentos ao mapa
          </div>
          <div style={{ fontSize: 11.5, color: "#6E7378", marginTop: 2 }}>
            Não aparece o que já está neste mapa nem noutro por aprovar.
          </div>
          <div style={{ display: "flex", gap: 7, flexWrap: "wrap", alignItems: "center", marginTop: 12 }}>
            {[["fatura", "Faturas"], ["pagamento_extra", "Previsões"], ["recorrente", "Recorrentes"]]
              .map(([k, nome]) => (
                <button key={k} onClick={() => alterna(k)} style={chip(fTipos.has(k))}>
                  {fTipos.has(k) ? "✓ " : ""}{nome} ({contaPorTipo[k]})
                </button>
              ))}
            <select value={fEmpresa} onChange={e => setFEmpresa(e.target.value)}
              style={{ border: "1px solid #D8CCBB", borderRadius: 8, padding: "5px 8px",
                       fontSize: 11.5, background: "#fff", color: "#23292D" }}>
              <option value="">Todas as empresas</option>
              {empresasDisponiveis.map(e => <option key={e} value={e}>{ROTULO_EMPRESA(e)}</option>)}
            </select>
            <input value={pesquisa} onChange={e => setPesquisa(e.target.value)}
              placeholder="Pesquisar…"
              style={{ border: "1px solid #D8CCBB", borderRadius: 8, padding: "5px 10px",
                       fontSize: 11.5, outline: "none", flex: 1, minWidth: 140 }} />
          </div>
        </div>

        <div style={{ overflow: "auto", flex: 1, padding: "6px 22px" }}>
          {visiveis.length === 0 && (
            <div style={{ padding: 28, textAlign: "center", color: "#9DA2A6", fontSize: 13 }}>
              {candidatos.length === 0
                ? "Não há pagamentos disponíveis — está tudo já em mapas ou pago."
                : "Nada corresponde a estes filtros."}
            </div>
          )}
          {visiveis.map(c => (
            <label key={c.key}
              style={{ display: "grid", gridTemplateColumns: "26px 1fr 110px 92px 96px",
                       gap: 8, alignItems: "center", padding: "8px 4px",
                       borderBottom: "1px solid #F1E9DE", cursor: "pointer", fontSize: 12.5 }}>
              <input type="checkbox" checked={!!sel[c.key]}
                onChange={() => setSel(x => ({ ...x, [c.key]: !x[c.key] }))} />
              <div>
                <div style={{ color: "#23292D" }}>{c.descricao}</div>
                <div style={{ fontSize: 11, color: "#6E7378" }}>
                  {[c.fornecedor, ROTULO_EMPRESA(c.empresa), c.categoria].filter(Boolean).join(" · ")}
                </div>
              </div>
              <span style={{ fontSize: 10.5, color: "#6E7378", fontFamily: "var(--fonte-numero)" }}>
                {c._label}
              </span>
              <span style={{ fontSize: 11.5, color: "#6E7378", fontFamily: "var(--fonte-numero)" }}>
                {fmtDate(c.previsao || c.vencimento)}
              </span>
              <strong style={{ textAlign: "right", fontFamily: "var(--fonte-numero)", color: "#23292D" }}>
                {fmtFull(c.valor)}
              </strong>
            </label>
          ))}
        </div>

        <div style={{ padding: "12px 22px", borderTop: "1px solid #E7DED2",
                      display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ fontSize: 12, color: "#5C6166" }}>
            <strong style={{ fontFamily: "var(--fonte-numero)" }}>{escolhidos.length}</strong> escolhidos
            {escolhidos.length > 0 && <> · <strong style={{ fontFamily: "var(--fonte-numero)" }}>{fmtFull(total)}</strong></>}
            {nEscondidosEscolhidos > 0 && (
              <span style={{ color: "#7A5A22" }}> ({nEscondidosEscolhidos} fora do filtro, mas continuam escolhidos)</span>
            )}
          </div>
          <div style={{ flex: 1 }} />
          <button onClick={onFechar}
            style={{ background: "#F1E9DE", border: "none", color: "#5C6166", padding: "9px 18px",
                     borderRadius: 8, fontSize: 12, cursor: "pointer" }}>Cancelar</button>
          <button onClick={adicionar} disabled={aGravar || escolhidos.length === 0}
            style={{ background: escolhidos.length ? "#091C2A" : "#C4C7CA", border: "none",
                     color: "#FCF3EB", padding: "9px 18px", borderRadius: 8, fontSize: 12,
                     cursor: escolhidos.length ? "pointer" : "default", fontWeight: 600 }}>
            {aGravar ? "A juntar…" : `Juntar ao mapa`}
          </button>
        </div>
      </div>
    </div>
  );
}

function DetalheMapa({ mapaId, mapas, currentUser, profileById, faturas = [], pagamentosExtras = [],
  faturasTodas = null, pagamentosTodos = null, onClose, onUpdate, onDelete }) {
  const mapa = (mapas || []).find(m => m.id === mapaId);
  const { itens, loading: itensLoading, reload: reloadItens } = useMapaItens(mapaId);
  const [editarItem, setEditarItem] = useState(null);      // M1
  const [adicionarAberto, setAdicionarAberto] = useState(false);  // M2
  const [ligarItem, setLigarItem] = useState(null);               // M6
  const { baixar: baixarPrevisao } = usePrevisoesBaixas();
  const jaNoMapa = useMemo(
    () => new Set((itens || []).map(i => `${i.tipo_origem}:${i.origem_id}`)), [itens]);
  const [previewItem, setPreviewItem] = useState(null);  // {item, fatura|pagamento}
  // Selecção de itens para aprovação parcial — por defeito TODOS selecionados
  // ── M5 · DECISÃO LINHA A LINHA ──────────────────────────────────────────
  // Substituiu a aprovação por seleção que aqui estava. Na antiga, as linhas
  // não escolhidas SAÍAM do mapa; agora cada linha é aprovada ou recusada por
  // si, fica registado quem decidiu e quando, e uma linha recusada CONTINUA no
  // mapa — riscada, com o nome de quem a recusou, e fora do total. A diferença
  // que interessa é essa: a recusa passa a deixar rasto em vez de apagar a
  // linha. (Modelo do ERP da Rio Capital, escolhido pelo Felipe em 29/12/2026.)
  const [aDecidir, setADecidir] = useState(() => new Set());

  const nivelAtual = mapa?.status === "pendente_nivel_1" ? 1
                   : mapa?.status === "pendente_nivel_2" ? 2 : null;
  const decisaoDe = (it) => {
    if (it.recusado) return "recusado";
    if (nivelAtual === 1) return it.aprovado_n1 ? "aprovado" : "pendente";
    if (nivelAtual === 2) return it.aprovado_n2 ? "aprovado" : "pendente";
    return "aprovado";          // mapa já fechado: o que não foi recusado passou
  };
  // Se o `select *` nem traz o campo, as colunas não existem na base.
  const faltamColunasDecisao = itens.length > 0
    && itens.every(i => i.aprovado_n1 === undefined && i.recusado === undefined);
  const itensAtivos    = itens.filter(i => !i.recusado);
  const itensRecusados = itens.filter(i => i.recusado);
  const porDecidir     = itens.filter(i => decisaoDe(i) === "pendente");
  const totalAtivo     = itensAtivos.reduce((s, i) => s + (parseFloat(i.valor) || 0), 0);
  const tudoDecidido   = itens.length > 0 && porDecidir.length === 0;



  const nomeUser = (id) => profileById[id]?.email || profileById[id]?.nome || id || "—";

  // Índices para lookup O(1) por id (origem_id vem do item)
  //
  // ATENÇÃO à lista que se usa aqui: tem de ser a de TODAS as faturas, não a
  // que o ecrã recebe filtrada. O filtro LPX/HDG do topo da app aplica-se aos
  // `faturas` — e um mapa aprovado tem linhas dos dois grupos. Com o filtro
  // em HDG, as linhas da LPX continuavam a aparecer no mapa (vêm gravadas na
  // própria tabela do mapa) mas perdiam a fatura de origem: ficavam sem a
  // descrição e sem o botão de ver o documento, com um "—" no lugar.
  //
  // Um mapa de pagamento é um documento que autoriza pagamentos. O que ele
  // mostra não pode depender de como está um filtro noutro sítio do ecrã.
  const todasAsFaturas = faturasTodas || faturas;
  const todosOsPagamentos = pagamentosTodos || pagamentosExtras;
  const faturasById = useMemo(() => {
    const m = {};
    (todasAsFaturas || []).forEach(f => { if (f?.id) m[String(f.id)] = f; });
    return m;
  }, [todasAsFaturas]);
  const pagamentosById = useMemo(() => {
    const m = {};
    (todosOsPagamentos || []).forEach(p => { if (p?.id) m[String(p.id)] = p; });
    return m;
  }, [todosOsPagamentos]);

  // O que identifica o gasto, numa linha. Um sítio só, para o ecrã e o PDF
  // dizerem o mesmo.
  //
  // Primeiro o que está gravado no próprio item do mapa (`obs`): é o que
  // torna o mapa independente — uma fatura apagada ou arquivada mais tarde
  // deixa de ter como ser lida, e o documento que foi ao banco não pode
  // ficar sem a descrição por causa disso. Depois a fatura viva, para os
  // mapas antigos, gravados antes de a coluna existir.
  const descricaoDoItem = (it, src) =>
    String(it?.obs || src?.obs || src?.observacoes || "").trim();

  const abrirPreview = (item) => {
    const idKey = String(item.origem_id || "");
    const src = item.tipo_origem === "fatura" ? faturasById[idKey]
              : item.tipo_origem === "pagamento_extra" ? pagamentosById[idKey]
              : null;
    setPreviewItem({ item, src });
  };

  if (!mapa) {
    return (
      <div style={{ padding: 30 }}>
        <button onClick={onClose}>← Voltar</button>
        <p>Mapa não encontrado.</p>
      </div>
    );
  }

  const st = STATUS_INFO[mapa.status] || { label: mapa.status, color: "#7E8388", bg: "#EFE8DE" };
  const isN1 = (currentUser?.approval_level || 0) >= 1;
  const isN2 = (currentUser?.approval_level || 0) >= 2;
  const podeAprovarN1 = isN1 && mapa.status === "pendente_nivel_1";
  const podeAprovarN2 = isN2 && mapa.status === "pendente_nivel_2";
  const podeRecusar = (podeAprovarN1 || podeAprovarN2);
  // M7 · Eliminar enquanto o mapa não estiver DECIDIDO — em Pendente N1 ou N2.
  // (Na LPX era só em N1; alinhado com a Rio em 29/12/2026.) Depois de
  // aprovado ou recusado fica como registo e não se apaga.
  const podeEliminar = (mapa.status === "pendente_nivel_1" || mapa.status === "pendente_nivel_2")
    && (currentUser?.id === mapa.created_by || currentUser?.role === "admin");

  // ── M1/M2/M3 · mexer no conteúdo de um mapa já criado ────────────────────
  // Só enquanto não estiver aprovado. Depois de aprovado o mapa é um
  // documento fechado: para o mudar, cria-se outro.
  const ehDono = currentUser?.id === mapa.created_by || currentUser?.role === "admin";
  const podeEditarConteudo = ehDono
    && (mapa.status === "pendente_nivel_1" || mapa.status === "pendente_nivel_2");

  // M4 · Alterar um mapa que já passou no N1 ANULA essa aprovação. Pergunta-se
  // antes, porque é uma decisão de outra pessoa que se está a deitar fora.
  const anulaN1 = mapa.status === "pendente_nivel_2";
  const confirmarAnulacao = () => {
    if (!anulaN1) return true;
    return window.confirm(
      `Este mapa já foi aprovado por ${nomeUser(mapa.aprovado_n1_por)} (N1).\n\n`
      + "Alterar o conteúdo anula essa aprovação: o mapa volta a Pendente N1 e "
      + "tem de ser aprovado de novo pelos dois níveis.\n\nContinuar?"
    );
  };

  // O total é sempre recalculado a partir do que está MESMO na base, nunca
  // somando no ecrã — é o que o impede de divergir das linhas.
  const recalcularTotal = async () => {
    const { data } = await supabase.from("mapas_pagamento_itens")
      .select("valor").eq("mapa_id", mapaId);
    const total = Math.round((data || [])
      .reduce((t, i) => t + (parseFloat(i.valor) || 0), 0) * 100) / 100;
    const updates = { total_valor: total };
    if (anulaN1) {   // M4
      updates.status = "pendente_nivel_1";
      updates.aprovado_n1_por = null;
      updates.aprovado_n1_em = null;
    }
    await onUpdate(mapaId, updates);
  };

  // Uma escrita recusada pela RLS devolve lista vazia e erro NULO. Sem este
  // aviso, o ecrã dizia que tinha gravado e não tinha.
  const avisoRLS = (acao) => alert(
    `Não foi possível ${acao}: a base de dados não aplicou a alteração.\n\n`
    + "Falta uma política em mapas_pagamento_itens. No SQL Editor do Supabase:\n\n"
    + 'create policy "auth_full_access" on mapas_pagamento_itens\n'
    + "  for all to authenticated using (true) with check (true);"
  );

  // M1
  const guardarItem = async (campos) => {
    if (!confirmarAnulacao()) return false;
    const { data, error } = await supabase.from("mapas_pagamento_itens")
      .update(campos).eq("id", editarItem.id).select("id");
    if (error) { alert("Erro: " + error.message); return false; }
    if (!data?.length) { avisoRLS("editar o pagamento"); return false; }
    await reloadItens();
    await recalcularTotal();
    return true;
  };

  // M2
  const adicionarItens = async (escolhidos) => {
    if (!escolhidos.length) return false;
    if (!confirmarAnulacao()) return false;
    const linhas = escolhidos.map(c => ({
      mapa_id: mapaId, tipo_origem: c.tipo_origem, origem_id: String(c.origem_id),
      descricao: c.descricao || "", fornecedor: c.fornecedor || "",
      empresa: c.empresa || "", categoria: c.categoria || "",
      valor: c.valor, vencimento: c.previsao || c.vencimento || null,
    }));
    const { data, error } = await supabase.from("mapas_pagamento_itens")
      .insert(linhas).select("id");
    if (error) { alert("Erro ao juntar: " + error.message); return false; }
    if (!data?.length) { avisoRLS("juntar os pagamentos"); return false; }
    await reloadItens();
    await recalcularTotal();
    return true;
  };

  // M3
  const removerItem = async (it) => {
    if (!window.confirm(
      `Retirar do mapa: ${it.fornecedor ? it.fornecedor + " · " : ""}${it.descricao} `
      + `(${fmtFull(it.valor)})?`)) return;
    if (!confirmarAnulacao()) return;
    const { data, error } = await supabase.from("mapas_pagamento_itens")
      .delete().eq("id", it.id).select("id");
    if (error) return alert("Erro: " + error.message);
    if (!data?.length) return avisoRLS("retirar o pagamento");
    await reloadItens();
    await recalcularTotal();
  };

  // ── M6 · Ligar a fatura a uma linha que entrou sem ela ───────────────────
  // A avença entra no mapa na data em que se paga, tenha ou não chegado a
  // fatura. Quando ela chega, liga-se aqui: a linha passa a ter o documento e
  // a ocorrência prevista SAI do Fluxo Futuro, para o custo não contar duas
  // vezes. É esta a peça que resolve as previsões vencidas que já têm
  // pagamento no banco mas continuam abertas.
  const ligarFatura = async (it, f) => {
    const vItem = parseFloat(it.valor) || 0;
    const vFat = parseFloat(f.valor) || 0;
    let novoValor = null;
    if (Math.abs(vFat - vItem) > 0.005) {
      novoValor = window.confirm(
        `A fatura é de ${fmtFull(vFat)} e a linha do mapa está em ${fmtFull(vItem)}.\n\n`
        + "OK: passar a linha para o valor da fatura.\n"
        + "Cancelar: ligar a fatura e deixar o valor como está."
      ) ? vFat : null;
    }
    // Ligar a fatura é documentar; mudar o valor é alterar o mapa. Só o
    // segundo é que obriga a aprovar de novo — por isso a confirmação de
    // anulação só aparece quando o valor muda.
    if (novoValor != null && !confirmarAnulacao()) return false;

    const alteracoes = { fatura_id: f.id };
    if (novoValor != null) alteracoes.valor = novoValor;
    const { data, error } = await supabase.from("mapas_pagamento_itens")
      .update(alteracoes).eq("id", it.id).select("id");
    if (error) {
      const msg = error.message || String(error);
      alert(/fatura_id/.test(msg)
        ? "Falta a coluna 'fatura_id' em mapas_pagamento_itens.\n\nCorre o supabase/mapas-edicao.sql."
        : "Erro ao ligar a fatura:\n\n" + msg);
      return false;
    }
    if (!data?.length) { avisoRLS("ligar a fatura"); return false; }

    // E agora a previsão sai do fluxo. Guarda-se a OCORRÊNCIA, não a regra:
    // a avença de dezembro sai e janeiro continua lá.
    const dados = { fatura_id: f.id, empresa: it.empresa || f.empresa,
                    valor_previsto: vItem, valor_fatura: vFat };
    let res = null;
    if (it.tipo_origem === "recorrente") {
      const { regraId, data: dataOc } = partirOcorrenciaId(it.origem_id);
      res = await baixarPrevisao({ ...dados, origem: "recorrente", origem_id: regraId,
                                   data_ocorrencia: dataOc || it.vencimento });
    } else if (it.tipo_origem === "pagamento_extra") {
      res = await baixarPrevisao({ ...dados, origem: "manual", origem_id: String(it.origem_id),
                                   data_ocorrencia: it.vencimento });
    }
    // Isto TEM de ser dito. Se a baixa falhar, a fatura fica ligada e a
    // previsão continua no fluxo — o custo aparece duas vezes e ninguém dá
    // por isso até ao fecho do mês.
    if (res?.error || res?.semEfeito) {
      alert("A fatura ficou ligada à linha, mas a previsão NÃO saiu do Fluxo Futuro "
        + "— o custo vai aparecer duas vezes.\n\nFalta a tabela 'previsoes_baixas': "
        + "corre o supabase/mapas-edicao.sql.");
    }
    await reloadItens();
    if (novoValor != null) await recalcularTotal();
    return true;
  };

  const aprovar = async (nivel) => {
    if (!currentUser?.id) {
      alert("Sem utilizador autenticado.");
      return;
    }
    console.log(`[aprovar] N${nivel}`, { mapaId, currentUser: { id: currentUser.id, email: currentUser.email, level: currentUser.approval_level } });
    const agora = new Date().toISOString();
    const updates = {};

    if (nivel === 1) {
      // Quem tem nível 2 pode fechar o mapa de uma vez. Perguntamos primeiro:
      // saltar o segundo visto elimina a validação por duas pessoas, por isso
      // a decisão é explícita e não silenciosa.
      const podeFecharJa = (currentUser.approval_level || 0) >= 2;
      const fecharJa = podeFecharJa && confirm(
        "Aprovar este mapa por completo?\n\n" +
        "OK — aprova os dois níveis de uma vez e o mapa fica fechado.\n" +
        "Cancelar — dá só a 1.ª aprovação e o mapa fica à espera do 2.º visto.\n\n" +
        "Nota: aprovar os dois níveis dispensa a validação por uma segunda pessoa."
      );

      if (fecharJa) {
        updates.status = "aprovado";
        updates.aprovado_n1_por = currentUser.id;
        updates.aprovado_n1_em = agora;
        updates.aprovado_n2_por = currentUser.id;
        updates.aprovado_n2_em = agora;
      } else {
        updates.status = "pendente_nivel_2";
        updates.aprovado_n1_por = currentUser.id;
        updates.aprovado_n1_em = agora;
      }
    } else {
      updates.status = "aprovado";
      updates.aprovado_n2_por = currentUser.id;
      updates.aprovado_n2_em = agora;
    }
    console.log(`[aprovar] updates:`, updates);
    const res = await onUpdate(mapaId, updates);
    console.log(`[aprovar] resultado:`, res);
    if (res?.error) {
      alert("Erro ao aprovar:\n\n" + (res.error.message || JSON.stringify(res.error)));
      return;
    }
    if (!res?.data || res.data.length === 0) {
      alert("Nada foi alterado.\n\nProvavelmente falta política UPDATE no RLS para 'mapas_pagamento', ou o currentUser.id não existe na tabela 'profiles' (chave estrangeira).\n\nUser id: " + currentUser.id);
      return;
    }
    // Se chegou aqui, sucesso — mas garantimos o feedback visual com um pequeno hint
    console.log(`[aprovar] N${nivel} → sucesso`);
  };

  // ── M5 · gravar a decisão de UMA linha ───────────────────────────────────
  const avisoColunas = (e) => {
    const msg = (e?.message || "") + " " + (e?.details || "");
    if (/aprovado_n1|aprovado_n2|recusado|column|schema cache/i.test(msg)) {
      alert("Faltam colunas em 'mapas_pagamento_itens'.\n\n"
          + "Corre o supabase/mapas-edicao.sql no SQL Editor do Supabase (uma vez só).");
      return true;
    }
    return false;
  };

  const decidirItem = async (it, decisao, emLote = false) => {
    if (!currentUser?.id) { alert("Sem utilizador autenticado."); return; }
    if (!nivelAtual) return;
    const agora = new Date().toISOString();
    const limpoRecusa = { recusado: false, recusado_por: null, recusado_em: null };
    let updates;
    if (decisao === "recusado") {
      updates = { recusado: true, recusado_por: currentUser.id, recusado_em: agora };
    } else if (decisao === "pendente") {
      updates = nivelAtual === 1
        ? { aprovado_n1: false, aprovado_n1_por: null, aprovado_n1_em: null, ...limpoRecusa }
        : { aprovado_n2: false, aprovado_n2_por: null, aprovado_n2_em: null, ...limpoRecusa };
    } else {
      updates = nivelAtual === 1
        ? { aprovado_n1: true, aprovado_n1_por: currentUser.id, aprovado_n1_em: agora, ...limpoRecusa }
        : { aprovado_n2: true, aprovado_n2_por: currentUser.id, aprovado_n2_em: agora, ...limpoRecusa };
    }
    setADecidir(s => new Set(s).add(it.id));
    try {
      const { data, error } = await supabase
        .from("mapas_pagamento_itens").update(updates).eq("id", it.id).select("id");
      if (error) { if (!avisoColunas(error)) alert("Erro ao gravar a decisão:\n\n" + error.message); return; }
      if (!data?.length) { avisoRLS("gravar a decisão"); return; }
      if (!emLote) {
        // Relê em vez de esperar pelo tempo real: se a tabela não estiver na
        // publicação do Supabase, a decisão gravava e o ecrã não mexia.
        await reloadItens();
        await recalcularTotalAtivo();
      }
    } finally {
      setADecidir(s => { const n = new Set(s); n.delete(it.id); return n; });
    }
  };

  const decidirRestantes = async (decisao) => {
    if (!porDecidir.length) return;
    const verbo = decisao === "aprovado" ? "Aprovar" : "Recusar";
    if (!window.confirm(`${verbo} os ${porDecidir.length} pagamentos que ainda não foram decididos?`)) return;
    for (const it of porDecidir) await decidirItem(it, decisao, true);
    await reloadItens();
    await recalcularTotalAtivo();
  };

  // O total do mapa passa a ser o dos itens NÃO recusados. Ao contrário do
  // recalcularTotal, não mexe no estado nem nas aprovações do mapa: decidir
  // uma linha não é editar o mapa, e não pode anular o N1.
  const recalcularTotalAtivo = async () => {
    const { data } = await supabase.from("mapas_pagamento_itens")
      .select("valor, recusado").eq("mapa_id", mapaId);
    const total = Math.round((data || []).filter(i => !i.recusado)
      .reduce((t, i) => t + (parseFloat(i.valor) || 0), 0) * 100) / 100;
    await onUpdate(mapaId, { total_valor: total });
  };

  const recusar = async () => {
    const motivo = prompt("Motivo da recusa (visível ao criador):");
    if (motivo === null) return;
    const updates = {
      status: "recusado",
      recusado_por: currentUser.id,
      recusado_em: new Date().toISOString(),
      motivo_recusa: motivo,
    };
    const res = await onUpdate(mapaId, updates);
    if (res?.error) {
      alert("Erro ao recusar:\n\n" + (res.error.message || JSON.stringify(res.error)));
      return;
    }
    if (!res?.data || res.data.length === 0) {
      alert("Nada foi alterado (provavelmente RLS).");
    }
  };

  // ─── Export PDF (abre janela de impressão com layout formal) ─────────
  const exportPDF = () => {
    // Agrupar itens por empresa
    const byEmpresa = {};
    itens.forEach(it => {
      const emp = it.empresa || "(sem empresa)";
      if (!byEmpresa[emp]) byEmpresa[emp] = { items: [], total: 0 };
      byEmpresa[emp].items.push(it);
      byEmpresa[emp].total += parseFloat(it.valor) || 0;
    });
    const empresas = Object.keys(byEmpresa).sort();
    const numeroAmigavel = mapa.numero || `MP-${(mapa.id || "").slice(0, 8).toUpperCase()}`;

    // Carimbo conforme estado
    let carimbo = "";
    if (mapa.status === "aprovado") {
      carimbo = `
        <div style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-15deg);border:8px solid #1F7A54;color:#1F7A54;padding:30px 60px;font-size:62px;font-weight:900;font-family:Georgia,serif;letter-spacing:6px;opacity:0.18;pointer-events:none;z-index:1;border-radius:14px;">
          APROVADO
        </div>`;
    } else if (mapa.status === "recusado") {
      carimbo = `
        <div style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-15deg);border:8px solid #A93226;color:#A93226;padding:30px 60px;font-size:62px;font-weight:900;font-family:Georgia,serif;letter-spacing:6px;opacity:0.18;pointer-events:none;z-index:1;border-radius:14px;">
          RECUSADO
        </div>`;
    } else if (mapa.status === "pendente_nivel_1" || mapa.status === "pendente_nivel_2") {
      carimbo = `
        <div style="position:fixed;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-15deg);border:8px solid #C19A4A;color:#C19A4A;padding:24px 50px;font-size:44px;font-weight:900;font-family:Georgia,serif;letter-spacing:4px;opacity:0.16;pointer-events:none;z-index:1;border-radius:14px;">
          PENDENTE
        </div>`;
    }

    let tabelaEmpresas = "";
    empresas.forEach(emp => {
      const grupo = byEmpresa[emp];
      tabelaEmpresas += `
        <thead>
          <tr style="background:#EDF1F5;border-top:2px solid #CBDAE5;">
            <th colspan="4" style="padding:10px 14px;text-align:left;color:#2C4A63;font-size:12px;text-transform:uppercase;letter-spacing:0.5px;">
              ${emp} (${grupo.items.length} ${grupo.items.length === 1 ? 'item' : 'itens'})
            </th>
            <th style="padding:10px 14px;text-align:right;color:#2C4A63;font-size:13px;font-weight:700;font-family:monospace;">
              ${fmtFull(grupo.total)}
            </th>
          </tr>
        </thead>
        <tbody>
      `;
      grupo.items.forEach(it => {
        // A descrição do gasto, pela MESMA régua do ecrã. O PDF é o que vai
        // ao banco e a quem aprova: uma linha que diz "Complai · FT 2026A1/110"
        // e mais nada obriga a ir abrir a fatura para saber o que se autoriza.
        const idKey = String(it.origem_id || "");
        const src = it.tipo_origem === "fatura" ? faturasById[idKey]
                  : it.tipo_origem === "pagamento_extra" ? pagamentosById[idKey]
                  : null;
        const obs = escapar(descricaoDoItem(it, src));
        tabelaEmpresas += `
          <tr style="border-bottom:1px solid #EFE8DE;">
            <td style="padding:7px 14px 7px 28px;color:#7E8388;font-size:10px;font-family:monospace;vertical-align:top;">${it.tipo_origem}</td>
            <td style="padding:7px 14px;font-family:monospace;font-size:11px;vertical-align:top;">${fmtDate(it.vencimento)}</td>
            <td style="padding:7px 14px;font-size:11px;vertical-align:top;">
              <div>${(it.fornecedor ? `<span style="color:#7E8388">${escapar(it.fornecedor)} · </span>` : "")}${escapar(it.descricao)}</div>
              ${obs ? `<div style="font-size:10px;color:#7E8388;margin-top:3px;font-style:italic;line-height:1.4;">${obs}</div>` : ""}
            </td>
            <td style="padding:7px 14px;font-size:10px;color:#7A5A22;vertical-align:top;">${escapar(it.categoria) || "—"}</td>
            <td style="padding:7px 14px;text-align:right;font-family:monospace;font-weight:600;font-size:11px;color:#A93226;vertical-align:top;">${fmtFull(it.valor)}</td>
          </tr>
        `;
      });
      tabelaEmpresas += "</tbody>";
    });

    const aprovacoesHtml = `
      <div style="margin-top:30px;display:grid;grid-template-columns:1fr 1fr;gap:24px;">
        <div style="border:1px solid #E3D9CC;border-radius:8px;padding:14px;${mapa.aprovado_n1_em ? 'background:#EFF5F1;border-color:#C9E3D5;' : ''}">
          <div style="font-size:10px;color:#7E8388;text-transform:uppercase;letter-spacing:0.5px;font-family:monospace;margin-bottom:6px;">Aprovação Nível 1</div>
          ${mapa.aprovado_n1_em ? `
            <div style="color:#1F7A54;font-weight:700;font-size:14px;">✓ ${nomeUser(mapa.aprovado_n1_por)}</div>
            <div style="color:#5C6166;font-size:11px;">${fmtDateTime(mapa.aprovado_n1_em)}</div>
          ` : `<div style="color:#9DA2A6;font-size:11px;font-style:italic;">a aguardar</div>`}
        </div>
        <div style="border:1px solid #E3D9CC;border-radius:8px;padding:14px;${mapa.aprovado_n2_em ? 'background:#EFF5F1;border-color:#C9E3D5;' : ''}">
          <div style="font-size:10px;color:#7E8388;text-transform:uppercase;letter-spacing:0.5px;font-family:monospace;margin-bottom:6px;">Aprovação Nível 2 (Final)</div>
          ${mapa.aprovado_n2_em ? `
            <div style="color:#1F7A54;font-weight:700;font-size:14px;">✓ ${nomeUser(mapa.aprovado_n2_por)}</div>
            <div style="color:#5C6166;font-size:11px;">${fmtDateTime(mapa.aprovado_n2_em)}</div>
          ` : `<div style="color:#9DA2A6;font-size:11px;font-style:italic;">a aguardar</div>`}
        </div>
      </div>
      ${mapa.status === "recusado" ? `
        <div style="margin-top:16px;border:1px solid #EFCFC9;background:#FBEDEB;border-radius:8px;padding:14px;">
          <div style="font-size:10px;color:#A93226;text-transform:uppercase;letter-spacing:0.5px;font-family:monospace;margin-bottom:6px;">Recusado</div>
          <div style="color:#A93226;font-weight:700;font-size:14px;">✕ ${nomeUser(mapa.recusado_por)}</div>
          <div style="color:#5C6166;font-size:11px;">${fmtDateTime(mapa.recusado_em)}</div>
          ${mapa.motivo_recusa ? `<div style="color:#6E241C;font-size:12px;margin-top:8px;font-style:italic;">"${escapar(mapa.motivo_recusa)}"</div>` : ""}
        </div>
      ` : ""}
    `;

    const html = `<!DOCTYPE html>
<html lang="pt">
<head>
  <meta charset="UTF-8">
  <title>${numeroAmigavel} — Mapa de Pagamento</title>
  <style>
    @page { size: A4; margin: 18mm; }
    * { box-sizing: border-box; }
    body { font-family: 'Helvetica', Arial, sans-serif; color: #091C2A; margin: 0; padding: 0; }
    .header { border-bottom: 3px solid #091C2A; padding-bottom: 16px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: flex-start; }
    .brand { font-family: Georgia, serif; font-size: 26px; font-weight: 700; color: #091C2A; letter-spacing: -0.5px; }
    .brand span { color: #BAA685; }
    .subtitle { font-size: 11px; color: #7E8388; margin-top: 4px; letter-spacing: 2px; text-transform: uppercase; }
    .doc-id { text-align: right; font-family: monospace; }
    .doc-id .num { font-size: 18px; font-weight: 700; color: #091C2A; }
    .doc-id .label { font-size: 10px; color: #7E8388; text-transform: uppercase; letter-spacing: 1px; }
    h1 { font-family: Georgia, serif; font-size: 22px; margin: 0 0 18px 0; }
    .info-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 16px; background: #FBF7F1; padding: 14px; border-radius: 8px; margin-bottom: 20px; }
    .info-grid .label { font-size: 9px; color: #7E8388; text-transform: uppercase; letter-spacing: 0.5px; font-family: monospace; margin-bottom: 4px; }
    .info-grid .value { font-size: 13px; color: #091C2A; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    .footer { margin-top: 40px; border-top: 1px solid #E3D9CC; padding-top: 14px; font-size: 9px; color: #7E8388; display: flex; justify-content: space-between; }
    @media print {
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  ${carimbo}

  <div class="header">
    <div>
      <div class="brand">LPX<span> PRIVATE</span></div>
      <div class="subtitle">Mapa de Pagamento</div>
    </div>
    <div class="doc-id">
      <div class="label">Nº</div>
      <div class="num">${numeroAmigavel}</div>
      <div style="font-size:10px;color:#7E8388;margin-top:4px;">${fmtDateTime(mapa.created_at)}</div>
    </div>
  </div>

  <h1>${escapar(mapa.descricao || "Mapa de Pagamento")}</h1>

  <div class="info-grid">
    <div>
      <div class="label">Criado por</div>
      <div class="value">${nomeUser(mapa.created_by)}</div>
    </div>
    <div>
      <div class="label">Estado</div>
      <div class="value">${(STATUS_INFO[mapa.status]?.label) || mapa.status}</div>
    </div>
    <div>
      <div class="label">Total a Pagar</div>
      <div class="value" style="font-size:18px;color:#BAA685;font-family:monospace;">${fmtFull(mapa.total_valor)}</div>
    </div>
  </div>

  <table>
    <thead>
      <tr style="background:#091C2A;color:#fff;">
        <th style="padding:9px 14px;text-align:left;font-size:10px;text-transform:uppercase;font-family:monospace;letter-spacing:0.5px;">Tipo</th>
        <th style="padding:9px 14px;text-align:left;font-size:10px;text-transform:uppercase;font-family:monospace;letter-spacing:0.5px;">Vencimento</th>
        <th style="padding:9px 14px;text-align:left;font-size:10px;text-transform:uppercase;font-family:monospace;letter-spacing:0.5px;">Descrição</th>
        <th style="padding:9px 14px;text-align:left;font-size:10px;text-transform:uppercase;font-family:monospace;letter-spacing:0.5px;">Categoria</th>
        <th style="padding:9px 14px;text-align:right;font-size:10px;text-transform:uppercase;font-family:monospace;letter-spacing:0.5px;">Valor</th>
      </tr>
    </thead>
    ${tabelaEmpresas}
    <tfoot>
      <tr style="background:#091C2A;color:#fff;">
        <td colspan="4" style="padding:13px 14px;text-align:right;color:#9DA2A6;font-size:11px;text-transform:uppercase;font-family:monospace;letter-spacing:0.8px;">Total Geral</td>
        <td style="padding:13px 14px;text-align:right;color:#BAA685;font-size:18px;font-weight:700;font-family:monospace;">${fmtFull(mapa.total_valor)}</td>
      </tr>
    </tfoot>
  </table>

  ${aprovacoesHtml}

  <div class="footer">
    <div>Documento gerado em ${fmtDataHora(new Date())}</div>
    <div>LPX Private · Mapa ${numeroAmigavel}</div>
  </div>

  <script>
    window.onload = () => { setTimeout(() => window.print(), 400); };
  </script>
</body>
</html>`;

    const win = window.open("", "_blank");
    if (!win) { alert("O browser bloqueou a janela. Permite popups e tenta novamente."); return; }
    win.document.write(html);
    win.document.close();
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, fontFamily: "var(--fonte-titulo)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 style={{ margin: 0, fontFamily: "var(--fonte-titulo)", fontSize: 22, color: "#091C2A" }}>
          Mapa {mapa.numero || mapa.id?.slice(0, 8)}
        </h2>
        <button onClick={onClose} style={{ background: "#E7DED2", color: "#5C6166", border: "none", padding: "9px 20px", borderRadius: 8, cursor: "pointer", fontSize: 13 }}>← Voltar</button>
      </div>

      {/* Header */}
      <div style={{ background: "#fff", borderRadius: 10, padding: 18, boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 16 }}>
          <div>
            <div style={{ fontSize: 10, color: "#9DA2A6", textTransform: "uppercase", fontFamily: "var(--fonte-numero)", marginBottom: 4 }}>Estado</div>
            <span style={{ background: st.bg, color: st.color, padding: "5px 12px", borderRadius: 4, fontSize: 12, fontFamily: "var(--fonte-numero)", fontWeight: 700 }}>{st.label}</span>
          </div>
          <div>
            <div style={{ fontSize: 10, color: "#9DA2A6", textTransform: "uppercase", fontFamily: "var(--fonte-numero)", marginBottom: 4 }}>Total</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: "#091C2A", fontFamily: "var(--fonte-numero)" }}>{fmtFull(mapa.total_valor)}</div>
          </div>
          <div>
            <div style={{ fontSize: 10, color: "#9DA2A6", textTransform: "uppercase", fontFamily: "var(--fonte-numero)", marginBottom: 4 }}>Criado por</div>
            <div style={{ fontSize: 12 }}>{nomeUser(mapa.created_by)}</div>
            <div style={{ fontSize: 10, color: "#7E8388" }}>{fmtDateTime(mapa.created_at)}</div>
          </div>
          <div>
            <div style={{ fontSize: 10, color: "#9DA2A6", textTransform: "uppercase", fontFamily: "var(--fonte-numero)", marginBottom: 4 }}>Descrição</div>
            <div style={{ fontSize: 12 }}>{mapa.descricao || "—"}</div>
          </div>
        </div>

        {/* Trilha de aprovações */}
        <div style={{ marginTop: 16, paddingTop: 16, borderTop: "1px solid #E7DED2", display: "flex", gap: 24 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 10, color: "#9DA2A6", textTransform: "uppercase", fontFamily: "var(--fonte-numero)", marginBottom: 4 }}>Aprovação Nível 1</div>
            {mapa.aprovado_n1_em ? (
              <div>
                <div style={{ color: "#1F7A54", fontSize: 12, fontWeight: 600 }}>✓ {nomeUser(mapa.aprovado_n1_por)}</div>
                <div style={{ fontSize: 10, color: "#7E8388" }}>{fmtDateTime(mapa.aprovado_n1_em)}</div>
              </div>
            ) : (
              <div style={{ color: "#9DA2A6", fontSize: 11, fontStyle: "italic" }}>a aguardar</div>
            )}
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 10, color: "#9DA2A6", textTransform: "uppercase", fontFamily: "var(--fonte-numero)", marginBottom: 4 }}>Aprovação Nível 2</div>
            {mapa.aprovado_n2_em ? (
              <div>
                <div style={{ color: "#1F7A54", fontSize: 12, fontWeight: 600 }}>✓ {nomeUser(mapa.aprovado_n2_por)}</div>
                <div style={{ fontSize: 10, color: "#7E8388" }}>{fmtDateTime(mapa.aprovado_n2_em)}</div>
              </div>
            ) : (
              <div style={{ color: "#9DA2A6", fontSize: 11, fontStyle: "italic" }}>a aguardar</div>
            )}
          </div>
          {mapa.status === "recusado" && (
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 10, color: "#A93226", textTransform: "uppercase", fontFamily: "var(--fonte-numero)", marginBottom: 4 }}>Recusado</div>
              <div style={{ color: "#A93226", fontSize: 12, fontWeight: 600 }}>✕ {nomeUser(mapa.recusado_por)}</div>
              <div style={{ fontSize: 10, color: "#7E8388" }}>{fmtDateTime(mapa.recusado_em)}</div>
              {mapa.motivo_recusa && <div style={{ fontSize: 11, color: "#A93226", marginTop: 6, fontStyle: "italic" }}>"{mapa.motivo_recusa}"</div>}
            </div>
          )}
        </div>
      </div>

      {/* Ações */}
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }}>
        <button onClick={exportPDF}
          style={{ background: "#091C2A", color: "#BAA685", border: "none", padding: "9px 20px", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 700 }}>
          📄 Exportar PDF
        </button>
        {podeEliminar && (
          <button onClick={() => onDelete(mapa.id)}
            style={{ background: "#F6DED9", color: "#A93226", border: "none", padding: "9px 20px", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
            🗑️ Eliminar mapa
          </button>
        )}
        {podeRecusar && (
          <button onClick={recusar}
            style={{ background: "#A93226", color: "#fff", border: "none", padding: "9px 20px", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 700 }}>
            ✕ Recusar
          </button>
        )}
        {podeAprovarN1 && (
          <>
            <button onClick={() => aprovar(1)} disabled={!tudoDecidido}
              title={tudoDecidido ? "Fechar o nível N1"
                : `Faltam ${porDecidir.length} pagamentos por decidir`}
              style={{ background: tudoDecidido ? "#091C2A" : "#E7DED2",
                       color: tudoDecidido ? "#fff" : "#9DA2A6", border: "none",
                       padding: "9px 24px", borderRadius: 8,
                       cursor: tudoDecidido ? "pointer" : "not-allowed",
                       fontSize: 13, fontWeight: 700 }}>
              {tudoDecidido ? "✓ Fechar N1" : `Faltam ${porDecidir.length} por decidir`}
            </button>
          </>
        )}
        {podeAprovarN2 && (
          <>
            <button onClick={() => aprovar(2)} disabled={!tudoDecidido}
              title={tudoDecidido ? "Fechar o nível N2 Final"
                : `Faltam ${porDecidir.length} pagamentos por decidir`}
              style={{ background: tudoDecidido ? "#091C2A" : "#E7DED2",
                       color: tudoDecidido ? "#fff" : "#9DA2A6", border: "none",
                       padding: "9px 24px", borderRadius: 8,
                       cursor: tudoDecidido ? "pointer" : "not-allowed",
                       fontSize: 13, fontWeight: 700 }}>
              {tudoDecidido ? "✓ Fechar N2 Final" : `Faltam ${porDecidir.length} por decidir`}
            </button>
          </>
        )}
      </div>

      {faltamColunasDecisao && (
        <div style={{ background: "#FBEDEB", border: "1px solid #EFCFC9", borderRadius: 10,
                      padding: "12px 16px", fontSize: 12, color: "#8E2A20", marginBottom: 12 }}>
          <strong>A decisão linha a linha ainda não está ligada.</strong> Faltam colunas na tabela
          <code style={{ margin: "0 4px" }}>mapas_pagamento_itens</code> — corre o
          <code style={{ margin: "0 4px" }}>supabase/mapas-edicao.sql</code> no SQL Editor do Supabase.
        </div>
      )}

      {/* Itens */}
      <div style={{ background: "#fff", borderRadius: 10, overflow: "hidden", boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid #E7DED2", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontWeight: 600, fontSize: 14, color: "#091C2A" }}>
            Itens do mapa ({itens.length})
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {(podeAprovarN1 || podeAprovarN2) && (
              <div style={{ fontSize: 11, fontFamily: "var(--fonte-numero)", fontWeight: 600,
                            padding: "5px 12px", borderRadius: 6,
                            background: tudoDecidido ? "#EAF3EE" : "#EDF1F5",
                            color: tudoDecidido ? "#1F7A54" : "#2C4A63" }}>
                {tudoDecidido ? `tudo decidido · ${fmtFull(totalAtivo)}`
                              : `${porDecidir.length} por decidir`}
              </div>
            )}
            {(podeAprovarN1 || podeAprovarN2) && porDecidir.length > 0 && (
              <button onClick={() => decidirRestantes("aprovado")}
                title="Aprovar de uma vez os que ainda não foram decididos"
                style={{ background: "#1F7A54", color: "#fff", border: "none", padding: "6px 14px",
                         borderRadius: 7, fontSize: 11.5, fontWeight: 600, cursor: "pointer" }}>
                ✓ Aprovar todos os novos ({porDecidir.length})
              </button>
            )}
            {podeEditarConteudo && (
              <button onClick={() => setAdicionarAberto(true)}
                style={{ background: "#091C2A", color: "#FCF3EB", border: "none", padding: "6px 14px",
                         borderRadius: 7, fontSize: 11.5, fontWeight: 600, cursor: "pointer" }}>
                + Adicionar pagamentos
              </button>
            )}
          </div>
        </div>
        {itensLoading ? (
          <div style={{ padding: 30, textAlign: "center", color: "#7E8388" }}>A carregar…</div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead>
              <tr style={{ background: "#FBF7F1" }}>
                {(podeAprovarN1 || podeAprovarN2) && (
                  <th style={{ padding: "10px 8px", fontWeight: 600, color: "#5C6166",
                               textTransform: "uppercase", fontSize: 10,
                               fontFamily: "var(--fonte-numero)", textAlign: "center", width: 74 }}>
                    Decisão
                  </th>
                )}
                <th style={{ padding: "10px 16px", fontWeight: 600, color: "#5C6166", textTransform: "uppercase", fontSize: 10, fontFamily: "var(--fonte-numero)", textAlign: "left" }}>Tipo</th>
                <th style={{ padding: "10px 16px", fontWeight: 600, color: "#5C6166", textTransform: "uppercase", fontSize: 10, fontFamily: "var(--fonte-numero)", textAlign: "left" }}>Vencimento</th>
                <th style={{ padding: "10px 16px", fontWeight: 600, color: "#5C6166", textTransform: "uppercase", fontSize: 10, fontFamily: "var(--fonte-numero)", textAlign: "left" }}>Descrição</th>
                <th style={{ padding: "10px 16px", fontWeight: 600, color: "#5C6166", textTransform: "uppercase", fontSize: 10, fontFamily: "var(--fonte-numero)", textAlign: "left" }}>Categoria</th>
                <th style={{ padding: "10px 16px", fontWeight: 600, color: "#5C6166", textTransform: "uppercase", fontSize: 10, fontFamily: "var(--fonte-numero)", textAlign: "right" }}>Valor</th>
                <th style={{ padding: "10px 12px", fontWeight: 600, color: "#5C6166", textTransform: "uppercase", fontSize: 10, fontFamily: "var(--fonte-numero)", textAlign: "center", width: 80 }}>Fatura</th>
              </tr>
            </thead>
            <tbody>
              {(() => {
                // Agrupar por empresa
                const byEmpresa = {};
                itens.forEach(it => {
                  const emp = it.empresa || "(sem empresa)";
                  if (!byEmpresa[emp]) byEmpresa[emp] = { items: [], total: 0 };
                  byEmpresa[emp].items.push(it);
                  byEmpresa[emp].total += parseFloat(it.valor) || 0;
                });
                const empresasOrdenadas = Object.keys(byEmpresa).sort();
                const rows = [];
                empresasOrdenadas.forEach(emp => {
                  const grupo = byEmpresa[emp];
                  const podeSel = podeAprovarN1 || podeAprovarN2;
                  // Cabeçalho da empresa
                  rows.push(
                    <tr key={`hdr_${emp}`} style={{ background: "#EDF1F5", borderTop: "2px solid #CBDAE5" }}>
                      {podeSel && <td style={{ background: "#EDF1F5" }}></td>}
                      <td colSpan={4} style={{ padding: "8px 16px", fontWeight: 700, color: "#2C4A63", fontSize: 12, textTransform: "uppercase", fontFamily: "var(--fonte-numero)", letterSpacing: 0.5 }}>
                        📂 {emp} ({grupo.items.length})
                      </td>
                      <td style={{ padding: "8px 16px", textAlign: "right", fontFamily: "var(--fonte-numero)", fontWeight: 700, color: "#2C4A63", fontSize: 12 }}>
                        {fmtFull(grupo.total)}
                      </td>
                      <td style={{ padding: "8px 12px", background: "#EDF1F5" }}></td>
                    </tr>
                  );
                  // Itens
                  grupo.items.forEach(it => {
                    const idKey = String(it.origem_id || "");
                    const src = it.tipo_origem === "fatura" ? faturasById[idKey]
                              : it.tipo_origem === "pagamento_extra" ? pagamentosById[idKey]
                              : null;
                    const obs = descricaoDoItem(it, src);
                    const temAnexo = !!src?.anexo_nome;   // idem
                    const decisao = decisaoDe(it);
                    const recusado = decisao === "recusado";
                    const aGravarEste = aDecidir.has(it.id);
                    rows.push(
                      <tr key={it.id} style={{ borderBottom: "1px solid #F7F2EA",
                        background: recusado ? "#FBEDEB" : "#fff",
                        opacity: aGravarEste ? 0.5 : 1 }}>
                        {podeSel && (
                          <td style={{ padding: "8px 6px", textAlign: "center", verticalAlign: "top" }}>
                            <div style={{ display: "flex", gap: 3, justifyContent: "center" }}>
                              <button disabled={aGravarEste}
                                onClick={() => decidirItem(it, decisao === "aprovado" ? "pendente" : "aprovado")}
                                title={decisao === "aprovado" ? "Aprovado — clica para voltar atrás" : "Aprovar este pagamento"}
                                style={{ background: decisao === "aprovado" ? "#1F7A54" : "#F1E9DE",
                                         color: decisao === "aprovado" ? "#fff" : "#9DA2A6",
                                         border: "none", padding: "3px 8px", borderRadius: 5,
                                         fontSize: 11, cursor: "pointer" }}>✓</button>
                              <button disabled={aGravarEste}
                                onClick={() => decidirItem(it, recusado ? "pendente" : "recusado")}
                                title={recusado ? "Recusado — clica para voltar atrás" : "Recusar este pagamento"}
                                style={{ background: recusado ? "#A93226" : "#F1E9DE",
                                         color: recusado ? "#fff" : "#9DA2A6",
                                         border: "none", padding: "3px 8px", borderRadius: 5,
                                         fontSize: 11, cursor: "pointer" }}>✕</button>
                            </div>
                            {recusado && it.recusado_por && (
                              <div style={{ fontSize: 9, color: "#A93226", marginTop: 3 }}>
                                {nomeUser(it.recusado_por)}
                              </div>
                            )}
                          </td>
                        )}
                        <td style={{ padding: "8px 16px 8px 32px", color: "#7E8388", fontSize: 11, fontFamily: "var(--fonte-numero)", verticalAlign: "top", textDecoration: recusado ? "line-through" : "none" }}>{it.tipo_origem}</td>
                        <td style={{ padding: "8px 16px", fontFamily: "var(--fonte-numero)", fontSize: 11, verticalAlign: "top" }}>{fmtDate(it.vencimento)}</td>
                        <td style={{ padding: "8px 16px", verticalAlign: "top" }}>
                          <div>{it.fornecedor && <span style={{ color: "#7E8388", marginRight: 6 }}>{it.fornecedor} ·</span>}{it.descricao}</div>
                          {obs && (
                            <div style={{ fontSize: 10, color: "#7E8388", marginTop: 3, fontStyle: "italic", lineHeight: 1.4 }}>
                              💬 {obs}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: "8px 16px", verticalAlign: "top" }}><span style={{ background: "#F6ECD6", color: "#7A5A22", padding: "2px 7px", borderRadius: 3, fontSize: 10, fontFamily: "var(--fonte-numero)" }}>{it.categoria || "—"}</span></td>
                        <td style={{ padding: "8px 16px", textAlign: "right", fontFamily: "var(--fonte-numero)", fontWeight: 600, color: "#A93226", verticalAlign: "top" }}>{fmtFull(it.valor)}</td>
                        <td style={{ padding: "8px 8px", textAlign: "center", verticalAlign: "top" }}>
                          {src ? (
                            <button onClick={() => abrirPreview(it)}
                              title={temAnexo ? `Ver anexo (${src.anexo_nome})` : "Ver detalhes da fatura"}
                              style={{ background: temAnexo ? "#E0E9F0" : "#F7F2EA", color: temAnexo ? "#2C4A63" : "#7E8388", border: "none", padding: "4px 10px", borderRadius: 6, fontSize: 10, fontWeight: 600, cursor: "pointer", fontFamily: "var(--fonte-numero)" }}>
                              {temAnexo ? "📎 Ver" : "ℹ️ Info"}
                            </button>
                          ) : (
                            <span style={{ color: "#C4C7CA", fontSize: 10 }}>—</span>
                          )}
                          {podeEditarConteudo && (
                            <div style={{ display: "flex", gap: 4, justifyContent: "center", marginTop: 5 }}>
                              <button onClick={() => setEditarItem(it)} title="Editar este pagamento no mapa"
                                style={{ background: "#F1E9DE", color: "#5C6166", border: "none", padding: "3px 8px",
                                         borderRadius: 5, fontSize: 10, cursor: "pointer" }}>✎</button>
                              <button onClick={() => removerItem(it)} title="Retirar do mapa"
                                style={{ background: "#FBEDEB", color: "#A93226", border: "none", padding: "3px 8px",
                                         borderRadius: 5, fontSize: 10, cursor: "pointer" }}>✕</button>
                              {/* M6 — só faz sentido numa linha que veio de uma
                                  previsão e ainda não tem fatura. */}
                              {it.tipo_origem !== "fatura" && !it.fatura_id && (
                                <button onClick={() => setLigarItem(it)}
                                  title="Ligar a fatura que corresponde a este custo"
                                  style={{ background: "#EDF1F5", color: "#2C4A63", border: "none",
                                           padding: "3px 8px", borderRadius: 5, fontSize: 10,
                                           cursor: "pointer" }}>🔗</button>
                              )}
                              {it.fatura_id && (
                                <span title="Já tem fatura ligada"
                                  style={{ color: "#1F7A54", fontSize: 11, alignSelf: "center" }}>🔗</span>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  });
                });
                return rows;
              })()}
              <tr style={{ background: "#091C2A", color: "#fff" }}>
                {(podeAprovarN1 || podeAprovarN2) && <td style={{ background: "#091C2A" }}></td>}
                <td colSpan={4} style={{ padding: "12px 16px", textAlign: "right", fontFamily: "var(--fonte-numero)", color: "#9DA2A6", textTransform: "uppercase", fontSize: 11, letterSpacing: 0.5 }}>
                  Total Geral
                  {itensRecusados.length > 0 && (
                    <span style={{ textTransform: "none", letterSpacing: 0, marginLeft: 8, color: "#C9938C" }}>
                      (sem {itensRecusados.length} recusado{itensRecusados.length > 1 ? "s" : ""})
                    </span>
                  )}
                </td>
                <td style={{ padding: "12px 16px", textAlign: "right", fontFamily: "var(--fonte-numero)", fontSize: 15, fontWeight: 700, color: "#BAA685" }}>{fmtFull(totalAtivo)}</td>
                <td style={{ background: "#091C2A" }}></td>
              </tr>
            </tbody>
          </table>
        )}
      </div>

      {/* Modal preview da fatura */}
      <PreviewFatura previewItem={previewItem} onFechar={() => setPreviewItem(null)} />
      {editarItem && (
        <EditarItemMapa item={editarItem} onGuardar={guardarItem}
          onFechar={() => setEditarItem(null)} />
      )}
      {ligarItem && (
        <LigarFaturaAoItem
          alvo={{ descricao: ligarItem.descricao, valor: ligarItem.valor,
                  data: ligarItem.vencimento, empresa: ligarItem.empresa }}
          faturas={faturasTodas || faturas}
          // Uma fatura que já esteja ligada a outra linha não pode aparecer:
          // seria o mesmo documento a justificar dois pagamentos.
          excluir={new Set((itens || []).map(i => i.fatura_id).filter(Boolean).map(String))}
          onLigar={(f) => ligarFatura(ligarItem, f)}
          onFechar={() => setLigarItem(null)} />
      )}
      {adicionarAberto && (
        <AdicionarAoMapa faturas={faturasTodas || faturas}
          pagamentosExtras={pagamentosTodos || pagamentosExtras}
          jaNoMapa={jaNoMapa} onAdicionar={adicionarItens}
          onFechar={() => setAdicionarAberto(false)} />
      )}
    </div>
  );
}
