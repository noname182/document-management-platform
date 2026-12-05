import { describe, it, beforeEach } from 'node:test';
import * as assert from 'node:assert/strict';
import { StorageService } from './storage.service';

describe('StorageService - Capa 1 (Magic Bytes & EICAR)', () => {
  let service: StorageService;

  beforeEach(() => {
    service = new StorageService();
  });

  it('debe detectar la firma EICAR y marcar el archivo para cuarentena', async () => {
    const eicarBuffer = Buffer.from(
      'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
      'utf8',
    );

    const result = await service.inspectAndHash(eicarBuffer);

    assert.ok(result.threatReason?.includes('EICAR'));
    assert.equal(result.hash.length, 64);
  });

  it('debe rechazar un ejecutable Windows (MZ) renombrado a .pdf', async () => {
    const fakeExeBuffer = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);

    const result = await service.inspectAndHash(fakeExeBuffer);

    assert.ok(result.threatReason);
    assert.ok(result.threatReason.includes('Magic Bytes no autorizados'));
  });

  it('debe aceptar una cabecera PNG válida sin marcar amenaza', async () => {
    const validPngHeader = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);

    const result = await service.inspectAndHash(validPngHeader);

    assert.equal(result.threatReason, undefined);
    assert.equal(result.mime, 'image/png');
  });
});