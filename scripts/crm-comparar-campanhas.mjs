// Compara uma campanha do Meta Ads com as outras da conta (somente leitura).
// Uso: node scripts/crm-comparar-campanhas.mjs "<campanha foco>" [início AAAA-MM-DD] [fim AAAA-MM-DD]
// Por campanha (mesmas regras de origem, apelido e qualificado do crm-funil-meta.mjs): mídia do Gerenciador (gasto,
// impressões, cliques, leads formulário + LP, WhatsApp, dias com gasto), funil do CRM até a venda, perfil do lead
// (Público Alvo?, Fit Comercial, Funcionários), motivos de perda, qualificados em até 14 dias do lead (mesma maturação)
// e leads e gasto por mês. Grava dados/crm/comparar-campanhas-<fim>.json só com agregados (sem nome, e-mail, telefone ou empresa).
import 'dotenv/config';
import { writeFileSync } from 'fs';

const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const [FOCO, INI = '2026-06-01', FIM = hoje] = process.argv.slice(2);
if (!FOCO) { console.error('Uso: node scripts/crm-comparar-campanhas.mjs "<campanha foco>" [início] [fim]'); process.exit(1); }
const K = process.env.CRM_API_KEY, TOKEN = process.env.META_ACCESS_TOKEN, ACCOUNT = process.env.META_AD_ACCOUNT_ID;
const LEAD_GER = ['onsite_conversion.lead_grouped', ...(process.env.META_LEAD_ACTION || '').split(',').map(s => s.trim()).filter(s => s.startsWith('offsite_conversion.custom'))];
const WPP = 'onsite_conversion.messaging_conversation_started_7d';

const deals = []; let cur = '';
for (let i = 0; i < 500; i++) {
  const j = await (await fetch(`https://public-api.gdash.io/api/v1/crm/deal?limit=500${cur ? '&cursor=' + encodeURIComponent(cur) : ''}`, { headers: { 'x-api-key': K } })).json();
  if (!j.ok) throw new Error('CRM recusou a consulta: ' + (j.message || ''));
  deals.push(...(j.data || [])); if (!j.nextCursor || !(j.data || []).length) break; cur = j.nextCursor;
}
const API = 'https://graph.facebook.com/v21.0';
async function fetchAll(url) { const out = []; while (url) { const j = await (await fetch(url)).json(); if (j.error) throw new Error(j.error.message); out.push(...(j.data || [])); url = j.paging?.next; } return out; }
const camps = await fetchAll(`${API}/${ACCOUNT}/campaigns?${new URLSearchParams({ fields: 'id,name', limit: '500', access_token: TOKEN })}`);
const nomesCamp = new Set(camps.map(c => c.name.trim().toLowerCase()));
const idsCamp = new Set(camps.map(c => c.id));
const tr = JSON.stringify({ since: INI, until: FIM });
const ins = await fetchAll(`${API}/${ACCOUNT}/insights?${new URLSearchParams({ level: 'campaign', fields: 'campaign_name,spend,impressions,inline_link_clicks,actions', time_range: tr, limit: '500', access_token: TOKEN })}`);
const diario = await fetchAll(`${API}/${ACCOUNT}/insights?${new URLSearchParams({ level: 'campaign', fields: 'campaign_name,spend', time_increment: '1', time_range: tr, limit: '500', access_token: TOKEN })}`);

const lista = (x) => (Array.isArray(x) ? x : x == null || x === '' ? [] : [x]).map(s => String(s).trim()).filter(Boolean);
const cf = (d, n) => (d.custom_fields || []).find(c => c.name === n)?.value;
const SRC_META = new Set(['metaads', 'an', 'ig', 'fb', 'instagram', 'facebook', 'meta']);
const ehMeta = (d) => {
  const src = lista(cf(d, 'UTM Source')).map(s => s.toLowerCase()), med = lista(cf(d, 'UTM Medium')).map(s => s.toLowerCase());
  const camp = lista(cf(d, 'UTM Campaign')), tags = (d.tags || []).map(t => (t.name || '').toUpperCase());
  if (src.some(s => SRC_META.has(s)) || med.includes('metaads') || camp.some(c => nomesCamp.has(c.toLowerCase()) || idsCamp.has(c)) || tags.includes('META ADS')) return true;
  return /(^|[^a-z])(ig|fb)([^a-z]|$)|meta ads/.test(lista(cf(d, 'UTM')).join(' ').toLowerCase());
};
const APELIDO = {
  'agente de ia - meta': 'Captação Agente de IA (29/09)',
  'meta ads - energy summit': 'Captação Energy Summit 2026',
  'black friday 2026': 'Black 2026 (campanhas de captação de novembro)',
};
const GRUPO = { 'Black 2026 (campanhas de captação de novembro)': ['Captação: Black November 2026', 'Black November 2026 — Nova', '[TOPO] - [LEADS] - Black 2026', '[FUNDO] - [LEADS] - Black 2026'] };
const grupoDe = (nome) => Object.entries(GRUPO).find(([, ns]) => ns.some(n => n.toLowerCase() === nome.trim().toLowerCase()))?.[0] || nome.trim();
const campanha = (d) => {
  const cs = lista(cf(d, 'UTM Campaign')), antigo = lista(cf(d, 'UTM'));
  const c = cs.find(c => nomesCamp.has(c.toLowerCase())) || cs.map(c => APELIDO[c.toLowerCase()]).find(Boolean) || cs[0];
  if (c) return grupoDe(c);
  const a = antigo.map(x => APELIDO[x.toLowerCase()] || x)[0];
  return a ? `(campo UTM antigo) ${a}` : '(sem UTM Campaign)';
};
const FASES = ['Qualificação (BF)', 'Demo', 'Trial', 'Negociação', 'Contrato'];
const dataSP = (iso) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const dias = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
const etapa = (d) => {
  const won = d.status === 'WON', emDeals = d.pipeline?.name === 'Deals (Solar)';
  const i = emDeals ? FASES.indexOf(d.phase?.name) : -1, chegou = (k) => +(won || (emDeals && i >= k));
  const qual = cf(d, 'Qualificado?') === true || emDeals || won, dq = cf(d, 'Data de Qualificação');
  const lead14 = dias(d.created_at, FIM + 'T23:59:59-03:00') >= 14;
  return { lead: 1, qualificado: +qual, demo: chegou(1), trial: chegou(2), negociacao: chegou(3), contrato: chegou(4), venda: +won,
    perdido: +(d.status === 'LOST'), aberto: +(d.status === 'OPEN'),
    lead_com_14d: +lead14, qualif_em_14d: +!!(lead14 && qual && dq && dias(d.created_at, dq) <= 14),
    qualif_com_data: +(qual && !!dq) };
};
const soma = (a, b) => { for (const k in b) a[k] = (a[k] || 0) + b[k]; return a; };
const conta = (o, k) => { o[k] = (o[k] || 0) + 1; };

const out = { periodo: { inicio: INI, fim: FIM }, foco: FOCO, campanhas: {} };
const C = (n) => out.campanhas[n] ||= { midia: {}, crm: {}, por_mes: {}, perdas_antes: {}, perdas_depois: {}, publico_alvo: {}, fit: {}, funcionarios: {} };
for (const r of ins) {
  const m = C(grupoDe(r.campaign_name)).midia, a = (l) => l.reduce((s, t) => s + Number((r.actions || []).find(x => x.action_type === t)?.value || 0), 0);
  soma(m, { gasto: +r.spend, impressoes: +r.impressions, cliques: +(r.inline_link_clicks || 0), leads_gerenciador: a(LEAD_GER), whatsapp: a([WPP]) });
}
for (const r of diario) if (+r.spend > 0) {
  const m = C(grupoDe(r.campaign_name)).midia;
  m.primeiro_dia = !m.primeiro_dia || r.date_start < m.primeiro_dia ? r.date_start : m.primeiro_dia;
  m.ultimo_dia = !m.ultimo_dia || r.date_start > m.ultimo_dia ? r.date_start : m.ultimo_dia;
  m.dias_com_gasto = (m.dias_com_gasto || 0) + 1;
  const gm = m.gasto_por_mes ||= {}; gm[r.date_start.slice(0, 7)] = (gm[r.date_start.slice(0, 7)] || 0) + +r.spend;
}
for (const d of deals) {
  const dia = dataSP(d.created_at);
  if (dia < INI || dia > FIM || !ehMeta(d)) continue;
  const o = C(campanha(d)), e = etapa(d);
  soma(o.crm, e); soma(o.por_mes[dia.slice(0, 7)] ||= {}, e);
  if (d.status === 'LOST') conta(e.qualificado ? o.perdas_depois : o.perdas_antes, d.loss_reason || '(sem motivo)');
  conta(o.publico_alvo, String(cf(d, 'Público Alvo?') ?? '(vazio)'));
  conta(o.fit, String(cf(d, 'Fit Comercial') ?? '(vazio)'));
  conta(o.funcionarios, String(cf(d, 'Funcionários') ?? '(vazio)'));
}
writeFileSync(`dados/crm/comparar-campanhas-${FIM}.json`, JSON.stringify(out, null, 1));

const R = (v) => v == null || !isFinite(v) ? '-' : 'R$ ' + Math.round(v).toLocaleString('pt-BR');
const P = (a, b) => b ? Math.round(100 * a / b) + '%' : '-';
const top = (o, n = 3) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} ${v}`).join(', ');
console.log(`Período ${INI} a ${FIM}. Foco: ${FOCO}\n`);
for (const [n, o] of Object.entries(out.campanhas).sort((a, b) => (b[1].midia.gasto || 0) - (a[1].midia.gasto || 0))) {
  const m = o.midia, c = o.crm;
  console.log(`${n === FOCO ? '>>' : '  '} ${n}`);
  console.log(`     mídia ${m.primeiro_dia || '-'} a ${m.ultimo_dia || '-'} (${m.dias_com_gasto || 0}d) | gasto ${R(m.gasto)} | impr. ${m.impressoes || 0} | CTR ${P(m.cliques, m.impressoes)} | CPM ${R(1000 * m.gasto / m.impressoes)} | leads Ger. ${m.leads_gerenciador || 0} | WhatsApp ${m.whatsapp || 0} | CPL ${R(m.gasto / ((m.leads_gerenciador || 0) + (m.whatsapp || 0)))}`);
  console.log(`     CRM ${c.lead || 0} | qualif. ${c.qualificado || 0} (${P(c.qualificado, c.lead)}) | demo ${c.demo || 0} | trial ${c.trial || 0} | negoc. ${c.negociacao || 0} | contrato ${c.contrato || 0} | venda ${c.venda || 0} | custo/CRM ${R(m.gasto / c.lead)} | custo/qualif. ${R(m.gasto / c.qualificado)} | custo/demo ${R(m.gasto / c.demo)}`);
  console.log(`     qualif. em até 14d: ${c.qualif_em_14d || 0}/${c.lead_com_14d || 0} (${P(c.qualif_em_14d, c.lead_com_14d)}) | qualif. com data ${c.qualif_com_data || 0}/${c.qualificado || 0}`);
  console.log(`     perdas antes: ${top(o.perdas_antes)} | depois: ${top(o.perdas_depois)}`);
  console.log(`     Público Alvo? ${top(o.publico_alvo, 4)} | Fit ${top(o.fit, 4)} | Funcionários ${top(o.funcionarios, 4)}`);
  console.log(`     por mês: ${Object.entries(o.por_mes).sort().map(([k, v]) => `${k} ${v.lead}/${v.qualificado}q/${v.venda}v`).join(' · ')}`);
}
console.log(`\ngravado em dados/crm/comparar-campanhas-${FIM}.json`);
