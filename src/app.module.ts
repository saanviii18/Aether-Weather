import { Module } from '@nestjs/common';
import { ServeStaticModule } from '@nestjs/serve-static';
import { join } from 'node:path';
import { WeatherController } from './weather.controller';
import { WeatherService } from './weather.service';

@Module({
  imports: [ServeStaticModule.forRoot({ rootPath: join(process.cwd(), 'public') })],
  controllers: [WeatherController],
  providers: [WeatherService],
})
export class AppModule {}

