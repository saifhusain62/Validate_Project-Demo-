import { Module } from '@nestjs/common';
import { MeController } from './me.controller';
import { DevAuthController } from './dev-auth.controller';
import { DevAiController } from './dev-ai.controller';

@Module({ controllers: [MeController, DevAuthController, DevAiController] })
export class AuthModule {}
