import { Body, Controller, Get, Param, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Public } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { requireFile, SingleFile } from '../common/upload';
import { ConsentService } from './consent.service';

const decisionSchema = z.object({ decision: z.enum(['give', 'refuse']), version: z.string().max(10), language: z.enum(['bn', 'en']).default('bn') });
const confirmSchema = z.object({
  rollNo: z.string().trim().max(50).optional(), registrationNo: z.string().trim().max(50).optional(),
  passingYear: z.coerce.number().int().min(1950).max(2100).optional(), result: z.string().trim().max(50).optional(),
});

/** Employee pages, authorised only by the signed one-time token. 10 requests/min per token. */
@ApiTags('consent')
@Public()
@Throttle({ user: { limit: 10, ttl: 60_000 } })
@Controller('consent/:token')
export class ConsentController {
  constructor(private readonly consent: ConsentService) {}

  @Get()
  view(@Param('token') token: string) { return this.consent.view(token); }

  @Post()
  decide(@Param('token') token: string, @Body(new ZodPipe(decisionSchema)) b: z.infer<typeof decisionSchema>) {
    return this.consent.decide(token, b.decision, b.version, b.language);
  }

  @Post('confirm')
  confirm(@Param('token') token: string, @Body(new ZodPipe(confirmSchema)) b: z.infer<typeof confirmSchema>) { return this.consent.confirm(token, b); }

  @Post('documents')
  @UseInterceptors(SingleFile(10 * 1024 * 1024))
  upload(@Param('token') token: string, @UploadedFile() f?: Express.Multer.File) { return this.consent.upload(token, requireFile(f).buffer); }

  @Post('withdraw')
  withdraw(@Param('token') token: string) { return this.consent.withdraw(token); }
}
