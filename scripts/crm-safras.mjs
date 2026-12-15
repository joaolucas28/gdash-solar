// Safras do Meta Ads: funil completo por mês de entrada do lead, com gasto, custo por etapa, venda em 30/60/90 dias
// e tempo até qualificar e até vender. Somente leitura (CRM e Meta Ads).
// Uso: node scripts/crm-safras.mjs [início AAAA-MM-DD] [fim AAAA-MM-DD]   (padrão: 2026-01-01 até ontem)
// Mês = data de criação do negócio no fuso de São Paulo. Regras de origem e de etapa iguais às do crm-funil-meta.mjs.
// Fica de fora o lote "agente de ia - meta" importado de uma vez em 23 e 24/11/2026 (campanha parada desde 09/11).
// Grava dados/crm/safras-<início>-a-<fim>.json só com agregados.
import 'dotenv/config';
import { writeFileSync, mkdirSync } from 'fs';
const ontem = new Date(Date.now() - 864e5).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const [INI = '2026-01-01', FIM = ontem] = process.argv.slice(2);
const K = process.env.CRM_API_KEY, TOKEN = process.env.META_ACCESS_TOKEN, ACCOUNT = process.env.META_AD_ACCOUNT_ID;
const LEAD = (process.env.META_LEAD_ACTION || '').split(',').map(s => s.trim()).filter(Boolean);
if (!K || !TOKEN) { console.error('Faltam CRM_API_KEY ou META_ACCESS_TOKEN no .env'); process.exit(1); }

// CRM
const deals = []; let cur = '';
for (let i = 0; i < 500; i++) {
  const j = await (await fetch(`https://public-api.gdash.io/api/v1/crm/deal?limit=500${cur ? '&cursor=' + encodeURIComponent(cur) : ''}`, { headers: { 'x-api-key': K } })).json();
  if (!j.ok) throw new Error('CRM recusou a consulta: ' + (j.message || ''));
  deals.push(...(j.data || [])); if (!j.nextCursor || !(j.data || []).length) break; cur = j.nextCursor;
}

// Meta Ads
const API = 'https://graph.facebook.com/v21.0';
async function fetchAll(url) { const out = []; while (url) { const j = await (await fetch(url)).json(); if (j.error) throw new Error(j.error.message); out.push(...(j.data || [])); url = j.paging?.next; } return out; }
const camps = await fetchAll(`${API}/${ACCOUNT}/campaigns?${new URLSearchParams({ fields: 'id,name', limit: '500', access_token: TOKEN })}`);
const nomesCamp = new Set(camps.map(c => c.name.trim().toLowerCase()));
const idsCamp = new Set(camps.map(c => c.id));
const ins = await fetchAll(`${API}/${ACCOUNT}/insights?${new URLSearchParams({ level: 'campaign', fields: 'campaign_name,spend,actions', time_range: JSON.stringify({ since: INI, until: FIM }), time_increment: 'monthly', limit: '500', access_token: TOKEN })}`);

const lista = (x) => (Array.isArray(x) ? x : x == null || x === '' ? [] : [x]).map(s => String(s).trim()).filter(Boolean);
const cf = (d, n) => (d.custom_fields || []).find(c => c.name === n)?.value;
const SRC_META = new Set(['metaads', 'an', 'ig', 'fb', 'instagram', 'facebook', 'meta']);
function origem(d) {
  const src = lista(cf(d, 'UTM Source')).map(s => s.toLowerCase()), med = lista(cf(d, 'UTM Medium')).map(s => s.toLowerCase());
  const camp = lista(cf(d, 'UTM Campaign')), tags = (d.tags || []).map(t => (t.name || '').toUpperCase());
  if (src.some(s => SRC_META.has(s)) || med.includes('metaads') || camp.some(c => nomesCamp.has(c.toLowerCase()) || idsCamp.has(c)) || tags.includes('META ADS')) return 'Meta Ads';
  const antigo = lista(cf(d, 'UTM')).join(' ').toLowerCase();
  if (/(^|[^a-z])(ig|fb)([^a-z]|$)|meta ads/.test(antigo)) return 'Meta Ads';
  if (src.some(s => ['google', 'adwords'].includes(s)) || med.some(m => ['cpc', 'ppc'].includes(m)) || /adwards|adwords|pmax/.test(antigo)) return 'Google Ads';
  if (String(cf(d, 'Origem') || '').includes('ADS')) return 'ADS sem UTM';
  return 'Outras';
}
const FASES = ['Qualificação (BF)', 'Demo', 'Trial', 'Negociação', 'Contrato'];
const ETAPAS = ['lead', 'qualificado', 'em_deals', 'demo', 'trial', 'negociacao', 'contrato', 'venda'];
const etapa = (d) => {
  const won = d.status === 'WON', emDeals = d.pipeline?.name === 'Deals (Solar)';
  const i = emDeals ? FASES.indexOf(d.phase?.name) : -1;
  const chegou = (k) => +(won || (emDeals && i >= k));
  const qual = cf(d, 'Qualificado?') === true || emDeals || won;
  return { lead: 1, qualificado: +qual, em_deals: +(won || emDeals), demo: chegou(1), trial: chegou(2), negociacao: chegou(3), contrato: chegou(4), venda: +won,
    perdido: +(d.status === 'LOST'), aberto: +(d.status === 'OPEN'), receita: won ? Number(d.amount) || 0 : 0 };
};
const dataSP = (iso) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const dias = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
const q = (xs, p) => { const v = xs.filter(Number.isFinite).sort((a, b) => a - b); return v.length ? Math.round(v[Math.min(v.length - 1, Math.floor(p * v.length))]) : null; };
const soma = (a, b) => { for (const k in b) a[k] = (a[k] || 0) + b[k]; return a; };
const lote = (d) => lista(cf(d, 'UTM Campaign')).some(c => c.toLowerCase() === 'agente de ia - meta') && dataSP(d.created_at).slice(0, 7) === '2026-11';

// gasto e topo do Meta Ads por mês
const AC = { lp: 'offsite_conversion.custom.922969469659896', form: 'onsite_conversion.lead_grouped', wpp: 'onsite_conversion.messaging_conversation_started_7d' };
const val = (r, a) => Number((r.actions || []).find(x => x.action_type === a)?.value || 0);
const midia = {};
for (const r of ins) soma(midia[r.date_start.slice(0, 7)] ||= {}, { gasto: +r.spend, form_lp: val(r, AC.lp) + val(r, AC.form), whatsapp: val(r, AC.wpp) });

const safra = {}, extra = {}, conta = {}, fechMes = {}; let foraLote = 0;
for (const d of deals) {
  const dia = dataSP(d.created_at); if (dia < INI || dia > FIM) continue;
  const mes = dia.slice(0, 7), o = origem(d), e = etapa(d), won = d.status === 'WON';
  const fim = d.end_date || d.updated_at, t = dias(d.created_at, fim);
  soma(conta[mes] ||= {}, { negocios: 1, qualificado: e.qualificado, venda: e.venda, ['venda_' + o]: e.venda, ['neg_' + o]: 1 });
  if (o !== 'Meta Ads') continue;
  if (lote(d)) { foraLote++; continue; }
  const s = soma(safra[mes] ||= {}, e);
  soma(s, { qual_perdido: +(e.qualificado && d.status === 'LOST'), qual_aberto: +(e.qualificado && d.status === 'OPEN'),
    venda_30d: +(won && t <= 30), venda_60d: +(won && t <= 60), venda_90d: +(won && t <= 90) });
  const x = extra[mes] ||= { t_qualif: [], t_venda: [], perda_antes: {}, perda_depois: {}, abertos_qual: {} };
  const dq = cf(d, 'Data de Qualificação'); if (dq) x.t_qualif.push(dias(d.created_at, dq));
  if (won) x.t_venda.push(t);
  if (d.status === 'LOST') soma(e.qualificado ? x.perda_depois : x.perda_antes, { [d.loss_reason || '(sem motivo)']: 1 });
  if (e.qualificado && d.status === 'OPEN') soma(x.abertos_qual, { [d.phase?.name || '?']: 1 });
}
const qualVenda = [];
// vendas do Meta Ads por mês de fechamento (qualquer mês de entrada), com o tempo até fechar
for (const d of deals) {
  if (d.status !== 'WON' || origem(d) !== 'Meta Ads') continue;
  const f = dataSP(d.end_date || d.updated_at); if (f < INI || f > FIM) continue;
  const t = dias(d.created_at, d.end_date || d.updated_at); if (t < 1) continue;
  (fechMes[f.slice(0, 7)] ||= []).push(t);
  const dq = cf(d, 'Data de Qualificação'); if (dq) qualVenda.push(dias(dq, d.end_date || d.updated_at));
}
const top = (m, n = 3) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n);
const meses = [...new Set([...Object.keys(safra), ...Object.keys(midia)])].sort();
const out = { periodo: { INI, FIM }, fora_lote_agente_ia: foraLote, safras: {}, vendas_meta_por_mes_de_fechamento: {}, conta_por_mes: conta };
for (const m of meses) {
  const s = safra[m] || {}, g = midia[m] || {}, x = extra[m] || { t_qualif: [], t_venda: [], perda_antes: {}, perda_depois: {}, abertos_qual: {} };
  const idade = Math.round(dias(m + '-15', FIM));
  out.safras[m] = { ...g, ...s, idade_media_dias: idade, dias_qualificar_mediana: q(x.t_qualif, 0.5), dias_venda_mediana: q(x.t_venda, 0.5),
    perda_antes: top(x.perda_antes), perda_depois: top(x.perda_depois), abertos_qualificados_por_fase: x.abertos_qual };
}
for (const [m, ts] of Object.entries(fechMes).sort()) out.vendas_meta_por_mes_de_fechamento[m] = { vendas: ts.length, p25: q(ts, 0.25), mediana: q(ts, 0.5), p75: q(ts, 0.75) };
const tudo = Object.values(fechMes).flat();
out.tempo_venda_meta_periodo = { vendas: tudo.length, p25: q(tudo, 0.25), mediana: q(tudo, 0.5), p75: q(tudo, 0.75),
  faixas: { 'até 30': tudo.filter(t => t <= 30).length, '31 a 60': tudo.filter(t => t > 30 && t <= 60).length, '61 a 90': tudo.filter(t => t > 60 && t <= 90).length, '91 a 180': tudo.filter(t => t > 90 && t <= 180).length, 'mais de 180': tudo.filter(t => t > 180).length } };
out.tempo_qualificacao_a_venda_meta = { vendas_com_data: qualVenda.length, p25: q(qualVenda, 0.25), mediana: q(qualVenda, 0.5), p75: q(qualVenda, 0.75) };
writeFileSync(`dados/crm/safras-${INI}-a-${FIM}.json`, JSON.stringify(out, null, 1));

const R = (n) => Number.isFinite(n) && n ? 'R$' + Math.round(n) : '-', P = (a, b) => b ? Math.round(100 * a / b) + '%' : '-';
console.log(`Meta Ads por mês de entrada (${INI} a ${FIM}); fora o lote do agente de IA: ${foraLote}`);
console.log('mês     gasto  form+LP wpp  CRM qual  L→Q demo trial neg contr venda v30 v60 v90 perd abert | CPL/CRM  /qual  /demo  /venda | idade d_qual d_venda');
for (const [m, s] of Object.entries(out.safras)) console.log(`${m} ${R(s.gasto).padStart(7)} ${String(s.form_lp ?? 0).padStart(6)} ${String(s.whatsapp ?? 0).padStart(4)} ${String(s.lead || 0).padStart(4)} ${String(s.qualificado || 0).padStart(4)} ${P(s.qualificado, s.lead).padStart(4)} ${String(s.demo || 0).padStart(4)} ${String(s.trial || 0).padStart(5)} ${String(s.negociacao || 0).padStart(3)} ${String(s.contrato || 0).padStart(5)} ${String(s.venda || 0).padStart(5)} ${String(s.venda_30d || 0).padStart(3)} ${String(s.venda_60d || 0).padStart(3)} ${String(s.venda_90d || 0).padStart(3)} ${String(s.perdido || 0).padStart(4)} ${String(s.aberto || 0).padStart(5)} | ${R(s.gasto / s.lead).padStart(7)} ${R(s.gasto / s.qualificado).padStart(6)} ${R(s.gasto / s.demo).padStart(6)} ${R(s.gasto / s.venda).padStart(7)} | ${String(s.idade_media_dias).padStart(5)} ${String(s.dias_qualificar_mediana ?? '-').padStart(6)} ${String(s.dias_venda_mediana ?? '-').padStart(7)}`);
console.log('\nQualificados: perdidos / abertos por safra, fases dos abertos, perdas');
for (const [m, s] of Object.entries(out.safras)) console.log(m, 'qual perd', s.qual_perdido || 0, 'qual abert', s.qual_aberto || 0, JSON.stringify(s.abertos_qualificados_por_fase), '| antes:', JSON.stringify(s.perda_antes), '| depois:', JSON.stringify(s.perda_depois));
console.log('\nVendas do Meta Ads por mês de fechamento (sem venda no mesmo dia):'); for (const [m, v] of Object.entries(out.vendas_meta_por_mes_de_fechamento)) console.log(m, JSON.stringify(v));
console.log('Período:', JSON.stringify(out.tempo_venda_meta_periodo));
console.log('Da qualificação à venda:', JSON.stringify(out.tempo_qualificacao_a_venda_meta));
console.log('\nConta toda por mês de entrada:'); for (const [m, c] of Object.entries(conta).sort()) console.log(m, JSON.stringify(c));
