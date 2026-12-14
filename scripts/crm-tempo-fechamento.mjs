// Tempo da entrada do lead até o fechamento no CRM (somente leitura).
// Uso: node scripts/crm-tempo-fechamento.mjs [início AAAA-MM-DD] [fim AAAA-MM-DD]   (filtra pela data de FECHAMENTO)
// Entrada = created_at do negócio. Fechamento = end_date (o CRM grava ao marcar WON ou LOST; se faltar, usa updated_at).
// Separa ganhos e perdidos, por origem (mesmas regras do crm-funil-meta.mjs), por faixa de dias e por trimestre de fechamento.
// Ganho no mesmo dia da entrada (0 dia) sai à parte: em geral é negócio criado já fechado (cadastro direto ou lançamento
// manual), não lead que passou pelo funil. Grava dados/crm/tempo-fechamento-<fim>.json só com agregados.
import 'dotenv/config';
import { writeFileSync } from 'fs';

const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const [INI = '2000-01-01', FIM = hoje] = process.argv.slice(2);
const K = process.env.CRM_API_KEY, TOKEN = process.env.META_ACCESS_TOKEN, ACCOUNT = process.env.META_AD_ACCOUNT_ID;

const deals = []; let cur = '';
for (let i = 0; i < 500; i++) {
  const j = await (await fetch(`https://public-api.gdash.io/api/v1/crm/deal?limit=500${cur ? '&cursor=' + encodeURIComponent(cur) : ''}`, { headers: { 'x-api-key': K } })).json();
  if (!j.ok) throw new Error('CRM recusou a consulta: ' + (j.message || ''));
  deals.push(...(j.data || [])); if (!j.nextCursor || !(j.data || []).length) break; cur = j.nextCursor;
}
const API = 'https://graph.facebook.com/v21.0';
async function fetchAll(url) { const out = []; while (url) { const j = await (await fetch(url)).json(); if (j.error) throw new Error(j.error.message); out.push(...(j.data || [])); url = j.paging?.next; } return out; }
const camps = await fetchAll(`${API}/${ACCOUNT}/campaigns?${new URLSearchParams({ fields: 'id,name', limit: '500', access_token: TOKEN })}`);
const nomesCamp = new Set(camps.map(c => c.name.trim().toLowerCase())), idsCamp = new Set(camps.map(c => c.id));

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
const dataSP = (iso) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const dias = (a, b) => Math.max(0, (Date.parse(b) - Date.parse(a)) / 864e5);
const q = (xs, p) => { const v = [...xs].sort((a, b) => a - b); return v.length ? v[Math.min(v.length - 1, Math.floor(p * v.length))] : null; };
const FAIXAS = [[1, 7, '1 a 7 dias'], [8, 15, '8 a 15 dias'], [16, 30, '16 a 30 dias'], [31, 60, '31 a 60 dias'], [61, 90, '61 a 90 dias'], [91, 1e9, 'mais de 90 dias']];
const faixa = (x) => x < 1 ? 'mesmo dia' : FAIXAS.find(([a, b]) => x >= a && x < b + 1)[2];
const resumo = (xs) => ({ n: xs.length, p25: q(xs, 0.25), mediana: q(xs, 0.5), p75: q(xs, 0.75), media: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null,
  faixas: xs.reduce((o, x) => (o[faixa(x)] = (o[faixa(x)] || 0) + 1, o), {}) });

const fechados = deals.filter(d => ['WON', 'LOST'].includes(d.status)).map(d => {
  const fim = d.end_date || d.updated_at;
  return { st: d.status, orig: origem(d), dfim: dataSP(fim), t: dias(d.created_at, fim), etapaQual: d.pipeline?.name === 'Deals (Solar)' || d.status === 'WON' || cf(d, 'Qualificado?') === true };
}).filter(x => x.dfim >= INI && x.dfim <= FIM);

const out = { periodo_fechamento: { inicio: INI, fim: FIM }, abertos_hoje: deals.filter(d => d.status === 'OPEN').length, ganhos: {}, perdidos: {}, ganhos_por_trimestre: {} };
const grupos = ['Total', 'Meta Ads', 'Google Ads', 'Outras', 'ADS sem UTM'];
for (const g of grupos) {
  const sel = fechados.filter(x => g === 'Total' || x.orig === g);
  const w = sel.filter(x => x.st === 'WON').map(x => x.t);
  out.ganhos[g] = { ...resumo(w.filter(t => t >= 1)), mesmo_dia: w.filter(t => t < 1).length, total: w.length };
  out.perdidos[g] = { ...resumo(sel.filter(x => x.st === 'LOST').map(x => x.t)), depois_de_qualificar: resumo(sel.filter(x => x.st === 'LOST' && x.etapaQual).map(x => x.t)) };
}
for (const x of fechados.filter(x => x.st === 'WON' && x.t >= 1)) {
  const tri = `${x.dfim.slice(0, 4)}-T${Math.ceil(+x.dfim.slice(5, 7) / 3)}`;
  (out.ganhos_por_trimestre[tri] ||= []).push(x.t);
}
for (const k in out.ganhos_por_trimestre) out.ganhos_por_trimestre[k] = resumo(out.ganhos_por_trimestre[k]);
writeFileSync(`dados/crm/tempo-fechamento-${FIM}.json`, JSON.stringify(out, null, 1));

const n = (v) => v == null ? '-' : Math.round(v);
console.log(`Negócios fechados entre ${INI} e ${FIM} (pela data de fechamento). Abertos hoje: ${out.abertos_hoje}\n`);
console.log('GANHOS (venda): dias da entrada ao fechamento, sem os fechados no mesmo dia');
for (const g of grupos) { const r = out.ganhos[g]; console.log(`  ${g.padEnd(12)} vendas ${r.total} (mesmo dia ${r.mesmo_dia}) | com funil ${r.n}: 25% até ${n(r.p25)}d | mediana ${n(r.mediana)}d | 75% até ${n(r.p75)}d | média ${n(r.media)}d`); }
console.log('\n  Faixas (Total):', JSON.stringify(out.ganhos.Total.faixas));
console.log('  Faixas (Meta Ads):', JSON.stringify(out.ganhos['Meta Ads'].faixas));
console.log('\nPERDIDOS: dias da entrada à perda');
for (const g of grupos) { const r = out.perdidos[g], s = r.depois_de_qualificar; console.log(`  ${g.padEnd(12)} perdidos ${r.n}: mediana ${n(r.mediana)}d (75% até ${n(r.p75)}d) | perdidos depois de qualificar ${s.n}: mediana ${n(s.mediana)}d`); }
console.log('\nGANHOS por trimestre de fechamento (sem mesmo dia):');
for (const [k, r] of Object.entries(out.ganhos_por_trimestre).sort()) console.log(`  ${k} vendas ${r.n} | mediana ${n(r.mediana)}d | 25% ${n(r.p25)}d | 75% ${n(r.p75)}d`);
console.log(`\ngravado em dados/crm/tempo-fechamento-${FIM}.json`);
