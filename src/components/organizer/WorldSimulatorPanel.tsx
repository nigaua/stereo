import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Clock,
  Footprints,
  Music,
  Plus,
  RotateCcw,
  Sliders,
  Store,
  Users,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { formatHHMM, MAP_CENTER, parseHHMM } from '@/data/festivalMapGeo';
import { getSlotRemainingCapacity } from '@/engine/routingSolver';
import { useFestival } from '@/store/festivalStore';
import type { VenueConfig } from '@/types/festival';

const SHEET_SPRING = { type: 'spring' as const, bounce: 0, duration: 0.34 };

export function WorldSimulatorPanel({ compact = false }: { compact?: boolean }) {
  const {
    state,
    setClock,
    advanceClock,
    patchVenue,
    patchShow,
    cancelBooking,
    sendWalkIns,
    addCustomVenue,
    resetScenario,
  } = useFestival();

  const [selectedVenueId, setSelectedVenueId] = useState<string>(
    state.venues[2]?.id ?? state.venues[0]?.id ?? '',
  );
  const [showAddVenue, setShowAddVenue] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customCategory, setCustomCategory] = useState<VenueConfig['category']>('restaurant');
  const [customSeats, setCustomSeats] = useState(6);
  const [customQueue, setCustomQueue] = useState(10);

  const selectedVenue =
    state.venues.find((v) => v.id === selectedVenueId) ?? state.venues[0];

  const venueSlots = state.slots.filter((s) => s.venueId === selectedVenue?.id);
  const activeBookingsAtVenue = state.bookings.filter(
    (b) => b.venueId === selectedVenue?.id && b.status === 'active',
  );

  const handleAddCustom = (ev: FormEvent) => {
    ev.preventDefault();
    if (!customName.trim()) return;
    const jitterLng = MAP_CENTER.lng + (Math.random() - 0.5) * 0.0035;
    const jitterLat = MAP_CENTER.lat + (Math.random() - 0.5) * 0.0025;
    addCustomVenue({
      name: customName.trim(),
      category: customCategory,
      mode: customCategory === 'booth' ? 'slot' : 'queue',
      openSeats: customSeats,
      queueWaitMinutes: customQueue,
      durationMinutes: customCategory === 'restaurant' ? 25 : 12,
      maxGroupSize: Math.max(4, customSeats),
      lng: jitterLng,
      lat: jitterLat,
    });
    setCustomName('');
    setShowAddVenue(false);
  };

  return (
    <div className={compact ? 'flex flex-col gap-4' : 'grid gap-6 lg:grid-cols-12'}>
      {/* 1. Festival Clock & Scenario Reset */}
      <Card className={compact ? '' : 'lg:col-span-4'}>
        <CardContent className="flex flex-col gap-4 p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-accent" strokeWidth={1.85} />
              <h3 className="text-sm font-semibold text-ink">Ceas Festival &amp; Preset-uri</h3>
            </div>
            <span className="rounded-md bg-accent-soft px-2.5 py-0.5 font-mono text-sm font-semibold tabular-nums text-accent">
              {formatHHMM(state.clockMinutes)}
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <Button variant="secondary" size="sm" onClick={() => setClock(parseHHMM('19:05'))}>
              19:05
            </Button>
            <Button variant="secondary" size="sm" onClick={() => advanceClock(5)}>
              +5m
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setClock(parseHHMM('19:14'))}>
              19:14 (Check-in 1)
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setClock(parseHHMM('19:43'))}>
              19:43 (Check-in 2)
            </Button>
            <input
              type="time"
              aria-label="Set custom festival time"
              value={formatHHMM(state.clockMinutes)}
              onChange={(e) => setClock(parseHHMM(e.target.value))}
              className="h-9 rounded-md border border-border-strong bg-surface px-2 font-mono text-xs tabular-nums text-ink"
            />
          </div>

          <div className="flex flex-col gap-2 border-t border-border pt-3">
            <span className="text-xs font-medium text-ink-secondary">
              Resetare completă stare (sincronizează toate ecranele)
            </span>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => resetScenario('pitch-1905')}
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.85} />
                Reset Pitch 19:05
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => resetScenario('full-evening')}
              >
                Seară Completă (+Sesiuni)
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. Venue / Restaurant / Booth Telemetry Controls */}
      <Card className={compact ? '' : 'lg:col-span-4'}>
        <CardContent className="flex flex-col gap-4 p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Store className="h-4 w-4 text-accent" strokeWidth={1.85} />
              <h3 className="text-sm font-semibold text-ink">
                Restaurante, Cozi &amp; Standuri
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowAddVenue((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              Locație nouă
            </button>
          </div>

          {showAddVenue ? (
            <form
              onSubmit={handleAddCustom}
              className="flex flex-col gap-2.5 rounded-lg border border-border bg-canvas p-3"
            >
              <input
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Nume restaurant / atracție"
                className="h-9 rounded-md border border-border-strong bg-surface px-2.5 text-xs text-ink"
              />
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={customCategory}
                  onChange={(e) =>
                    setCustomCategory(e.target.value as VenueConfig['category'])
                  }
                  className="h-9 rounded-md border border-border-strong bg-surface px-2 text-xs text-ink"
                >
                  <option value="restaurant">Restaurant</option>
                  <option value="attraction">Atracție</option>
                  <option value="booth">Stand Slot</option>
                </select>
                <input
                  type="number"
                  min={0}
                  max={40}
                  value={customSeats}
                  onChange={(e) => setCustomSeats(Number(e.target.value))}
                  title="Locuri libere"
                  className="h-9 rounded-md border border-border-strong bg-surface px-2 font-mono text-xs text-ink"
                />
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={customQueue}
                  onChange={(e) => setCustomQueue(Number(e.target.value))}
                  title="Minute coadă"
                  className="h-9 rounded-md border border-border-strong bg-surface px-2 font-mono text-xs text-ink"
                />
              </div>
              <Button type="submit" size="sm">
                Adaugă pe Harta 3D
              </Button>
            </form>
          ) : null}

          <select
            aria-label="Select venue to control"
            value={selectedVenue?.id ?? ''}
            onChange={(e) => setSelectedVenueId(e.target.value)}
            className="h-10 rounded-md border border-border-strong bg-surface px-3 text-sm font-medium text-ink focus:border-accent focus:outline-none"
          >
            {state.venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} ({v.mode === 'queue' ? 'Coadă & Locuri' : 'Sesiuni fixe'})
              </option>
            ))}
          </select>

          {selectedVenue ? (
            selectedVenue.mode === 'queue' ? (
              <div className="flex flex-col gap-3.5">
                {/* Live Open Seats Control */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-ink-secondary">Locuri libere acum</span>
                    <span className="font-mono font-semibold tabular-nums text-ink">
                      {selectedVenue.openSeats} / {selectedVenue.totalSeats}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={selectedVenue.totalSeats}
                    value={selectedVenue.openSeats}
                    onChange={(e) =>
                      patchVenue(selectedVenue.id, { openSeats: Number(e.target.value) })
                    }
                    className="accent-accent cursor-pointer"
                  />
                  <div className="flex gap-1.5">
                    {[0, 2, 4, 8].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => patchVenue(selectedVenue.id, { openSeats: val })}
                        className="rounded border border-border bg-canvas px-2 py-0.5 font-mono text-[11px] text-ink-secondary hover:border-accent hover:text-accent cursor-pointer"
                      >
                        {val === 0 ? '0 (Plin)' : `${val} loc`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Live Queue Wait Minutes Control */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-ink-secondary">
                      Coadă fizică la intrare (timp așteptare)
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-ink">
                      {selectedVenue.queueWaitMinutes} min
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={50}
                    step={1}
                    value={selectedVenue.queueWaitMinutes}
                    onChange={(e) =>
                      patchVenue(selectedVenue.id, {
                        queueWaitMinutes: Number(e.target.value),
                      })
                    }
                    className="accent-accent cursor-pointer"
                  />
                  <div className="flex gap-1.5">
                    {[0, 5, 15, 35].map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() =>
                          patchVenue(selectedVenue.id, { queueWaitMinutes: mins })
                        }
                        className="rounded border border-border bg-canvas px-2 py-0.5 font-mono text-[11px] text-ink-secondary hover:border-accent hover:text-accent cursor-pointer"
                      >
                        {mins}m
                      </button>
                    ))}
                  </div>
                </div>

                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => sendWalkIns(selectedVenue.id, 4)}
                >
                  <Users className="h-3.5 w-3.5" strokeWidth={1.85} />
                  Intră 4 walk-ins la coadă acum
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {venueSlots.map((slot) => {
                  const free = getSlotRemainingCapacity(state, slot);
                  const booking = activeBookingsAtVenue.find((b) => b.slotId === slot.id);
                  const group = booking
                    ? state.groups.find((g) => g.id === booking.groupId)
                    : undefined;

                  return (
                    <div
                      key={slot.id}
                      className="flex flex-col gap-2 rounded-lg border border-border bg-canvas p-3"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-semibold tabular-nums text-ink">
                          {formatHHMM(slot.startMinutes)}–{formatHHMM(slot.endMinutes)}
                        </span>
                        <Badge tone={free > 0 ? 'success' : 'neutral'}>
                          {free}/{slot.capacity} libere
                        </Badge>
                      </div>

                      {booking ? (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs text-ink-secondary">
                            Rezervat: <strong>{group?.name}</strong> ({booking.passCode})
                          </span>
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => cancelBooking(booking.id, 'Andrew (Operator)')}
                          >
                            Anulează
                          </Button>
                        </div>
                      ) : free > 0 ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => sendWalkIns(selectedVenue.id, free, slot.id)}
                        >
                          <Footprints className="h-3.5 w-3.5" strokeWidth={1.85} />
                          Ocupă cu {free} Walk-ins direcți
                        </Button>
                      ) : (
                        <span className="text-xs text-ink-muted">
                          Ocupat de {slot.walkInCount} walk-ins.
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : null}
        </CardContent>
      </Card>

      {/* 3. Concert Schedule & Judge's Test Controls */}
      <Card className={compact ? '' : 'lg:col-span-4'}>
        <CardContent className="flex flex-col gap-3.5 p-5">
          <div className="flex items-center gap-2">
            <Music className="h-4 w-4 text-accent" strokeWidth={1.85} />
            <h3 className="text-sm font-semibold text-ink">
              Program Scene &amp; The Judge&apos;s Test
            </h3>
          </div>

          <div className="flex flex-col gap-2.5">
            {state.shows.map((show) => {
              const stage = state.zones.find((z) => z.id === show.stageZoneId);
              const effectiveStart = show.startMinutes + show.delayMinutes;
              const effectiveEnd = show.endMinutes + show.delayMinutes;
              return (
                <div
                  key={show.id}
                  className="flex flex-col gap-2 rounded-lg border border-border bg-canvas p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-ink">{show.artist}</p>
                      <p className="text-[11px] text-ink-muted">{stage?.shortName}</p>
                    </div>
                    <span className="font-mono text-xs font-semibold tabular-nums text-ink">
                      {formatHHMM(effectiveStart)}–{formatHHMM(effectiveEnd)}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        patchShow(show.id, { startMinutes: show.startMinutes - 15 })
                      }
                      className="rounded-md border border-border-strong bg-surface px-2 py-1 text-[11px] font-medium text-ink hover:border-accent hover:text-accent cursor-pointer"
                    >
                      Mută start −15m
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        patchShow(show.id, { delayMinutes: show.delayMinutes + 15 })
                      }
                      className="rounded-md border border-border-strong bg-surface px-2 py-1 text-[11px] font-medium text-ink hover:border-warning hover:text-warning cursor-pointer"
                    >
                      Întârziere +15m
                    </button>
                    {show.delayMinutes !== 0 ||
                    (show.id === 'show-main-headliner' &&
                      show.startMinutes !== parseHHMM('20:30')) ? (
                      <button
                        type="button"
                        onClick={() =>
                          patchShow(show.id, {
                            delayMinutes: 0,
                            startMinutes:
                              show.id === 'show-main-headliner'
                                ? parseHHMM('20:30')
                                : show.startMinutes,
                          })
                        }
                        className="rounded-md bg-surface-subtle px-2 py-1 text-[11px] font-medium text-ink-secondary hover:text-ink cursor-pointer"
                      >
                        Reset oră
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function WorldSimulatorDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-ink/30 backdrop-blur-[2px]"
          />
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={SHEET_SPRING}
            className="relative z-10 flex h-dvh w-full max-w-md flex-col border-l border-border bg-canvas shadow-2xl"
          >
            <div className="translucent-chrome flex items-center justify-between border-b border-border px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-accent" strokeWidth={1.85} />
                <h2 className="text-sm font-semibold text-ink">
                  World &amp; Telemetry Simulator
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close simulator drawer"
                onClick={onClose}
                className="inline-flex h-9 w-9 items-center justify-center rounded-md text-ink-secondary hover:bg-surface-subtle hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" strokeWidth={1.85} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              <WorldSimulatorPanel compact />
            </div>
          </motion.aside>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
