import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Prisma, TestActorType, TestStatus, UserStatus } from '@prisma/client';

import { randomBytes } from 'node:crypto';

import { PrismaService } from '../prisma/prisma.service';
import { PaymentPolicyService } from '../payments/payment-policy.service';
import { TestPhoneSecurity } from './test-phone-security.service';
import { CreateTestDto } from './dto/create-test.dto';

@Injectable()
export class TestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly phoneSecurity: TestPhoneSecurity,
    private readonly paymentPolicy: PaymentPolicyService,
  ) {}

  private readonly selectFields = {
    id: true,
    publicCode: true,
    recipientPhoneEnc: true,
    initiatorId: true,
    status: true,
    currency: true,
    rewardAmount: true,
    serviceFeeAmount: true,
    totalAmount: true,
    createdAt: true,
    sentAt: true,
    expiresAt: true,
    completedAt: true,
  } as const;

  private serialize(
    test: {
      id: string;
      publicCode: string;
      initiatorId: string;
      recipientPhoneEnc: string | null;
      status: string;
      currency: string;
      rewardAmount: bigint;
      serviceFeeAmount: bigint;
      totalAmount: bigint;
      createdAt: Date;
      sentAt: Date | null;
      expiresAt: Date | null;
      completedAt: Date | null;
    },
    userId: string,
    refundedAmount: bigint = 0n,
    refundReason: string | null = null,
  ) {
    const isInitiator = test.initiatorId === userId;

    return {
      id: test.id,
      publicCode: test.publicCode,

      recipientPhone:
        isInitiator && test.recipientPhoneEnc
          ? this.phoneSecurity.decrypt(test.recipientPhoneEnc)
          : null,

      status: test.status,
      currency: test.currency,
      rewardAmount: test.rewardAmount.toString(),
      serviceFeeAmount: test.serviceFeeAmount.toString(),
      totalAmount: test.totalAmount.toString(),
      refundedAmount: refundedAmount.toString(),
      refundReason: test.status === TestStatus.REFUNDED ? refundReason : null,
      createdAt: test.createdAt.toISOString(),
      sentAt: test.sentAt?.toISOString() ?? null,
      expiresAt: test.expiresAt?.toISOString() ?? null,
      completedAt: test.completedAt?.toISOString() ?? null,
    };
  }

  /**
   * Ne comptabilise que les remboursements effectivement confirmés.
   * Une seule agrégation est effectuée pour tous les tests de la liste.
   */
  private async refundedAmountsByTest(testIds: string[]): Promise<Map<string, bigint>> {
    if (testIds.length === 0) return new Map<string, bigint>();

    const confirmed = await this.prisma.refund.groupBy({
      by: ['testId'],
      where: {
        testId: { in: testIds },
        status: 'SUCCEEDED',
        confirmedAt: { not: null },
      },
      _sum: { amount: true },
    });

    return new Map(confirmed.map((entry) => [entry.testId, entry._sum.amount ?? 0n]));
  }

  /** Motif du dernier remboursement confirmé de chaque test. */
  private async confirmedRefundReasonsByTest(testIds: string[]): Promise<Map<string, string>> {
    if (testIds.length === 0) return new Map<string, string>();

    const refunds = await this.prisma.refund.findMany({
      where: {
        testId: { in: testIds },
        status: 'SUCCEEDED',
        confirmedAt: { not: null },
      },
      select: { testId: true, reason: true },
      orderBy: [{ confirmedAt: 'desc' }, { createdAt: 'desc' }],
    });

    const reasons = new Map<string, string>();
    for (const refund of refunds) {
      if (!reasons.has(refund.testId)) {
        reasons.set(refund.testId, refund.reason);
      }
    }
    return reasons;
  }

  /**
   * Politique de financement destinée au formulaire de création.
   * Le pays provient du compte authentifié, jamais des données du client.
   */
  async getPaymentPolicy(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { status: true, countryCode: true },
    });

    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException('Compte non autorisé');
    }

    return this.paymentPolicy.getPolicy(user.countryCode, 'XAF');
  }

  private parseRewardAmount(value: unknown): bigint {
    // Ne jamais convertir un nombre flottant ou un entier JS imprécis en BigInt.
    if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) {
      return BigInt(value);
    }

    if (typeof value === 'string' && /^[0-9]{1,19}$/.test(value)) {
      const reward = BigInt(value);
      if (reward > 0n) return reward;
    }

    throw new BadRequestException({
      code: 'INVALID_REWARD_AMOUNT',
      message: 'La récompense doit être un entier XAF strictement positif.',
    });
  }

  async create(userId: string, dto: CreateTestDto) {
    const initiator = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        status: true,
        countryCode: true,
        phoneHmac: true,
        phoneVerifiedAt: true,
      },
    });

    if (!initiator || initiator.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException('Compte non autorisé');
    }

    if (initiator.countryCode !== 'CM') {
      throw new BadRequestException('Le financement Mobile Money est limité au Cameroun en XAF.');
    }

    const reward = this.parseRewardAmount(dto.rewardXaf);

    const recipientPhone = this.phoneSecurity.normalize(dto.recipientPhone);

    const recipientPhoneHmac = this.phoneSecurity.hmac(recipientPhone);

    const recipientPhoneEnc = this.phoneSecurity.encrypt(recipientPhone);

    // Le numéro principal compte parmi les trois numéros.
    const verifiedPhones = await this.prisma.userPhone.findMany({
      where: {
        userId,
        verifiedAt: { not: null },
      },
      select: {
        phoneHmac: true,
      },
    });

    const expectedPhoneHmacs = new Set(verifiedPhones.map((phone) => phone.phoneHmac));

    if (initiator.phoneVerifiedAt) {
      expectedPhoneHmacs.add(initiator.phoneHmac);
    }

    if (expectedPhoneHmacs.size < 1 || expectedPhoneHmacs.size > 3) {
      throw new BadRequestException('Vous devez avoir entre 1 et 3 numéros vérifiés');
    }

    if (expectedPhoneHmacs.has(recipientPhoneHmac)) {
      throw new BadRequestException(
        'Vous ne pouvez pas vous envoyer un test sur un de vos numéros',
      );
    }

    // Validation des limites pawaPay avant toute création en base.
    // Le service central vérifie le pays, le minimum de récompense,
    // les tarifs actifs et la présence d'au moins un opérateur de financement
    // et d'au moins un opérateur de versement compatible.
    // Le réseau est consulté AVANT la transaction d'écriture du test.
    const quote = await this.paymentPolicy.quoteNewTest(initiator.countryCode, reward, 'XAF');

    // IMPORTANT : la colonne tests.total_amount contient le sous-total
    // récompense + commission SERVICE. Les frais COLLECTION du prestataire
    // sont ajoutés seulement lors du financement, et non stockés ici.
    const serviceFee = quote.serviceFeeAmount;
    const total = quote.subtotalAmount;

    // Code public aléatoire, distinct de l'UUID interne.
    const publicCode = `TB-${randomBytes(12).toString('hex').toUpperCase()}`;

    const test = await this.prisma.$transaction(
      async (tx) => {
        const created = await tx.test.create({
          data: {
            publicCode,
            initiatorId: userId,
            recipientPhoneHmac,
            recipientPhoneEnc,
            status: TestStatus.DRAFT,
            currency: 'XAF',
            rewardAmount: reward,
            serviceFeeAmount: serviceFee,
            totalAmount: total,
            feeScheduleId: quote.serviceFeeScheduleId,

            expectedPhones: {
              create: [...expectedPhoneHmacs].map((phoneHmac) => ({ phoneHmac })),
            },

            events: {
              create: {
                fromStatus: null,
                toStatus: TestStatus.DRAFT,
                actorType: TestActorType.USER,
                actorId: userId,
                source: 'tests.create',
                reason: 'Test créé par l’initiateur',
              },
            },
          },
          select: this.selectFields,
        });

        return created;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );

    return this.serialize(test, userId);
  }

  /**
   * Annule uniquement un brouillon appartenant à son initiateur,
   * sans paiement, versement ou remboursement déjà enregistré.
   *
   * Le verrou doit rester identique à celui de reserveDeposit :
   * la vérification du statut intervient APRÈS acquisition du verrou.
   */
  async cancelDraft(userId: string, testId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`
          SELECT pg_advisory_xact_lock(
            hashtext(${testId}::text)
          )
        `;

        const test = await tx.test.findFirst({
          where: { id: testId, initiatorId: userId },
          select: { id: true, status: true, archivedAt: true },
        });

        if (!test) {
          throw new NotFoundException('Test introuvable');
        }

        if (test.status === TestStatus.CANCELLED && test.archivedAt === null) {
          // Une répétition de l'appel ne crée pas un second événement.
          return { id: test.id, status: TestStatus.CANCELLED };
        }

        if (test.status !== TestStatus.DRAFT || test.archivedAt !== null) {
          throw new ConflictException({
            code: 'TEST_NOT_CANCELLABLE',
            message: 'Seul un test nouvellement créé et non financé peut être annulé.',
          });
        }

        // Même un ancien paiement échoué interdit cette annulation simple.
        // Les cas ayant un historique financier suivent leur propre traitement.
        const [payment, payout, refund] = await Promise.all([
          tx.payment.findFirst({ where: { testId }, select: { id: true } }),
          tx.payout.findFirst({ where: { testId }, select: { id: true } }),
          tx.refund.findFirst({ where: { testId }, select: { id: true } }),
        ]);

        if (payment || payout || refund) {
          throw new ConflictException({
            code: 'TEST_HAS_FINANCIAL_HISTORY',
            message: 'Ce test possède déjà une opération financière et ne peut pas être annulé.',
          });
        }

        const updated = await tx.test.updateMany({
          where: {
            id: test.id,
            initiatorId: userId,
            status: TestStatus.DRAFT,
            archivedAt: null,
          },
          data: {
            status: TestStatus.CANCELLED,
            completedAt: new Date(),
            version: { increment: 1 },
          },
        });

        if (updated.count !== 1) {
          throw new ConflictException({
            code: 'TEST_NOT_CANCELLABLE',
            message: 'Le statut du test a changé. Actualisez votre liste.',
          });
        }

        await tx.testEvent.create({
          data: {
            testId: test.id,
            fromStatus: TestStatus.DRAFT,
            toStatus: TestStatus.CANCELLED,
            actorType: TestActorType.USER,
            actorId: userId,
            source: 'tests.cancel',
            reason: 'Brouillon non financé annulé par l’initiateur',
          },
        });

        return { id: test.id, status: TestStatus.CANCELLED };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  /**
   * Retire un test clôturé de la liste de son initiateur.
   * Aucun DELETE ni changement de statut financier.
   */
  async archiveFinished(userId: string, testId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`
          SELECT pg_advisory_xact_lock(
            hashtext(${testId}::text)
          )
        `;

        const test = await tx.test.findFirst({
          where: { id: testId, initiatorId: userId },
          select: { id: true, status: true, archivedAt: true },
        });

        if (!test) {
          throw new NotFoundException('Test introuvable');
        }

        // SUCCESS, FAILURE et EXPIRED ne sont pas des états clôturés :
        // une récompense ou un remboursement peut encore être attendu.
        const terminalStatuses: TestStatus[] = [
          TestStatus.COMPLETED,
          TestStatus.REFUNDED,
          TestStatus.CANCELLED,
        ];

        if (!terminalStatuses.includes(test.status)) {
          throw new ConflictException({
            code: 'TEST_NOT_ARCHIVABLE',
            message: 'Seul un test définitivement terminé peut être retiré de la liste.',
          });
        }

        if (test.archivedAt !== null) {
          return {
            id: test.id,
            status: test.status,
            archived: true,
            archivedAt: test.archivedAt.toISOString(),
          };
        }

        // Protection supplémentaire pour les dossiers historiques
        // dont un statut terminal serait incohérent avec une opération active.
        const [payment, payout, refund] = await Promise.all([
          tx.payment.findFirst({
            where: {
              testId,
              status: { in: ['CREATED', 'PENDING', 'REQUIRES_REVIEW'] },
            },
            select: { id: true },
          }),
          tx.payout.findFirst({
            where: {
              testId,
              status: { in: ['CREATED', 'PENDING', 'REQUIRES_REVIEW'] },
            },
            select: { id: true },
          }),
          tx.refund.findFirst({
            where: {
              testId,
              status: { in: ['CREATED', 'PENDING', 'REQUIRES_REVIEW'] },
            },
            select: { id: true },
          }),
        ]);

        if (payment || payout || refund) {
          throw new ConflictException({
            code: 'TEST_HAS_ACTIVE_FINANCIAL_OPERATION',
            message: 'Une opération financière doit encore être vérifiée.',
          });
        }

        const now = new Date();
        const updated = await tx.test.updateMany({
          where: {
            id: test.id,
            initiatorId: userId,
            status: test.status,
            archivedAt: null,
          },
          data: { archivedAt: now, version: { increment: 1 } },
        });

        if (updated.count !== 1) {
          throw new ConflictException({
            code: 'TEST_NOT_ARCHIVABLE',
            message: 'Le statut du test a changé. Actualisez votre liste.',
          });
        }

        return {
          id: test.id,
          status: test.status,
          archived: true,
          archivedAt: now.toISOString(),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async listMine(userId: string) {
    const tests = await this.prisma.test.findMany({
      where: { initiatorId: userId, archivedAt: null },
      select: this.selectFields,
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const ids = tests.map((test) => test.id);
    const [refunded, reasons] = await Promise.all([
      this.refundedAmountsByTest(ids),
      this.confirmedRefundReasonsByTest(ids),
    ]);
    return tests.map((test) =>
      this.serialize(test, userId, refunded.get(test.id) ?? 0n, reasons.get(test.id) ?? null),
    );
  }

  async listReceived(userId: string) {
    const tests = await this.prisma.test.findMany({
      // archivedAt masque uniquement le test dans la liste de son initiateur.
      // Le destinataire conserve son historique, même après cet archivage.
      where: {
        recipientUserId: userId,
        OR: [
          { archivedAt: null },
          {
            status: {
              in: [TestStatus.COMPLETED, TestStatus.REFUNDED, TestStatus.CANCELLED],
            },
          },
        ],
      },
      select: this.selectFields,
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const ids = tests.map((test) => test.id);
    const [refunded, reasons] = await Promise.all([
      this.refundedAmountsByTest(ids),
      this.confirmedRefundReasonsByTest(ids),
    ]);
    return tests.map((test) =>
      this.serialize(test, userId, refunded.get(test.id) ?? 0n, reasons.get(test.id) ?? null),
    );
  }

  async detail(userId: string, id: string) {
    const test = await this.prisma.test.findFirst({
      where: {
        id,
        OR: [{ initiatorId: userId }, { recipientUserId: userId }],
      },
      select: this.selectFields,
    });

    if (!test) {
      throw new NotFoundException('Test introuvable');
    }

    const [refunded, reasons] = await Promise.all([
      this.refundedAmountsByTest([test.id]),
      this.confirmedRefundReasonsByTest([test.id]),
    ]);
    return this.serialize(test, userId, refunded.get(test.id) ?? 0n, reasons.get(test.id) ?? null);
  }
}
