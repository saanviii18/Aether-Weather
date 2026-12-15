import { BadRequestException, Body, Controller, Get, HttpException, HttpStatus, Post, Req } from '@nestjs/common';
import { Request } from 'express';
import { AiService } from './ai.service';

@Controller('api/ai')
export class AiController {
  private readonly requests = new Map<string, number[]>();

  constructor(private readonly ai: AiService) {}

  @Get('status')
  status() {
    return { enabled: Boolean(process.env.OPENAI_API_KEY) };
  }

  @Post('plan')
  createPlan(@Body() body: Record<string, unknown>, @Req() request: Request) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('A plan request is required.');
    if (process.env.OPENAI_API_KEY) {
      const now = Date.now();
      const key = request.ip || 'unknown';
      const recent = (this.requests.get(key) || []).filter(timestamp => now - timestamp < 60 * 60 * 1000);
      if (recent.length >= 8) throw new HttpException('Please wait before creating another AI plan.', HttpStatus.TOO_MANY_REQUESTS);
      recent.push(now);
      this.requests.set(key, recent);
      if (this.requests.size > 5000) for (const [ip, timestamps] of this.requests) if (!timestamps.some(timestamp => now - timestamp < 60 * 60 * 1000)) this.requests.delete(ip);
    }
    return this.ai.createWeatherPlan(body);
  }
}

