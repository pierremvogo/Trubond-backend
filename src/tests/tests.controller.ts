import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';

import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';

import { AccessTokenGuard, CurrentAuth, AuthContext } from '../auth/auth.guard';

import { CreateTestDto } from './dto/create-test.dto';
import { TestsService } from './tests.service';

@ApiTags('Tests')
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller('tests')
export class TestsController {
  constructor(private readonly testsService: TestsService) {}

  @Post()
  @ApiOperation({
    summary: 'Créer un test TRUEBOND',
    description:
      'Crée un test à partir du numéro du destinataire ' +
      'et de la récompense. Les bonnes réponses proviennent ' +
      'des numéros vérifiés de l’initiateur.',
  })
  @ApiBody({ type: CreateTestDto })
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreateTestDto) {
    return this.testsService.create(auth.userId, dto);
  }

  @Get()
  @ApiOperation({
    summary: 'Historique de mes tests envoyés',
  })
  list(@CurrentAuth() auth: AuthContext) {
    return this.testsService.listMine(auth.userId);
  }

  @Get('received')
  @ApiOperation({
    summary: 'Tests reçus et rattachés à mon compte',
  })
  listReceived(@CurrentAuth() auth: AuthContext) {
    return this.testsService.listReceived(auth.userId);
  }

  @Get('payment-policy')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Consulter la politique de financement Mobile Money',
    description:
      'Retourne les frais actifs et les plafonds de récompense par opérateur ' +
      'pour le pays du compte connecté. Les limites sont revérifiées lors ' +
      'de la création et du financement du test.',
  })
  paymentPolicy(@CurrentAuth() auth: AuthContext) {
    return this.testsService.getPaymentPolicy(auth.userId);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Annuler un brouillon non financé',
    description:
      'Annule uniquement un test DRAFT appartenant à l’initiateur, ' +
      'sans opération financière enregistrée. Ne déclenche aucun remboursement.',
  })
  cancel(@CurrentAuth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.testsService.cancelDraft(auth.userId, id);
  }

  @Post(':id/archive')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Retirer un test terminé de mes tests',
    description:
      'Archive uniquement un test définitivement clôturé appartenant ' +
      'à l’initiateur. Les données financières et l’historique du destinataire ' +
      'sont conservés.',
  })
  archive(@CurrentAuth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.testsService.archiveFinished(auth.userId, id);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Détail d’un test autorisé',
  })
  detail(@CurrentAuth() auth: AuthContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.testsService.detail(auth.userId, id);
  }
}
