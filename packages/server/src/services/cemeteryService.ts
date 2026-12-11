import type { CemeteryPlotRecord } from "@hall/api-contract";
import type { CemeteryRepository } from "../repositories/cemeteryRepository.js";
import { DomainError } from "./errors.js";

// @implements-requirement HALL-FR-CEM-010
// @implements-requirement HALL-FR-CEM-140
export function createCemeteryService({ cemeteryRepository }: { cemeteryRepository: CemeteryRepository }) {
  return {
    ...cemeteryRepository,
    openPlot: async (...args: Parameters<CemeteryRepository["openPlot"]>): Promise<CemeteryPlotRecord> => {
      const plot = await cemeteryRepository.openPlot(...args);
      if (!plot) throw new DomainError("cemetery_plot_not_found", 404);
      return plot;
    },
  };
}

export type CemeteryService = ReturnType<typeof createCemeteryService>;
