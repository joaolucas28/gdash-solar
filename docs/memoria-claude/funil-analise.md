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
