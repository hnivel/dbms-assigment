import type {
  FlashSaleBuyMode,
  FlashSaleOvercommitResult,
  FlashSaleRaceResult,
  IsolationLevel,
  OrderPickersResult,
  RowLock,
} from '@bk-mart/shared';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { useFlashSaleOvercommit, useFlashSaleRace, useOrderPickers } from './api';

const BUY_MODES: Record<FlashSaleBuyMode, { label: string; how: string }> = {
  naive: {
    label: 'Read Committed',
    how: 'SELECT remaining, decide in the app, UPDATE remaining = value',
  },
  'repeatable-read': {
    label: 'Repeatable Read',
    how: 'Same code; the second writer gets 40001 and retries',
  },
  serializable: { label: 'Serializable', how: 'Same code; SSI aborts with 40001 and retries' },
  'for-update': { label: 'FOR UPDATE', how: 'Lock the row before reading; buyers wait in line' },
  nowait: {
    label: 'FOR UPDATE NOWAIT',
    how: 'Fail at once (55P03) if another buyer holds the row',
  },
  postgres: {
    label: 'Atomic UPDATE',
    how: 'UPDATE ... SET remaining = remaining - 1 WHERE remaining > 0',
  },
  redis: { label: 'Redis DECR', how: 'Atomic DECR gate, only winners reach PostgreSQL' },
  'redis-watch': {
    label: 'Redis WATCH',
    how: 'WATCH, GET, MULTI DECR EXEC; retry when EXEC is aborted',
  },
};

const ISOLATION_LABELS: Record<IsolationLevel, string> = {
  'read-committed': 'Read Committed',
  'repeatable-read': 'Repeatable Read',
  serializable: 'Serializable',
};

const LOCKS: Record<RowLock, { label: string; how: string }> = {
  'for-update': { label: 'FOR UPDATE', how: 'Pickers queue behind the same order' },
  nowait: { label: 'FOR UPDATE NOWAIT', how: 'Pickers that find it locked are turned away' },
  'skip-locked': { label: 'FOR UPDATE SKIP LOCKED', how: 'Each picker takes the next free order' },
};

interface Column<Row> {
  label: string;
  value: (row: Row) => ReactNode;
  numeric?: boolean;
}

function Verdict({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <span
      className={cn(
        'rounded-full px-2 py-0.5 text-xs font-medium',
        ok ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800',
      )}
    >
      {children}
    </span>
  );
}

function ResultTable<Row>({ rows, columns }: { rows: Row[]; columns: Column<Row>[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-card shadow-xs">
      <table className="w-full text-sm">
        <thead className="bg-muted/60 text-left text-muted-foreground">
          <tr>
            {columns.map((column) => (
              <th
                key={column.label}
                className={cn('px-4 py-3 font-medium', column.numeric && 'text-right')}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((row, index) => (
            <tr key={index}>
              {columns.map((column) => (
                <td key={column.label} className={cn('px-4 py-3', column.numeric && 'text-right')}>
                  {column.value(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NumberField({
  id,
  label,
  value,
  min,
  max,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-28"
      />
    </div>
  );
}

function LabSection({
  title,
  description,
  fields,
  isPending,
  error,
  onRun,
  children,
}: {
  title: string;
  description: ReactNode;
  fields: ReactNode;
  isPending: boolean;
  error: Error | null;
  onRun: () => void;
  children: ReactNode;
}) {
  return (
    <section className="space-y-4 rounded-2xl border bg-card p-4 shadow-xs sm:p-6">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        {fields}
        <Button onClick={onRun} disabled={isPending}>
          {isPending ? 'Running...' : 'Run every option'}
        </Button>
      </div>
      {error && <p className="text-sm text-destructive">{error.message}</p>}
      {children}
    </section>
  );
}

function FlashSaleRaceSection() {
  const [buyers, setBuyers] = useState(100);
  const [units, setUnits] = useState(20);
  const race = useFlashSaleRace();
  const columns: Column<FlashSaleRaceResult>[] = [
    {
      label: 'Option',
      value: (row) => <span className="font-medium">{BUY_MODES[row.mode].label}</span>,
    },
    {
      label: 'How it buys',
      value: (row) => <span className="text-muted-foreground">{BUY_MODES[row.mode].how}</span>,
    },
    { label: 'Sold', value: (row) => row.sold, numeric: true },
    { label: 'Sold out', value: (row) => row.soldOut, numeric: true },
    { label: 'Busy', value: (row) => row.busy, numeric: true },
    { label: 'Retries', value: (row) => row.retries, numeric: true },
    { label: 'Time', value: (row) => `${row.milliseconds} ms`, numeric: true },
    {
      label: 'Result',
      value: (row) =>
        row.oversold > 0 ? (
          <Verdict ok={false}>Oversold {row.oversold}</Verdict>
        ) : row.sold < row.units ? (
          <Verdict ok={false}>Unsold {row.units - row.sold}</Verdict>
        ) : (
          <Verdict ok>Exactly {row.units}</Verdict>
        ),
    },
  ];
  return (
    <LabSection
      title="Flash sale: lost update"
      description="Buyers press Buy at the same moment. The same read-then-write purchase runs under each isolation level and lock option, next to the atomic modes the shop uses."
      fields={
        <>
          <NumberField
            id="buyers"
            label="Buyers"
            value={buyers}
            min={2}
            max={200}
            onChange={setBuyers}
          />
          <NumberField
            id="units"
            label="Units"
            value={units}
            min={1}
            max={100}
            onChange={setUnits}
          />
        </>
      }
      isPending={race.isPending}
      error={race.error}
      onRun={() => race.mutate({ buyers, units })}
    >
      {race.data && <ResultTable rows={race.data} columns={columns} />}
    </LabSection>
  );
}

function FlashSaleOvercommitSection() {
  const [admins, setAdmins] = useState(5);
  const overcommit = useFlashSaleOvercommit();
  const columns: Column<FlashSaleOvercommitResult>[] = [
    {
      label: 'Isolation level',
      value: (row) => <span className="font-medium">{ISOLATION_LABELS[row.isolationLevel]}</span>,
    },
    { label: 'Stock', value: (row) => row.stock, numeric: true },
    { label: 'Units per sale', value: (row) => row.quantityPerSale, numeric: true },
    { label: 'Sales created', value: (row) => `${row.created} of ${row.admins}`, numeric: true },
    { label: 'Units on sale', value: (row) => row.unitsOnSale, numeric: true },
    { label: 'Retries', value: (row) => row.retries, numeric: true },
    {
      label: 'Result',
      value: (row) =>
        row.overcommitted > 0 ? (
          <Verdict ok={false}>{row.overcommitted} units more than the stock</Verdict>
        ) : (
          <Verdict ok>Within stock</Verdict>
        ),
    },
  ];
  return (
    <LabSection
      title="Flash sale creation: write skew"
      description="Admins create a sale for the same product at the same moment, each for 40% of the stock. Each checks the units already on sale, then inserts its own row: no row is written twice, so only Serializable detects the conflict."
      fields={
        <NumberField
          id="admins"
          label="Admins"
          value={admins}
          min={2}
          max={10}
          onChange={setAdmins}
        />
      }
      isPending={overcommit.isPending}
      error={overcommit.error}
      onRun={() => overcommit.mutate({ admins })}
    >
      {overcommit.data && <ResultTable rows={overcommit.data} columns={columns} />}
    </LabSection>
  );
}

function OrderPickersSection() {
  const [workers, setWorkers] = useState(5);
  const pickers = useOrderPickers();
  const columns: Column<OrderPickersResult>[] = [
    { label: 'Lock', value: (row) => <span className="font-medium">{LOCKS[row.lock].label}</span> },
    {
      label: 'What happens',
      value: (row) => <span className="text-muted-foreground">{LOCKS[row.lock].how}</span>,
    },
    { label: 'Orders shipped', value: (row) => `${row.claimed} of ${row.workers}`, numeric: true },
    { label: 'Turned away', value: (row) => row.busy, numeric: true },
    { label: 'Time', value: (row) => `${row.milliseconds} ms`, numeric: true },
  ];
  return (
    <LabSection
      title="Warehouse pickers: lock options"
      description="Each picker takes the oldest paid order and holds it for 50 ms while packing, then marks it shipped."
      fields={
        <NumberField
          id="workers"
          label="Pickers"
          value={workers}
          min={2}
          max={20}
          onChange={setWorkers}
        />
      }
      isPending={pickers.isPending}
      error={pickers.error}
      onRun={() => pickers.mutate({ workers })}
    >
      {pickers.data && <ResultTable rows={pickers.data} columns={columns} />}
    </LabSection>
  );
}

export function LabPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Concurrency lab</h1>
        <p className="text-muted-foreground">
          Races on demo data. Each run creates orders and sales, so the lab is disabled in
          production.
        </p>
      </div>
      <FlashSaleRaceSection />
      <FlashSaleOvercommitSection />
      <OrderPickersSection />
    </div>
  );
}
