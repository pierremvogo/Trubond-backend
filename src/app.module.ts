import { randomUUID } from 'node:crypto';

import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';

import { AuthModule } from './auth/auth.module';
import { safeRequestPath } from './common/utils/safe-request-path';
import { envSchema } from './config/env.schema';
import { PrismaModule } from './prisma/prisma.module';
import { FinancialModule } from './financial/financial.module';
import { NotificationPreferencesModule } from './notifications/notification-preferences.module';
import { TestsModule } from './tests/tests.module';
import { PaymentsModule } from './payments/payments.module';
import { OutboxModule } from './outbox/outbox.module';
import { InvitationsModule } from './invitations/invitations.module';

// Portail web d'administration TRUEBOND.
import { AdminPortalModule } from './admin-portal/admin-portal.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: (config) => envSchema.parse(config),
    }),

    ScheduleModule.forRoot(),

    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: 60,
      },
    ]),

    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL ?? 'info',

        genReqId: (request, response) => {
          const incoming = request.headers['x-correlation-id'];

          const correlationId =
            typeof incoming === 'string' && /^[a-zA-Z0-9._-]{1,128}$/.test(incoming)
              ? incoming
              : randomUUID();

          response.setHeader('x-correlation-id', correlationId);

          return correlationId;
        },

        customProps: (request) => ({
          correlationId: request.id,
        }),

        redact: {
          paths: ['req.headers.authorization', 'req.headers.cookie'],
          censor: '[REDACTED]',
        },

        serializers: {
          req: (request) => ({
            method: request.method,
            url: safeRequestPath(request.url),
            id: request.id,
          }),

          res: (response) => ({
            statusCode: response.statusCode,
          }),
        },
      },
    }),

    PrismaModule,
    AuthModule,
    FinancialModule,
    NotificationPreferencesModule,
    TestsModule,
    PaymentsModule,
    OutboxModule,
    InvitationsModule,

    // Administration de la plateforme.
    AdminPortalModule,
  ],

  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
