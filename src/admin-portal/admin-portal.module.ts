import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AdminPortalController } from './admin-portal.controller';
import { AdminPortalGuard } from './admin-portal.guard';
import { AdminPortalService } from './admin-portal.service';

@Module({ imports: [PrismaModule], controllers: [AdminPortalController], providers: [AdminPortalGuard, AdminPortalService] })
export class AdminPortalModule {}
