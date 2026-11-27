/**
 * FUND (Exodus) — fluxo auditável da cota:
 * register → subscribe (charge identificada) → webhook PAID →
 * crédito em cotas → positions → redeem
 *
 * Modo in-memory (sem DATABASE_URL) — módulos isolados por arquivo de teste.
 */
'use strict';

const request = require('supertest');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.PORT = '8084';
process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.JWT_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.NECTA_API_KEY = 'test_necta_key';
process.env.NECTA_WEBHOOK_SECRET = 'test_necta_webhook';
// SEM DATABASE_URL → USE_DB=false → fundMemory (in-memory)

jest.mock('axios', () => {
  const makeInstance = () => ({
    post: jest.fn(),
    get: jest.fn(),
    interceptors: { request: { use: jest.fn() }, response: { use: jest.fn() } },
    defaults: { headers: {} },
  });
  const mockAxios = makeInstance();
  mockAxios.create = jest.fn(() => makeInstance());
  return mockAxios;
});

const axios = require('axios');
const { app, necta, gtkApi } = require('../../serve.js');

const authHeader = (token) => ({ Authorization: `Bearer ${token}` });
const WEBHOOK_HEADERS = { 'necta-webhook-secret': 'test_necta_webhook' };

function generateTestUser() {
  const ts = Date.now();
  return {
    name: `Fund User ${ts}`,
    email: `fund${ts}@example.com`,
    cpfCnpj: '12345678901',
    phone: '11999999999',
    birthDate: '1990-01-01',
    address: 'Rua Teste',
    addressNumber: '1',
    neighborhood: 'Centro',
    postalCode: '01234567',
    password: 'password123',
  };
}

function mockNectaCustomer() {
  necta.post.mockImplementation((url) => {
    if (url.includes('/v1/customers')) {
      return Promise.resolve({ data: { id: 'cus_fund_' + Date.now(), status: 'ACTIVE', accountId: 'acc_fund_' + Date.now() } });
    }
    if (url.includes('/pre_venda')) {
      return Promise.resolve({
        data: {
          url: 'https://pay.nectaco.com.br/fund-test', link: 'https://pay.nectaco.com.br/fund-test',
          qrCodeBase64: 'base64qr', qrCodePayload: 'pixpayload-fund',
          id: 'charge_fund_' + Date.now() + Math.random().toString(36).slice(2,6), preVendaId: 'charge_fund_' + Date.now(),
          amount: 100000, data_expiracao: new Date(Date.now() + 86400000).toISOString(),
        },
      });
    }
    return Promise.resolve({ data: {} });
  });
}

function mockNectaChargePaid(chargeId) {
  necta.post.mockImplementation((url) => Promise.resolve({ data: {} }));
  // webhook é POST /api/pix/webhook chamado direto — não usa necta mock
}

describe('FUND Exodus — fluxo auditável de cotas', () => {
  let userToken;
  let userId;

  beforeAll(async () => {
    mockNectaCustomer();
    const res = await request(app)
      .post('/api/auth/register')
      .send(generateTestUser())
      .expect(200);
    userToken = res.body.token;
    userId = res.body.id;
  });

  it('subscribe cria cobrança identificada (pending + charge_id + link)', async () => {
    const res = await request(app)
      .post('/api/fund/subscribe')
      .set(authHeader(userToken))
      .send({ amountBRL: 1000 })
      .expect(200);

    expect(res.body.subscriptionId).toBeDefined();
    expect(res.body.paymentLink).toContain('nectaco');
    expect(res.body.qrCodePayload).toBe('pixpayload-fund');
    expect(res.body.quotaValueEstimateUsd).toBeNull(); // sem NAV ainda → não inventa preço
  });

  it('rejeita subscrição abaixo do mínimo', async () => {
    const res = await request(app)
      .post('/api/fund/subscribe')
      .set(authHeader(userToken))
      .send({ amountBRL: 50 })
      .expect(400);
    expect(res.body.error).toContain('mínimo');
  });

  it('positions vazias antes do NAV/depósito', async () => {
    const res = await request(app)
      .get('/api/fund/positions')
      .set(authHeader(userToken))
      .expect(200);
    expect(res.body.quotas).toBe(0);
    expect(res.body.quota_value_usd).toBeNull();
  });

  describe('após NAV sincronizado (via /api/fund/nav com fonte mockada)', () => {
    beforeAll(async () => {
      axios.get.mockImplementation(async (url) => {
        if (url.includes('/api/fund')) {
          return Promise.resolve({
            data: {
              exodus_scorecard: {
                conta: 'DUP640472 (IBKR Paper)',
                generated_at: '2026-11-27T00:01:27Z',
                ibkr_fifo_oficial_mensal: { '2026-10': 8983.06 },
                jul_out_acumulado_usd: 58778.4,
              },
              exposure_ladder: {
                ladder: { tier: 1, tier_name: 'pilot', cap_pct_nlv: 0.05, blocking: [] },
                evidence: { nlv_usd: 966409.28 },
              },
              served_at: '2026-11-27T15:30:00Z',
            },
          });
        }
        if (url.includes('/api/v1/system/info')) {
          return Promise.resolve({ data: { usdToBrl: 5.5 } });
        }
        return Promise.resolve({ data: {} });
      });
      // Sincroniza NAV (popula baseline: 966409.28/100 = 9664.0928 cotas @ US$100)
      await request(app).get('/api/fund/nav').set(authHeader(userToken)).expect(200);
    });

    it('nav expõe quota_value_usd = 100 (cota de abertura)', async () => {
      const res = await request(app).get('/api/fund/nav').set(authHeader(userToken)).expect(200);
      expect(res.body.quota_value_usd).toBe(100);
      expect(res.body.exposure.tier).toBe(1);
    });

    it('webhook PAID → cota creditada e identified (1:1 com a charge)', async () => {
      // subscrição com NAV disponível → preço estimado informado
      const sub = await request(app)
        .post('/api/fund/subscribe')
        .set(authHeader(userToken))
        .send({ amountBRL: 550 })   // R$550 / 5.5 = US$100 → 1 cota
        .expect(200);

      const res = await request(app)
        .post('/api/pix/webhook')
        .set(WEBHOOK_HEADERS)
        .send({ charge: { id: sub.body.chargeId, status: 'PAID', amount: 55000, externalReference: `fund:sub:${sub.body.subscriptionId}` } })
        .expect(200);

      const pos = await request(app)
        .get('/api/fund/positions')
        .set(authHeader(userToken))
        .expect(200);
      expect(pos.body.quotas).toBeCloseTo(1.0, 6);
      expect(pos.body.cost_brl).toBe(550);
      expect(pos.body.quota_value_usd).toBeCloseTo(99.9897, 2); // NAV ainda não incorpora o caixa novo
    });

    it('webhook de charge SEM subscription pendente é ignorado (anti-fantasma)', async () => {
      await request(app)
        .post('/api/pix/webhook')
        .set(WEBHOOK_HEADERS)
        .send({ charge: { id: 'charge_fantasma_' + Date.now(), status: 'PAID', amount: 99000, externalReference: 'fund:sub:inexistente' } })
        .expect(200);
      const pos = await request(app)
        .get('/api/fund/positions')
        .set(authHeader(userToken))
        .expect(200);
      // posições não mudam (continua ~1 cota do teste anterior)
      expect(pos.body.quotas).toBeCloseTo(1.0, 6);
    });

    it('redeem registra pedido D+1 e respeita posição', async () => {
      const ok = await request(app)
        .post('/api/fund/redeem')
        .set(authHeader(userToken))
        .send({ quotas: 0.5, payoutMethod: 'depix' })
        .expect(200);
      expect(ok.body.status).toBe('requested');
      expect(ok.body.settlement).toBe('D+1');
      expect(ok.body.est_value_usd).toBeCloseTo(49.99, 2); // 0.5 × preço pós-crédito

      const bad = await request(app)
        .post('/api/fund/redeem')
        .set(authHeader(userToken))
        .send({ quotas: 999 })
        .expect(400);
      expect(bad.body.error).toContain('insuficiente');
    });
  });
});
