import {
  Injectable,
  BadRequestException,
  UnprocessableEntityException,
  NotFoundException,
  OnModuleInit,
  Logger,
} from '@nestjs/common';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
  HeadObjectCommand,
  HeadBucketCommand,
  CreateBucketCommand,
} from '@aws-sdk/client-s3';
import { Readable } from 'stream';
import * as crypto from 'crypto';

// Firma estándar de prueba antivirus EICAR (68 bytes inofensivos)
const EICAR_SIGNATURE =
  'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  private readonly s3Client: S3Client;
  private readonly quarantineBucket = process.env.MINIO_BUCKET_QUARANTINE || 'quarantine-vault';
  private readonly processedBucket = process.env.MINIO_BUCKET_PROCESSED || 'processed-documents';
  private readonly auditBucket = process.env.MINIO_BUCKET_AUDIT || 'audit-logs';

  constructor() {
    this.s3Client = new S3Client({
      endpoint: `http://${process.env.MINIO_ENDPOINT || 'localhost'}:${process.env.MINIO_PORT || 9000}`,
      region: 'us-east-1',
      credentials: {
        accessKeyId: process.env.MINIO_ACCESS_KEY || 'minio_admin',
        secretAccessKey: process.env.MINIO_SECRET_KEY || 'minio_secret_key',
      },
      forcePathStyle: true,
    });
  }

  async onModuleInit() {
    await this.ensureBucketsExist();
  }

  private async ensureBucketsExist() {
    const buckets = [this.quarantineBucket, this.processedBucket, this.auditBucket];
    for (const bucket of buckets) {
      try {
        await this.s3Client.send(new HeadBucketCommand({ Bucket: bucket }));
      } catch {
        try {
          await this.s3Client.send(new CreateBucketCommand({ Bucket: bucket }));
        } catch (createError) {
          this.logger.error(`No se pudo crear el bucket ${bucket}`, createError);
        }
      }
    }
  }

  private sanitizeFilename(filename: string): string {
    return filename
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._-]/g, '_');
  }

  // CAPA 1: Inspección local (Magic Bytes + EICAR + Hash SHA-256)
  async inspectAndHash(fileBuffer: Buffer): Promise<{
    mime: string;
    ext: string;
    hash: string;
    threatReason?: string;
  }> {
    const sha256Hash = crypto.createHash('sha256').update(fileBuffer).digest('hex');

    if (fileBuffer.length === 0) {
      return { mime: 'application/x-empty', ext: 'bin', hash: sha256Hash, threatReason: 'Archivo vacío (0 bytes)' };
    }

    // Detección de firma EICAR en los primeros 4 KB
    const headText = fileBuffer.subarray(0, 4096).toString('utf8');
    if (headText.includes(EICAR_SIGNATURE)) {
      return {
        mime: 'application/x-malware-test',
        ext: 'bin',
        hash: sha256Hash,
        threatReason: 'Firma maliciosa detectada (EICAR-Test-Signature)',
      };
    }

    const { fileTypeFromBuffer } = await (eval('import("file-type")') as Promise<typeof import('file-type')>);
    const fileTypeResult = await fileTypeFromBuffer(fileBuffer);

    let detectedMime = fileTypeResult?.mime;
    let detectedExt = fileTypeResult?.ext;

    if (
      detectedMime === 'application/zip' &&
      fileBuffer.includes(Buffer.from('[Content_Types].xml')) &&
      fileBuffer.includes(Buffer.from('word/'))
    ) {
      detectedMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      detectedExt = 'docx';
    }

    const allowedMimeTypes = [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 
      'application/msword', 
      'image/png',
      'image/jpeg',
      'video/mp4',
      'video/quicktime',
      'video/webm',
    ];

    if (!detectedMime || !allowedMimeTypes.includes(detectedMime)) {
      return {
        mime: detectedMime || 'application/octet-stream',
        ext: detectedExt || 'bin',
        hash: sha256Hash,
        threatReason: `Magic Bytes no autorizados o manipulados (${detectedMime || 'desconocido'})`,
      };
    }

    return {
      mime: detectedMime,
      ext: detectedExt || 'bin',
      hash: sha256Hash,
    };
  }

  // CAPA 2: Consulta opcional por Hash SHA-256 en VirusTotal (sin subir el archivo clínico)
  async checkHashReputation(
    sha256Hash: string,
    tenantSlug: string,
  ): Promise<{
    status: 'SKIPPED' | 'CLEAN' | 'MALICIOUS' | 'UNKNOWN_HASH' | 'RATE_LIMITED';
    maliciousCount: number;
    reason?: string;
  }> {
    try {
      const coreApiUrl = (process.env.CORE_API_URL || 'http://core-api:8000').replace(/\/$/, '');
      const internalSecret = process.env.INTERNAL_SERVICE_SECRET || 'doc-platform-internal-secret';

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);

      const response = await fetch(`${coreApiUrl}/api/v1/internal/security/check-hash`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Secret': internalSecret,
        },
        body: JSON.stringify({
          tenant_slug: tenantSlug,
          sha256: sha256Hash,
        }),
        signal: controller.signal,
      });

      clearTimeout(timeout);

      if (!response.ok) {
        return { status: 'SKIPPED', maliciousCount: 0 };
      }

      const payload = (await response.json()) as {
        data?: {
          status?: 'SKIPPED' | 'CLEAN' | 'MALICIOUS' | 'UNKNOWN_HASH' | 'RATE_LIMITED';
          malicious?: boolean;
          malicious_count?: number;
          reason?: string;
        };
      };

      const data = payload?.data;
      if (data?.malicious) {
        return {
          status: 'MALICIOUS',
          maliciousCount: Number(data.malicious_count || 1),
          reason: data.reason || 'Hash reportado como malicioso en VirusTotal',
        };
      }

      return {
        status: data?.status || 'SKIPPED',
        maliciousCount: 0,
      };
    } catch (err) {
      this.logger.warn(`Fallback a Capa 1 (no se pudo consultar reputación en core-api): ${(err as Error).message}`);
      return { status: 'SKIPPED', maliciousCount: 0 };
    }
  }

  // Subir a Quarantine Vault con metadata de diagnóstico
  async uploadToQuarantine(
    filename: string,
    buffer: Buffer,
    mime: string,
    tenantSlug = 'default',
    metadata: Record<string, string> = {},
  ) {
    const safeName = this.sanitizeFilename(filename);
    const key = `${tenantSlug}/raw/${Date.now()}-${safeName}`;
    await this.s3Client.send(
      new PutObjectCommand({
        Bucket: this.quarantineBucket,
        Key: key,
        Body: buffer,
        ContentType: mime,
        Metadata: metadata,
      }),
    );
    return key;
  }

  async promoteToProcessed(filename: string, buffer: Buffer, mime: string, hash: string, tenantSlug = 'default') {
    const safeName = this.sanitizeFilename(filename);
    const key = `${tenantSlug}/${new Date().getFullYear()}/${hash.substring(0, 8)}-${safeName}`;
    await this.s3Client.send(
      new PutObjectCommand({
        Bucket: this.processedBucket,
        Key: key,
        Body: buffer,
        ContentType: mime,
        Metadata: { 'sha256-checksum': hash },
      }),
    );
    return key;
  }

  async removeFromQuarantine(quarantineKey: string) {
    await this.s3Client.send(
      new DeleteObjectCommand({
        Bucket: this.quarantineBucket,
        Key: quarantineKey,
      }),
    );
  }

  // Listar objetos retenidos en quarantine-vault para SYSTEM_ADMIN
  async listQuarantinedObjects() {
    const listRes = await this.s3Client.send(
      new ListObjectsV2Command({ Bucket: this.quarantineBucket }),
    );

    const contents = listRes.Contents || [];
    const items = await Promise.all(
      contents.map(async (obj) => {
        let metadata: Record<string, string> = {};
        try {
          const head = await this.s3Client.send(
            new HeadObjectCommand({ Bucket: this.quarantineBucket, Key: obj.Key }),
          );
          metadata = head.Metadata || {};
        } catch {
          // Ignorar si no hay metadata extendida
        }

        const key = obj.Key || '';
        const tenantSlug = key.includes('/') ? key.split('/')[0] : 'default';

        return {
          key,
          tenant_slug: tenantSlug,
          size_bytes: obj.Size || 0,
          last_modified: obj.LastModified?.toISOString() || null,
          reason: metadata['quarantine-reason'] || 'Retenido / Pendiente de purga',
          sha256: metadata['sha256-checksum'] || null,
          scan_layer: metadata['scan-layer'] || 'LEGACY',
        };
      }),
    );

    return items;
  }

  // Flujo unificado: Aterriza en cuarentena -> Capa 1 -> Capa 2 -> Promueve y limpia O retiene
  async processSecureUpload(filename: string, buffer: Buffer, tenantSlug = 'default') {
    const inspection = await this.inspectAndHash(buffer);

    if (inspection.threatReason) {
      const qKey = await this.uploadToQuarantine(filename, buffer, inspection.mime, tenantSlug, {
        'quarantine-reason': inspection.threatReason,
        'sha256-checksum': inspection.hash,
        'scan-layer': 'LAYER_1_LOCAL',
      });
      throw new UnprocessableEntityException({
        message: `Archivo aislado en cuarentena: ${inspection.threatReason}`,
        quarantineKey: qKey,
        sha256: inspection.hash,
      });
    }

    const vtResult = await this.checkHashReputation(inspection.hash, tenantSlug);
    if (vtResult.status === 'MALICIOUS') {
      const qKey = await this.uploadToQuarantine(filename, buffer, inspection.mime, tenantSlug, {
        'quarantine-reason': vtResult.reason || 'Detectado por VirusTotal',
        'sha256-checksum': inspection.hash,
        'scan-layer': 'LAYER_2_VIRUSTOTAL',
      });
      throw new UnprocessableEntityException({
        message: `Archivo aislado en cuarentena: ${vtResult.reason}`,
        quarantineKey: qKey,
        sha256: inspection.hash,
      });
    }

    const tempKey = await this.uploadToQuarantine(filename, buffer, inspection.mime, tenantSlug);
    const processedKey = await this.promoteToProcessed(
      filename,
      buffer,
      inspection.mime,
      inspection.hash,
      tenantSlug,
    );
    await this.removeFromQuarantine(tempKey);
    await this.recordAuditLog(processedKey, inspection.hash, buffer.length, tenantSlug);

    return {
      storageKey: processedKey,
      bucket: this.processedBucket,
      mime: inspection.mime,
      sha256Hash: inspection.hash,
      sizeBytes: buffer.length,
      vtStatus: vtResult.status,
    };
  }

  async recordAuditLog(documentKey: string, hash: string, size: number, tenantSlug = 'default') {
    const auditRecord = {
      timestamp: new Date().toISOString(),
      tenantSlug,
      documentKey,
      hash,
      sizeBytes: size,
      verifiedBy: 'doc-processor-service',
    };

    const key = `${tenantSlug}/audits/${Date.now()}-${hash.substring(0, 8)}.json`;
    await this.s3Client.send(
      new PutObjectCommand({
        Bucket: this.auditBucket,
        Key: key,
        Body: JSON.stringify(auditRecord, null, 2),
        ContentType: 'application/json',
      }),
    );

    return key;
  }

  async getFileStream(storageKey: string, bucket?: string): Promise<{
    stream: Readable;
    contentType: string;
    contentLength?: number;
  }> {
    const candidateBuckets = Array.from(
      new Set([this.processedBucket, bucket].filter(Boolean) as string[]),
    );

    for (const targetBucket of candidateBuckets) {
      try {
        const response = await this.s3Client.send(
          new GetObjectCommand({
            Bucket: targetBucket,
            Key: storageKey,
          }),
        );

        if (response.Body) {
          return {
            stream: response.Body as Readable,
            contentType: response.ContentType || 'application/octet-stream',
            contentLength: response.ContentLength,
          };
        }
      } catch {
        // Intentar siguiente bucket candidato
      }
    }

    throw new NotFoundException(
      `El binario solicitado (${storageKey}) no se encuentra en el almacenamiento de objetos.`,
    );
  }
}