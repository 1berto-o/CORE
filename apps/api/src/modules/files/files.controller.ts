import {
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { memoryStorage } from 'multer';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { AuthContext } from '../auth/auth.types';
import { FilesService } from './files.service';

@ApiTags('files')
@ApiCookieAuth()
@Controller('files')
export class FilesController {
  constructor(private readonly service: FilesService) {}

  @Post('upload')
  @RequirePermissions(PERMISSIONS.FILES_UPLOAD)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } },
  })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  upload(
    @CurrentUser() user: AuthContext,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: Request & { id?: string },
  ) {
    return this.service.upload(user, file, req.id);
  }

  @Get(':id/download-url')
  @RequirePermissions(PERMISSIONS.FILES_READ)
  downloadUrl(@CurrentUser() user: AuthContext, @Param('id') id: string) {
    return this.service.getDownloadUrl(user, id);
  }

  @Delete(':id')
  @RequirePermissions(PERMISSIONS.FILES_DELETE)
  remove(@CurrentUser() user: AuthContext, @Param('id') id: string, @Req() req: Request & { id?: string }) {
    return this.service.remove(user, id, req.id);
  }
}
