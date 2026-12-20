import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { IsIn, IsString, Matches, ValidateIf } from 'class-validator';

export class CreatePawapayDepositDto {
  @ApiProperty({
    enum: ['MTN_MOMO_CMR', 'ORANGE_CMR'],
    example: 'MTN_MOMO_CMR',
  })
  @IsString()
  @IsIn(['MTN_MOMO_CMR', 'ORANGE_CMR'])
  correspondent!: 'MTN_MOMO_CMR' | 'ORANGE_CMR';

  @ApiProperty({
    description: 'Numéro Mobile Money camerounais au format 2376XXXXXXXX',
    example: '2376XXXXXXXX',
  })
  @IsString()
  @Matches(/^2376\d{8}$/, {
    message: 'Le numéro doit être au format 2376XXXXXXXX',
  })
  phoneNumber!: string;

  @ApiPropertyOptional({
    type: String,
    example: '102000',
    description:
      'Total XAF entier issu du devis et confirmé par le client, frais compris. ' +
      'Si fourni, toute différence avec le total recalculé interdit la réservation.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Matches(/^[1-9][0-9]{0,18}$/, {
    message: 'Le total confirmé doit être un entier XAF strictement positif',
  })
  expectedTotalAmount?: string;
}
