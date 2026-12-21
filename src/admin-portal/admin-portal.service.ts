import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

import { CATALOG, Section } from './catalog';

import { PortalActor } from './admin-portal.guard';

type Row = Record<string, unknown>;

@Injectable()
export class AdminPortalService {
  constructor(private readonly prisma: PrismaService) {}

  // ======================================================
  // RUBRIQUES AUTORISEES
  // ======================================================

  sections(actor: PortalActor): Section[] {
    return (Object.keys(CATALOG) as Section[]).filter((key) =>
      CATALOG[key].roles.some((role) => actor.roles.includes(role)),
    );
  }

  // ======================================================
  // CONTROLE DES PERMISSIONS
  // ======================================================

  private section(actor: PortalActor, key: string): Section {
    if (!Object.prototype.hasOwnProperty.call(CATALOG, key)) {
      throw new NotFoundException('Rubrique inconnue');
    }

    const section = key as Section;

    if (!this.sections(actor).includes(section)) {
      throw new ForbiddenException('Accès interdit');
    }

    return section;
  }

  // ======================================================
  // JOURNAL D'AUDIT
  // ======================================================

  private async audit(
    actor: PortalActor,
    action: string,
    targetType: string,
    targetId?: string,
  ): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        actorType: 'ADMIN',
        adminUserId: actor.id,
        action,
        targetType,
        targetId: targetId ?? null,
      },
    });
  }

  // ======================================================
  // LISTE PAGINEE DES ENREGISTREMENTS
  // ======================================================

  async list(actor: PortalActor, key: string, pageText = '1', q = '', status = '') {
    const section = this.section(actor, key);

    const cfg = CATALOG[section];

    const page = Number(pageText);

    if (
      typeof pageText !== 'string' ||
      !Number.isInteger(page) ||
      page < 1 ||
      page > 100000 ||
      typeof q !== 'string' ||
      q.length > 120 ||
      typeof status !== 'string' ||
      status.length > 80
    ) {
      throw new BadRequestException('Filtres invalides');
    }

    // Les noms de tables et de colonnes proviennent
    // exclusivement du catalogue interne autorisé.

    const table = Prisma.raw(`"${cfg.table}"`);

    const fields = Prisma.raw(cfg.fields.map((field) => `"${field}"`).join(','));

    const predicates: Prisma.Sql[] = [];

    // ====================================================
    // RECHERCHE
    // ====================================================

    if (q.trim()) {
      const searchValue = q.trim();

      const searchConditions = cfg.search.map(
        (field) =>
          Prisma.sql`
            strpos(
              lower(
                ${Prisma.raw(`"${field}"`)}::text
              ),
              lower(${searchValue})
            ) > 0
          `,
      );

      predicates.push(
        Prisma.sql`
          (${Prisma.join(searchConditions, ' OR ')})
        `,
      );
    }

    // ====================================================
    // FILTRAGE PAR STATUT
    // ====================================================

    if (status) {
      if (!cfg.status) {
        throw new BadRequestException('Filtre statut indisponible');
      }

      predicates.push(
        Prisma.sql`
          ${Prisma.raw(`"${cfg.status}"`)}::text
          = ${status}
        `,
      );
    }

    const where = predicates.length
      ? Prisma.sql`
          WHERE ${Prisma.join(predicates, ' AND ')}
        `
      : Prisma.empty;

    // ====================================================
    // TRI ET PAGINATION
    // ====================================================

    const sort = Prisma.raw(`"${cfg.sort}"`);

    const primaryKey = Prisma.raw(section === 'countries' ? '"code"' : '"id"');

    const pageSize = 25;

    const offset = (page - 1) * pageSize;

    // ====================================================
    // EXECUTION DES REQUETES
    // ====================================================

    const [rows, counts] = await this.prisma.$transaction(
      [
        this.prisma.$queryRaw<Row[]>(
          Prisma.sql`
              SELECT ${fields}
              FROM ${table}
              ${where}
              ORDER BY
                ${sort} DESC,
                ${primaryKey} DESC
              LIMIT ${pageSize}
              OFFSET ${offset}
            `,
        ),

        this.prisma.$queryRaw<{ count: bigint }[]>(
          Prisma.sql`
              SELECT count(*) AS count
              FROM ${table}
              ${where}
            `,
        ),
      ],
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      },
    );

    const countRow = counts[0];

    if (!countRow) {
      throw new InternalServerErrorException(
        'Impossible de déterminer le nombre d’enregistrements',
      );
    }

    const total = Number(countRow.count);

    await this.audit(actor, 'PORTAL_LIST', section);

    return {
      rows: this.json(rows),
      page,
      pageSize,
      total,
    };
  }

  // ======================================================
  // TABLEAU DE BORD
  // ======================================================

  async dashboard(actor: PortalActor) {
    const permitted = this.sections(actor);

    const groups: Record<string, unknown> = {};

    const tracked: Section[] = [
      'users',
      'tests',
      'payments',
      'payouts',
      'refunds',
      'claims',
      'tickets',
    ];

    // ====================================================
    // STATISTIQUES PAR STATUT
    // ====================================================

    await Promise.all(
      tracked
        .filter((key) => permitted.includes(key))
        .map(async (key) => {
          const cfg = CATALOG[key];

          const table = Prisma.raw(`"${cfg.table}"`);

          groups[key] = await this.prisma.$queryRaw(
            Prisma.sql`
                SELECT
                  status::text AS status,
                  count(*)::int AS count
                FROM ${table}
                GROUP BY status
                ORDER BY status
              `,
          );
        }),
    );

    // ====================================================
    // STATISTIQUES FINANCIERES
    // ====================================================

    const amounts: Record<string, unknown> = {};

    const financialSections = ['payments', 'payouts', 'refunds'] as const;

    await Promise.all(
      financialSections
        .filter((key) => permitted.includes(key))
        .map(async (key) => {
          const amount = Prisma.raw(key === 'payouts' ? 'amount_net' : 'amount');

          const table = Prisma.raw(`"${CATALOG[key].table}"`);

          amounts[key] = await this.prisma.$queryRaw(
            Prisma.sql`
                SELECT
                  currency,
                  sum(${amount})::text AS amount
                FROM ${table}
                WHERE status::text = 'SUCCEEDED'
                GROUP BY currency
                ORDER BY currency
              `,
          );
        }),
    );

    await this.audit(actor, 'PORTAL_DASHBOARD', 'dashboard');

    return {
      groups,
      amounts,
      generatedAt: new Date().toISOString(),
    };
  }

  // ======================================================
  // PRISE EN CHARGE D'UN TICKET SUPPORT
  // ======================================================

  async claimTicket(actor: PortalActor, id: string): Promise<{ ok: boolean }> {
    this.section(actor, 'tickets');

    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (!uuidPattern.test(id)) {
      throw new BadRequestException('Identifiant invalide');
    }

    return this.prisma.$transaction(async (tx) => {
      const result = await tx.supportTicket.updateMany({
        where: {
          id,

          assignedAdminId: null,

          status: {
            in: ['OPEN', 'PENDING_USER', 'PENDING_INTERNAL'],
          },
        },

        data: {
          assignedAdminId: actor.id,
        },
      });

      if (result.count !== 1) {
        throw new ConflictException('Ticket déjà attribué, indisponible ou clôturé');
      }

      // Une attribution et son audit sont enregistrés
      // dans la même transaction.

      await tx.auditLog.create({
        data: {
          actorType: 'ADMIN',
          adminUserId: actor.id,
          action: 'PORTAL_CLAIM_TICKET',
          targetType: 'tickets',
          targetId: id,
        },
      });

      return {
        ok: true,
      };
    });
  }

  // ======================================================
  // SERIALISATION DES VALEURS BIGINT
  // ======================================================

  private json<T>(data: T): unknown {
    return JSON.parse(
      JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value)),
    );
  }
}
