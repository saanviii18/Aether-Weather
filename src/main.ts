import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';

async function bootstrap() {
  const production = process.env.NODE_ENV === 'production';
  const app = await NestFactory.create(AppModule, { logger: production ? ['error', 'warn', 'log'] : undefined });
  app.useSecurityHeaders({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://unpkg.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://unpkg.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://unpkg.com', 'https://*.tile.openstreetmap.org', 'https://tilecache.rainviewer.com'],
        connectSrc: ["'self'", 'https://api.open-meteo.com', 'https://geocoding-api.open-meteo.com', 'https://api.rainviewer.com'],
        baseUri: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: production ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
    strictTransportSecurity: production ? { maxAge: 31536000, includeSubDomains: true } : false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });

  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
    next();
  });

  if (production) app.getHttpAdapter().getInstance().set('trust proxy', 1);

  const windowMs = 15 * 60 * 1000;
  const maxRequests = 120;
  const buckets = new Map<string, { count: number; resetAt: number }>();
  let lastCleanup = Date.now();
  app.use('/api', (request: Request, response: Response, next: NextFunction) => {
    const now = Date.now();
    if (now - lastCleanup >= 60 * 1000) {
      for (const [ip, entry] of buckets) if (entry.resetAt <= now) buckets.delete(ip);
      lastCleanup = now;
    }
    const key = request.ip || request.socket.remoteAddress || 'unknown';
    let bucket = buckets.get(key);
    if (!bucket && buckets.size >= 5000) {
      response.setHeader('Retry-After', '60');
      response.status(503).json({ statusCode: 503, message: 'The weather service is busy. Please try again shortly.' });
      return;
    }
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    if (bucket.count >= maxRequests) {
      response.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
      response.status(429).json({ statusCode: 429, message: 'Too many requests. Please wait and try again.' });
      return;
    }
    bucket.count += 1;
    next();
  });

  app.enableShutdownHooks();
  const port = Number(process.env.PORT) || 3000;
  await app.listen(port, '0.0.0.0');
  console.log('Aether Weather server started.');
}
bootstrap();

