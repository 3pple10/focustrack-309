import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  handleHealth,
  handleOrganizeTasks,
  handleProjectPlanner,
  handleQuickCapture,
} from './api/_lib/aiHandlers.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (req, res) => {
    void handleHealth(req, res);
  });

  // Feature 1: Smart Task Organizer (Bangla, English, Hindi + Voice transcripts)
  app.post('/api/ai/organize-tasks', (req, res) => {
    void handleOrganizeTasks(req, res);
  });

  // Feature 2: Quick Capture Cleanup (Bangla, English, Hindi messy thought -> clear tasks)
  app.post('/api/ai/quick-capture', (req, res) => {
    void handleQuickCapture(req, res);
  });

  // Feature 3: Collaborative Project AI Chatbot (Bangla, English, Hindi + Lowest-Workload Auto-Assign + Memory)
  app.post('/api/ai/project-planner', (req, res) => {
    void handleProjectPlanner(req, res);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.all('/api/*', (_req, res) => {
      res.status(404).json({ error: 'API route not found.' });
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`TrackFlow server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
