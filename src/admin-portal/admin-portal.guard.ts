import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  ServiceUnavailableException,
  ForbiddenException,
} from '@nestjs/common';

import { createHash, timingSafeEqual } from 'node:crypto';

import { PrismaService } from '../prisma/prisma.service';
import { PortalRole } from './catalog';

export type PortalActor = {
  id: string;
  displayName: string | null;
  roles: PortalRole[];
};

export type PortalRequest = {
  headers: {
    authorization?: string;
  };
  portalActor: PortalActor;
};

const allowedRoles = new Set<string>(['SUPER_ADMIN', 'SUPPORT', 'FINANCE']);

@Injectable()
export class AdminPortalGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // ==================================================
    // VERIFICATION DE L'ENVIRONNEMENT
    // ==================================================

    if (
      process.env.ADMIN_PORTAL_ENABLED !== 'YES' ||
      process.env.PAWAPAY_ENV?.trim().toUpperCase() !== 'SANDBOX'
    ) {
      throw new ServiceUnavailableException('Portail pilote désactivé hors Sandbox');
    }

    // ==================================================
    // EXTRACTION DES IDENTIFIANTS
    // ==================================================

    const request = context.switchToHttp().getRequest<PortalRequest>();

    const authorization = request.headers.authorization ?? '';

    const match = /^Bearer ([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/.exec(authorization);

    if (!match) {
      throw new UnauthorizedException('Accès administrateur requis');
    }

    const adminId = match[1];
    const secret = match[2];

    if (typeof adminId !== 'string' || typeof secret !== 'string') {
      throw new UnauthorizedException('Identifiants administrateur invalides');
    }

    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

    if (!uuidPattern.test(adminId)) {
      throw new UnauthorizedException('Identifiant administrateur invalide');
    }

    // ==================================================
    // CHARGEMENT DES EMPREINTES AUTORISEES
    // ==================================================

    let keys: Record<string, unknown>;

    try {
      const parsed: unknown = JSON.parse(process.env.ADMIN_PORTAL_CREDENTIALS ?? '');

      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Configuration administrateur invalide');
      }

      keys = parsed as Record<string, unknown>;
    } catch {
      throw new ServiceUnavailableException('Portail administrateur non configuré');
    }

    // ==================================================
    // VERIFICATION CRYPTOGRAPHIQUE DE LA CLE
    // ==================================================

    const expected = Object.prototype.hasOwnProperty.call(keys, adminId)
      ? keys[adminId]
      : undefined;

    const expectedHash =
      typeof expected === 'string' && /^[a-f0-9]{64}$/.test(expected) ? expected : null;

    const receivedDigest = createHash('sha256').update(secret).digest();

    const expectedDigest = Buffer.from(expectedHash ?? '0'.repeat(64), 'hex');

    const matches = timingSafeEqual(receivedDigest, expectedDigest);

    if (!matches || expectedHash === null) {
      throw new UnauthorizedException('Identifiants invalides');
    }

    // ==================================================
    // VERIFICATION DU COMPTE EN BASE
    // ==================================================

    const admin = await this.prisma.adminUser.findUnique({
      where: {
        id: adminId,
      },

      select: {
        id: true,
        displayName: true,
        status: true,

        roles: {
          select: {
            role: {
              select: {
                name: true,
              },
            },
          },
        },
      },
    });

    if (!admin || admin.status !== 'ACTIVE') {
      throw new UnauthorizedException('Compte administrateur inactif ou non autorisé');
    }

    // ==================================================
    // VERIFICATION DES ROLES
    // ==================================================

    const roles: PortalRole[] = admin.roles
      .map((assignment) => assignment.role.name)
      .filter((role): role is PortalRole => allowedRoles.has(role));

    if (roles.length === 0) {
      throw new ForbiddenException('Aucun rôle portail attribué');
    }

    // ==================================================
    // CONTEXTE ADMINISTRATEUR AUTHENTIFIE
    // ==================================================

    request.portalActor = {
      id: admin.id,
      displayName: admin.displayName,
      roles,
    };

    return true;
  }
}
