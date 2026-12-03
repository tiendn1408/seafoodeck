import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Db } from './db';
import {
  Auth,
  AccessGuard,
  AdminOnlyGuard,
  EditingGuard,
  EmailLimiter,
  LoginLimiter,
  MustChangePasswordGuard,
} from './security';
import { AuthController } from './auth.controller';
import { EmailAccountsController } from './email-accounts.controller';
import { EMAIL_CODE_SECRET, EmailAccounts, codeSecretFromEnv } from './email-accounts';
import { MAILER, mailerFromEnv } from './mailer';
import { MeController, MeProgressController } from './me.controller';
import { Catalog } from './catalog';
import { Media } from './media';
import { Learning } from './learning';
import { ProgressService } from './progress.service';
import {
  CatalogController,
  MediaController,
  LearningController,
  AdminController,
} from './controllers';
import { AdminExtraController } from './admin-extra.controller';
import { AdminUsersController } from './admin-users.controller';
import { ManagerController } from './manager.controller';
import { FeedbackController } from './feedback.controller';
import { ClientEventsController } from './client-events.controller';
import { UsersService } from './users.service';
@Global()
@Module({ providers: [Db], exports: [Db] })
export class DatabaseModule {}
@Module({
  imports: [DatabaseModule],
  controllers: [AuthController, MeController, EmailAccountsController],
  providers: [
    Auth,
    AccessGuard,
    AdminOnlyGuard,
    EditingGuard,
    LoginLimiter,
    EmailLimiter,
    EmailAccounts,
    // Read once at startup: Resend, capture (log only, no HTTP route) or null (requests answer 503).
    { provide: MAILER, useFactory: () => mailerFromEnv() },
    { provide: EMAIL_CODE_SECRET, useFactory: () => codeSecretFromEnv() },
    // Global: runs before every controller's own guards and resolves the session cookie itself.
    { provide: APP_GUARD, useClass: MustChangePasswordGuard },
  ],
  exports: [Auth, AccessGuard, AdminOnlyGuard, EditingGuard],
})
export class AuthModule {}
@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [CatalogController],
  providers: [Catalog],
  exports: [Catalog],
})
export class CatalogModule {}
@Module({
  imports: [DatabaseModule, AuthModule, CatalogModule],
  controllers: [MediaController],
  providers: [Media],
  exports: [Media],
})
export class MediaModule {}
@Module({
  imports: [DatabaseModule, AuthModule, CatalogModule, MediaModule],
  controllers: [
    LearningController,
    MeProgressController,
    ManagerController,
    FeedbackController,
    ClientEventsController,
  ],
  providers: [Learning, ProgressService],
  exports: [ProgressService],
})
export class LearningModule {}
@Module({
  imports: [DatabaseModule, AuthModule, CatalogModule, MediaModule],
  controllers: [AdminController, AdminExtraController, AdminUsersController],
  providers: [UsersService],
})
export class AdminModule {}
