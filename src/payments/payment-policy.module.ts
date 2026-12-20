import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module';
import { PawapayApiModule } from './pawapay/pawapay-api.module';
import { PaymentPolicyService } from './payment-policy.service';

@Module({
  imports: [PrismaModule, PawapayApiModule],

  providers: [PaymentPolicyService],

  exports: [PaymentPolicyService],
})
export class PaymentPolicyModule {}
