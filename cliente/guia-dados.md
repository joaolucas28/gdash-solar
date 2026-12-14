# Guia de dados · Gdash Solar

Onde está cada dado e como cruzar anúncio → lead → qualificado → venda. Preencher conforme os acessos chegarem.

## Fontes

| Fonte | Acesso | O que tem |
|---|---|---|
| API do Meta Ads | `META_ACCESS_TOKEN` | gasto, impressões, cliques, conversões, breakdowns, log de mudanças |
| CRM (app da GDASH) | `CRM_API_KEY`, `GET https://public-api.gdash.io/api/v1/crm/deal` com cabeçalho `x-api-key`. Swagger: `https://public-api.gdash.io/swagger` | negócios (deals) com funil, fase, status, motivo de perda, campos personalizados e UTMs |

## Ligação anúncio → lead

Cada lead vira um negócio (deal) no CRM. A origem fica em campos personalizados do negócio (leitura de 13/12/2026, 6.944 negócios):

| Campo | Uso | Cobertura (negócios criados desde 01/11/2026, 572) |
|---|---|---|
| `UTM Campaign` | nome da campanha do Meta Ads (ex.: `01-br-leads-gestao-energia-forms`) | 304 preenchidos |
| `UTM Content` | nome do anúncio (ex.: `08 - [GDASH] - [VID] - ...`) | 146 preenchidos |
| `UTM Source` / `UTM Medium` | `MetaAds`, `AN`, `google` / `MetaAds`, `cpc` | 309 / 208 preenchidos |
| `Origem` | `ADS`, `Prospecção Ativa`, `Pesquisa Orgânica`, eventos | 513 preenchidos |
| `Qualificado?` | true / false | 49 true, 452 false, 71 vazios |
| `Data de Qualificação` | data ISO | preenchida nos qualificados |
| `Público Alvo?` | true / false | 117 true, 384 false |

Ressalvas: os valores de UTM vêm como lista (`["MetaAds"]`); há negócios com UTM de Meta Ads e `UTM Campaign` vazio; o
negócio não traz `ad_id`, então a ligação com o anúncio é pelo nome em `UTM Content`.

Funis: `Funil Inbound (Solar)` recebe os leads de mídia; `Deals (Solar)` (Qualificação, Demo, Trial, Negociação,
Contrato) é a etapa comercial; `status` WON / LOST / OPEN; `loss_reason` traz o motivo (ex.: "Fora do Perfil de Compra").

## Definições

| Termo | Onde e como |
|---|---|
| Lead | Meta Ads: LP (Form Submit, `cf7submission`) + form nativo (`lead_grouped`) + WhatsApp (conversa iniciada). Detalhe na seção 1 do `CLAUDE.md` |
| Qualificado | `A DEFINIR`. Candidato: campo `Qualificado?` = true no negócio do CRM (confirmar com o usuário) |
| Venda | `A DEFINIR`. Candidato: `status` = WON no CRM (confirmar com o usuário) |

## Funil de uma campanha

`node scripts/crm-funil-campanha.mjs "<nome exato da campanha>" [início] [fim]` (sem datas: do primeiro dia com gasto até
hoje, no fuso de São Paulo). Regras fixas, combinadas com o usuário em 13/12/2026:

- **Topo do funil = número do Gerenciador de Anúncios**: leads de formulário (`lead_grouped`) + Form Submit da LP. As
  conversas de WhatsApp saem em linha à parte, porque o usuário confere pelo Gerenciador e lá elas não entram.
- Entraram no CRM = negócios com `UTM Campaign` igual ao nome da campanha, criados no período. Negócio criado antes do
  início da campanha sai (lead antigo que converteu de novo).
- Qualificado = `Qualificado?` = true OU negócio no `Deals (Solar)` OU ganho (o campo sozinho marca só metade).
- CTR é o de link (cliques no link ÷ impressões), não o CTR de todos os cliques.
- Sem quebra por anúncio, a não ser que o usuário peça.
- Período padrão do funil geral: 01/06/2026 em diante. Sempre dizer o período usado.

## Funil do Meta Ads

`node scripts/crm-funil-meta.mjs [início] [fim]` cruza o CRM com o gasto do Meta Ads e grava só agregados em
`dados/crm/funil-meta-<fim>.json`. Etapas: Lead (negócio criado) → Qualificado (`Qualificado?` = true ou negócio no funil
`Deals (Solar)`) → Demo ou além → Venda (WON). Até ago/2026 a origem vinha no campo antigo `UTM`
("Gestão Energia - IG", "Gestão Energia - FB", "META ADS - Energy Summit" = Meta Ads; "Adwards", "PMAX" = Google Ads).
UTM Campaign com nome diferente da conta está na tabela `APELIDO` do script (ex.: "Agente de IA - Meta").
