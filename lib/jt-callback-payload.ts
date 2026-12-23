export type JtKind = 'tracking' | 'status' | 'weight';

export type JtEvent = {
  billCode: string | null;
  orderId: string | null;
  occurredAt: string | null;
  fields: Record<string, string | number>;
};

const maxTrackingScans = 100;
const identifierPattern = /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]*$/;
const labelPattern = /^[\p{L}\p{M}\p{N}_ -]+$/u;
const measurementPattern = /^\d{1,6}(?:[.,]\d{1,8})?$/;
const timestampPattern =
  /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:?\d{2})?$/;

const brazilClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Sao_Paulo',
  calendar: 'iso8601',
  numberingSystem: 'latn',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function invalidPayload(): never {
  throw new Error('Invalid J&T callback payload');
}

function objectValue(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    invalidPayload();
  }
  return value as Record<string, unknown>;
}

function optionalText(value: unknown, maxLength: number, pattern: RegExp): string | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string' || value.length > maxLength) {
    invalidPayload();
  }
  const text = value.trim();
  if (!pattern.test(text)) {
    invalidPayload();
  }
  return text;
}

function required<T>(value: T | null): T {
  if (value === null) {
    invalidPayload();
  }
  return value;
}

function optionalMeasurement(value: unknown): string | number | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  // Keep the carrier's unit and precision. No conversion or freight calculation happens here.
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1_000_000) {
    return value;
  }
  if (typeof value === 'string' && measurementPattern.test(value)) {
    return value;
  }
  return invalidPayload();
}

function brazilWallTimeAsUtc(instant: number): number {
  const parts = Object.fromEntries(brazilClock.formatToParts(instant).map(({ type, value }) => [
    type,
    value,
  ]));
  const milliseconds = new Date(instant).toISOString().slice(19, 23);
  return Date.parse(
    `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${milliseconds}Z`,
  );
}

function parseTimestamp(value: unknown): string {
  const match = typeof value === 'string' ? timestampPattern.exec(value) : null;
  if (!match) {
    invalidPayload();
  }
  const [, date, time, fraction, offset] = match;
  const wallTime = `${date}T${time}.${(fraction ?? '').padEnd(3, '0')}`;
  const wallAsUtc = Date.parse(`${wallTime}Z`);
  if (!Number.isFinite(wallAsUtc) || new Date(wallAsUtc).toISOString() !== `${wallTime}Z`) {
    invalidPayload();
  }
  if (offset) {
    const instant = Date.parse(wallTime + offset);
    if (!Number.isFinite(instant)) {
      invalidPayload();
    }
    return new Date(instant).toISOString();
  }

  // The Brazil docs show local times without offsets. Treat those as Brasília time.
  const zoneOffset = brazilWallTimeAsUtc(wallAsUtc) - wallAsUtc;
  const instant = wallAsUtc - zoneOffset;
  if (brazilWallTimeAsUtc(instant) !== wallAsUtc) {
    invalidPayload();
  }
  return new Date(instant).toISOString();
}

function addField(fields: JtEvent['fields'], key: string, value: string | number | null): void {
  if (value !== null) {
    fields[key] = value;
  }
}

function parseTracking(payload: Record<string, unknown>): JtEvent[] {
  const billCode = required(optionalText(payload.billCode, 30, identifierPattern));
  const orderId = optionalText(payload.txlogisticId, 60, identifierPattern);
  const { details } = payload;
  if (!Array.isArray(details) || details.length === 0 || details.length > maxTrackingScans) {
    invalidPayload();
  }

  return details.map((value: unknown) => {
    const scan = objectValue(value);
    const scanBillCode = optionalText(scan.billCode, 30, identifierPattern);
    if (scanBillCode && scanBillCode !== billCode) {
      invalidPayload();
    }
    const fields: JtEvent['fields'] = {
      scanType: required(optionalText(scan.scanType, 64, labelPattern)),
    };
    addField(fields, 'scanCode', optionalText(scan.scanCode, 64, identifierPattern));
    addField(fields, 'problemType', optionalText(scan.problemType, 64, labelPattern));
    return { billCode, orderId, occurredAt: parseTimestamp(scan.scanTime), fields };
  });
}

function parseStatus(payload: Record<string, unknown>): JtEvent {
  const jtOrderId = required(optionalText(payload.jtOrderId, 32, identifierPattern));
  const txlogisticId = optionalText(payload.txlogisticId, 32, identifierPattern);
  const fields: JtEvent['fields'] = {
    jtOrderId,
    scanType: required(optionalText(payload.scanType, 32, labelPattern)),
  };
  addField(fields, 'carrierCode', optionalText(payload.carrierCode, 32, identifierPattern));
  addField(fields, 'weight', optionalMeasurement(payload.weight ?? payload.Weight));
  return {
    billCode: optionalText(payload.billCode, 32, identifierPattern),
    orderId: txlogisticId ?? jtOrderId,
    occurredAt: parseTimestamp(payload.time),
    fields,
  };
}

function parseWeight(payload: Record<string, unknown>): JtEvent {
  const billCode = required(optionalText(payload.billCode, 32, identifierPattern));
  const fields: JtEvent['fields'] = {};
  for (const key of ['length', 'width', 'height', 'packageInsideChargeWeight']) {
    addField(fields, key, optionalMeasurement(payload[key]));
  }
  if (Object.keys(fields).length === 0) {
    invalidPayload();
  }
  return { billCode, orderId: null, occurredAt: null, fields };
}

export function parseJtPayload(kind: JtKind, raw: unknown): JtEvent[] {
  const payload = objectValue(raw);
  switch (kind) {
    case 'tracking':
      return parseTracking(payload);
    case 'status':
      return [parseStatus(payload)];
    case 'weight':
      return [parseWeight(payload)];
  }
}
