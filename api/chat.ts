import type http from 'node:http';
import { handleChat } from '../src/httpHandlers.js';

export default async function handler(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  await handleChat(req, res);
}
