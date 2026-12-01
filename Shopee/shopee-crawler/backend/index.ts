import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CrawlOrchestrator } from './crawler/crawl-orchestrator.js';
import { createApiServer } from './api/server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// Works both from backend/index.ts (tsx) and dist/backend/index.js (node)
const rootDir = path.basename(path.dirname(__dirname)) === 'dist'
  ? path.resolve(__dirname, '..', '..')
  : path.resolve(__dirname, '..');

const PORT = Number(process.env.PORT ?? 3001);

async function main() {
  const orchestrator = new CrawlOrchestrator(rootDir);
  await orchestrator.init();

  const app = createApiServer(orchestrator, rootDir);
  app.listen(PORT, () => {
    console.log(`Shopee Crawler backend listening at http://localhost:${PORT}`);
  });
}

main().catch((err) => {
  console.error('Failed to start Shopee Crawler backend:', err);
  process.exit(1);
});
