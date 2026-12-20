import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { PawapayApiService } from './pawapay-api.service';

@Module({
  imports: [ConfigModule],

  providers: [PawapayApiService],

  exports: [PawapayApiService],
})
export class PawapayApiModule {}
