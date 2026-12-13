import { describe, it, expect, vi } from 'vitest';
import { createDefaultLiveFestivalState } from '../../core/domain/seed.js';
import { InMemoryCasFestivalRepository } from '../../core/repository/festivalRepository.js';
import { previewTurn } from '../../core/agent/preview.js';
import { choiceKey, guide } from '../../core/agent/guidance.js';
import { computeQueueRerouteAlerts } from '../FanQuickNotificationsAndPasses.js';
const create = vi.hoisted(() => vi.fn());
vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    interactions = { create };
  },
}));
const time = 1000000,
  crewId = 'guided-demo';
async function setup() {
  const repo = new InMemoryCasFestivalRepository({
    initialState: createDefaultLiveFestivalState(time, { forceAnchorMinutes: 1145 }),
  });
  await repo.executeCommand(
    {
      type: 'UPSERT_CREW',
      crewId,
      groupSize: 2,
      mustSeeSetIds: ['travis-wave'],
      originAnchorId: 'PLAZA_CENTRAL',
    },
    time,
  );
  const preview = (message: string, other: Record<string, unknown> = {}) =>
    previewTurn(repo, crewId, { message, ...other }, time, null);
  return { repo, preview };
}
describe('Plan before committing', () => {
  it('generates a schedule before a single artist and reacts to a time change', async () => {
    const { repo } = await setup();
    const s = await repo.getSnapshot(time);
    const before = guide(s, s.crews[crewId], { likes: ['food'], budget: 40 });
    expect(before.next?.artistName).toBe('TRAVIS WAVE');
    expect(before.choices[0].title).toBe('Taco Cartel');
    const { snapshot } = await repo.executeCommand(
      {
        type: 'SET_STAGE_OVERRIDE',
        kind: 'SET_TIME',
        setId: 'travis-wave',
        startMinutes: 1163,
        endMinutes: 1230,
      },
      time,
    );
    expect(
      guide(snapshot, snapshot.crews[crewId], { likes: ['food'], budget: 40 }).choices,
    ).toHaveLength(0);
  });
  it('keeps queries and follow-ups read-only even with an active route', async () => {
    const { repo, preview } = await setup();
    await repo.executeCommand(
      { type: 'CREATE_FLOW_PASS', crewId, stopVenueIds: ['smash-burger-lab'] },
      time,
    );
    const before = await repo.getSnapshot(time);
    const first = await preview('Suntem 4 la Main Stage. Unde putem mânca sub 40 lei?');
    expect(first.valid).toBe(true);
    expect(first.choices.map((c) => c.title)).toEqual(['Taco Cartel']);
    const second = await preview('Prefer să merg mai puțin', { previous: first.intent });
    expect(second.intent).toMatchObject({
      categories: ['food'],
      priority: 'walk',
      groupSize: 4,
      budget: 40,
    });
    expect(await repo.getSnapshot(time)).toEqual(before);
  });
  it('never issues a confirmed pass for a full session and keeps the group together', async () => {
    const { repo, preview } = await setup();
    const first = await preview('Suntem 5 și vrem la Video Booth');
    expect(first.choices.length).toBeGreaterThan(0);
    expect(first.choices.every((c) => c.alternative && !c.title.includes('Booth'))).toBe(true);
    const second = await preview('Suntem 4 la Side Stage până la 19:30, vrem Video Booth');
    expect(second.choices[0].kind).toBe('wait');
    expect(second.valid).toBe(true);
    expect(
      Object.values((await repo.getSnapshot(time)).standbyRequests).filter((r) => r.crewId === crewId),
    ).toHaveLength(0);
  });
  it('distinguishes the Romanian verb vrem from VR', async () => {
    const { preview } = await setup();
    const answer = await preview('Suntem patru la Plaza, vrem burger');
    expect(answer.intent.categories).toEqual(['food']);
    expect(answer.choices[0].title).toBe('Smash Burger Lab');
  });
  it('rejects stale confirmation when the venue closes', async () => {
    const { repo, preview } = await setup();
    const first = await preview('We want food under 40 lei');
    await repo.executeCommand(
      { type: 'PATCH_VENUE', venueId: 'taco-cartel', patch: { isLive: false } },
      time,
    );
    expect(
      (
        await preview('', {
          previous: first.intent,
          choiceKey: choiceKey(first.choices[0]),
          activeId: null,
        })
      ).valid,
    ).toBe(false);
  });
  it('recognises mixed stops and an activity, validates against the group buffer', async () => {
    const { preview } = await setup();
    const p = await preview(
      'Suntem patru, vrem mâncare și VR, 100 lei de persoană, 15 minute înainte de Travis Wave',
    );
    expect(p.intent).toMatchObject({
      groupSize: 4,
      buffer: 15,
      budget: 100,
      artist: 'travis-wave',
      categories: ['food', 'entertainment'],
    });
    expect(p.choices[0].commands.some((c) => c.type === 'BOOK_SESSION')).toBe(true);
    expect(p.choices[0].commands.some((c) => c.type === 'CREATE_FLOW_PASS')).toBe(true);
    expect(p.valid).toBe(true);
  });
  it('discards model-supplied commands, uses actual prices, and falls back on model failure', async () => {
    const { repo } = await setup();
    const before = await repo.getSnapshot(time);
    create.mockResolvedValueOnce({
      output_text: JSON.stringify({
        categories: ['food'],
        budget: 40,
        price: 0,
        commands: [{ type: 'RESET_COLD_START' }],
      }),
    });
    const live = await previewTurn(repo, crewId, { message: 'ceva sărat' }, time, 'mock');
    expect(live.fallbackUsed).toBe(false);
    expect(live.choices[0].price).toBe(35);
    create.mockRejectedValue(Error('Offline'));
    const fallback = await previewTurn(repo, crewId, { message: 'We want to eat' }, time, 'mock');
    expect(fallback.fallbackUsed).toBe(true);
    expect(fallback.intent.categories).toEqual(['food']);
    expect(await repo.getSnapshot(time)).toEqual(before);
  });
  it('rechecks remaining seats before confirming a booking', async () => {
    const { repo, preview } = await setup();
    const answer = await preview('Vrem la roata panoramică');
    const choice = answer.choices[0];
    expect(choice.kind).toBe('book');
    const session = (await repo.getSnapshot(time)).sessions[choice.sessionId!];
    const res = await repo.executeCommand(
      { type: 'ADD_WALK_INS', sessionId: session.id, partySize: session.capacity },
      time,
    );
    expect(res.ok).toBe(true);
    const check = await preview('', {
      previous: answer.intent,
      choiceKey: choiceKey(choice),
      activeId: null,
    });
    expect(check.valid).toBe(false);
    expect(check.choices.length).toBeGreaterThan(0);
  });
  it('finds a faster alternative and leaves the QR unchanged until confirmation', async () => {
    const { repo } = await setup();
    const result = await repo.executeCommand(
      {
        type: 'CREATE_FLOW_PASS',
        crewId,
        stopVenueIds: ['smash-burger-lab'],
        originAnchorId: 'PLAZA_CENTRAL',
        nextStage: 'Main Stage',
        targetArrivalMin: 1215,
      },
      time,
    );
    const { snapshot } = await repo.executeCommand(
      { type: 'PATCH_VENUE', venueId: 'smash-burger-lab', patch: { physicalQueue: 45 } },
      time,
    );
    const pass = Object.values(snapshot.flowPasses).find((p) => p.crewId === crewId)!;
    const [alt] = computeQueueRerouteAlerts([pass], snapshot.venues, snapshot);
    expect(alt.minutesSaved).toBeGreaterThan(5);
    expect(result.snapshot.flowPasses[pass.id].passCode).toBe(pass.passCode);
    const rerouted = await repo.executeCommand(
      {
        type: 'REROUTE_FLOW_PASS',
        actorCrewId: crewId,
        flowPassId: pass.id,
        oldVenueId: alt.oldVenue.id,
        newVenueId: alt.newVenue.id,
      },
      time,
    );
    expect(rerouted.snapshot.flowPasses[pass.id].status).toBe('REROUTED');
    expect(rerouted.snapshot.flowPasses[pass.id].replacedByPassCode).not.toBe(pass.passCode);
  });
});
