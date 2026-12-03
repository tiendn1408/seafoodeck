import {
  Body,
  Controller,
  Get,
  Logger,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { IsString, MaxLength, IsOptional } from 'class-validator';
import { ApiOkResponse, ApiProperty } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  Auth,
  LoginLimiter,
  passwordCheckAsync,
  passwordHashAsync,
  hash,
  loginRealmRefused,
  AllowWhilePasswordChange,
} from './security';
import { AuthMeResponse } from './contract';
import { Db } from './db';
import { findUserByUsername } from './users';
import type { AuthSession } from './generated/prisma/client';
class LoginDto {
  @ApiProperty() @IsString() @MaxLength(150) credential!: string;
  @ApiProperty({ required: false }) @IsString() @MaxLength(80) @IsOptional() username?: string;
}
@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);
  constructor(
    private auth: Auth,
    private db: Db,
    private limiter: LoginLimiter,
  ) {}
  @AllowWhilePasswordChange()
  @ApiOkResponse({ type: AuthMeResponse })
  @Get('me')
  async me(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    // A first visit gets a guest session (and its CSRF token for the login); each one is a row,
    // so visits without a live session are limited per IP.
    const actor = await this.auth.actor(req, res, {
      beforeGuest: () => this.limiter.checkGuest(req.ip ?? 'unknown'),
    });
    return this.viewWithProfile(actor);
  }
  /** Session view plus the account profile (userId, displayName, mustChangePassword) when it has one. */
  private async viewWithProfile(actor: AuthSession) {
    const view = this.auth.view(actor);
    if (!actor.userId) return view;
    const user = await this.db.user.findUnique({
      where: { id: actor.userId },
      select: { displayName: true, mustChangePassword: true },
    });
    if (!user) return view;
    return { ...view, userId: actor.userId, ...user };
  }
  @Post('login') async login(
    @Body() data: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const before = await this.auth.actor(req);
    // With split realms a bad Origin is answered like a wrong password below, not with a 403.
    this.auth.checkWrite(req, before, { skipOrigin: !!process.env.STUDIO_ORIGIN });
    const origin = req.headers.origin;
    const ip = req.ip ?? 'unknown';
    const username = data.username || undefined;
    this.limiter.check(ip, username);
    // check() reserved a slot; a failure keeps it, so concurrent guesses cannot outrun the limit.
    const reject = (message: string): never => {
      throw new UnauthorizedException(message);
    };
    let role = 'learner',
      userId: string | undefined,
      upgrade: { id: string; from: string } | undefined;
    if (data.username) {
      const user = await findUserByUsername(this.db, data.username);
      // Unknown usernames verify against the decoy; disabled accounts and wrong-realm logins share
      // the wrong-password response and its scrypt cost.
      const verdict = await passwordCheckAsync(data.credential, user?.passwordHash);
      if (!verdict.ok || !user || user.disabledAt || loginRealmRefused(origin, user.role))
        return reject('Thông tin đăng nhập không hợp lệ.');
      role = user.role;
      userId = user.id;
      if (verdict.needsRehash && process.env.PASSWORD_REHASH !== 'off')
        upgrade = { id: user.id, from: user.passwordHash };
    } else if (
      !process.env.LEARNER_INVITE_CODE ||
      hash(data.credential) !== hash(process.env.LEARNER_INVITE_CODE) ||
      loginRealmRefused(origin, role)
    )
      return reject('Mã mời không hợp lệ.');
    this.limiter.succeed(ip, username);
    const after = await this.auth.create(
      res,
      role,
      process.env.ALLOW_INTERNAL_DEMO === 'true',
      userId,
    );
    await this.db.authSession.delete({ where: { id: before.id } });
    if (userId)
      await this.db.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
    if (upgrade) await this.rehash(upgrade.id, upgrade.from, data.credential);
    return this.viewWithProfile(after);
  }
  /**
   * Upgrades a legacy password hash after a successful login. The write only applies while the
   * row still holds the hash that was verified, so concurrent logins or a password change in
   * between are never overwritten. Failure is logged and ignored: the next login retries.
   */
  private async rehash(id: string, from: string, password: string) {
    try {
      const next = await passwordHashAsync(password);
      await this.db.user.updateMany({
        where: { id, passwordHash: from },
        data: { passwordHash: next },
      });
    } catch (error) {
      this.logger.warn(`Password rehash skipped: ${(error as Error)?.name ?? 'error'}`);
    }
  }
  @AllowWhilePasswordChange()
  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const before = await this.auth.actor(req);
    this.auth.checkWrite(req, before);
    await this.db.authSession.delete({ where: { id: before.id } });
    return this.auth.view(await this.auth.create(res, 'guest', false));
  }
}
