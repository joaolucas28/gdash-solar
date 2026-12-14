// Funil do Meta Ads cruzando CRM (API pública da GDASH) com o gasto do Meta Ads. Somente leitura.
// Uso: node scripts/crm-funil-meta.mjs [início AAAA-MM-DD] [fim AAAA-MM-DD]   (padrão: 2026-06-01 até hoje)
// Grava dados/crm/funil-meta-<fim>.json só com agregados (sem nome, e-mail ou telefone de lead).
//
// Lead do Meta Ads no CRM: negócio com UTM Source de Meta Ads (MetaAds, AN, ig, fb, Instagram, Facebook), UTM Medium
// MetaAds, UTM Campaign igual ao nome de uma campanha da conta, tag "META ADS", ou o campo antigo "UTM" (até ago/2026)
// com IG, FB ou META ADS. Campo "UTM" com Adwards ou PMAX é Google Ads.
// UTM Campaign com nome diferente do da conta é ligada pela tabela APELIDO (gasto vem da campanha da conta).
// Etapas: Lead (negócio criado) → Qualificado (campo "Qualificado?" = true ou negócio no funil Deals (Solar))
//         → Demo ou além (fase Demo, Trial, Negociação ou Contrato do Deals (Solar), ou ganho) → Venda (status WON).
import 'dotenv/config';
import { writeFileSync, mkdirSync } from 'fs';

const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }); // fuso da conta
const [INI = '2026-06-01', FIM = hoje] = process.argv.slice(2);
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
const APELIDO = {
  'agente de ia - meta': 'Captação Agente de IA (29/09)',
  'meta ads - energy summit': 'Captação Energy Summit 2026',
  'black friday 2026': 'Black 2026 (campanhas de captação de novembro)',
};
const GRUPO = { 'Black 2026 (campanhas de captação de novembro)': ['Captação: Black November 2026', 'Black November 2026 — Nova', '[TOPO] - [LEADS] - Black 2026', '[FUNDO] - [LEADS] - Black 2026'] };
const campanha = (d) => {
  const cs = lista(cf(d, 'UTM Campaign')), antigo = lista(cf(d, 'UTM'));
  const c = cs.find(c => nomesCamp.has(c.toLowerCase())) || cs.map(c => APELIDO[c.toLowerCase()]).find(Boolean) || cs[0];
  if (c) return c;
  const a = antigo.map(x => APELIDO[x.toLowerCase()] || x)[0];
  return a ? `(campo UTM antigo) ${a}` : '(sem UTM Campaign)';
};
const anuncio = (d) => lista(cf(d, 'UTM Content'))[0] || '(sem UTM Content)';
// Fases do Deals (Solar), em ordem. "Chegou na fase" = está nela ou numa posterior, ou foi ganho (fase pulada conta
// como passada). Negócio perdido fica parado na fase em que foi perdido.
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
const onde = (d) => d.status === 'WON' ? 'Ganho' : `${d.pipeline?.name} > ${d.phase?.name ?? '?'}`;
const dias = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
const mediana = (xs) => { const v = xs.filter(Number.isFinite).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
const tipoCamp = (c) => /captação|black 2026 \(|energy summit|agente de ia/i.test(c) ? 'Captação (eventos, IA, Black)' : 'Leads (formulários de gestão de energia e lookalike)';
const soma = (a, b) => { for (const k in b) a[k] = (a[k] || 0) + b[k]; return a; };

const periodo = deals.filter(d => d.created_at.slice(0, 10) >= INI && d.created_at.slice(0, 10) <= FIM);
const porOrigem = {}, porMes = {}, porCamp = {}, porAnuncio = {}, porTipo = {}, paradas = {}, perdas = {}, tempos = { qualificar: [], vender: [] };
for (const d of periodo) {
  const o = origem(d), e = etapa(d), mes = d.created_at.slice(0, 7);
  soma(porOrigem[o] ||= {}, e); soma(porOrigem['Total CRM'] ||= {}, e);
  if (o !== 'Meta Ads') continue;
  soma(porMes[mes] ||= {}, e); soma(porCamp[campanha(d)] ||= {}, e); soma(porAnuncio[anuncio(d)] ||= {}, e);
  soma(porTipo[tipoCamp(campanha(d))] ||= {}, e);
  if (d.status !== 'WON') soma(paradas, { [`${d.status === 'LOST' ? 'Perdido' : 'Aberto'} em ${onde(d)}`]: 1 });
  if (d.status === 'LOST') soma(perdas[e.qualificado ? 'depois de qualificado' : 'antes de qualificar'] ||= {}, { [d.loss_reason || '(sem motivo)']: 1 });
  const dq = cf(d, 'Data de Qualificação'); if (dq) tempos.qualificar.push(dias(d.created_at, dq));
  if (d.status === 'WON') tempos.vender.push(dias(d.created_at, d.end_date || d.updated_at));
}
// gasto e leads do Meta Ads por mês e por campanha
const leadsMeta = (r) => LEAD.reduce((s, a) => s + Number((r.actions || []).find(x => x.action_type === a)?.value || 0), 0);
const gastoMes = {}, gastoCamp = {};
for (const r of ins) {
  const mes = r.date_start.slice(0, 7);
  soma(gastoMes[mes] ||= {}, { gasto: +r.spend, leads_meta: leadsMeta(r) });
  soma(gastoCamp[r.campaign_name] ||= {}, { gasto: +r.spend, leads_meta: leadsMeta(r) });
  for (const [g, membros] of Object.entries(GRUPO)) if (membros.includes(r.campaign_name)) soma(gastoCamp[g] ||= {}, { gasto: +r.spend, leads_meta: leadsMeta(r) });
}

const out = { periodo: { INI, FIM }, negocios_crm_total: deals.length, negocios_no_periodo: periodo.length, por_origem: porOrigem, meta_por_mes: porMes, gasto_por_mes: gastoMes, meta_por_campanha: porCamp, gasto_por_campanha: gastoCamp, meta_por_anuncio: porAnuncio, meta_por_tipo: porTipo, meta_onde_parou: paradas, meta_motivos_perda: perdas, meta_dias_mediana: { ate_qualificar: mediana(tempos.qualificar), ate_vender: mediana(tempos.vender), n_vendas: tempos.vender.length } };
mkdirSync('dados/crm', { recursive: true });
writeFileSync(`dados/crm/funil-meta-${FIM}.json`, JSON.stringify(out, null, 1));

// impressão
const R = (n) => Number.isFinite(n) && n ? 'R$ ' + n.toFixed(0) : '-';
const pct = (a, b) => b ? (100 * a / b).toFixed(0) + '%' : '-';
console.log(`\nNegócios criados no CRM entre ${INI} e ${FIM}: ${periodo.length}\n\nPor origem:`);
for (const [o, e] of Object.entries(porOrigem).sort((a, b) => b[1].lead - a[1].lead)) console.log(`  ${o.padEnd(14)} leads ${String(e.lead).padStart(5)} | qualif. ${String(e.qualificado).padStart(4)} (${pct(e.qualificado, e.lead)}) | demo+ ${String(e.demo).padStart(4)} | vendas ${String(e.venda).padStart(3)}`);
console.log('\nMeta Ads por mês de criação do lead:');
console.log('  mês      gasto     leads Meta Ads  leads CRM  qualif.  L→Q   demo+  vendas  CPL(CRM)  custo/qualif.  custo/venda');
for (const mes of [...new Set([...Object.keys(porMes), ...Object.keys(gastoMes)])].sort()) {
  const e = porMes[mes] || {}, g = gastoMes[mes] || {};
  console.log(`  ${mes}  ${R(g.gasto).padStart(9)}  ${String(g.leads_meta ?? '-').padStart(14)}  ${String(e.lead || 0).padStart(9)}  ${String(e.qualificado || 0).padStart(7)}  ${pct(e.qualificado, e.lead).padStart(4)}  ${String(e.demo || 0).padStart(6)}  ${String(e.venda || 0).padStart(6)}  ${R(g.gasto / e.lead).padStart(8)}  ${R(g.gasto / e.qualificado).padStart(13)}  ${R(g.gasto / e.venda).padStart(11)}`);
}
console.log('\nMeta Ads por campanha (UTM Campaign do CRM x gasto da campanha):');
for (const [c, e] of Object.entries(porCamp).sort((a, b) => b[1].lead - a[1].lead).slice(0, 20)) {
  const g = gastoCamp[c] || {};
  console.log(`  ${c.slice(0, 60).padEnd(60)} gasto ${R(g.gasto).padStart(8)} | leads Meta Ads ${String(g.leads_meta ?? '-').padStart(4)} | CRM ${String(e.lead).padStart(4)} | qualif. ${String(e.qualificado).padStart(3)} (${pct(e.qualificado, e.lead)}) | demo+ ${e.demo} | vendas ${e.venda} | custo/qualif. ${R(g.gasto / e.qualificado)}`);
}
console.log(`\ngravado em dados/crm/funil-meta-${FIM}.json`);

// funil completo
const linhaFunil = (nome, e) => console.log(`  ${nome.padEnd(52)} ` + ETAPAS.map(k => String(e[k] || 0).padStart(6)).join('') + `   ${pct(e.qualificado, e.lead).padStart(4)} ${pct(e.demo, e.qualificado).padStart(5)} ${pct(e.venda, e.demo).padStart(5)} ${pct(e.venda, e.lead).padStart(5)}   ${R(e.receita)}`);
console.log('\nFunil completo (etapa alcançada):');
console.log('  ' + ''.padEnd(52) + ' ' + ['lead', 'qualif', 'deals', 'demo', 'trial', 'negoc', 'contr', 'venda'].map(x => x.padStart(6)).join('') + '   L→Q  Q→Dem Dem→V L→V   receita');
for (const o of ['Meta Ads', 'Google Ads', 'Total CRM']) linhaFunil(o, porOrigem[o] || {});
for (const [t, e] of Object.entries(porTipo)) linhaFunil('Meta Ads · ' + t, e);
console.log('\nMeta Ads: onde os negócios não ganhos estão hoje:');
for (const [k, n] of Object.entries(paradas).sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(`  ${String(n).padStart(4)}  ${k}`);
for (const [k, m] of Object.entries(perdas)) { console.log(`\nMeta Ads: motivos de perda ${k}:`); for (const [r, n] of Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`  ${String(n).padStart(4)}  ${r}`); }
console.log(`\nMeta Ads: mediana de ${out.meta_dias_mediana.ate_qualificar?.toFixed(0)} dias do lead à qualificação e de ${out.meta_dias_mediana.ate_vender?.toFixed(0)} dias do lead à venda (${tempos.vender.length} vendas).`);
