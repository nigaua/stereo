import { ArrowUpRight, QrCode } from 'lucide-react';
import type { LiveVenue } from '@/data/mockVenues';
import { Brand } from './Wordmark';

export function OperationsHeader({ staff = false }: { staff?: boolean }) {
  return (
    <header className="sr-header">
      <a href="/">
        <Brand />
      </a>
      <div className="tool-links">
        <a href={staff ? '/organizer' : '/staff'}>
          {staff ? 'Operațiuni' : 'Locații'}
          <ArrowUpRight size={17} />
        </a>
        <a href="/qr" aria-label="Acces QR">
          <QrCode size={18} />
        </a>
      </div>
    </header>
  );
}

export function OperationsTotals({ venues }: { venues: LiveVenue[] }) {
  const live = venues.filter((v) => v.isLive);
  const stats = [
    ['Locații active', live.length + '/' + venues.length],
    ['La coadă', live.reduce((sum, v) => sum + v.physicalQueue, 0)],
    ['Pe drum', live.reduce((sum, v) => sum + v.virtualQueue, 0)],
    ['Prezențe verificate', venues.reduce((sum, v) => sum + v.kpis.verifiedAttendance, 0)],
  ];
  return (
    <dl className="ops-totals">
      {stats.map(([label, n]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{n}</dd>
        </div>
      ))}
    </dl>
  );
}
export function QueueBar({ count, max }: { count: number; max: number }) {
  return (
    <span aria-hidden="true" className="queue-track">
      <span style={{ width: (100 * count) / Math.max(1, max) + '%' }} />
    </span>
  );
}
