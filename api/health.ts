import type http from 'node:http';
import { handleHealth } from '../src/httpHandlers.js';

export default function handler(req: http.IncomingMessage, res: http.ServerResponse): void {
  handleHealth(req, res);
}
