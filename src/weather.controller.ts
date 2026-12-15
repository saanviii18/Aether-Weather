import { Controller, Get, Query, BadRequestException } from '@nestjs/common';
import { WeatherService } from './weather.service';

@Controller('api')
export class WeatherController {
  constructor(private readonly weather: WeatherService) {}

  @Get('weather')
  async getWeather(@Query('q') query?: string, @Query('lat') lat?: string, @Query('lon') lon?: string) {
    if (lat && lon && Number.isFinite(Number(lat)) && Number.isFinite(Number(lon))) {
      return this.weather.forecast(Number(lat), Number(lon), query || 'Your location');
    }
    if (!query?.trim()) throw new BadRequestException('Pass a city in the q parameter.');
    return this.weather.forCity(query.trim());
  }

  @Get('geocode')
  async geocode(@Query('q') query?: string) {
    if (!query?.trim()) throw new BadRequestException('Pass a place name in the q parameter.');
    return this.weather.geocode(query.trim());
  }
}