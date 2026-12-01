// @ts-nocheck
import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import prisma from '../../../config/prisma.js';
import auditRetentionJob, { normalizeAuditRetentionDays } from './AuditRetentionJob.js';

const originals = {
  settingsFindUnique: prisma.platformSettings.findUnique,
  query: prisma.$queryRaw,
};

afterEach(() => {
  prisma.platformSettings.findUnique = originals.settingsFindUnique;
  prisma.$queryRaw = originals.query;
});

test('normaliza a retencao dentro da faixa segura', () => {
  assert.equal(normalizeAuditRetentionDays('invalid'), 180);
  assert.equal(normalizeAuditRetentionDays(30), 90);
  assert.equal(normalizeAuditRetentionDays(5000), 3650);
  assert.equal(normalizeAuditRetentionDays(365), 365);
});

test('conta os eventos removidos e continua quando um lote inclui credenciais anonimizadas', async () => {
  const cutoffs = [];
  prisma.platformSettings.findUnique = async () => ({ auditRetentionDays: 120 });
  prisma.$queryRaw = async (_sql, cutoff, batchSize) => {
    cutoffs.push(cutoff.toISOString());
    return cutoffs.length === 1
      ? [{ processed: batchSize, deleted: 998 }]
      : [{ processed: 2, deleted: 1 }];
  };

  const now = new Date('2026-08-28T12:00:00.000Z');
  const result = await auditRetentionJob.execute(now);

  assert.deepEqual(cutoffs, ['2026-04-30T12:00:00.000Z', '2026-04-30T12:00:00.000Z']);
  assert.equal(result.deletedCount, 999);
  assert.equal(result.retentionDays, 120);
});
