// Funil completo de UMA campanha do Meta Ads, da impressão até a venda, cruzando a API do Meta Ads com o CRM da GDASH.
// Somente leitura. Uso: node scripts/crm-funil-campanha.mjs "<nome exato da campanha>" [início AAAA-MM-DD] [fim AAAA-MM-DD]
// Sem datas: do primeiro dia com gasto da campanha até hoje. Grava dados/crm/funil-<campanha>-<fim>.json (só agregados).
//
// Regras (definidas com o usuário em 13/12/2026):
// - O lead do topo é o mesmo número do Gerenciador de Anúncios: leads de formulário (lead_grouped) + Form Submit da LP.
//   Conversas de WhatsApp aparecem à parte, porque não entram no número do Gerenciador.
// - Lead no CRM = negócio com UTM Campaign igual ao nome da campanha, criado dentro do período. Negócio criado antes do
//   início da campanha fica fora (é lead antigo que converteu de novo e teve a UTM sobrescrita).
// - Qualificado = "Qualificado?" = true OU negócio no funil Deals (Solar) OU ganho.
// - Fases do Deals (Solar): Qualificação (BF) → Demo → Trial → Negociação → Contrato → Venda (status WON).
//   "Chegou na fase" = está nela ou numa posterior, ou foi ganho (fase pulada conta como passada).
// - Sem quebra por anúncio, a não ser que o usuário peça.
import 'dotenv/config';
import { writeFileSync, mkdirSync } from 'fs';

const [NOME, INI_ARG, FIM_ARG] = process.argv.slice(2);
if (!NOME) { console.error('Uso: node scripts/crm-funil-campanha.mjs "<nome da campanha>" [início] [fim]'); process.exit(1); }
const T = process.env.META_ACCESS_TOKEN, A = process.env.META_AD_ACCOUNT_ID, K = process.env.CRM_API_KEY;
const FIM = FIM_ARG || new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }); // fuso da conta
const LP = 'offsite_conversion.custom.922969469659896', FN = 'onsite_conversion.lead_grouped', WA = 'onsite_conversion.messaging_conversation_started_7d';
const act = (r, k) => Number((r?.actions || []).find(x => x.action_type === k)?.value || 0);

// Meta Ads
const insights = async (range, extra = {}) => {
  const p = new URLSearchParams({ level: 'campaign', fields: 'campaign_name,spend,impressions,reach,frequency,inline_link_clicks,actions,date_start,date_stop',
    time_range: JSON.stringify(range), filtering: JSON.stringify([{ field: 'campaign.name', operator: 'EQUAL', value: NOME }]), limit: '500', access_token: T, ...extra });
  const j = await (await fetch(`https://graph.facebook.com/v21.0/${A}/insights?${p}`)).json();
  if (j.error) throw new Error(j.error.message);
  return j.data || [];
};
let INI = INI_ARG;
if (!INI) {
  const dias = await insights({ since: '2024-01-01', until: FIM }, { time_increment: '1' });
  const comGasto = dias.filter(r => +r.spend > 0).map(r => r.date_start).sort();
  if (!comGasto.length) { console.error(`Campanha "${NOME}" sem gasto até ${FIM}. Confira o nome exato no Gerenciador.`); process.exit(1); }
  INI = comGasto[0];
}
const [m] = await insights({ since: INI, until: FIM });
if (!m) { console.error(`Campanha "${NOME}" sem dados entre ${INI} e ${FIM}.`); process.exit(1); }
const gasto = +m.spend, leadsGer = act(m, FN) + act(m, LP), wa = act(m, WA);

// CRM
const deals = []; let cur = '';
for (let i = 0; i < 500; i++) {
  const j = await (await fetch(`https://public-api.gdash.io/api/v1/crm/deal?limit=500${cur ? '&cursor=' + encodeURIComponent(cur) : ''}`, { headers: { 'x-api-key': K } })).json();
  if (!j.ok) throw new Error('CRM recusou a consulta: ' + (j.message || ''));
  deals.push(...(j.data || [])); if (!j.nextCursor || !(j.data || []).length) break; cur = j.nextCursor;
}
const cf = (d, n) => (d.custom_fields || []).find(c => c.name === n)?.value;
const L = (x) => (Array.isArray(x) ? x : x == null || x === '' ? [] : [x]).map(s => String(s).trim());
const todos = deals.filter(d => L(cf(d, 'UTM Campaign')).some(c => c.toLowerCase() === NOME.toLowerCase()));
const diaSP = s => new Date(s).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }); // dia da entrada no fuso de São Paulo, igual ao Gerenciador
const ds = todos.filter(d => diaSP(d.created_at) >= INI && diaSP(d.created_at) <= FIM);
const FASES = ['Qualificação (BF)', 'Demo', 'Trial', 'Negociação', 'Contrato'];
const chegou = (d, k) => d.status === 'WON' || (d.pipeline?.name === 'Deals (Solar)' && FASES.indexOf(d.phase?.name) >= k);
const qual = ds.filter(d => cf(d, 'Qualificado?') === true || d.pipeline?.name === 'Deals (Solar)' || d.status === 'WON');
const n = { crm: ds.length, qualificados: qual.length, demo: ds.filter(d => chegou(d, 1)).length, trial: ds.filter(d => chegou(d, 2)).length,
  negociacao: ds.filter(d => chegou(d, 3)).length, contrato: ds.filter(d => chegou(d, 4)).length, venda: ds.filter(d => d.status === 'WON').length };
const receita = ds.filter(d => d.status === 'WON').reduce((s, d) => s + (Number(d.amount) || 0), 0);
const cnt = (arr, f) => { const o = {}; for (const d of arr) { const k = f(d); o[k] = (o[k] || 0) + 1; } return Object.entries(o).sort((a, b) => b[1] - a[1]); };
const onde = cnt(ds.filter(d => d.status !== 'WON'), d => `${d.status === 'LOST' ? 'Perdido' : 'Aberto'} · ${d.pipeline?.name} > ${d.phase?.name ?? '?'}`);
const perdas = cnt(ds.filter(d => d.status === 'LOST'), d => d.loss_reason || '(sem motivo)');
const soCampoQualif = ds.filter(d => cf(d, 'Qualificado?') === true).length;

const out = { campanha: NOME, periodo: { INI, FIM }, meta: { gasto, impressoes: +m.impressions, alcance: +m.reach, frequencia: +m.frequency, cliques: +m.inline_link_clicks,
  leads_gerenciador: leadsGer, leads_formulario: act(m, FN), leads_lp: act(m, LP), conversas_whatsapp: wa }, crm: n, receita, onde_estao: onde, motivos_perda: perdas,
  negocios_antes_do_inicio_excluidos: todos.length - ds.length - todos.filter(d => diaSP(d.created_at) > FIM).length, qualificado_pelo_campo: soCampoQualif };
mkdirSync('dados/crm', { recursive: true });
const arq = `dados/crm/funil-${NOME.replace(/[^a-zA-Z0-9-]+/g, '_')}-${FIM}.json`;
writeFileSync(arq, JSON.stringify(out, null, 1));

// impressão
const R = (v) => Number.isFinite(v) && v ? 'R$ ' + v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-';
const P = (a, b) => b ? (100 * a / b).toFixed(0) + '%' : '-';
console.log(`\nFunil · ${NOME} · ${INI} a ${FIM} · gasto ${R(gasto)}\n`);
console.log('| Etapa | Quantidade | Passagem | Custo por etapa |\n|---|---|---|---|');
console.log(`| Impressões | ${out.meta.impressoes.toLocaleString('pt-BR')} (alcance ${out.meta.alcance.toLocaleString('pt-BR')}, freq. ${out.meta.frequencia.toFixed(1)}) | | CPM ${R(gasto / out.meta.impressoes * 1000)} |`);
console.log(`| Cliques no link | ${out.meta.cliques} | CTR de link ${(100 * out.meta.cliques / out.meta.impressoes).toFixed(2)}% | CPC ${R(gasto / out.meta.cliques)} |`);
console.log(`| Leads (Gerenciador) | ${leadsGer} | ${P(leadsGer, out.meta.cliques)} dos cliques | ${R(gasto / leadsGer)} |`);
console.log(`| Entraram no CRM | ${n.crm} | ${P(n.crm, leadsGer)} dos leads | ${R(gasto / n.crm)} |`);
console.log(`| Qualificados | ${n.qualificados} | ${P(n.qualificados, n.crm)} do CRM | ${R(gasto / n.qualificados)} |`);
console.log(`| Demo | ${n.demo} | ${P(n.demo, n.qualificados)} dos qualificados | ${R(gasto / n.demo)} |`);
console.log(`| Trial | ${n.trial} | ${P(n.trial, n.demo)} | ${R(gasto / n.trial)} |`);
console.log(`| Negociação | ${n.negociacao} | ${P(n.negociacao, n.trial)} | ${R(gasto / n.negociacao)} |`);
console.log(`| Contrato | ${n.contrato} | ${P(n.contrato, n.negociacao)} | ${R(gasto / n.contrato)} |`);
console.log(`| Venda | ${n.venda} (${R(receita)}) | ${P(n.venda, n.contrato)} | ${R(gasto / n.venda)} |`);
console.log(`\nConversas de WhatsApp (fora dos leads do Gerenciador): ${wa}`);
console.log('\nOnde estão os que não viraram venda:'); for (const [k, v] of onde) console.log(`  ${String(v).padStart(4)}  ${k}`);
console.log('\nMotivos de perda:'); for (const [k, v] of perdas) console.log(`  ${String(v).padStart(4)}  ${k}`);
console.log(`\nQualificados só pelo campo "Qualificado?": ${soCampoQualif} de ${n.qualificados}. Negócios anteriores ao início excluídos: ${out.negocios_antes_do_inicio_excluidos}.`);
console.log(`gravado em ${arq}`);
