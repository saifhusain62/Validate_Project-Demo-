import { Module } from '@nestjs/common';
import { MeController } from './me.controller';
import { DevAuthController } from './dev-auth.controller';

@Module({ controllers: [MeController, DevAuthController] })
export class AuthModule {}
