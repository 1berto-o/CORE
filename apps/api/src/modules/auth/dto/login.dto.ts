import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'admin@core.local' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'CoreAdmin!2024' })
  @IsString()
  @MinLength(8)
  password!: string;
}
