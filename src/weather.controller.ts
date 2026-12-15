import { Controller, Get, Query, BadRequestException } from '@nestjs/common';
import { WeatherService } from './weather.service';

@Controller('api')
export class WeatherController {
  constructor(private readonly weather: WeatherService) {}

  @Get('weather')
  async getWeather(@Query('q') query?: string, @Query('lat') lat?: string, @Query('lon') lon?: string) {
    const placeName = typeof query === 'string' ? query.trim() : '';
    if (query !== undefined && (typeof query !== 'string' || placeName.length > 100)) {
      throw new BadRequestException('The place name must be 100 characters or fewer.');
    }
    if (lat !== undefined || lon !== undefined) {
      const latitude = Number(lat), longitude = Number(lon);
      if (lat === undefined || lon === undefined || !Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
        throw new BadRequestException('Pass valid latitude and longitude values.');
      }
      return this.weather.forecast(latitude, longitude, placeName || 'Your location');
    }
    if (!placeName) throw new BadRequestException('Pass a city in the q parameter.');
    return this.weather.forCity(placeName);
  }

  @Get('geocode')
  async geocode(@Query('q') query?: string) {
    if (typeof query !== 'string' || !query.trim()) throw new BadRequestException('Pass a place name in the q parameter.');
    const placeName = query.trim();
    if (placeName.length > 100) throw new BadRequestException('The place name must be 100 characters or fewer.');
    return this.weather.geocode(placeName);
  }
}

