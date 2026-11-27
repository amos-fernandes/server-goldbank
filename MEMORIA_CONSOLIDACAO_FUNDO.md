# MEMÓRIA — Consolidação Fundo Exodus × BRDc Bank (iniciada 30/11/2026)

> **Contexto:** unir o ecossistema financeiro — fundo quant Exodus (Moisés/VPS/IBKR)
> acessível via app BRDc Bank (compra/venda de cotas). Sessão pós-crash, Colab
> Kronos rodando em paralelo.

## 🗺️ Mapa de repositórios (canônicos)

| Repo | Papel | Estado |
|---|---|---|
| `~/dev/server-goldbank` | **Backend canônico** (Render + Postgres, CI) | branch `fix/demo-offline-local` (nova) |
| `~/dev/aibank-mobile` | App (Expo) — Pix, GTK, Solana, DePix | `feat/solana-wallet` reconciliada c/ main |
| `srv1075666` (VPS) | Moisés/Exodus: orquestrador, ledger, escada, painéis | saudável; painel tem rota `/api/fund` NOVA |
| `~/dev/...` mobile `server/serve.js` | cópia embutida — NÃO canônico | endpoint irmão já portado |

## ✅ Feito nesta frente (30/11)

### aibank-mobile (branch feat/solana-wallet, pushed até `3184324`)
- Locks reconciliados (resíduo EAS commitado) + merge main→branch:
  slug `goldbank-mobile` + projectId EAS mantidos (build preview funcional);
  nome `BRDc Bank` (canon, alinhado ao `@workspace/brdcbank-mobile`)
- Typecheck comparado: main=37, branch=37, merge=38 → **zero erros novos**
  (merge resolveu 3 da união de 41). Tsconfig: ref morta `../../lib/api-client-react`
  (Replit) removida
- **`GET /api/fund/nav`** implementado (JWT, cache 5min/stale 24h, demo mode,
  disclaimer paper/educacional) + 4 testes novos
- Infra de testes do server consertada (nunca rodou): jest.config próprio p/ node
  (preset jest-expo matava), **mock axios por instância** (necta e azify eram o
  mesmo jest.fn — azify sobrescrevia mocks do necta!), `beforeEach` NÃO pode
  limpar mockUsers (fluxo sequencial). 0→35/43 testes
- **8 falhas restantes = drift de mock pré-existente** (PIX deposit, GTK, PIX keys,
  fingerprint, circuit breaker) — dívida p/ próxima sessão
- **BUG achado:** `app/(tabs)/depix.tsx:65` usa `depixAddress` (não existe) →
  crash em runtime na tela DePix

### server-goldbank (branch fix/demo-offline-local, pushed até `8432c4f`)
- Estado inicial: main local 5 commits atrás do origin; trabalho local não
  commitado (demo fallbacks + CORS x-demo-mode); `server/serve.js` (proxy legado
  366 linhas) apagado
- Preservado tudo: commit `aed8dba` (trabalho local) → merge origin/main
  `266a17a`. **ATENÇÃO:** origin/main tem serve.js DEMO de 228 linhas (unblocks
  Render); merge mantém o server COMPLETO v3.0 (1308 linhas) na branch. Render
  segue no demo até promoção da branch
- `.gitignore` novo; `server.log`/`db.json` untracked (artefatos runtime)
- **`GET /api/fund/nav`** portado (idêntico ao do mobile) — `8432c4f`
- **`migrations/005_fund_exodus.sql`**: fund_nav_snapshots, fund_quota_prices,
  fund_subscriptions, fund_redemptions, fund_positions. Regra: toda cota nasce
  `identified` (charge_id ↔ webhook ↔ crédito) — padrão FASE 0 do ledger do Moisés

### VPS Moisés (produção, aplicado com backup `.bak_fundapi_*`)
- `painel_server.py`: rota `GET /api/fund` (read-only) lendo
  `reports/exodus_scorecard.json` + `reports/exposure_ladder.json`
- Verificado ao vivo: `curl 127.0.0.1:8888/api/fund` → 200 com os 3 payloads
- **PÚBLICO está atrás de basic auth nginx (401)** — o server do app precisa de
  `FUND_NAV_BASIC_AUTH` (env) com as credenciais do painel

## 💡 Decisões de design (pagamentos sem depender de IP — negociação XP)

- **Raw Pix (chave/IP) NÃO é o caminho** para o fundo agora
- Ordem preferida: **1) Link de pagamento** (Necta/Azify payment link — já
  existe no PixProvider, conciliado por webhook `PAID`) → **2) DePix** (Pix
  anonimizado/off-chain; precisa do fix do `depixAddress`) → 3) raw Pix por
  subconta (só se XP exigir)
- Fundo: subscrição BRL → allocated_usd → cotas = allocated/quota_value
  (NAV/T-cota do dia, gravado em fund_quota_prices) — escada governa entrada
- Compliance: demo 02/12 = sandbox/educacional com disclaimers; cota real
  (XP) só com estrutura regulada

## 🔜 Pendências desta frente
1. Fase (c): endpoints subscribe/redeem + webhook → crédito em cotas (migração
   005 já pronta); aplicá-la no Postgres do Render
2. Card "Fundos · Exodus" no app consumindo /api/fund/nav
3. Corrigir `depixAddress` (depix.tsx:65) e os 8 mocks de teste
4. Promoção do server completo ao Render (substituir demo 228 linhas)
5. PRs: feat/solana-wallet → main (mobile); fix/demo-offline-local → main (server)
6. **Rotação de credenciais** (passwd VPS + revogar Binance) — só o Amos faz
7. Colab Kronos: report → gate Ed

## 🔐 Segurança (status)
- Render env: garantir FUND_NAV_URL/FUND_NAV_BASIC_AUTH no dashboard (não em código)
- Painel Moisés: manter basic auth; trocar senha na rotação

## 📥 Referência analisada (30/11) — Reel @transformacaobtc sobre DePix/Liquid

- Conteúdo (colado pelo Amos; Instagram bloqueia acesso automatizado):
  DePix = real digital na rede Liquid (1:1 BRL), ponte via DeFlow (Pix→DePix),
  carteira SideSwap sem cadastro, Confidential Transactions escondem
  valores/moeda de quem olha de fora; troca DePix↔BTC/USDT na SideSwap;
  entrada Pix sempre registrada (privacidade ≠ invisibilidade ≠ sonegação)
- **Gate aplicado:** conteúdo educativo com pitch comercial (código referral,
  app próprio) — claims técnicos do Liquid são reais (Confidential Transactions
  existem), mas self-reported. Hipótese a validar, não evidência
- **O que valida nosso design:** DePix como perna de SAÍDA (resgate) do fundo
  sem expor chave Pix/IP — alinhado à decisão "Link p/ entrada, DePix p/ saída";
  migração 005 já aceita payout_method='depix'
- **Riscos a verificar ANTES de adotar (gate PhD, não hallucinar):**
  1. Emissor do DePix e lastro/redenção 1:1 — quem custodia, auditoria? (verificar)
  2. Não é DREX/BACEN — stablecoin privada; fluxo XP/compliance pode exigir
     moeda regulada no resgate
  3. Liquidez de saída: profundidade SideSwap para valores de fundo (teste de
     round-trip R$ 100 ida-e-volta: taxa + slippage + tempo)
  4. KYC na ponte: DeFlow registra entrada (o reel admite); neblina é só pós-ponte
  5. Depósito direto de clientes na carteira (bônus do reel) = sem charge_id do
     PixProvider → quebraria o padrão "cota identified" — NÃO usar no fundo
- Ação: teste de round-trip pequeno ANTES da integração; mantido 1º Link
  (entrada) / 2º DePix (saída)

## ✅ Fase (c) implementada (30/11)

**server-goldbank** (branch fix/demo-offline-local, até `bf14cf1`):
- POST /api/fund/subscribe (auth+fingerprint) → PixProvider charge com
  externalReference 'fund:sub:…' + chargeId na resposta (auditoria no app)
- webhook: fund: PAID → crédito identified (match por charge_id; charge
  sem subscription pendente = ignorado, anti-fantasma)
- crédito: allocated_usd = BRL / usdToBrl (GTK info, fallback USDBRL_FALLBACK);
  cotas = allocated / preço; preço = NAV / cotas outstanding (abertura US$100)
- GET /api/fund/positions · POST /api/fund/redeem (D+1, depix|pix)
- fundUpsertNav → fund_nav_snapshots + fund_quota_prices (Postgres)
- **FIX DE PRODUÇÃO (achado pelo teste novo):** _try do PixProvider
  retornava o response axios inteiro → callers liam data.url = undefined →
  TODO Pix deposit/transfer/statement do server voltava vazio. Unwrap no
  _try corrige 10 call sites. Mesmo fix aplicado no aibank-mobile
- fund.test.js: 7/7 (subscribe → webhook → crédito 1:1 → anti-fantasma →
  redeem); aibank-mobile: 43 testes, 39 passando (era 35) — restam 4 por
  drift de mock/endpoints removidos (GTK deposit valid., pix-keys
  (endpoint não existe mais), circuit breaker)
- BUG do app corrigido: depix.tsx:65 depixAddress → depixAddress: depositAddress
- Pendente: aplicar migração 005 no Postgres do Render; card no app;
  promoção do server completo ao Render; PRs para main
