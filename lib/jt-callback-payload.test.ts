import assert from 'node:assert/strict';
import test from 'node:test';
import { parseJtPayload } from './jt-callback-payload';

test('tracking emits one event per scan and retains only correlation and status fields', () => {
  const output = parseJtPayload('tracking', {
    billCode: 'RG-TEST-001',
    txlogisticId: 'ORDER-4',
    details: [
      {
        billCode: 'RG-TEST-001',
        scanTime: '2026-12-07 15:13:07',
        scanType: 'Saída para entrega',
        scanCode: 'FAST_36',
        desc: 'Pessoa de teste e endereço de teste',
        staffName: 'Pessoa de teste',
        staffContact: '00000000000',
        sigPicUrl: 'https://example.invalid/a.jpg',
        scanNetworkArea: 'Bairro de teste',
      },
      {
        scanTime: '2026-12-07T19:13:07.25-02:00',
        scanType: '未知状态',
      },
    ],
  });

  assert.deepEqual(output, [
    {
      billCode: 'RG-TEST-001',
      orderId: 'ORDER-4',
      occurredAt: '2026-12-07T18:13:07.000Z',
      fields: { scanType: 'Saída para entrega', scanCode: 'FAST_36' },
    },
    {
      billCode: 'RG-TEST-001',
      orderId: 'ORDER-4',
      occurredAt: '2026-12-07T21:13:07.250Z',
      fields: { scanType: '未知状态' },
    },
  ]);
});

test('order status accepts the documented example without a customer order ID or carrier code', () => {
  assert.deepEqual(
    parseJtPayload('status', {
      jtOrderId: 'JT-ORDER-9',
      scanType: '已入仓',
      time: '2026-12-07 15:13:07',
      weight: '2.25',
      reason: 'Motivo livre de teste',
      pickStaffName: 'Pessoa de teste',
      pickStaffPhone: '00000000000',
    }),
    [{
      billCode: null,
      orderId: 'JT-ORDER-9',
      occurredAt: '2026-12-07T18:13:07.000Z',
      fields: { jtOrderId: 'JT-ORDER-9', scanType: '已入仓', weight: '2.25' },
    }],
  );
});

test('order status keeps both identifiers and accepts the weight field from the reference table', () => {
  const [event] = parseJtPayload('status', {
    billCode: 'RG-TEST-001',
    txlogisticId: 'ORDER-4',
    jtOrderId: 'JT-ORDER-9',
    scanType: 'Retirado',
    time: '2026-12-07T15:13:07Z',
    carrierCode: 'JTSD',
    Weight: 2.25,
  });

  assert.deepEqual(event, {
    billCode: 'RG-TEST-001',
    orderId: 'ORDER-4',
    occurredAt: '2026-12-07T15:13:07.000Z',
    fields: { jtOrderId: 'JT-ORDER-9', scanType: 'Retirado', carrierCode: 'JTSD', weight: 2.25 },
  });
});

test('weight preserves the supplied precision and handles absent optional measurements', () => {
  assert.deepEqual(
    parseJtPayload('weight', {
      billCode: 'RG-TEST-002',
      length: 31,
      height: null,
      packageInsideChargeWeight: '3.4500',
      address: 'Endereço de teste',
      eta: 'Amanhã',
    }),
    [{
      billCode: 'RG-TEST-002',
      orderId: null,
      occurredAt: null,
      fields: { length: 31, packageInsideChargeWeight: '3.4500' },
    }],
  );
});

test('rejects invalid dates, mismatched waybills, oversized batches, and nonnumeric measurements', () => {
  const invalid = { name: 'Error', message: 'Invalid J&T callback payload' };
  assert.throws(() => parseJtPayload('status', {
    jtOrderId: 'JT-ORDER-9',
    scanType: 'Retirado',
    time: '2026-02-29 15:13:07',
  }), invalid);
  assert.throws(() => parseJtPayload('tracking', {
    billCode: 'RG-TEST-001',
    details: [{ billCode: 'RG-TEST-002', scanType: 'Retirado', scanTime: '2026-12-07 15:13:07' }],
  }), invalid);
  assert.throws(() => parseJtPayload('tracking', {
    billCode: 'RG-TEST-001',
    details: Array.from({ length: 101 }, () => ({
      scanType: 'Retirado',
      scanTime: '2026-12-07 15:13:07',
    })),
  }), invalid);
  assert.throws(() => parseJtPayload('weight', {
    billCode: 'RG-TEST-002',
    packageInsideChargeWeight: 'unexpected raw value',
  }), invalid);
});
