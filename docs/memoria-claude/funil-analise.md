---
name: funil-analise
description: Como entregar análise de funil (lead até venda) da Gdash: scripts, topo = Gerenciador, sem quebra por anúncio
metadata:
  type: feedback
---

Pedido de funil: rodar o script, sem montar consulta na mão. Uma campanha: `node scripts/crm-funil-campanha.mjs "<nome>"`. Conta toda: `node scripts/crm-funil-meta.mjs`. Regras completas em `cliente/guia-dados.md` (seção "Funil de uma campanha").

**Why:** em 13/12/2026 o usuário conferiu no Gerenciador de Anúncios (115 leads da campanha 01) e pediu o funil "por completo", reclamando da quebra por anúncio que não pediu. Quer que eu puxe sozinho, sem errar, quando pedir análise de funil.

**How to apply:** topo do funil = leads do Gerenciador (formulário + LP), WhatsApp à parte; tabela única da impressão até a venda com custo por etapa; depois onde estão os leads e motivos de perda; dizer sempre o período. Sem quebra por anúncio, a não ser que ele peça. Ressalvas que seguem abertas: valor do negócio (mensal ou contrato?), definição oficial de qualificado, se "Gestão Energia - IG" (campo UTM antigo) é a Look a Like. Ver [[gdash-inicio]].

Análise de período longo (primeira em 14/12/2026, 01/11 a 12/12): `fca-meta.mjs` + `fca-crm.mjs` + `fca-tabelas.mjs` com a janela equivalente anterior de mesmo tamanho. Separar sempre os grupos Captação de demo (01, 02, Teste, Look a Like), Eventos e conteúdo, Black oferta e Agente de IA. Achados que seguem valendo: inscrição de evento (podcast, GDASH Cast) não vira negócio com UTM no CRM; GDASH Cast conta inscrição pelo evento Lead do pixel (fora do META_LEAD_ACTION); 36 negócios "Agente de IA - Meta" entraram em lote em 23 e 24/11 com a campanha parada; semana com 3 ou 4 qualificados é volume pequeno, dizer isso.

## Comparar uma campanha com as outras (13/12/2026)

- Script: `node scripts/crm-comparar-campanhas.mjs "<campanha foco>" [início] [fim]`. Junta mídia do Gerenciador por campanha (gasto, impressões, cliques, leads formulário + LP, WhatsApp, dias no ar) com o funil do CRM até a venda, `Público Alvo?`, motivos de perda e leads por mês. Grava `dados/crm/comparar-campanhas-<fim>.json`.
- Look a Like Signup rodou de 2025 até 12/11/2026. Os negócios com o campo antigo `UTM` = "Gestão Energia - IG" (jun a ago/2026) são provavelmente dela (única captação de leads no ar). Ligação NÃO confirmada pelo João. Com eles: jun a ago R$ 152 por qualificado (37% Lead → Qualif.), set a nov R$ 509 (13%). Sem eles: R$ 631 no período todo.
- Resultado em 13/12: 01 R$ 101 por qualificado (R$ 20 por negócio, 20% Lead → Qualif.), melhor captação desde junho; 02 R$ 128; Agente de IA R$ 1.644 (2%); Black 2026 captação R$ 748 (3%). Dentro da 01: nov R$ 72 (28%), dez R$ 165 (12%, ainda amadurecendo). Revisar em 22/12.
- `Fit Comercial` e `Funcionários` vêm quase sempre vazios ou 0: não servem para perfil. `Público Alvo?` serve (01 33%, Look a Like 37%, Agente de IA 5%, Black 0%).
- Cuidado no JS: `+(a && b && undefined)` vira NaN e estraga a soma. Usar `+!!(...)`.
- Parceria com a GDASH começou em 01/11/2026. Quando o João falar "desde o início da parceria", o período começa em 01/11 (não em junho). Comparação 01/11 a 13/12: 01 R$ 101 por qualificado, 35% da verba e 68% dos qualificados; 02 R$ 146; conta R$ 198. Arquivo `dados/crm/comparar-campanhas-2026-11-01-a-2026-12-13.json` e doc `docs/fca/2026-12-13-parceria/`.
- O `crm-comparar-campanhas.mjs` grava por data de fim: ao rodar outro período com o mesmo fim, renomear o arquivo para não sobrescrever.

## Tempo da entrada ao fechamento (14/12/2026)

- O CRM grava a data de fechamento em `end_date` (preenchido em 739 de 739 ganhos e 4.092 de 4.093 perdidos). Não há histórico de fase, então só dá para medir entrada → qualificação (`Data de Qualificação`) e entrada → fechamento.
- 289 ganhos (quase todos de "Outras") fecham no mesmo dia da entrada: negócio criado já fechado. Ficam fora da mediana.
- Vendas fechadas em 2026: mediana 46 dias na conta toda; Meta Ads 64 dias (28 vendas, 75% até 103 dias); Google Ads 48. Histórico inteiro: Meta Ads 45 dias. O ciclo alongou: mediana 21 a 25 dias em 2025, 34 a 63 dias em 2026.
- Regra prática: venda de lead do Meta Ads só é comparável depois de 60 a 90 dias da entrada. Leads de novembro viram venda em janeiro e fevereiro.

## Safras do Meta Ads e venda (14/12/2026)
- Lead → Qualificado do Meta Ads por mês de entrada (sem o lote importado do agente de IA): jun/26 22%, jul 23%, ago 42%, set 21%, out 7%, nov 19%, dez 10% (dez ainda maturando). Nov melhorou contra set/out, não contra o histórico. Dentro da 01, nov chegou a 28%.
- Venda do Meta Ads fechada por mês em 2026: 1 a 6 por mês até out, nov 0, dez 1 até 14/12. O buraco de nov/dez vem das safras de set e out, com só 6 e 3 qualificados.
- Safra de nov: 22 qualificados, 1 venda, 17 abertos (7 em Trial, 10 parados em Qualificação BF). Conferir venda da safra de nov com 60 dias, fim de janeiro.
- CPMQL do Meta Ads por mês de entrada (14/12/2026): jun R$193, jul 355, ago 165, set 324, out 1.603, nov 170, dez (1 a 14) 172. Nov 1 a 14 R$2.004 (1 qualificado, antes da 01); nov 15 a 30 R$83 (R$1.742 / 21). Dez inclui R$596 do GDASH Cast; sem ele R$117.
- Funil por safra (15/12/2026, `crm-safras.mjs`, doc docs/fca/2026-12-14-funil-mensal): base das safras maduras = fev a ago/2026 (jan fica fora: 74% de L→Q e qualificados em fases antigas, qualificação marcada de outro jeito). Base: custo por negócio CRM R$63, L→Q 25%, Q→Demo 74%, Demo→Venda 38%, Q→Venda 28%, custo por qualif. R$254, por demo R$344, por venda R$918. Nov+dez: R$30, 17%, 45%, custo por qualif. R$172, por demo R$378. Gargalo agora é Qualificado → Demo (16 parados em Qualificação BF).
- Tempo até vender (Meta Ads, vendas de 2026, sem mesmo dia): mediana 56 dias (era 64 antes das 2 vendas rápidas de dez), qualificação → venda 41 dias. Safra fecha 1/3 das vendas em 30 dias, 2/3 em 60, 9/10 em 90. Checkpoint da safra de nov em 31/01 com régua de ~4 vendas (6 no total).
- Custo por demo entra no placar do FCA semanal a partir de 21/12 (base R$344).

## Campanha 01 mês a mês (15/12/2026, docs/fca/2026-12-15-campanha-01, ClickUp 17txqgzhy8p)
- O João pede a 01 comparada mês contra mês com os meses anteriores da conta (é a campanha que ele implementou). Fev a out = conta toda do Meta Ads por safra; 01 = `crm-funil-campanha.mjs` por mês.
- 01 nov (12 a 30/11): R$935, 47 CRM, 13 qualif. (28%), R$72/qualif., 7 demos (54%), 1 venda. 01 dez (1 a 14/12): R$1.121, 64 CRM, 13 qualif. (20%), R$86, 4 demos (31%). Total: R$2.056, 111 CRM, 26 qualif., R$79 (base R$254), custo/demo R$187 (base R$344), custo/negócio R$18,52 (base R$63).
- Semanas da 01: 12 a 23/11 R$148 (4q), 24 a 30/11 R$38 (9q), 1 a 7/12 R$126 (4q), 8 a 14/12 R$69 (9q). Oscila muito com 3 a 9 qualificados por semana.
- Anúncio 14 Cobrança Errada: R$32/qualif. em 14 dias (5q), contra R$124 do 08. Imagens 10/11/12 R$204 sem qualificado. 13 Planilha R$82 sem negócio: pausa recomendada.
- 14 qualificados da 01 parados em Qualificação (BF) (6 nov, 8 dez). Régua de venda da 01: ~7 vendas se converter como a base (28% dos qualificados).
- Artefato HTML (sem script, SVG inline) em docs/fca/<pasta>/artefato-*.html quando o João pedir "artefato no Claude".
- Atenção: `crm-funil-campanha.mjs` grava pelo FIM; rodar por semana sobrescreve o arquivo do mês. Rodar o mês de novo no fim.
- Fuso: desde 15/12 o `crm-funil-campanha.mjs` corta o dia pelo horário de São Paulo (antes era UTC e perdia lead da noite). A primeira versão do relatório da 01 saiu com R$93 dez / R$82 total; corrigido para R$86 / R$79.
- CPMQL muda com a maturação: dez da 01 era R$109 em 14/12 à tarde (10 qualif.) e R$86 em 15/12 (13 qualif.). Sempre dizer a data de corte e se é só a 01 ou a conta toda (conta dez ~R$171 a R$175, com Cast e Teste).
- 01 contra as campanhas de 2026 (custo por qualificado, `crm-comparar-campanhas.mjs` 2026-01-01 a 2026-12-14): 01 R$79; 02 Black R$128 (01 38% mais barata); Look a Like fev a ago R$193 (59%), set a nov R$509 (84%); Black captação R$748 (89%); Agente de IA R$1.644 (95%). Look a Like inclui o campo antigo "Gestão Energia - IG/FB", sem janeiro. Lives, podcasts, eventos e Cast (~R$7.400) fora: inscrição não entra no CRM. O João prefere essa comparação por campanha em % ao gráfico de custo por negócio no CRM por mês.

- 16/12: o relatório da 01 (ClickUp 17txqgzhy8p) ganhou as seções "Custo por demo" (mês a mês e por campanha: 01 R$ 187, 02 Black R$ 256, Look a Like fev a ago R$ 260, base R$ 344) e "A prova dos cerca de 2 meses" (29 vendas do Meta Ads em 2026: mediana 56 dias, faixas 6/9/7/2/5, safra 33%/67%/89% em 30/60/90 dias). O João quer ver a prova do número e o custo por demo explícitos em cada relatório, não só citados. `fca-graficos.py` agora pinta de laranja os `destaques` também em gráfico de barras.

- 16/12: 01 a 15/11 contra 01 a 15/12 (conta toda do Meta Ads): custo por qualificado R$ 2.109 (1 qualif.) → R$ 142 (14); sem evento (Podcast nov, Cast dez) R$ 1.511 → R$ 100. Negócio no CRM R$ 60 → R$ 25. A 01 gastou R$ 200 de 12 a 15/11, mas o primeiro negócio dela no CRM é de 18/11 (02 Black: 16/11): os leads dos primeiros dias do formulário não chegaram ao CRM com a campanha. Arquivos `dados/crm/funil-meta-2026-11-15.json` e `funil-meta-2026-12-15.json`.
- 16/12: a comparação 01 a 15/11 x 01 a 15/12 entrou no relatório da 01 (ClickUp 17txqgzhy8p) e no artefato. O João espera que toda análise nova também entre no artefato, não só no chat.
- 16/12: no "Mês a mês" do FCA da campanha 01, o João quer **todas as campanhas** em todos os meses (nov e dez somando a conta toda), com a 01 em separado só para comparar. Conta toda: nov R$ 170 por qualificado (22 qualif.), dez até 14 R$ 137 (14 qualif.); a 01 fez 13 de 22 e 13 de 14. Tabela campanha × mês (qualificados · custo) entrou no FCA e no artefato. `crm-comparar-campanhas.mjs` agora grava `gasto_por_mes` por campanha. `fca-graficos.py` aceita `legenda` (posição dentro do gráfico) em barras e linha.
- 16/12: **Painel (BI local)** pedido pelo João. `node scripts/painel.mjs` puxa Meta Ads (anúncio por dia) e CRM desde 2026-01-01 e grava `dados/painel/painel.json` (só agregados) e `painel/painel-gdash.html` (abre com dois cliques, funciona offline). `node scripts/painel.mjs --so-pagina` refaz só a página a partir do JSON (usar ao mexer no `scripts/painel-template.html`, a API do Meta Ads bloqueia por limite de chamadas depois de várias rodadas seguidas). Abas: Visão geral (10 números, funil com custo por etapa, alertas, diário, origens, motivos de perda, tempo até a venda), Custo por campanha (gráfico contra a média da conta, gasto mês a mês por campanha, tabela), Anúncios, Mês a mês, Como ler. Filtros: campanha e período (padrão 30 dias até ontem), comparação com o período anterior de mesmo tamanho; "Este ano" fica sem comparação porque os dados começam em jan/26. Conferido: fev a ago bate com a base (R$ 16.518, 264 negócios, 65 qualif.). Anúncio marcado por ID no `UTM Content` vira nome (busca de leitura no Meta Ads). Ainda fora: gasto do Google Ads, meta, tempo em cada fase. Link público só com OK do João.
- 20/12: dezembro (1 a 20) contra novembro, Meta Ads conta toda: custo por qualificado R$ 163 (23 qualif., R$ 3.746) → R$ 107 (22, R$ 2.359), sem evento R$ 137 → R$ 80. Sem o lote de 36 negócios do Agente de IA, Lead → Qualif. fica estável (20% → 21%) e o ganho vem do custo por negócio (R$ 33 → R$ 22). A 01 escalou (R$ 935 → R$ 1.560) mantendo o custo (R$ 72 → R$ 74; 1 a 13/12 maduro R$ 66). Vendas fechadas: nov 0, dez 4. Desde 17/12 negócios chegam sem UTM (22 em dez), conferir com o Felipe. Lead leva mediana de 4 dias para ser qualificado (86% em 7 dias, 100% em 14), só 22 de 45 qualificados têm `Data de Qualificação`.
