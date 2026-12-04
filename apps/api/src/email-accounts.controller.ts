import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  NotFoundException,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import {
  ApiAcceptedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Auth, loginRealmRefused, signupEnabled } from './security';
import { AuthMeResponse, EmailCodeRequestedResponse } from './contract';
import { Db } from './db';
import { EMAIL_MAX, EmailAccounts } from './email-accounts';

const EMAIL_MSG = `Email tối đa ${EMAIL_MAX} ký tự.`;
const CODE_MSG = 'Mã gồm 6 chữ số.';
const PASSWORD_MSG = 'Mật khẩu cần từ 8 đến 150 ký tự.';
class EmailField {
  @ApiProperty({ maxLength: EMAIL_MAX, description: 'Trimmed and lower-cased by the server.' })
  @IsString({ message: EMAIL_MSG })
  @MaxLength(EMAIL_MAX, { message: EMAIL_MSG })
  email!: string;
}
/** Only the email: the name and password are sent with the code (see SignupVerifyDto). */
export class SignupRequestDto extends EmailField {}
export class CodeDto extends EmailField {
  @ApiProperty({ pattern: '^[0-9]{6}$' })
  @IsString({ message: CODE_MSG })
  @Matches(/^[0-9]{6}$/, { message: CODE_MSG })
  code!: string;
}
/** Name and password travel with the code, so whoever requested the code cannot choose them. */
export class SignupVerifyDto extends CodeDto {
  @ApiProperty({ minLength: 1, maxLength: 80 })
  @IsString({ message: 'Tên hiển thị cần từ 1 đến 80 ký tự.' })
  @MinLength(1, { message: 'Tên hiển thị cần từ 1 đến 80 ký tự.' })
  @MaxLength(80, { message: 'Tên hiển thị cần từ 1 đến 80 ký tự.' })
  displayName!: string;
  @ApiProperty({ minLength: 8, maxLength: 150 })
  @IsString({ message: PASSWORD_MSG })
  @MinLength(8, { message: PASSWORD_MSG })
  @MaxLength(150, { message: PASSWORD_MSG })
  password!: string;
}
export class ResetRequestDto extends EmailField {}
export class ResetConfirmDto extends CodeDto {
  @ApiProperty({ minLength: 8, maxLength: 150 })
  @IsString({ message: PASSWORD_MSG })
  @MinLength(8, { message: PASSWORD_MSG })
  @MaxLength(150, { message: PASSWORD_MSG })
  newPassword!: string;
}

/**
 * Self-signup and password reset by email code, on the learner origin. Every endpoint is a 404
 * unless SELF_SIGNUP is on; the two request endpoints answer 503 while no mail transport is
 * configured. CSRF and Origin are checked like login (a guest session from GET /auth/me first).
 */
@ApiTags('Auth')
@Controller('auth')
export class EmailAccountsController {
  constructor(
    private auth: Auth,
    private db: Db,
    private svc: EmailAccounts,
  ) {}

  @ApiAcceptedResponse({ type: EmailCodeRequestedResponse })
  @HttpCode(202)
  @Post('signup/request')
  async signupRequest(@Body() dto: SignupRequestDto, @Req() req: Request) {
    const { ip } = await this.gate(req, { mail: true });
    await this.svc.requestSignup(ip, dto.email);
    return { ok: true as const };
  }

  @ApiOkResponse({ type: AuthMeResponse })
  @HttpCode(200)
  @Post('signup/verify')
  async signupVerify(
    @Body() dto: SignupVerifyDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { ip, session: before } = await this.gate(req, {});
    const user = await this.svc.verifySignup(
      ip,
      dto.email,
      dto.code,
      dto.displayName,
      dto.password,
    );
    // Rotate like login: a new session for the student, the previous one removed.
    const after = await this.auth.create(res, 'student', false, user.id);
    await this.db.authSession.delete({ where: { id: before.id } });
    return {
      ...this.auth.view(after),
      userId: user.id,
      displayName: user.displayName,
      mustChangePassword: false,
    };
  }

  @ApiAcceptedResponse({ type: EmailCodeRequestedResponse })
  @HttpCode(202)
  @Post('reset/request')
  async resetRequest(@Body() dto: ResetRequestDto, @Req() req: Request) {
    const { ip } = await this.gate(req, { mail: true });
    await this.svc.requestReset(ip, dto.email);
    return { ok: true as const };
  }

  @ApiNoContentResponse({ description: 'Password changed; every session of the account revoked.' })
  @HttpCode(204)
  @Post('reset/confirm')
  async resetConfirm(@Body() dto: ResetConfirmDto, @Req() req: Request) {
    const { ip } = await this.gate(req, {});
    await this.svc.confirmReset(ip, dto.email, dto.code, dto.newPassword);
  }

  /**
   * Flag (404), mail transport (503, request endpoints), then the session's CSRF token and the
   * Origin allow-list; with split realms the Studio origin is refused too (403). Returns the IP
   * and the current session.
   */
  private async gate(req: Request, opts: { mail?: boolean }) {
    if (!signupEnabled()) throw new NotFoundException();
    if (opts.mail && !this.svc.ready()) throw new ServiceUnavailableException('Đăng ký chưa mở.');
    const session = await this.auth.actor(req);
    this.auth.checkWrite(req, session);
    if (loginRealmRefused(req.headers.origin, 'student'))
      throw new ForbiddenException('Origin không hợp lệ.');
    return { ip: req.ip ?? 'unknown', session };
  }
}
