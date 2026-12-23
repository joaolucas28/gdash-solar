// Resultado diário da GDASH (Meta Ads + CRM) para a mensagem do canal. Somente leitura, não grava arquivo.
// Uso: node scripts/resultado-dia.mjs [início AAAA-MM-DD] [fim AAAA-MM-DD]
//   sem datas: ontem (na segunda, sexta a domingo). Comparação: mesmo período uma semana antes.
// Também mostra o mês até o fim do período e a safra madura (leads de 8 a 14 dias atrás) contra a semana anterior a ela,
// porque o comercial leva até 7 dias para qualificar. Venda = ganho no Deals (Solar). Imprime só números agregados.
import 'dotenv/config';

const K = process.env.CRM_API_KEY, TOKEN = process.env.META_ACCESS_TOKEN, ACCOUNT = process.env.META_AD_ACCOUNT_ID;
if (!K || !TOKEN || !ACCOUNT) { console.error('Faltam CRM_API_KEY, META_ACCESS_TOKEN ou META_AD_ACCOUNT_ID no .env'); process.exit(1); }
const LEAD_GER = ['onsite_conversion.lead_grouped', ...(process.env.META_LEAD_ACTION || '').split(',').map(s => s.trim()).filter(s => s.startsWith('offsite_conversion.custom'))];
const WPP = 'onsite_conversion.messaging_conversation_started_7d';

const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const soma = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const semana = (d) => new Date(d + 'T12:00:00Z').getUTCDay();
let [INI, FIM] = process.argv.slice(2);
if (!INI) { FIM = soma(hoje, -1); INI = semana(hoje) === 1 ? soma(hoje, -3) : FIM; }
if (!FIM) FIM = INI;
const dur = Math.round((Date.parse(FIM) - Date.parse(INI)) / 864e5);
const CMP = [soma(INI, -7), soma(FIM, -7)];
const MAD = [soma(hoje, -14), soma(hoje, -8)], MAD0 = [soma(hoje, -21), soma(hoje, -15)];
const minIni = [MAD0[0], CMP[0], FIM.slice(0, 8) + '01'].sort()[0];

// busca com até 4 tentativas (a rede às vezes corta a conexão)
async function getJson(url, opt) { for (let t = 1; ; t++) { try { return await (await fetch(url, { ...opt, signal: AbortSignal.timeout(60000) })).json(); } catch (e) { if (t >= 4) throw e; await new Promise(r => setTimeout(r, 3000 * t)); } } }

// CRM
const deals = []; let cur = '';
for (let i = 0; i < 500; i++) {
  const j = await getJson(`https://public-api.gdash.io/api/v1/crm/deal?limit=500${cur ? '&cursor=' + encodeURIComponent(cur) : ''}`, { headers: { 'x-api-key': K } });
  if (!j.ok) throw new Error('CRM recusou a consulta: ' + (j.message || ''));
  deals.push(...(j.data || [])); if (!j.nextCursor || !(j.data || []).length) break; cur = j.nextCursor;
}

// Meta Ads (o link de paginação traz o token: usado aqui e nunca impresso)
const API = 'https://graph.facebook.com/v21.0';
async function fetchAll(url) { const out = []; while (url) { const j = await getJson(url); if (j.error) throw new Error(j.error.message); out.push(...(j.data || [])); url = j.paging?.next; } return out; }
const camps = await fetchAll(`${API}/${ACCOUNT}/campaigns?${new URLSearchParams({ fields: 'id,name', limit: '500', access_token: TOKEN })}`);
const nomesCamp = new Set(camps.map(c => c.name.trim().toLowerCase())), idsCamp = new Set(camps.map(c => c.id));
const ins = await fetchAll(`${API}/${ACCOUNT}/insights?${new URLSearchParams({ level: 'ad', fields: 'campaign_name,ad_name,spend,impressions,inline_link_clicks,actions', time_increment: '1', time_range: JSON.stringify({ since: minIni, until: FIM > soma(hoje, -1) ? hoje : FIM }), limit: '500', access_token: TOKEN })}`);
const acao = (r, l) => l.reduce((s, t) => s + Number((r.actions || []).find(x => x.action_type === t)?.value || 0), 0);

// mesmas regras do painel.mjs
const lista = (x) => (Array.isArray(x) ? x : x == null || x === '' ? [] : [x]).map(s => String(s).trim()).filter(Boolean);
const cf = (d, n) => (d.custom_fields || []).find(c => c.name === n)?.value;
const SRC_META = new Set(['metaads', 'an', 'ig', 'fb', 'instagram', 'facebook', 'meta']);
function origem(d) {
  const src = lista(cf(d, 'UTM Source')).map(s => s.toLowerCase()), med = lista(cf(d, 'UTM Medium')).map(s => s.toLowerCase());
  const camp = lista(cf(d, 'UTM Campaign')), tags = (d.tags || []).map(t => (t.name || '').toUpperCase());
  if (src.some(s => SRC_META.has(s)) || med.includes('metaads') || camp.some(c => nomesCamp.has(c.toLowerCase()) || idsCamp.has(c)) || tags.includes('META ADS')) return 'Meta Ads';
  const antigo = lista(cf(d, 'UTM')).join(' ').toLowerCase();
  if (/(^|[^a-z])(ig|fb)([^a-z]|$)|meta ads/.test(antigo)) return 'Meta Ads';
  return 'outra';
}
const dataSP = (iso) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const FASES = ['Qualificação (BF)', 'Demo', 'Trial', 'Negociação', 'Contrato'];
const demo = (d) => d.status === 'WON' || (d.pipeline?.name === 'Deals (Solar)' && FASES.indexOf(d.phase?.name) >= 1);
const EVENTO = /cast|live|podcast|intersolar|expo solar|summit/i;
const qualif = (d) => cf(d, 'Qualificado?') === true || d.pipeline?.name === 'Deals (Solar)' || d.status === 'WON';
const metaDeals = deals.filter(d => origem(d) === 'Meta Ads').map(d => ({ d, dia: dataSP(d.created_at) }));

async function freq([a, b]) {
  const j = await getJson(`${API}/${ACCOUNT}/insights?${new URLSearchParams({ fields: 'frequency,reach', time_range: JSON.stringify({ since: a, until: b }), access_token: TOKEN })}`);
  return j.data?.[0] ? Math.round(+j.data[0].frequency * 100) / 100 : null;
}
async function periodo([a, b]) {
  const m = ins.filter(r => r.date_start >= a && r.date_start <= b);
  const g = m.reduce((s, r) => s + +r.spend, 0), imp = m.reduce((s, r) => s + +(r.impressions || 0), 0), cl = m.reduce((s, r) => s + +(r.inline_link_clicks || 0), 0);
  const lg = m.reduce((s, r) => s + acao(r, LEAD_GER), 0), wp = m.reduce((s, r) => s + acao(r, [WPP]), 0);
  const ds = metaDeals.filter(x => x.dia >= a && x.dia <= b).map(x => x.d);
  const vendas = metaDeals.filter(x => x.d.status === 'WON' && x.d.pipeline?.name === 'Deals (Solar)').map(x => dataSP(x.d.end_date || x.d.updated_at)).filter(v => v >= a && v <= b).length;
  const gSemEvento = m.filter(r => !EVENTO.test(r.campaign_name)).reduce((s, r) => s + +r.spend, 0);
  const q = ds.filter(qualif).length, utm = ds.filter(d => lista(cf(d, 'UTM Campaign')).length).length;
  const porCamp = {}, porAd = {};
  for (const r of m) {
    const c = (porCamp[r.campaign_name.trim()] ||= { gasto: 0, leads: 0, wpp: 0 }); c.gasto += +r.spend; c.leads += acao(r, LEAD_GER); c.wpp += acao(r, [WPP]);
    const ad = (porAd[(r.ad_name || '').trim()] ||= { gasto: 0, leads: 0, wpp: 0, negocios: 0, qualif: 0 }); ad.gasto += +r.spend; ad.leads += acao(r, LEAD_GER); ad.wpp += acao(r, [WPP]);
  }
  for (const d of ds) { const n = lista(cf(d, 'UTM Content'))[0] || '(sem anúncio marcado)'; const ad = (porAd[n] ||= { gasto: 0, leads: 0, wpp: 0, negocios: 0, qualif: 0 }); ad.negocios++; ad.qualif += +qualif(d); }
  const perdas = {}; for (const d of ds.filter(d => d.status === 'LOST')) perdas[d.loss_reason || '(sem motivo)'] = (perdas[d.loss_reason || '(sem motivo)'] || 0) + 1;
  const r0 = (n) => Math.round(n), r2 = (n) => Math.round(n * 100) / 100;
  return {
    periodo: `${a} a ${b}`, gasto: r2(g), impressoes: imp, cliques: cl, ctr_pct: imp ? r2(cl / imp * 100) : null,
    leads_gerenciador: lg, whatsapp: wp, cpl_com_whatsapp: lg + wp ? r2(g / (lg + wp)) : null, cpl_gerenciador: lg ? r2(g / lg) : null,
    negocios_crm: ds.length, cobertura_utm_pct: ds.length ? r0(utm / ds.length * 100) : null, qualificados_ate_agora: q,
    custo_por_qualificado: q ? r2(g / q) : null, custo_por_qualificado_sem_evento: q ? r2(gSemEvento / q) : null,
    demos_ate_agora: ds.filter(demo).length, vendas_fechadas_no_periodo: vendas, frequencia: await freq([a, b]), perdidos: ds.filter(d => d.status === 'LOST').length, motivos_perda: perdas,
    por_campanha: Object.fromEntries(Object.entries(porCamp).filter(([, v]) => v.gasto > 0).sort((x, y) => y[1].gasto - x[1].gasto).map(([k, v]) => [k, { gasto: r2(v.gasto), leads: v.leads, wpp: v.wpp }])),
    por_anuncio: Object.fromEntries(Object.entries(porAd).sort((x, y) => y[1].gasto - x[1].gasto).slice(0, 8).map(([k, v]) => [k, { ...v, gasto: r2(v.gasto) }])),
  };
}

const MES = [FIM.slice(0, 8) + '01', FIM];
const out = {
  gerado_em: new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
  observacao: 'Qualificado = Qualificado? true OU Deals (Solar) OU ganho (regra provisória). Qualificados do período recente ainda vão subir (comercial leva até 7 dias). Meta de custo por qualificado ainda não definida.',
  periodo: await periodo([INI, FIM]), comparacao_semana_anterior: await periodo(CMP),
  mes_ate_o_fim: await periodo(MES), safra_madura: await periodo(MAD), safra_madura_anterior: await periodo(MAD0),
};
if (dur < 0) throw new Error('fim antes do início');
console.log(JSON.stringify(out, null, 2));
