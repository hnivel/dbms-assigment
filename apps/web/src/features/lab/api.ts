import { useMutation } from '@tanstack/react-query';
import {
  flashSaleBuyModeSchema,
  isolationLevelSchema,
  rowLockSchema,
  type FlashSaleOvercommitResult,
  type FlashSaleRaceResult,
  type OrderPickersResult,
} from '@bk-mart/shared';
import { api } from '@/lib/api-client';

/** Options run one after another so they do not compete with each other for the database. */
async function runEach<Option, Row>(
  options: readonly Option[],
  run: (option: Option) => Promise<Row>,
) {
  const rows: Row[] = [];
  for (const option of options) rows.push(await run(option));
  return rows;
}

export const useFlashSaleRace = () =>
  useMutation({
    mutationFn: ({ buyers, units }: { buyers: number; units: number }) =>
      runEach(flashSaleBuyModeSchema.options, (mode) =>
        api.post<FlashSaleRaceResult>('/admin/lab/flash-sale-race', { mode, buyers, units }),
      ),
  });

export const useFlashSaleOvercommit = () =>
  useMutation({
    mutationFn: ({ admins }: { admins: number }) =>
      runEach(isolationLevelSchema.options, (isolationLevel) =>
        api.post<FlashSaleOvercommitResult>('/admin/lab/flash-sale-overcommit', {
          isolationLevel,
          admins,
        }),
      ),
  });

export const useOrderPickers = () =>
  useMutation({
    mutationFn: ({ workers }: { workers: number }) =>
      runEach(rowLockSchema.options, (lock) =>
        api.post<OrderPickersResult>('/admin/lab/order-pickers', { lock, workers }),
      ),
  });
