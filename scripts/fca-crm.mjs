// FCA: lado do CRM para o FCA (somente leitura). Cruza os negócios do Meta Ads com o meta.json do mesmo AF.
// Uso: node scripts/fca-crm.mjs <atual início> <atual fim> <comparação início> <comparação fim>   (rodar depois do fca-meta.mjs)
// Grava dados/fca/<atual fim>/crm.json só com agregados (sem nome, e-mail, telefone ou empresa de lead):
// por campanha (UTM Campaign) e funil, por anúncio (UTM Content) em atual, 3, 7 e 14 dias, série diária, cobertura de UTM
// e motivos de perda. Regras de origem, qualificado e etapas iguais às do crm-funil-meta.mjs.
import 'dotenv/config';
import { readFileSync, writeFileSync } from 'fs';

const [AI, AF, CI, CF] = process.argv.slice(2);
if (![AI, AF, CI, CF].every(d => /^\d{4}-\d{2}-\d{2}$/.test(d || ''))) {
  console.error('Uso: node scripts/fca-crm.mjs <atual início> <atual fim> <comparação início> <comparação fim> (AAAA-MM-DD)'); process.exit(1);
}
const K = process.env.CRM_API_KEY;
if (!K) { console.error('Falta CRM_API_KEY no .env'); process.exit(1); }
const meta = JSON.parse(readFileSync(`dados/fca/${AF}/meta.json`, 'utf8'));
const dia = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const J = { curr: [AI, AF], prev: [CI, CF], d3: [dia(AF, -2), AF], d7: [dia(AF, -6), AF], d14: [dia(AF, -13), AF] };

const deals = []; let cur = '';
for (let i = 0; i < 500; i++) {
  const j = await (await fetch(`https://public-api.gdash.io/api/v1/crm/deal?limit=500${cur ? '&cursor=' + encodeURIComponent(cur) : ''}`, { headers: { 'x-api-key': K } })).json();
  if (!j.ok) throw new Error('CRM recusou a consulta: ' + (j.message || ''));
  deals.push(...(j.data || [])); if (!j.nextCursor || !(j.data || []).length) break; cur = j.nextCursor;
}

const lista = (x) => (Array.isArray(x) ? x : x == null || x === '' ? [] : [x]).map(s => String(s).trim()).filter(Boolean);
const cf = (d, n) => (d.custom_fields || []).find(c => c.name === n)?.value;
const camps = new Set([...meta.campaign_curr, ...meta.campaign_prev].map(c => c.campaign_name.trim().toLowerCase()));
const SRC_META = new Set(['metaads', 'an', 'ig', 'fb', 'instagram', 'facebook', 'meta']);
const ehMeta = (d) => {
  const src = lista(cf(d, 'UTM Source')).map(s => s.toLowerCase()), med = lista(cf(d, 'UTM Medium')).map(s => s.toLowerCase());
  const camp = lista(cf(d, 'UTM Campaign')), tags = (d.tags || []).map(t => (t.name || '').toUpperCase());
  if (src.some(s => SRC_META.has(s)) || med.includes('metaads') || camp.some(c => camps.has(c.toLowerCase())) || tags.includes('META ADS')) return true;
  return /(^|[^a-z])(ig|fb)([^a-z]|$)|meta ads/.test(lista(cf(d, 'UTM')).join(' ').toLowerCase());
};
const FASES = ['Qualificação (BF)', 'Demo', 'Trial', 'Negociação', 'Contrato'];
const etapa = (d) => {
  const won = d.status === 'WON', emDeals = d.pipeline?.name === 'Deals (Solar)';
  const i = emDeals ? FASES.indexOf(d.phase?.name) : -1, chegou = (k) => +(won || (emDeals && i >= k));
  return { lead: 1, qualificado: +(cf(d, 'Qualificado?') === true || emDeals || won), demo: chegou(1), trial: chegou(2),
    negociacao: chegou(3), contrato: chegou(4), venda: +won, perdido: +(d.status === 'LOST'), fora_perfil: +(d.loss_reason === 'Fora do Perfil de Compra') };
};
const soma = (a, b) => { for (const k in b) a[k] = (a[k] || 0) + b[k]; return a; };
const dataSP = (iso) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const em = (d, [a, b]) => d >= a && d <= b;

const metaDeals = deals.filter(ehMeta).map(d => ({ d, dia: dataSP(d.created_at) }));
const out = { janelas: J, por_janela: {}, campanha: {}, campanha_funil: {}, anuncio: {}, diario: {}, cobertura: {}, perdas: { curr: {}, prev: {} } };
for (const [w, r] of Object.entries(J)) {
  const sel = metaDeals.filter(x => em(x.dia, r));
  out.por_janela[w] = sel.reduce((a, x) => soma(a, etapa(x.d)), {});
  out.cobertura[w] = { negocios: sel.length, com_utm_campaign: sel.filter(x => lista(cf(x.d, 'UTM Campaign')).length).length, com_utm_content: sel.filter(x => lista(cf(x.d, 'UTM Content')).length).length };
  for (const x of sel) {
    const c = lista(cf(x.d, 'UTM Campaign'))[0] || '(sem UTM Campaign)', a = lista(cf(x.d, 'UTM Content'))[0] || '(sem UTM Content)';
    soma((out.campanha[c] ||= {})[w] ||= {}, etapa(x.d));
    soma((out.anuncio[a] ||= {})[w] ||= {}, etapa(x.d));
    if (w === 'curr' || w === 'prev') {
      const funil = x.d.status === 'WON' ? 'Ganho' : x.d.pipeline?.name || '?';
      soma((out.campanha_funil[c] ||= {}), { [`${w}:${funil}`]: 1 });
      if (x.d.status === 'LOST') soma(out.perdas[w], { [x.d.loss_reason || '(sem motivo)']: 1 });
    }
  }
}
for (const x of metaDeals.filter(x => em(x.dia, [CI < AI ? CI : AI, AF]))) soma(out.diario[x.dia] ||= {}, etapa(x.d));
writeFileSync(`dados/fca/${AF}/crm.json`, JSON.stringify(out, null, 1));

const pct = (a, b) => b ? (100 * a / b).toFixed(0) + '%' : '-';
console.log('Negócios do Meta Ads no CRM por janela:');
for (const [w, e] of Object.entries(out.por_janela)) console.log(`  ${w.padEnd(5)} ${J[w].join(' a ')}  leads ${e.lead || 0} | qualif. ${e.qualificado || 0} (${pct(e.qualificado, e.lead)}) | demo+ ${e.demo || 0} | trial+ ${e.trial || 0} | negoc.+ ${e.negociacao || 0} | contrato+ ${e.contrato || 0} | vendas ${e.venda || 0} | fora do perfil ${e.fora_perfil || 0} | cobertura UTM Campaign ${pct(out.cobertura[w].com_utm_campaign, out.cobertura[w].negocios)}, UTM Content ${pct(out.cobertura[w].com_utm_content, out.cobertura[w].negocios)}`);
console.log('\nPor UTM Campaign (atual | comparação) e funil onde está:');
for (const [c, o] of Object.entries(out.campanha).sort((a, b) => (b[1].curr?.lead || 0) - (a[1].curr?.lead || 0)))
  console.log(`  ${c.slice(0, 55).padEnd(55)} atual ${o.curr?.lead || 0}/${o.curr?.qualificado || 0}q | comp. ${o.prev?.lead || 0}/${o.prev?.qualificado || 0}q | ${JSON.stringify(out.campanha_funil[c] || {})}`);
console.log('\nPor UTM Content (anúncio): leads/qualif. em atual · 3d · 7d · 14d');
for (const [a, o] of Object.entries(out.anuncio).sort((a, b) => (b[1].curr?.lead || 0) - (a[1].curr?.lead || 0)).slice(0, 30))
  console.log(`  ${a.slice(0, 60).padEnd(60)} ${['curr', 'd3', 'd7', 'd14'].map(w => `${o[w]?.lead || 0}/${o[w]?.qualificado || 0}`).join(' · ')}`);
console.log(`\ngravado em dados/fca/${AF}/crm.json`);
