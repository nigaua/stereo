import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, MapPin, Sparkles, Ticket, ChevronDown, Send } from 'lucide-react';
import { choiceKey, guide, type Preferences, type Intent, type Choice } from '@/core/agent/guidance';
import type { CrewProfile, FestivalStateSnapshot } from '@/core/domain/types';
import { formatFestivalMinutes as time } from '@/data/mockVenues';
import { sendFestivalCommand, applyIncomingSnapshot } from '@/hooks/useFestivalStore';

type Answer = {
  modelUsed: string;
  clarification: boolean;
  intent: Intent;
  choices: Choice[];
  valid: boolean;
};
export function useGuide(
  snapshot: FestivalStateSnapshot,
  crew: CrewProfile,
  prefs: Preferences,
  english: boolean,
) {
  const t = (ro: string, en: string) => (english ? en : ro);
  const [intent, setIntent] = useState<Intent>({});
  const [pending, setPending] = useState(false),
    [notice, setNotice] = useState(''),
    [asked, setAsked] = useState(''),
    [model, setModel] = useState('');
  const [clarify, setClarify] = useState(false);
  const [done, setDone] = useState(false);
  const seq = useRef(0),
    lock = useRef(false);
  function reset() {
    seq.current++;
    setIntent({});
    setAsked('');
    setNotice('');
    setModel('');
    setClarify(false);
    setDone(false);
    setPending(false);
  }
  useEffect(() => {
    reset();
  }, [crew.id]);
  const plan = useMemo(() => guide(snapshot, crew, prefs, intent), [snapshot, crew, prefs, intent]);
  async function request(message: string, key?: string, startOver = false): Promise<Answer> {
    const res = await fetch('/api/agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'preview',
        crewId: crew.id,
        message,
        ...prefs,
        previous: startOver ? {} : intent,
        choiceKey: key,
        activeId: plan.pass?.id ?? null,
      }),
    });
    if (!res.ok)
      throw Error(t('Conexiune întreruptă. Încearcă din nou.', 'Connection failed. Try again.'));
    return res.json();
  }
  async function ask(message: string, startOver = false) {
    if (lock.current || !message.trim()) return '';
    const id = ++seq.current;
    setPending(true);
    setNotice('');
    setDone(false);
    if (startOver) {
      setAsked('');
      setIntent({});
      setClarify(false);
    }
    try {
      const answer = await request(message, undefined, startOver);
      if (seq.current !== id) return '';
      setModel(answer.modelUsed);
      setClarify(answer.clarification);
      setAsked(message);
      setIntent(answer.intent);
      const top = answer.choices[0];
      if (!answer.clarification && top)
        return [
          top.title,
          top.duration + ' min',
          '~' + top.price + ' lei / ' + t('pers.', 'person'),
          top.kind === 'wait' ? t('Listă de așteptare', 'Waitlist') : t('Propunere', 'Suggestion'),
        ].join(' · ');
      return answer.clarification
        ? t(
            'Ce cauți acum? Încearcă „mâncare sub 40 lei” sau „VR pentru patru”.',
            'Try “food under 40 lei” or “VR for four”.',
          )
        : t(
            'Nu încape în program. Încearcă altă oprire sau alt buget.',
            'No fit. Try another stop or budget.',
          );
    } catch (err) {
      const msg = (err as Error).message;
      if (id === seq.current) setNotice(msg);
      return msg;
    } finally {
      if (id === seq.current) setPending(false);
    }
  }
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => {
      setDone(false);
      setNotice('');
    }, 3500);
    return () => clearTimeout(timer);
  }, [done]);
  async function confirm(c: Choice) {
    if (lock.current || pending) return;
    const id = ++seq.current;
    lock.current = true;
    setPending(true);
    setNotice('');
    let applied = 0;
    try {
      const answer = await request('', choiceKey(c));
      if (seq.current !== id) return;
      if (!answer.valid) {
        const fresh = await fetch('/api/festival', { cache: 'no-store' });
        if (fresh.ok) applyIncomingSnapshot(await fresh.json(), true);
        throw Error(
          t(
            'Oferta s-a schimbat. Verifică variantele actualizate.',
            'Availability changed. Check the updated choices.',
          ),
        );
      }
      for (const command of c.commands) {
        await sendFestivalCommand(command);
        applied++;
      }
      if (id === seq.current) {
        setDone(true);
        setNotice(
          c.kind === 'wait'
            ? t(
                'Sunteți pe lista de așteptare. Te anunțăm aici când apare o ofertă.',
                'You’re on the waitlist. Offers will appear here.',
              )
            : t('Confirmat pentru grup. Codul este în Bilete.', 'Confirmed. Your QR code is in Passes.'),
        );
        setIntent({});
        setAsked('');
      }
    } catch (err) {
      if (id === seq.current)
        setNotice(
          (applied
            ? t(
                'O parte din modificări s-au salvat. Verifică Program și Bilete. ',
                'Some changes were saved. Check Schedule and Passes. ',
              )
            : '') + (err as Error).message,
        );
    } finally {
      lock.current = false;
      if (id === seq.current) setPending(false);
    }
  }
  return {
    clock: snapshot.effectiveClockMin,
    ask,
    confirm,
    reset,
    model,
    asked,
    pending,
    notice,
    done,
    clarify,
    plan,
    intent,
    t,
    crew,
  };
}
export type Guide = ReturnType<typeof useGuide>;

export function ChoicePanel({
  g,
  showMap,
  tickets,
}: {
  g: Guide;
  showMap: (id: string) => void;
  tickets: () => void;
}) {
  const { plan, t } = g;
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [g.asked]);
  const { choices, window: w, next, crew, pass } = plan;
  const primary = choices[0];
  if (g.pending)
    return (
      <p className="guide-info" role="status">
        {t('Verificăm programul și locurile…', 'Checking times and availability…')}
      </p>
    );
  return (
    <div className="choice-panel">
      {g.notice && (
        <p className="guide-info" role="status">
          {g.notice}
        </p>
      )}
      {g.done ? (
        <button className="g-primary" onClick={tickets}>
          <Ticket size={17} />
          {t('Vezi biletele', 'Open passes')}
        </button>
      ) : g.clarify ? (
        <p className="guide-info">
          {t(
            'Cauți mâncare, o activitate sau un loc mai aproape?',
            'Looking for food, an activity or somewhere closer?',
          )}
        </p>
      ) : !primary ? (
        <p className="guide-info">
          {plan.limit <= plan.direct
            ? t(
                'Mergi direct la scenă. Nu mai e timp pentru o oprire.',
                'Head straight to the stage. There’s no time for a stop.',
              )
            : t(
                'Nu am găsit o oprire potrivită. Schimbă activitatea, ora sau bugetul.',
                'No matching stops. Change the activity, time or budget.',
              )}
        </p>
      ) : (
        <>
          {choices.slice(0, more ? 3 : 1).map((c, i) => {
            const replaces = !!pass && c.commands.some((a) => a.type === 'CREATE_FLOW_PASS');
            const eta = w.departMin + c.duration;
            const margin = next ? next.startMinutes - eta : null;
            return (
              <article className="g-option" key={c.group + '-' + c.kind + '-' + c.reducedBuffer}>
                <div className="g-rank">
                  <span>
                    {i
                      ? t('Alternativă', 'Alternative')
                      : g.intent.priority === 'price'
                        ? t('Cost minim', 'Lowest cost')
                        : g.intent.priority === 'walk'
                          ? t('Mai puțin mers', 'Less walking')
                          : t('Recomandare', 'Recommended')}
                  </span>
                  <span>
                    ~{c.price} lei / {t('pers.', 'person')}
                  </span>
                </div>
                <h3>{c.title}</h3>
                {c.commands.some((a) => a.type === 'UPSERT_CREW') && (
                  <p className="g-attention">
                    {t('Plan propus', 'Proposed plan')} · {crew.groupSize} {t('pers.', 'people')} ·{' '}
                    {w.originLabel} · {c.reducedBuffer ?? crew.bufferMinutes} min{' '}
                    {t('rezervă', 'buffer')}
                  </p>
                )}
                {c.start && (
                  <p>
                    {c.start} – {c.end} · {t('Intrare până la', 'Check in by')} {c.cutoff}
                  </p>
                )}
                <p>
                  {c.walk} min {t('pe jos', 'walk')} · {c.queue} min {t('la coadă', 'queue')} ·{' '}
                  {c.duration} min {t('în total', 'total')}
                </p>
                {c.alternative && (
                  <p className="g-attention">
                    {t(
                      'Activitatea cerută nu se potrivește grupului sau programului. Aici încăpeți împreună.',
                      'Your request doesn’t fit. This option keeps everyone together.',
                    )}
                  </p>
                )}
                {c.skipStop && (
                  <p className="g-attention">
                    {t(
                      'Doar activitatea, fără oprirea suplimentară.',
                      'Activity only, without the extra stop.',
                    )}
                  </p>
                )}
                {c.kind === 'wait' ? (
                  <p className="g-attention">
                    {t(
                      'Sesiunea este plină. Te anunțăm dacă apar locuri compatibile.',
                      'Full. We’ll show an offer if matching seats open.',
                    )}
                  </p>
                ) : (
                  next &&
                  margin != null && (
                    <p className="g-reason">
                      {t('Ajungi la', 'Reach')} {next.stage} {t('la', 'at')} <b>{time(eta)}</b>,{' '}
                      {t('cu', '')} {margin} min {t('înainte de', 'before')} {next.artistName}.
                    </p>
                  )
                )}
                {c.reducedBuffer && (
                  <p className="g-attention">
                    {t('Rezerva scade de la', 'Buffer drops from')} {crew.bufferMinutes} {t('la', 'to')}{' '}
                    {c.reducedBuffer} min.
                  </p>
                )}
                {replaces && (
                  <p className="g-attention">
                    {t(
                      'Ruta activă va fi înlocuită și vei primi un cod nou.',
                      'Replaces your current route and issues a new code.',
                    )}
                  </p>
                )}
                <div className="g-actions">
                  <button className="g-primary" onClick={() => g.confirm(c)}>
                    {c.kind === 'wait'
                      ? t('Intră în așteptare', 'Join waitlist')
                      : replaces
                        ? t('Înlocuiește ruta', 'Replace route')
                        : c.kind === 'book'
                          ? t('Confirmă rezervarea', 'Confirm booking')
                          : t('Confirmă ruta', 'Confirm route')}{' '}
                    <ArrowRight size={17} />
                  </button>
                  <button className="g-map" onClick={() => showMap(c.ids[0])}>
                    <MapPin size={16} />
                    {t('Hartă', 'Map')}
                  </button>
                </div>
              </article>
            );
          })}
          {choices.length > 1 && (
            <button className="g-other" aria-expanded={more} onClick={() => setMore(!more)}>
              {more
                ? t('Ascunde alternativele', 'Hide alternatives')
                : t('Alte variante', 'More options') + ' (' + (choices.length - 1) + ')'}
              <ChevronDown size={16} />
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function NowPlan({
  g,
  showMap,
  tickets,
  edit,
  chat,
}: {
  g: Guide;
  showMap: (id: string) => void;
  tickets: () => void;
  edit: () => void;
  chat: () => void;
}) {
  const [query, setQuery] = useState('');
  const { plan, t } = g;
  const { window: w, next, direct, crew, pass, booked } = plan;
  const leave = next ? next.startMinutes - crew.bufferMinutes - direct : null;
  return (
    <section className="now-plan">
      <div className="now-overview">
        <div className="g-rank">
          <span>
            <span className="now-dot" />
            {t('Acum', 'Now')} · {time(g.clock)}
          </span>
          <button onClick={edit}>{t('Modifică', 'Edit')} ↗</button>
        </div>
        <h2>{next?.artistName ?? t('Timp liber', 'Free time')}</h2>
        {next && (
          <p>
            {next.stage} · {next.startHHMM} – {next.endHHMM}
          </p>
        )}
        {w.departMin > g.clock && (
          <p>
            {t('Disponibil de la', 'Free from')} {time(w.departMin)}
          </p>
        )}
        <p className="now-leave">
          {leave !== null
            ? leave < w.departMin
              ? t('Pleacă direct spre scenă', 'Head to the stage now')
              : t('Pleacă spre scenă până la ', 'Leave for the stage by ') + time(leave)
            : t('Nu ai alt concert programat.', 'No more sets planned.')}
        </p>
        <p>
          {t('Din', 'From')} {w.originLabel} · {crew.groupSize} {t('pers.', 'people')} ·{' '}
          {crew.bufferMinutes} min {t('rezervă', 'buffer')}
        </p>
        {booked[0] && (
          <button className="g-link" onClick={tickets}>
            <Ticket size={16} />
            {booked[0].venueName} · {booked[0].startHHMM} ↗
          </button>
        )}
      </div>
      <div className="now-suggestion">
        {!g.asked && !g.pending && (!g.notice || g.done) && (pass || booked.length > 0) ? (
          <div className="g-option">
            <span className="g-rank">
              {pass ? t('Rută activă', 'Active route') : t('Rezervare', 'Booking')}
            </span>
            {g.done && <p role="status">{g.notice}</p>}
            <h3>{pass ? pass.stops.map((x) => x.venueName).join(' → ') : booked[0].venueName}</h3>
            <div className="g-actions">
              <button className="g-primary" onClick={tickets}>
                <Ticket size={16} /> {t('Arată codul QR', 'Show QR')}
              </button>
              <button
                className="g-map"
                onClick={() => showMap(pass?.stops[0].venueId ?? booked[0].venueId)}
              >
                {t('Hartă', 'Map')}
              </button>
            </div>
          </div>
        ) : (
          <ChoicePanel g={g} showMap={showMap} tickets={tickets} />
        )}
      </div>
      <div className="now-ask">
        {g.asked && (
          <button
            aria-label={t('Elimină cererea', 'Clear request')}
            className="query-tag"
            disabled={g.pending}
            onClick={g.reset}
          >
            {g.asked} ×
          </button>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim()) {
              void g.ask(query);
              setQuery('');
            }
          }}
        >
          <Sparkles size={18} />
          <input
            aria-label={t('Modifică planul', 'Adjust plan')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Ce ai vrea să faci?', 'What would you like?')}
          />
          <button disabled={g.pending || !query.trim()} aria-label={t('Trimite', 'Send')}>
            <Send size={17} />
          </button>
        </form>
        <div className="g-chips">
          {[
            t('Mai ieftin', 'Cheaper'),
            t('Mai puțin mers', 'Less walking'),
            t('O activitate', 'An activity'),
          ].map((q) => (
            <button key={q} disabled={g.pending} onClick={() => g.ask(q)}>
              {q}
            </button>
          ))}
          <button onClick={chat}>
            {g.model === 'local'
              ? t('Chat local', 'Local chat')
              : g.model
                ? 'Gemini'
                : t('Plan rapid', 'Quick plan')}{' '}
            ↗
          </button>
        </div>
      </div>
    </section>
  );
}
