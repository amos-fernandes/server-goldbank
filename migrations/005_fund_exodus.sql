-- 005_fund_exodus.sql — Cotas do fundo Exodus no BRDc Bank
-- Fase (c): subscribe/redeem com ledger auditável (padrão FASE 0 do Moisés:
-- toda cota nasce "identified" — subscription ↔ charge ↔ registro 1:1)

-- Snapshot diário de NAV (fonte: painel Moisés; imutável após gravado)
CREATE TABLE IF NOT EXISTS fund_nav_snapshots (
  id            SERIAL PRIMARY KEY,
  snapshot_date DATE NOT NULL UNIQUE,
  nav_usd       NUMERIC(18,2) NOT NULL,
  fifo_mensal   JSONB,
  exposure_tier INT,
  cap_pct_nlv   NUMERIC(5,4),
  source        TEXT NOT NULL DEFAULT 'moises_panel_api',
  generated_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Valor da cota por dia (quota value = NAV / cotas emitidas)
CREATE TABLE IF NOT EXISTS fund_quota_prices (
  snapshot_date DATE PRIMARY KEY REFERENCES fund_nav_snapshots(snapshot_date),
  quota_value_usd NUMERIC(18,8) NOT NULL,
  quotas_outstanding NUMERIC(18,8) NOT NULL
);

-- Subscrição: usuário pede cota → Pix charge/Link criado → webhook confirma
CREATE TABLE IF NOT EXISTS fund_subscriptions (
  id            SERIAL PRIMARY KEY,
  user_id       TEXT NOT NULL,
  amount_brl    NUMERIC(18,2) NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','paid','allocated','failed','refunded')),
  payment_method TEXT NOT NULL DEFAULT 'pix'
                CHECK (payment_method IN ('pix','payment_link','depix')),
  charge_id     TEXT,              -- id do PixProvider (Necta/Azify/DePix)
  charge_payload JSONB,
  paid_at       TIMESTAMPTZ,
  allocated_usd NUMERIC(18,2),     -- BRL→USD efetivado
  quotas        NUMERIC(18,8),     -- cotas creditadas = allocated_usd / quota_value_usd
  quota_price   NUMERIC(18,8),     -- preço da cota usado no crédito
  nav_date      DATE REFERENCES fund_nav_snapshots(snapshot_date),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fund_sub_user   ON fund_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_fund_sub_charge ON fund_subscriptions(charge_id);

-- Resgate: pedido → D+1 → Pix de volta ao usuário
CREATE TABLE IF NOT EXISTS fund_redemptions (
  id            SERIAL PRIMARY KEY,
  user_id       TEXT NOT NULL,
  quotas        NUMERIC(18,8) NOT NULL,
  est_value_usd NUMERIC(18,2),
  status        TEXT NOT NULL DEFAULT 'requested'
                CHECK (status IN ('requested','processing','paid','failed','cancelled')),
  quota_price   NUMERIC(18,8),
  value_usd     NUMERIC(18,2),
  value_brl     NUMERIC(18,2),
  payout_method TEXT CHECK (payout_method IN ('pix','payment_link','depix')),
  payout_ref    TEXT,
  paid_at       TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fund_red_user ON fund_redemptions(user_id);

-- Ledger de posições: visão por usuário (auditável, append-friendly)
CREATE TABLE IF NOT EXISTS fund_positions (
  user_id       TEXT NOT NULL,
  quotas        NUMERIC(18,8) NOT NULL DEFAULT 0,
  cost_brl      NUMERIC(18,2) NOT NULL DEFAULT 0,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id)
);
