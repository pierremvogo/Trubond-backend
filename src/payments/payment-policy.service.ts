import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';

import { FeeOperationType, PaymentProvider, Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { PawapayApiService } from './pawapay/pawapay-api.service';
import type {
  PawapayCameroonLimits,
  PawapayOperationLimits,
  PawapayPayoutProvider,
} from './pawapay/pawapay-api.service';

const BPS = 10000n;
const MAX_DB_AMOUNT = 9223372036854775807n;

const OPERATORS = ['MTN_MOMO_CMR', 'ORANGE_CMR'] as const;

const OPERATOR_LABELS: Record<PawapayPayoutProvider, string> = {
  MTN_MOMO_CMR: 'MTN Mobile Money',
  ORANGE_CMR: 'Orange Money',
};

// Les mêmes lectures sont possibles avant une transaction ou dans celle-ci.
type PolicyReader = Pick<Prisma.TransactionClient, 'country' | 'feeSchedule'>;

export interface PaymentPolicyFeeSchedule {
  id: string;
  fixedAmount: bigint;
  rateBps: number;
}

export interface PaymentPolicyTestAmounts {
  countryCode: string;
  currency: string;
  rewardAmount: bigint;
  serviceFeeAmount: bigint;
  totalAmount: bigint;
}

export interface PaymentPolicySnapshot {
  minRewardAmount: bigint;
  serviceFeeSchedule: PaymentPolicyFeeSchedule;
  collectionFeeSchedule: PaymentPolicyFeeSchedule;
  limits: PawapayCameroonLimits;
}

export interface PaymentPolicyQuote {
  currency: 'XAF';
  rewardAmount: bigint;
  serviceFeeAmount: bigint;
  subtotalAmount: bigint;
  providerFeeAmount: bigint;
  totalAmount: bigint;
  collectionFeeScheduleId: string;
  eligibleFundingOperators: PawapayPayoutProvider[];
  eligiblePayoutOperators: PawapayPayoutProvider[];
}

export interface PaymentPolicyCreationQuote extends PaymentPolicyQuote {
  serviceFeeScheduleId: string;
}

// Les réponses destinées à Flutter utilisent des chaînes, jamais des BigInt.
export interface PaymentPolicyRewardRange {
  payoutOperator: PawapayPayoutProvider;
  minRewardAmount: string;
  maxRewardAmount: string;
}

export interface PaymentPolicyOperator {
  operator: PawapayPayoutProvider;
  label: string;
  available: boolean;
  depositMinAmount: string | null;
  depositMaxAmount: string | null;
  payoutMinAmount: string | null;
  payoutMaxAmount: string | null;
  minRewardAmount: string | null;
  maxRewardAmount: string | null;
  rewardRanges: PaymentPolicyRewardRange[];
}

@Injectable()
export class PaymentPolicyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pawapayApi: PawapayApiService,
  ) {}

  // ======================================================
  // VALIDATIONS ET CALCULS MONETAIRES
  // ======================================================

  private assertScope(countryCode: string, currency: string): void {
    if (countryCode !== 'CM' || currency !== 'XAF') {
      throw new BadRequestException({
        code: 'PAWAPAY_COUNTRY_NOT_SUPPORTED',
        message: 'Le financement Mobile Money est limité au Cameroun en XAF.',
      });
    }
  }

  private assertReward(reward: bigint): void {
    if (typeof reward !== 'bigint' || reward <= 0n || reward > MAX_DB_AMOUNT) {
      throw new BadRequestException({
        code: 'INVALID_REWARD_AMOUNT',
        message: 'La récompense doit être un montant XAF entier strictement positif.',
      });
    }
  }

  private assertFeeSchedule(schedule: PaymentPolicyFeeSchedule, collection: boolean): void {
    if (
      !schedule ||
      !schedule.id ||
      typeof schedule.fixedAmount !== 'bigint' ||
      schedule.fixedAmount < 0n ||
      schedule.fixedAmount > MAX_DB_AMOUNT ||
      !Number.isSafeInteger(schedule.rateBps) ||
      schedule.rateBps < 0 ||
      (collection && schedule.rateBps >= 10000)
    ) {
      throw new ConflictException({
        code: 'INVALID_FEE_SCHEDULE',
        message: 'La configuration des frais est invalide.',
      });
    }
  }

  private ceilDiv(value: bigint, divisor: bigint): bigint {
    return (value + divisor - 1n) / divisor;
  }

  private serviceFeeFor(reward: bigint, schedule: PaymentPolicyFeeSchedule): bigint {
    // Formule existante de TestsService.
    return schedule.fixedAmount + this.ceilDiv(reward * BigInt(schedule.rateBps), BPS);
  }

  private totalForSubtotal(subtotal: bigint, schedule: PaymentPolicyFeeSchedule): bigint {
    // Formule existante de PaymentFeeService (frais sur le total débité).
    return this.ceilDiv((subtotal + schedule.fixedAmount) * BPS, BPS - BigInt(schedule.rateBps));
  }

  private isWithin(limit: PawapayOperationLimits | null, amount: bigint): boolean {
    return limit !== null && amount >= BigInt(limit.minAmount) && amount <= BigInt(limit.maxAmount);
  }

  // ======================================================
  // CONFIGURATION ACTIVE (LECTURE SEULE)
  // ======================================================

  async getPawapayLimits(): Promise<PawapayCameroonLimits> {
    // Aucun appel financier POST. Ne dépend pas des permis d'envoi.
    return this.pawapayApi.getCameroonLimits();
  }

  private async readCountryMinimum(
    reader: PolicyReader,
    countryCode: string,
    currency: string,
  ): Promise<bigint> {
    this.assertScope(countryCode, currency);

    const country = await reader.country.findUnique({
      where: { code: countryCode },
      select: {
        enabled: true,
        defaultCurrency: true,
        minRewardAmount: true,
      },
    });

    if (!country || !country.enabled || country.defaultCurrency !== currency) {
      throw new BadRequestException({
        code: 'COUNTRY_PAYMENTS_UNAVAILABLE',
        message: 'Le financement des tests est indisponible dans ce pays.',
      });
    }

    if (
      typeof country.minRewardAmount !== 'bigint' ||
      country.minRewardAmount <= 0n ||
      country.minRewardAmount > MAX_DB_AMOUNT
    ) {
      throw new ConflictException({
        code: 'INVALID_MIN_REWARD',
        message: 'Le montant minimal de récompense est mal configuré.',
      });
    }

    return country.minRewardAmount;
  }

  private async readFeeSchedule(
    reader: PolicyReader,
    countryCode: string,
    currency: string,
    operationType: FeeOperationType,
    provider: PaymentProvider | null,
    now: Date,
  ): Promise<PaymentPolicyFeeSchedule> {
    const schedule = await reader.feeSchedule.findFirst({
      where: {
        countryCode,
        currency,
        operationType,
        provider,
        active: true,
        effectiveFrom: { lte: now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
      },
      orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
      select: { id: true, fixedAmount: true, rateBps: true },
    });

    if (!schedule) {
      throw new ConflictException({
        code: 'FEE_SCHEDULE_UNAVAILABLE',
        message: 'Aucun tarif actif ne permet de calculer ce paiement.',
        operationType,
      });
    }

    this.assertFeeSchedule(schedule, operationType === FeeOperationType.COLLECTION);
    return schedule;
  }

  async getCollectionSchedule(
    countryCode = 'CM',
    currency = 'XAF',
    reader: PolicyReader = this.prisma,
    now = new Date(),
  ): Promise<PaymentPolicyFeeSchedule> {
    this.assertScope(countryCode, currency);
    return this.readFeeSchedule(
      reader,
      countryCode,
      currency,
      FeeOperationType.COLLECTION,
      PaymentProvider.PAWAPAY,
      now,
    );
  }

  async loadPolicy(countryCode = 'CM', currency = 'XAF'): Promise<PaymentPolicySnapshot> {
    this.assertScope(countryCode, currency);

    // Le réseau est consulté hors transaction SQL.
    const limits = await this.getPawapayLimits();
    const now = new Date();

    const [minRewardAmount, serviceFeeSchedule, collectionFeeSchedule] =
      await this.prisma.$transaction(
        async (tx) =>
          Promise.all([
            this.readCountryMinimum(tx, countryCode, currency),
            this.readFeeSchedule(tx, countryCode, currency, FeeOperationType.SERVICE, null, now),
            this.getCollectionSchedule(countryCode, currency, tx, now),
          ]),
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );

    return { minRewardAmount, serviceFeeSchedule, collectionFeeSchedule, limits };
  }

  // ======================================================
  // CALCUL EXACT DES PLAFONDS PAR OPERATEUR DE FINANCEMENT
  // ======================================================

  private rewardRange(
    snapshot: PaymentPolicySnapshot,
    deposit: PawapayOperationLimits,
    payout: PawapayOperationLimits,
    payoutOperator: PawapayPayoutProvider,
  ): PaymentPolicyRewardRange | null {
    const depositMin = BigInt(deposit.minAmount);
    const depositMax = BigInt(deposit.maxAmount);
    const payoutMin = BigInt(payout.minAmount);
    const payoutMax = BigInt(payout.maxAmount);

    const min = (...values: bigint[]) => values.reduce((a, b) => (a < b ? a : b));
    const max = (...values: bigint[]) => values.reduce((a, b) => (a > b ? a : b));

    // La récompense ne peut dépasser le dépôt, car tous les frais sont positifs
    // ou nuls. On tient également compte du plafond SQL bigint.
    const lower = max(snapshot.minRewardAmount, payoutMin, 1n);
    const upper = min(depositMax, payoutMax, MAX_DB_AMOUNT);

    if (lower > upper) return null;

    const total = (reward: bigint): bigint =>
      this.totalForSubtotal(
        reward + this.serviceFeeFor(reward, snapshot.serviceFeeSchedule),
        snapshot.collectionFeeSchedule,
      );

    const cap = min(depositMax, MAX_DB_AMOUNT);

    if (total(lower) > cap || total(upper) < depositMin) return null;

    // Les frais sont monotones, donc le total à débiter l'est également.
    // Recherche entière du plus petit montant atteignant le dépôt minimum.
    let lo = lower;
    let hi = upper;
    while (lo < hi) {
      const mid = (lo + hi) / 2n;
      if (total(mid) >= depositMin) hi = mid;
      else lo = mid + 1n;
    }
    const minimum = lo;

    if (total(minimum) > cap) return null;

    // Recherche entière du plus grand montant respectant le dépôt maximum.
    lo = minimum;
    hi = upper;
    while (lo < hi) {
      const mid = (lo + hi + 1n) / 2n;
      if (total(mid) <= cap) lo = mid;
      else hi = mid - 1n;
    }

    return {
      payoutOperator,
      minRewardAmount: minimum.toString(),
      maxRewardAmount: lo.toString(),
    };
  }

  private operatorPolicies(snapshot: PaymentPolicySnapshot): PaymentPolicyOperator[] {
    this.assertFeeSchedule(snapshot.serviceFeeSchedule, false);
    this.assertFeeSchedule(snapshot.collectionFeeSchedule, true);

    return OPERATORS.map((operator) => {
      const deposit = snapshot.limits[operator].DEPOSIT;
      const payout = snapshot.limits[operator].PAYOUT;
      const rewardRanges: PaymentPolicyRewardRange[] = [];

      if (deposit) {
        // Le bénéficiaire peut choisir un opérateur différent de celui
        // utilisé pour financer le test. Au moins un versement doit être possible.
        for (const payoutOperator of OPERATORS) {
          const payoutLimit = snapshot.limits[payoutOperator].PAYOUT;
          if (!payoutLimit) continue;

          const range = this.rewardRange(snapshot, deposit, payoutLimit, payoutOperator);
          if (range) rewardRanges.push(range);
        }
      }

      let minimum: bigint | null = null;
      let maximum: bigint | null = null;

      for (const range of rewardRanges) {
        const a = BigInt(range.minRewardAmount);
        const b = BigInt(range.maxRewardAmount);
        if (minimum === null || a < minimum) minimum = a;
        if (maximum === null || b > maximum) maximum = b;
      }

      return {
        operator,
        label: OPERATOR_LABELS[operator],
        available: rewardRanges.length > 0,
        depositMinAmount: deposit?.minAmount ?? null,
        depositMaxAmount: deposit?.maxAmount ?? null,
        payoutMinAmount: payout?.minAmount ?? null,
        payoutMaxAmount: payout?.maxAmount ?? null,
        minRewardAmount: minimum?.toString() ?? null,
        maxRewardAmount: maximum?.toString() ?? null,
        rewardRanges,
      };
    });
  }

  async getPolicy(countryCode = 'CM', currency = 'XAF') {
    const snapshot = await this.loadPolicy(countryCode, currency);
    const operators = this.operatorPolicies(snapshot);

    const maximum = operators.reduce<bigint>((value, item) => {
      if (item.maxRewardAmount === null) return value;
      const amount = BigInt(item.maxRewardAmount);
      return amount > value ? amount : value;
    }, 0n);

    return {
      countryCode,
      currency,
      minRewardAmount: snapshot.minRewardAmount.toString(),
      maxRewardAmount: maximum > 0n ? maximum.toString() : null,
      available: operators.some((item) => item.available),
      serviceFee: {
        fixedAmount: snapshot.serviceFeeSchedule.fixedAmount.toString(),
        rateBps: snapshot.serviceFeeSchedule.rateBps,
      },
      collectionFee: {
        fixedAmount: snapshot.collectionFeeSchedule.fixedAmount.toString(),
        rateBps: snapshot.collectionFeeSchedule.rateBps,
      },
      operators,
    };
  }

  // ======================================================
  // DEVIS POUR UN TEST EXISTANT
  // ======================================================

  /**
   * Calcule sans réseau ni écriture SQL à partir de données déjà chargées.
   * Utilisable dans une transaction de réservation.
   * La commission SERVICE du test est conservée, même si le tarif a changé.
   * La vérification des remboursements reste du ressort du service dédié.
   */
  calculateExistingTestQuote(
    test: PaymentPolicyTestAmounts,
    collection: PaymentPolicyFeeSchedule,
    limits: PawapayCameroonLimits,
  ): PaymentPolicyQuote {
    this.assertScope(test.countryCode, test.currency);
    this.assertReward(test.rewardAmount);
    this.assertFeeSchedule(collection, true);

    if (
      typeof test.serviceFeeAmount !== 'bigint' ||
      typeof test.totalAmount !== 'bigint' ||
      test.serviceFeeAmount < 0n ||
      test.totalAmount !== test.rewardAmount + test.serviceFeeAmount ||
      test.totalAmount > MAX_DB_AMOUNT
    ) {
      throw new ConflictException({
        code: 'INVALID_TEST_AMOUNTS',
        message: 'Les montants enregistrés pour ce test sont incohérents.',
      });
    }

    const total = this.totalForSubtotal(test.totalAmount, collection);

    const eligiblePayoutOperators = OPERATORS.filter((operator) =>
      this.isWithin(limits[operator].PAYOUT, test.rewardAmount),
    );

    const eligibleFundingOperators =
      total <= MAX_DB_AMOUNT && eligiblePayoutOperators.length > 0
        ? OPERATORS.filter((operator) => this.isWithin(limits[operator].DEPOSIT, total))
        : [];

    return {
      currency: 'XAF',
      rewardAmount: test.rewardAmount,
      serviceFeeAmount: test.serviceFeeAmount,
      subtotalAmount: test.totalAmount,
      providerFeeAmount: total - test.totalAmount,
      totalAmount: total,
      collectionFeeScheduleId: collection.id,
      eligibleFundingOperators,
      eligiblePayoutOperators,
    };
  }

  async quoteExistingTest(test: PaymentPolicyTestAmounts): Promise<PaymentPolicyQuote> {
    this.assertScope(test.countryCode, test.currency);
    const [collection, limits] = await Promise.all([
      this.getCollectionSchedule(test.countryCode, test.currency),
      this.getPawapayLimits(),
    ]);

    return this.calculateExistingTestQuote(test, collection, limits);
  }

  // ======================================================
  // CREATION DES NOUVEAUX TESTS
  // ======================================================

  async quoteNewTest(
    countryCode: string,
    rewardAmount: bigint,
    currency = 'XAF',
  ): Promise<PaymentPolicyCreationQuote> {
    this.assertScope(countryCode, currency);
    this.assertReward(rewardAmount);

    const snapshot = await this.loadPolicy(countryCode, currency);

    if (rewardAmount < snapshot.minRewardAmount) {
      throw new BadRequestException({
        code: 'REWARD_BELOW_MINIMUM',
        message: `La récompense minimale est de ${snapshot.minRewardAmount} FCFA.`,
        minRewardAmount: snapshot.minRewardAmount.toString(),
      });
    }

    const serviceFeeAmount = this.serviceFeeFor(rewardAmount, snapshot.serviceFeeSchedule);
    const subtotal = rewardAmount + serviceFeeAmount;

    if (subtotal > MAX_DB_AMOUNT) {
      throw new BadRequestException({
        code: 'REWARD_AMOUNT_TOO_HIGH',
        message: 'La récompense dépasse les montants pris en charge.',
      });
    }

    const quote = this.calculateExistingTestQuote(
      {
        countryCode,
        currency,
        rewardAmount,
        serviceFeeAmount,
        totalAmount: subtotal,
      },
      snapshot.collectionFeeSchedule,
      snapshot.limits,
    );

    this.assertFundable(quote);

    return {
      ...quote,
      serviceFeeScheduleId: snapshot.serviceFeeSchedule.id,
    };
  }

  // ======================================================
  // VALIDATIONS AVANT RESERVATION
  // ======================================================

  assertFundable(quote: PaymentPolicyQuote): void {
    if (quote.eligiblePayoutOperators.length === 0) {
      throw new ConflictException({
        code: 'NO_ELIGIBLE_PAYOUT_OPERATOR',
        message: 'Aucun opérateur ne permet actuellement de verser cette récompense.',
        rewardAmount: quote.rewardAmount.toString(),
        currency: quote.currency,
      });
    }

    if (quote.eligibleFundingOperators.length === 0) {
      throw new ConflictException({
        code: 'NO_ELIGIBLE_FUNDING_OPERATOR',
        message:
          'Le montant à débiter, frais compris, dépasse les limites disponibles ou aucun opérateur ne peut le traiter.',
        rewardAmount: quote.rewardAmount.toString(),
        totalAmount: quote.totalAmount.toString(),
        currency: quote.currency,
      });
    }
  }

  assertFundingOperator(quote: PaymentPolicyQuote, operator: PawapayPayoutProvider): void {
    if (!OPERATORS.includes(operator)) {
      throw new BadRequestException({
        code: 'INVALID_MOBILE_MONEY_OPERATOR',
        message: 'Opérateur Mobile Money non pris en charge.',
      });
    }

    this.assertFundable(quote);

    if (!quote.eligibleFundingOperators.includes(operator)) {
      throw new ConflictException({
        code: 'FUNDING_OPERATOR_NOT_ELIGIBLE',
        message: 'Le montant à débiter ne peut pas être traité par cet opérateur.',
        operator,
        rewardAmount: quote.rewardAmount.toString(),
        totalAmount: quote.totalAmount.toString(),
        currency: quote.currency,
        eligibleFundingOperators: quote.eligibleFundingOperators,
      });
    }
  }

  async assertPayoutEligibility(
    operator: PawapayPayoutProvider,
    rewardAmount: bigint,
    currency = 'XAF',
  ): Promise<void> {
    this.assertScope('CM', currency);
    this.assertReward(rewardAmount);

    // Le contrôle de plafond est indépendant du permis financier d'envoi.
    await this.pawapayApi.assertPayoutEligibility(operator, rewardAmount.toString());
  }

  // ======================================================
  // SERIALISATION POUR LES CONTROLEURS
  // ======================================================

  serializeQuote(quote: PaymentPolicyQuote) {
    return {
      currency: quote.currency,
      rewardAmount: quote.rewardAmount.toString(),
      serviceFeeAmount: quote.serviceFeeAmount.toString(),
      subtotalAmount: quote.subtotalAmount.toString(),
      providerFeeAmount: quote.providerFeeAmount.toString(),
      totalAmount: quote.totalAmount.toString(),
      feeScheduleId: quote.collectionFeeScheduleId,
      eligibleFundingOperators: quote.eligibleFundingOperators,
      eligiblePayoutOperators: quote.eligiblePayoutOperators,
    };
  }
}
