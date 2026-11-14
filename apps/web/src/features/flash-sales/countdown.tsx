import { useEffect, useState } from 'react';

const pad = (value: number) => String(value).padStart(2, '0');

/** Time left until `endsAt`, ticking every second: "1:05:09", then "05:09" in the last hour. */
export function Countdown({ endsAt }: { endsAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const seconds = Math.max(0, Math.floor((Date.parse(endsAt) - now) / 1000));
  if (seconds === 0) return <span>Ended</span>;

  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const clock = `${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`;
  return (
    <span className="tabular-nums">
      {days > 0 && `${days}d `}
      {(days > 0 || hours > 0) && `${hours}:`}
      {clock}
    </span>
  );
}
