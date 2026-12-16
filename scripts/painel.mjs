// Painel da GDASH (BI local): junta Meta Ads e CRM por dia, campanha e anúncio e gera painel/painel-gdash.html.
// Somente leitura. Uso: node scripts/painel.mjs [início AAAA-MM-DD]   (padrão: 2026-01-01 até hoje)
//   node scripts/painel.mjs --so-pagina   refaz só a página com o painel.json já gravado (sem chamar API)
// Mesmas regras do crm-funil-meta.mjs (origem, apelido, grupo da Black, qualificado, demo, venda).
// Grava dados/painel/painel.json só com agregados (sem nome, e-mail, telefone ou empresa de lead).
import 'dotenv/config';
import { writeFileSync, mkdirSync, readFileSync } from 'fs';

const montaPagina = (txt) => writeFileSync('painel/painel-gdash.html', readFileSync('scripts/painel-template.html', 'utf8').replace('/*__DADOS__*/null', () => txt.replace(/</g, '\\u003c')));
if (process.argv.includes('--so-pagina')) { montaPagina(readFileSync('dados/painel/painel.json', 'utf8')); console.log('página refeita em painel/painel-gdash.html'); process.exit(0); }
const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const [INI = '2026-01-01'] = process.argv.slice(2), FIM = hoje;
const K = process.env.CRM_API_KEY, TOKEN = process.env.META_ACCESS_TOKEN, ACCOUNT = process.env.META_AD_ACCOUNT_ID;
if (!K || !TOKEN) { console.error('Faltam CRM_API_KEY ou META_ACCESS_TOKEN no .env'); process.exit(1); }
const LEAD_GER = ['onsite_conversion.lead_grouped', ...(process.env.META_LEAD_ACTION || '').split(',').map(s => s.trim()).filter(s => s.startsWith('offsite_conversion.custom'))];
const WPP = 'onsite_conversion.messaging_conversation_started_7d';

// CRM
const deals = []; let cur = '';
for (let i = 0; i < 500; i++) {
  const j = await (await fetch(`https://public-api.gdash.io/api/v1/crm/deal?limit=500${cur ? '&cursor=' + encodeURIComponent(cur) : ''}`, { headers: { 'x-api-key': K } })).json();
  if (!j.ok) throw new Error('CRM recusou a consulta: ' + (j.message || ''));
  deals.push(...(j.data || [])); if (!j.nextCursor || !(j.data || []).length) break; cur = j.nextCursor;
}

// Meta Ads: anúncio por dia (o link de paginação traz o token: usado aqui e nunca gravado)
const API = 'https://graph.facebook.com/v21.0';
async function fetchAll(url) { const out = []; while (url) { const j = await (await fetch(url)).json(); if (j.error) throw new Error(j.error.message); out.push(...(j.data || [])); url = j.paging?.next; } return out; }
const camps = await fetchAll(`${API}/${ACCOUNT}/campaigns?${new URLSearchParams({ fields: 'id,name', limit: '500', access_token: TOKEN })}`);
const nomesCamp = new Set(camps.map(c => c.name.trim().toLowerCase()));
const idsCamp = new Set(camps.map(c => c.id));
const ins = [];
for (let m = new Date(INI + 'T12:00:00Z'); m.toISOString().slice(0, 10) <= FIM; m.setUTCMonth(m.getUTCMonth() + 1, 1)) {
  const since = m.toISOString().slice(0, 10) < INI ? INI : m.toISOString().slice(0, 10);
  const fimMes = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  const until = fimMes > FIM ? FIM : fimMes;
  ins.push(...await fetchAll(`${API}/${ACCOUNT}/insights?${new URLSearchParams({ level: 'ad', fields: 'campaign_name,ad_id,ad_name,spend,impressions,inline_link_clicks,actions', time_increment: '1', time_range: JSON.stringify({ since, until }), limit: '500', access_token: TOKEN })}`));
}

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
  return 'Outras origens';
}
const APELIDO = {
  'agente de ia - meta': 'Captação Agente de IA (29/09)',
  'meta ads - energy summit': 'Captação Energy Summit 2026',
  'black friday 2026': 'Black 2026 (campanhas de captação de novembro)',
};
const GRUPO = { 'Black 2026 (campanhas de captação de novembro)': ['Captação: Black November 2026', 'Black November 2026 — Nova', '[TOPO] - [LEADS] - Black 2026', '[FUNDO] - [LEADS] - Black 2026'] };
const grupoDe = (nome) => Object.entries(GRUPO).find(([, ns]) => ns.some(n => n.toLowerCase() === nome.trim().toLowerCase()))?.[0] || nome.trim();
const canon = new Map([...camps.map(c => [c.name.trim().toLowerCase(), c.name.trim()]), ...camps.map(c => [c.id, c.name.trim()])]);
const campanha = (d) => {
  const cs = lista(cf(d, 'UTM Campaign')), antigo = lista(cf(d, 'UTM'));
  const c = cs.find(c => nomesCamp.has(c.toLowerCase()) || idsCamp.has(c)) || cs.map(c => APELIDO[c.toLowerCase()]).find(Boolean) || cs[0];
  if (c) return grupoDe(canon.get(c.toLowerCase()) || c);
  const a = antigo.map(x => APELIDO[x.toLowerCase()] || x)[0];
  return a ? `(campo UTM antigo) ${a}` : '(sem campanha marcada)';
};
const FASES = ['Qualificação (BF)', 'Demo', 'Trial', 'Negociação', 'Contrato'];
const dataSP = (iso) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const dias = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
const r2 = (n) => Math.round(n * 100) / 100;

// Meta Ads: [dia, campanha, anúncio, gasto, impressões, cliques, leads Gerenciador, WhatsApp]
const somaAcao = (r, l) => l.reduce((s, t) => s + Number((r.actions || []).find(x => x.action_type === t)?.value || 0), 0);
const meta = ins.filter(r => +r.spend > 0 || somaAcao(r, LEAD_GER) > 0)
  .map(r => [r.date_start, grupoDe(r.campaign_name), (r.ad_name || '').trim(), r2(+r.spend), +r.impressions || 0, +(r.inline_link_clicks || 0), somaAcao(r, LEAD_GER), somaAcao(r, [WPP])]);

// CRM agregado: chave dia|origem|campanha|anúncio → [negócios, qualif., demo, trial, negoc., contrato, venda, perdido, aberto, qualif. aberto sem demo]
const nomeAd = new Map(ins.filter(r => r.ad_id && r.ad_name).map(r => [r.ad_id, r.ad_name.trim()]));
// anúncio marcado por ID e fora do período buscado: busca só o nome (leitura)
for (const id of new Set(deals.flatMap(d => lista(cf(d, 'UTM Content'))).filter(x => /^\d{12,}$/.test(x) && !nomeAd.has(x)))) {
  const j = await (await fetch(`${API}/${id}?${new URLSearchParams({ fields: 'name', access_token: TOKEN })}`)).json();
  if (j.name) nomeAd.set(id, j.name.trim());
}
const SEP = '\u0001', agg = new Map(), perdas = new Map(), vendas = [];
for (const d of deals) {
  const dia = dataSP(d.created_at); if (dia < INI || dia > FIM) continue;
  const o = origem(d), meta_ = o === 'Meta Ads';
  const camp = meta_ ? campanha(d) : '', an0 = lista(cf(d, 'UTM Content'))[0], an = meta_ ? (nomeAd.get(an0) || an0 || '(sem anúncio marcado)') : '';
  const won = d.status === 'WON', emDeals = d.pipeline?.name === 'Deals (Solar)';
  const i = emDeals ? FASES.indexOf(d.phase?.name) : -1, chegou = (k) => +(won || (emDeals && i >= k));
  const qual = +(cf(d, 'Qualificado?') === true || emDeals || won);
  const v = [1, qual, chegou(1), chegou(2), chegou(3), chegou(4), +won, +(d.status === 'LOST'), +(d.status === 'OPEN'), +(qual && d.status === 'OPEN' && !chegou(1))];
  const k = [dia, o, camp, an].join(SEP), a = agg.get(k) || Array(v.length).fill(0);
  v.forEach((x, j) => a[j] += x); agg.set(k, a);
  if (d.status === 'LOST') { const pk = [dia, o, camp, d.loss_reason || '(sem motivo)', qual ? 'depois' : 'antes'].join(SEP); perdas.set(pk, (perdas.get(pk) || 0) + 1); }
}
// vendas pela data da venda (lead pode ter entrado antes do início dos dados): [dia da venda, origem, campanha, dias até a venda]
for (const d of deals) if (d.status === 'WON') {
  const fimV = d.end_date || d.updated_at, dv = dataSP(fimV); if (dv < INI || dv > FIM) continue;
  const o = origem(d); vendas.push([dv, o, o === 'Meta Ads' ? campanha(d) : '', Math.round(dias(d.created_at, fimV) * 10) / 10]);
}
const crm = [...agg].map(([k, v]) => [...k.split(SEP), ...v]);
const perd = [...perdas].map(([k, n]) => [...k.split(SEP), n]);

const out = { gerado_em: new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }), inicio: INI, fim: FIM, meta, crm, perdas: perd, vendas };
const txt = JSON.stringify(out);
if (txt.includes(TOKEN) || txt.includes(K)) throw new Error('Credencial apareceu nos dados. Nada foi gravado.');
mkdirSync('dados/painel', { recursive: true }); mkdirSync('painel', { recursive: true });
writeFileSync('dados/painel/painel.json', txt);
montaPagina(txt);
const gasto = meta.reduce((s, r) => s + r[3], 0), nMeta = crm.filter(r => r[1] === 'Meta Ads').reduce((s, r) => s + r[4], 0);
console.log(`Meta Ads: ${meta.length} linhas, R$ ${gasto.toFixed(0)} | CRM: ${crm.length} linhas, ${nMeta} negócios do Meta Ads | vendas ${vendas.length}`);
console.log('gravado em dados/painel/painel.json e painel/painel-gdash.html');
