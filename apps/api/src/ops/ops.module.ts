import { Module } from '@nestjs/common';
import { OpsController } from './ops.controller';
import { OpsService } from './ops.service';
import { WorkflowService } from './workflow.service';

@Module({ controllers: [OpsController], providers: [WorkflowService, OpsService], exports: [WorkflowService] })
export class OpsModule {}
