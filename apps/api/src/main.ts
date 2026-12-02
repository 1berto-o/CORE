import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const config = app.get(ConfigService);
  const logger = app.get(Logger);
  app.useLogger(logger);

  const prefix = config.get<string>('app.prefix') || 'api/v1';
  app.setGlobalPrefix(prefix);

  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cookieParser());

  app.enableCors({
    origin: config.get<string[]>('auth.corsOrigins'),
    credentials: true,
    exposedHeaders: ['Content-Disposition', 'X-Analytics-Row-Count'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  const swagger = new DocumentBuilder()
    .setTitle('CORE API')
    .setDescription(
      'CORE ERP — Plataforma modular empresarial, Gestão Fiscal e API Pública de Integrações v1',
    )
    .setVersion('0.2.0')
    .addCookieAuth('core_access')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'integration-bearer')
    .addApiKey({ type: 'apiKey', name: 'X-Core-Client-Id', in: 'header' }, 'integration-client-id')
    .addApiKey(
      { type: 'apiKey', name: 'X-Core-Client-Secret', in: 'header' },
      'integration-client-secret',
    )
    .build();
  const document = SwaggerModule.createDocument(app, swagger);
  SwaggerModule.setup('api/docs', app, document);

  const port = config.get<number>('app.port') || 3000;
  await app.listen(port);
  logger.log(`CORE API listening on :${port}/${prefix}`);
}

bootstrap();
