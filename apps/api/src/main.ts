import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { SafeExceptionFilter } from './common/safe-exception.filter';
import { requestContextMiddleware } from './common/request-context';
import { loadConfig } from './common/config';
import { buildOpenApi } from './openapi';
import { assertAdapters } from './infra/infra.module';
import { ensureDevDatabase } from './dev-db';

async function bootstrap() {
  const config = loadConfig(); // fails fast if secrets are missing or malformed
  assertAdapters();
  if (config.auth.mode === 'dev' && config.env !== 'production') await ensureDevDatabase();
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn', 'log'], rawBody: true });
  app.use(requestContextMiddleware);
  app.use(helmet({ hsts: { maxAge: 63072000, includeSubDomains: true, preload: true }, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.enableCors({ origin: config.corsOrigins, credentials: false, methods: ['GET', 'POST', 'PATCH', 'DELETE'] });
  app.useGlobalFilters(new SafeExceptionFilter());
  const express = app.getHttpAdapter().getInstance();
  express.disable('x-powered-by');
  express.set('trust proxy', 1); // behind one load balancer; real client IP for rate limits
  app.setGlobalPrefix('v1', { exclude: ['health'] });
  if (config.env !== 'production') SwaggerModule.setup('docs', app, buildOpenApi(app));
  await app.listen(config.port);
}
bootstrap();

// ai-checklist-v2: reload after the adapters package changed
