import type http from 'node:http';
import { handleDebate } from '../src/httpHandlers.js';

export default async function handler(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  await handleDebate(req, res);
}
