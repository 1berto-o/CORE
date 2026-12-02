import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@core/contracts';
import { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { RequireModule } from '../../common/decorators/require-module.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { AuthContext } from '../auth/auth.types';
import {
  CreateBankStatementDto,
  CreateCostCenterDto,
  CreateFinanceAccountDto,
  CreateFinanceCategoryDto,
  CreateSettlementDto,
  CreateTransferDto,
  MatchStatementDto,
  ReverseSettlementDto,
  UpdateFinanceAccountDto,
} from './dto/finance.dto';
import { FinanceService } from './finance.service';
import { FinanceRecognitionService } from './finance-recognition.service';

@ApiTags('finance')
@ApiCookieAuth()
@RequireModule('FINANCE')
@Controller()
export class FinanceController {
  constructor(
    private readonly service: FinanceService,
    private readonly recognition: FinanceRecognitionService,
  ) {}

  @Get('finance/dashboard') @RequirePermissions(PERMISSIONS.FINANCE_DASHBOARD_READ)
  dashboard(@CurrentUser() u: AuthContext) { return this.service.dashboard(u); }

  @Get('finance/aging/receivables') @RequirePermissions(PERMISSIONS.FINANCE_REPORTS_READ)
  agingRecv(@CurrentUser() u: AuthContext) { return this.service.aging(u, 'receivable'); }

  @Get('finance/aging/payables') @RequirePermissions(PERMISSIONS.FINANCE_REPORTS_READ)
  agingPay(@CurrentUser() u: AuthContext) { return this.service.aging(u, 'payable'); }

  @Get('finance-accounts') @RequirePermissions(PERMISSIONS.FINANCE_ACCOUNTS_READ)
  listAccounts(@CurrentUser() u: AuthContext) { return this.service.listAccounts(u); }

  @Post('finance-accounts') @RequirePermissions(PERMISSIONS.FINANCE_ACCOUNTS_MANAGE)
  createAccount(@CurrentUser() u: AuthContext, @Body() dto: CreateFinanceAccountDto, @Req() req: Request & { id?: string }) {
    return this.service.createAccount(u, dto, req.id);
  }

  @Patch('finance-accounts/:id') @RequirePermissions(PERMISSIONS.FINANCE_ACCOUNTS_MANAGE)
  updateAccount(@CurrentUser() u: AuthContext, @Param('id') id: string, @Body() dto: UpdateFinanceAccountDto, @Req() req: Request & { id?: string }) {
    return this.service.updateAccount(u, id, dto, req.id);
  }

  @Get('finance-categories') @RequirePermissions(PERMISSIONS.FINANCE_CATEGORIES_MANAGE)
  listCategories(@CurrentUser() u: AuthContext) { return this.service.listCategories(u); }

  @Post('finance-categories') @RequirePermissions(PERMISSIONS.FINANCE_CATEGORIES_MANAGE)
  createCategory(@CurrentUser() u: AuthContext, @Body() dto: CreateFinanceCategoryDto, @Req() req: Request & { id?: string }) {
    return this.service.createCategory(u, dto, req.id);
  }

  @Get('cost-centers') @RequirePermissions(PERMISSIONS.COST_CENTERS_MANAGE)
  listCostCenters(@CurrentUser() u: AuthContext) { return this.service.listCostCenters(u); }

  @Post('cost-centers') @RequirePermissions(PERMISSIONS.COST_CENTERS_MANAGE)
  createCostCenter(@CurrentUser() u: AuthContext, @Body() dto: CreateCostCenterDto, @Req() req: Request & { id?: string }) {
    return this.service.createCostCenter(u, dto, req.id);
  }

  @Get('payables') @RequirePermissions(PERMISSIONS.PAYABLE_READ)
  listPayables(@CurrentUser() u: AuthContext, @Query() q: PaginationQueryDto & { status?: string }) {
    return this.service.listPayables(u, q);
  }

  @Get('payables/:id') @RequirePermissions(PERMISSIONS.PAYABLE_READ)
  getPayable(@CurrentUser() u: AuthContext, @Param('id') id: string) { return this.service.getPayable(u, id); }

  @Get('receivables') @RequirePermissions(PERMISSIONS.RECEIVABLE_READ)
  listReceivables(@CurrentUser() u: AuthContext, @Query() q: PaginationQueryDto & { status?: string }) {
    return this.service.listReceivables(u, q);
  }

  @Get('receivables/:id') @RequirePermissions(PERMISSIONS.RECEIVABLE_READ)
  getReceivable(@CurrentUser() u: AuthContext, @Param('id') id: string) { return this.service.getReceivable(u, id); }

  @Get('finance-settlements') @RequirePermissions(PERMISSIONS.PAYABLE_READ)
  listSettlements(@CurrentUser() u: AuthContext) { return this.service.listSettlements(u); }

  @Get('finance-settlements/:id') @RequirePermissions(PERMISSIONS.PAYABLE_READ)
  getSettlement(@CurrentUser() u: AuthContext, @Param('id') id: string) { return this.service.getSettlement(u, id); }

  @Post('finance-settlements/payments') @RequirePermissions(PERMISSIONS.PAYABLE_PAY)
  createPayment(@CurrentUser() u: AuthContext, @Body() dto: CreateSettlementDto, @Req() req: Request & { id?: string }) {
    if (dto.kind !== 'PAYMENT' && dto.kind !== 'ADVANCE_PAYMENT') {
      throw new BadRequestException('Use /finance-settlements/receipts for receipts');
    }
    return this.service.createSettlement(u, dto, req.id);
  }

  @Post('finance-settlements/receipts') @RequirePermissions(PERMISSIONS.RECEIVABLE_RECEIVE)
  createReceipt(@CurrentUser() u: AuthContext, @Body() dto: CreateSettlementDto, @Req() req: Request & { id?: string }) {
    if (dto.kind !== 'RECEIPT' && dto.kind !== 'ADVANCE_RECEIPT') {
      throw new BadRequestException('Use /finance-settlements/payments for payments');
    }
    return this.service.createSettlement(u, dto, req.id);
  }

  /** Org admins with PAYABLE_PAY; receipts also require RECEIVABLE_RECEIVE */
  @Post('finance-settlements') @RequirePermissions(PERMISSIONS.PAYABLE_PAY)
  createSettlement(@CurrentUser() u: AuthContext, @Body() dto: CreateSettlementDto, @Req() req: Request & { id?: string }) {
    if (dto.kind === 'RECEIPT' || dto.kind === 'ADVANCE_RECEIPT') {
      if (!u.permissions.includes(PERMISSIONS.RECEIVABLE_RECEIVE)) {
        throw new ForbiddenException('Missing permissions: receivables.receive');
      }
    }
    return this.service.createSettlement(u, dto, req.id);
  }

  @Post('finance-settlements/:id/reverse') @RequirePermissions(PERMISSIONS.FINANCE_REVERSAL)
  reverse(@CurrentUser() u: AuthContext, @Param('id') id: string, @Body() dto: ReverseSettlementDto, @Req() req: Request & { id?: string }) {
    return this.service.reverseSettlement(u, id, dto, req.id);
  }

  @Get('finance-transfers') @RequirePermissions(PERMISSIONS.FINANCE_TRANSFERS_MANAGE)
  listTransfers(@CurrentUser() u: AuthContext) { return this.service.listTransfers(u); }

  @Post('finance-transfers') @RequirePermissions(PERMISSIONS.FINANCE_TRANSFERS_MANAGE)
  transfer(@CurrentUser() u: AuthContext, @Body() dto: CreateTransferDto, @Req() req: Request & { id?: string }) {
    return this.service.transfer(u, dto, req.id);
  }

  @Get('finance-movements') @RequirePermissions(PERMISSIONS.FINANCE_LEDGER_READ)
  movements(@CurrentUser() u: AuthContext, @Query() q: PaginationQueryDto & { accountId?: string }) {
    return this.service.listMovements(u, q);
  }

  @Get('bank-statements') @RequirePermissions(PERMISSIONS.FINANCE_RECONCILE)
  listStatements(@CurrentUser() u: AuthContext) { return this.service.listStatementLines(u); }

  @Post('bank-statements') @RequirePermissions(PERMISSIONS.FINANCE_RECONCILE)
  createStatement(@CurrentUser() u: AuthContext, @Body() dto: CreateBankStatementDto, @Req() req: Request & { id?: string }) {
    return this.service.createStatementLine(u, dto, req.id);
  }

  @Post('bank-statements/:id/match') @RequirePermissions(PERMISSIONS.FINANCE_RECONCILE)
  match(@CurrentUser() u: AuthContext, @Param('id') id: string, @Body() dto: MatchStatementDto, @Req() req: Request & { id?: string }) {
    return this.service.matchStatement(u, id, dto, req.id);
  }

  /** Manual reprocess hooks (admin/ops) */
  @Post('finance/recognize/goods-receipt/:id') @RequirePermissions(PERMISSIONS.PAYABLE_CREATE)
  recognizeGR(@Param('id') id: string) { return this.recognition.recognizePayableFromGoodsReceipt(id); }

  @Post('finance/recognize/shipment/:id') @RequirePermissions(PERMISSIONS.RECEIVABLE_CREATE)
  recognizeSH(@Param('id') id: string) { return this.recognition.recognizeReceivableFromShipment(id); }
}
