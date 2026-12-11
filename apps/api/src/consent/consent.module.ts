import { Module } from '@nestjs/common';
import { ConsentController } from './consent.controller';
import { ConsentService } from './consent.service';
import { OpsModule } from '../ops/ops.module';

@Module({ imports: [OpsModule], controllers: [ConsentController], providers: [ConsentService] })
export class ConsentModule {}
