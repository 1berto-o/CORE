import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as Minio from 'minio';
import { randomUUID } from 'crypto';
import { EXTENDED_MIME } from './files.constants';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthContext } from '../auth/auth.types';
import { EVENT_TYPES } from '@core/contracts';
import { OutboxService } from '../outbox/outbox.service';

const MAX_BYTES = 10 * 1024 * 1024; // 10MB

@Injectable()
export class FilesService implements OnModuleInit {
  private client!: Minio.Client;
  private bucket!: string;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  onModuleInit() {
    this.bucket = this.config.get<string>('minio.bucket') || 'core-files';
    this.client = new Minio.Client({
      endPoint: this.config.get<string>('minio.endpoint') || 'localhost',
      port: this.config.get<number>('minio.port') || 9000,
      useSSL: this.config.get<boolean>('minio.useSSL') || false,
      accessKey: this.config.get<string>('minio.accessKey') || 'coreminio',
      secretKey: this.config.get<string>('minio.secretKey') || 'coreminio_secret_change_me',
      pathStyle: true,
      region: 'us-east-1',
    });
  }

  async ensureBucket() {
    try {
      const exists = await this.client.bucketExists(this.bucket);
      if (!exists) await this.client.makeBucket(this.bucket, 'us-east-1');
    } catch (err) {
      // S3Mock may pre-create buckets via initialBuckets; ignore conflicts
      if (process.env.NODE_ENV !== 'test') {
        // eslint-disable-next-line no-console
        console.warn('ensureBucket warning', err);
      }
    }
  }

  async upload(
    ctx: AuthContext,
    file: Express.Multer.File,
    requestId?: string,
  ) {
    if (!file) throw new BadRequestException('File required');
    if (file.size > MAX_BYTES) throw new BadRequestException('File too large (max 10MB)');
    if (!EXTENDED_MIME.includes(file.mimetype)) {
      throw new BadRequestException(`MIME type not allowed: ${file.mimetype}`);
    }

    await this.ensureBucket();
    const objectKey = `${ctx.organizationId}/${randomUUID()}`;
    await this.client.putObject(this.bucket, objectKey, file.buffer, file.size, {
      'Content-Type': file.mimetype,
      'X-Amz-Meta-Original-Name': file.originalname,
      'X-Amz-Meta-Tenant': ctx.organizationId,
    });

    const stored = await this.prisma.storedFile.create({
      data: {
        organizationId: ctx.organizationId,
        companyId: ctx.companyId ?? null,
        uploadedById: ctx.userId,
        bucket: this.bucket,
        objectKey,
        originalName: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        metadata: { requestId },
      },
    });

    await this.outbox.enqueue({
      organizationId: ctx.organizationId,
      eventType: EVENT_TYPES.FILE_UPLOADED,
      aggregateType: 'stored_file',
      aggregateId: stored.id,
      payload: { objectKey, mimeType: file.mimetype, sizeBytes: file.size },
      idempotencyKey: `file.uploaded:${stored.id}`,
    });
    await this.audit.record({
      ctx,
      action: 'file.upload',
      resourceType: 'stored_file',
      resourceId: stored.id,
      changes: { after: { originalName: file.originalname, mimeType: file.mimetype, sizeBytes: file.size } },
      requestId,
    });
    return stored;
  }

  async getAuthorized(ctx: AuthContext, id: string) {
    const file = await this.prisma.storedFile.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
    });
    if (!file) throw new NotFoundException('File not found');
    return file;
  }

  async getDownloadUrl(ctx: AuthContext, id: string) {
    const file = await this.getAuthorized(ctx, id);
    const url = await this.client.presignedGetObject(this.bucket, file.objectKey, 60 * 5);
    return { url, expiresInSeconds: 300, file };
  }

  async remove(ctx: AuthContext, id: string, requestId?: string) {
    const file = await this.getAuthorized(ctx, id);
    await this.prisma.storedFile.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    await this.audit.record({
      ctx,
      action: 'file.delete',
      resourceType: 'stored_file',
      resourceId: id,
      requestId,
    });
    return { success: true };
  }
}
