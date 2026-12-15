import { BadRequestException, Body, Controller, Get, Post } from '@nestjs/common';
import { AiService } from './ai.service';

@Controller('api/ai')
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Get('status')
  status() {
    return { enabled: Boolean(process.env.OPENAI_API_KEY) };
  }

  @Post('plan')
  createPlan(@Body() body: Record<string, unknown>) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('A plan request is required.');
    return this.ai.createWeatherPlan(body);
  }
}

