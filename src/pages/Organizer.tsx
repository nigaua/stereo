import { useFestivalStore } from '@/hooks/useFestivalStore';
import { Radio } from 'lucide-react';
import { OperationsHeader, OperationsTotals, QueueBar } from '@/components/Operations';

export function Organizer() {
  const { snapshot, connected, liveClock } = useFestivalStore();
  const { venues } = snapshot;
  const staffStandbyRequests = Object.values(snapshot.standbyRequests).filter(
    (r) => r.status === 'WAITING',
  );
  const staffSlotBookings = Object.values(snapshot.bookings);
  const active = venues.filter((v) => v.isLive);
  const rows = active
    .map((v) => ({
      ...v,
      waiting: staffStandbyRequests
        .filter((r) => r.acceptableVenueIds.includes(v.id))
        .reduce((n, r) => n + r.partySize, 0),
      booked: staffSlotBookings
        .filter((b) => b.venueId === v.id && b.status === 'CONFIRMED')
        .reduce((n, b) => n + b.partySize, 0),
    }))
    .sort(
      (a, b) =>
        b.waiting - a.waiting || b.physicalQueue + b.virtualQueue - (a.physicalQueue + a.virtualQueue),
    );
  const peak = rows[0];
  const alternative =
    peak &&
    rows
      .filter(
        (v) =>
          v.category === peak.category &&
          v.id !== peak.id &&
          v.serviceMode === 'PARALLEL_STATIONS' &&
          v.physicalQueue + v.virtualQueue < peak.physicalQueue + peak.virtualQueue,
      )
      .at(-1);
  return (
    <div className="sr sr-operations">
      <OperationsHeader />
      <main className="sr-main">
        <div className="sr-location">
          <Radio size={18} /> {connected ? 'Conectat' : 'Se conectează…'} · NIBIRU · Simulare
        </div>
        <h1>Operațiuni</h1>
        <OperationsTotals venues={venues} />
        <div className="sr-layout">
          <section>
            <h2>Cerere și participare</h2>
            {!peak ? (
              <p>Nu sunt locații deschise momentan.</p>
            ) : (
              <>
                {' '}
                <p>Barele compară numărul de persoane la coadă și pe drum spre fiecare locație.</p>
                {peak.waiting > 0 ? (
                  <p className="sr-warning">
                    {peak.name} are {peak.waiting} persoane în așteptare. Verifică posibilitatea
                    deschiderii unei sesiuni suplimentare.
                  </p>
                ) : (
                  alternative && (
                    <p className="sr-warning">
                      Coada cea mai mare este la {peak.name}. Verifică disponibilitatea la{' '}
                      {alternative.name} înainte să redirecționezi vizitatorii.
                    </p>
                  )
                )}
                <div className="sr-table" tabIndex={0}>
                  <table>
                    <thead>
                      <tr>
                        {[
                          'Locație',
                          'Coadă',
                          'Pe drum',
                          'Rezervări',
                          'Așteptare',
                          'Verificați',
                          'Recuperați',
                        ].map((t) => (
                          <th key={t}>{t}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((v) => (
                        <tr key={v.id}>
                          <th>
                            {v.name}
                            <QueueBar
                              count={v.virtualQueue + v.physicalQueue}
                              max={Math.max(...rows.map((r) => r.virtualQueue + r.physicalQueue))}
                            />
                          </th>
                          <td>{v.physicalQueue}</td>
                          <td>{v.virtualQueue}</td>
                          <td>{v.booked}</td>
                          <td>{v.waiting}</td>
                          <td>{v.kpis.verifiedAttendance}</td>
                          <td>{v.kpis.standbySwapRecovered}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
          <aside className="sr-panel">
            <h2>Program live · {liveClock.hhmm}</h2>
            <a href="/staff" className="sr-link">
              Administrează festivalul ↗
            </a>
            {snapshot.effectiveLineup.map((a) => (
              <label key={a.id}>
                <span>
                  {a.artistName}
                  <small>{a.stage}</small>
                </span>
                <strong>
                  {a.startHHMM}
                  {a.appliedDelayMinutes > 0 && <small>+{a.appliedDelayMinutes} min</small>}
                </strong>
              </label>
            ))}
          </aside>
        </div>
      </main>
    </div>
  );
}
