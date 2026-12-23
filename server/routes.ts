import { Router } from 'express';
import { createConnectionTests, type ConnectionTestOptions } from './connection-tests.js';
import { createImageGeneration, type ImageGenerationOptions } from './image-generation.js';
import { createVideoGeneration, type VideoGenerationOptions } from './video-generation.js';

export interface ApiOptions { connectionTests?: ConnectionTestOptions; imageGeneration?: ImageGenerationOptions; videoGeneration?: VideoGenerationOptions }
export function createApiRouter(options: ApiOptions = {}) {
  const api = Router();
  api.use('/providers', createConnectionTests(options.connectionTests));
  api.use('/generate', createImageGeneration(options.imageGeneration), createVideoGeneration(options.videoGeneration));
  api.get('/health', (_request, response) => {
    response.json({ status: 'ok', mode: 'studio', capabilities: { image: true, video: true, connectionTests: true } });
  });
  api.use((_request, response) => { response.status(404).json({ error: { code: 'NOT_FOUND', message: 'API route not found.' } }); });
  return api;
}
