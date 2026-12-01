import type { ProductsExportFile } from '../types/index.js';
import { FileStorage, nowIso } from '../storage/file-storage.js';

export class JsonExporter {
  private storage: FileStorage;

  constructor(storage: FileStorage) {
    this.storage = storage;
  }

  async exportJob(jobId: string): Promise<{ filePath: string; payload: ProductsExportFile }> {
    const job = await this.storage.loadJobState(jobId);
    const products = await this.storage.loadAllProducts(jobId);

    products.sort((a, b) => {
      if (a.source.page !== b.source.page) return a.source.page - b.source.page;
      return a.source.position - b.source.position;
    });

    const payload: ProductsExportFile = {
      schema_version: '1.0',
      job_id: jobId,
      exported_at: nowIso(),
      keyword: job?.keyword ?? null,
      total_products: products.length,
      products,
    };

    const filePath = await this.storage.saveExportedProducts(jobId, payload);
    return { filePath, payload };
  }
}
