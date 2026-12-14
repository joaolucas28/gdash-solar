// FCA: monta as tabelas do documento cruzando meta.json e crm.json do mesmo AF (rodar depois de fca-meta e fca-crm).
// Somente leitura. Uso: node scripts/fca-tabelas.mjs <AF>
// Grava dados/fca/<AF>/tabelas.json: grupos de campanha (atual x comparação), série semanal da conta e por grupo,
// e anúncios com custo por qualificado em 3, 7 e 14 dias (gasto do Meta Ads ÷ qualificados do CRM pelo UTM Content).
// Lead do Gerenciador = form nativo (lead_grouped) + LP (Form Submit). WhatsApp em coluna à parte.
import 'dotenv/config';
import { readFileSync, writeFileSync } from 'fs';

const AF = process.argv[2];
const meta = JSON.parse(readFileSync(`dados/fca/${AF}/meta.json`, 'utf8'));
const crm = JSON.parse(readFileSync(`dados/fca/${AF}/crm.json`, 'utf8'));
const API = 'https://graph.facebook.com/v21.0', TOKEN = process.env.META_ACCESS_TOKEN, ACCOUNT = process.env.META_AD_ACCOUNT_ID;
const LEAD = (process.env.META_LEAD_ACTION || '').split(',').map(s => s.trim()).filter(Boolean);
const WPP = LEAD.filter(a => /messaging/.test(a)), FORM = LEAD.filter(a => !/messaging/.test(a));
const act = (r, list) => list.reduce((s, a) => s + Number((r.actions || []).find(x => x.action_type === a)?.value || 0), 0);
const soma = (a, b) => { for (const k in b) a[k] = (a[k] || 0) + b[k]; return a; };

// Grupos: objetivo diferente não se compara sem dizer
const grupoCamp = (n) => /^0[12]-br-leads|teste de criativos|look a like/i.test(n) ? 'Captação de demo'
  : /black/i.test(n) ? 'Black November (oferta)' : /agente de ia/i.test(n) ? 'Agente de IA (produto)'
  : /podcast|cast|expo solar|intersolar|live/i.test(n) ? 'Eventos e conteúdo' : 'Outras';
const grupoUtm = (u) => /^0[12]-br-leads|teste de criativos|look a like/i.test(u) ? 'Captação de demo'
  : /black/i.test(u) ? 'Black November (oferta)' : /agente de ia/i.test(u) ? 'Agente de IA (produto)'
  : /podcast|cast|expo|intersolar/i.test(u) ? 'Eventos e conteúdo' : 'Sem campanha identificada';

const grupos = {};
for (const w of ['curr', 'prev']) {
  for (const r of meta[`campaign_${w}`]) soma((grupos[grupoCamp(r.campaign_name)] ||= {})[w] ||= {}, { gasto: +r.spend, leads_gerenciador: act(r, FORM), whatsapp: act(r, WPP), pixel_lead: act(r, ['offsite_conversion.fb_pixel_lead']) });
  for (const [u, o] of Object.entries(crm.campanha)) if (o[w]) soma((grupos[grupoUtm(u)] ||= {})[w] ||= {}, { crm_leads: o[w].lead || 0, qualificados: o[w].qualificado || 0, demo: o[w].demo || 0, venda: o[w].venda || 0 });
}

// Série semanal (segunda a domingo) da conta e da Captação de demo
const segunda = (d) => { const t = new Date(d + 'T12:00:00Z'); const k = (t.getUTCDay() + 6) % 7; return new Date(t - k * 864e5).toISOString().slice(0, 10); };
const semanas = {};
for (const r of meta.daily) {
  const s = segunda(r.date_start), g = grupoCamp(r.campaign_name);
  soma(semanas[s] ||= {}, { gasto: +r.spend, leads_gerenciador: act(r, FORM), whatsapp: act(r, WPP) });
  if (g === 'Captação de demo') soma(semanas[s], { gasto_demo: +r.spend, leads_demo: act(r, FORM) });
}
for (const [d, e] of Object.entries(crm.diario)) soma(semanas[segunda(d)] ||= {}, { crm_leads: e.lead || 0, qualificados: e.qualificado || 0 });

// Anúncios: gasto em 3/7/14 dias e atual; leads do Gerenciador em 3/14/atual (7 dias puxado aqui)
const dia = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const p = new URLSearchParams({ level: 'ad', fields: 'ad_name,campaign_name,spend,actions', time_range: JSON.stringify({ since: dia(AF, -6), until: AF }), limit: '500', access_token: TOKEN });
const j = await (await fetch(`${API}/${ACCOUNT}/insights?${p}`)).json();
if (j.error) throw new Error(j.error.message);
const ad_d7 = j.data || [];
const ads = {};
for (const [w, rows] of [['curr', meta.ad_curr], ['d3', meta.ad_d3], ['d7', ad_d7], ['d14', meta.ad_d14]])
  for (const r of rows) { // o mesmo nome de anúncio pode rodar em mais de um conjunto ou campanha: soma
    const a = ads[r.ad_name] ||= { campanha: r.campaign_name };
    if (a.campanha !== r.campaign_name && !a.campanha.endsWith('(+)')) a.campanha += ' (+)';
    soma(a[w] ||= { qualificados: crm.anuncio[r.ad_name]?.[w]?.qualificado || 0, crm_leads: crm.anuncio[r.ad_name]?.[w]?.lead || 0 }, { gasto: +r.spend, leads: act(r, FORM), whatsapp: act(r, WPP) });
  }

const out = { grupos, semanas, anuncios: ads };
writeFileSync(`dados/fca/${AF}/tabelas.json`, JSON.stringify(out, null, 1));

const R = (n) => Number.isFinite(n) && n ? 'R$ ' + n.toFixed(0) : '-';
console.log('GRUPOS (atual | comparação)');
for (const [g, o] of Object.entries(grupos)) for (const w of ['curr', 'prev']) { const e = o[w] || {}; console.log(`  ${g.padEnd(28)} ${w.padEnd(4)} gasto ${R(e.gasto).padStart(8)} | leads Gerenc. ${e.leads_gerenciador || 0} | WhatsApp ${e.whatsapp || 0} | pixel Lead ${e.pixel_lead || 0} | CRM ${e.crm_leads || 0} | qualif. ${e.qualificados || 0} | demo+ ${e.demo || 0} | vendas ${e.venda || 0} | CPL ${R(e.gasto / e.leads_gerenciador)} | custo/qualif. ${R(e.gasto / e.qualificados)}`); }
console.log('\nSEMANAS');
for (const s of Object.keys(semanas).sort()) { const e = semanas[s]; console.log(`  ${s} gasto ${R(e.gasto).padStart(7)} | leads ${e.leads_gerenciador || 0} | WPP ${e.whatsapp || 0} | CRM ${e.crm_leads || 0} | qualif. ${e.qualificados || 0} | CPL ${R(e.gasto / e.leads_gerenciador)} | custo/qualif. ${R(e.gasto / e.qualificados)} | demo: gasto ${R(e.gasto_demo)} leads ${e.leads_demo || 0}`); }
console.log('\nANÚNCIOS com gasto em 14 dias (gasto · leads · qualif. em 3d | 7d | 14d | atual)');
for (const [n, a] of Object.entries(ads).filter(([, a]) => a.d14?.gasto > 0 || a.curr?.gasto > 100).sort((x, y) => (y[1].curr?.gasto || 0) - (x[1].curr?.gasto || 0)))
  console.log(`  ${n.slice(0, 48).padEnd(48)} [${a.campanha.slice(0, 22)}] ` + ['d3', 'd7', 'd14', 'curr'].map(w => `${R(a[w]?.gasto)}·${a[w]?.leads || 0}·${a[w]?.qualificados || 0}q`).join(' | '));
