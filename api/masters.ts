import type http from 'node:http';
import { handleMasters } from '../src/httpHandlers.js';

export default function handler(req: http.IncomingMessage, res: http.ServerResponse): void {
  handleMasters(req, res);
}
