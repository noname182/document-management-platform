import {
  Controller,
  Post,
  Get,
  Body,
  Query,
  Headers,
  Res,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  StreamableFile,
  Delete,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import 'multer';
import { StorageService } from './storage.service';

@Controller('documents')
export class StorageController {
  constructor(private readonly storageService: StorageService) {}

  @Post('process')
  @UseInterceptors(FileInterceptor('file'))
  async processDocument(
    @UploadedFile() file: Express.Multer.File,
    @Body('tenantSlug') rawTenantSlug?: string,
  ) {
    if (!file) {
      throw new BadRequestException('No se ha proporcionado ningún archivo');
    }

    const tenantSlug =
      rawTenantSlug
        ?.trim()
        .toLowerCase()
        .replace(/[^a-z0-9-_]/g, '') || 'default';

    const result = await this.storageService.processSecureUpload(
      file.originalname,
      file.buffer,
      tenantSlug,
    );

    return {
      status: 'success',
      message: 'Documento verificado, procesado y auditado correctamente',
      data: {
        tenantSlug,
        hashSha256: result.sha256Hash,
        mimeType: result.mime,
        storageLocation: result.storageKey,
        vtStatus: result.vtStatus,
      },
    };
  }
  @Get('download')
  async downloadDocument(
    @Query('key') key: string,
    @Query('bucket') bucket: string | undefined,
    @Query('filename') filename: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    if (!key) {
      throw new BadRequestException('El parámetro "key" es obligatorio');
    }

    const fileData = await this.storageService.getFileStream(key, bucket);
    const safeFilename = (filename || key.split('/').pop() || 'documento').replace(/"/g, '');

    res.set({
      'Content-Type': fileData.contentType,
      'Content-Disposition': `attachment; filename="${safeFilename}"`,
      ...(fileData.contentLength ? { 'Content-Length': String(fileData.contentLength) } : {}),
    });

    return new StreamableFile(fileData.stream);
  }

  @Get('quarantine')
  async getQuarantineList() {
    const items = await this.storageService.listQuarantinedObjects();
    return { status: 'success', data: items };
  }

  @Delete('quarantine')
  async deleteQuarantineItem(@Query('key') key: string) {
    if (!key) {
      throw new BadRequestException('El parámetro key es obligatorio.');
    }
    await this.storageService.removeFromQuarantine(key);
    return { status: 'success', message: 'Objeto eliminado de quarantine-vault.' };
  }
}