import { z } from 'zod';
import {
  RECALCULATION_STATUSES,
  type RecalculationStatus,
} from '../../contracts/recalculations.js';

export { RECALCULATION_STATUSES, type RecalculationStatus };

export const startRecalculationBodySchema = z
  .object({
    confirmed: z.literal(true).optional(),
  })
  .strict()
  .optional()
  .default({});
