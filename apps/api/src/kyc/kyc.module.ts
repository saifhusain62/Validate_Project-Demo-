import { Module } from '@nestjs/common';
import { KycController, PoliceController } from './kyc.controller';
import { KycService } from './kyc.service';

@Module({ controllers: [KycController, PoliceController], providers: [KycService] })
export class KycModule {}
