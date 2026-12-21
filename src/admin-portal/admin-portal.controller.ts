import { Controller, Get, Post, Header, Param, Query, Req, UseGuards } from '@nestjs/common';
import { AdminPortalGuard, PortalRequest } from './admin-portal.guard';
import { AdminPortalService } from './admin-portal.service';

@Controller('admin/portal')
@UseGuards(AdminPortalGuard)
export class AdminPortalController {
  constructor(private readonly portal: AdminPortalService) {}
  @Get('me')
  @Header('Cache-Control','no-store')
  me(@Req() req: PortalRequest) {
    return { ...req.portalActor, sections: this.portal.sections(req.portalActor) };
  }
  @Get('dashboard')
  @Header('Cache-Control','no-store')
  dashboard(@Req() req: PortalRequest) { return this.portal.dashboard(req.portalActor); }
  @Get('records/:section')
  @Header('Cache-Control','no-store')
  list(@Req() req: PortalRequest, @Param('section') section: string, @Query('page') page?: string, @Query('q') q?: string, @Query('status') status?: string) {
    return this.portal.list(req.portalActor, section, page, q, status);
  }
  @Post('tickets/:id/claim')
  @Header('Cache-Control','no-store')
  claim(@Req() req: PortalRequest,@Param('id') id: string) { return this.portal.claimTicket(req.portalActor,id); }
}
