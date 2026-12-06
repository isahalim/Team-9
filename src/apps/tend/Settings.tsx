// F6 Profile: her plant, her responses over time, and the controls: pause, how often, topics, mode, sources, surfaces,
// privacy, and delete everything. The tab bar still imports this screen as Settings.
// Every switch takes effect at once and is written to personal context, so the rules can explain themselves.
// A switch says what it is in its title. Notes are a few words, and most rows have none.

import { useState } from 'react';
import {
  Actions, ActionsButton, ActionsGroup, ActionsLabel, BlockTitle, Dialog, DialogButton, List, ListButton, ListItem, Navbar, Page, Radio, Stepper, Toggle,
} from 'konsta/react';
import { dayOf, fmtShortDate, fmtTime } from '../../engine/clock';
import { RULES, UNTIL_I_SAY } from '../../engine/config';
import { FINDINGS_PACK } from '../../engine/findings';
import { APP_LABEL } from '../../engine/idle';
import { plantOf } from '../../engine/plant';
import { herLines } from '../../engine/responses';
import { isPaused } from '../../engine/rules';
import type { AppId, Mode } from '../../engine/types';
import { useStore } from '../../store/store';
import { Responses } from './Responses';
import { NAV, SOURCES, SURFACES, TOPICS, flip } from './shared';

const WATCHABLE: AppId[] = ['clips', 'feed', 'shop', 'eats'];
const MODES: { id: Mode; title: string; note: string }[] = [
  { id: 'cycle', title: 'Cycle-led', note: 'Counts from Day 1' },
  { id: 'symptom', title: 'Symptom-led', note: 'No predictions, no phases' },
];

export function Settings() {
  const world = useStore((s) => s.world);
  const { patchProfile, pause, setMode, deleteEverything } = useStore.getState();
  const [pausing, setPausing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reading, setReading] = useState(false);
  const { profile, ctx, now } = world;
  const plant = plantOf(ctx, now).stage;
  const day = dayOf(now, ctx.installedAt);
  const said = herLines(ctx.thread);
  const paused = isPaused(profile, now);
  const pausedLabel = !paused ? 'Off' : profile.pausedUntil === UNTIL_I_SAY ? 'Until I say' : `Until ${fmtShortDate(profile.pausedUntil!)}, ${fmtTime(profile.pausedUntil!)}`;
  const setBudget = (n: number) => patchProfile((p) => { p.dailyBudget = n; }, `Daily budget set to ${n}`);
  const pick = (how: 'day' | 'week' | 'until' | 'resume') => { setPausing(false); pause(how); };

  return (
    <Page className="pb-28">
      <Navbar colors={NAV} title="Profile" />

      <List strong inset>
        <ListItem
          title={plant.name} text={day === 0 ? 'Planted today' : `${day} day${day === 1 ? '' : 's'}`}
          media={<span className="tend-bob block text-[44px] leading-none" aria-hidden="true">{plant.glyph}</span>}
        />
      </List>

      <List strong inset>
        <ListItem link title="Responses" after={said || undefined} onClick={() => setReading(true)} />
      </List>

      <List strong inset dividers>
        <ListItem link title="Pause" after={pausedLabel} onClick={() => setPausing(true)} />
        <ListItem
          title="Questions a day, at most"
          after={(
            <Stepper
              small rounded value={profile.dailyBudget}
              onMinus={() => setBudget(Math.max(0, profile.dailyBudget - 1))}
              onPlus={() => setBudget(Math.min(RULES.maxPerDay, profile.dailyBudget + 1))}
            />
          )}
        />
      </List>

      <BlockTitle>Topics</BlockTitle>
      <List strong inset dividers>
        {TOPICS.map((t) => {
          const muted = profile.mutedTopics.includes(t.id);
          return (
            <ListItem
              key={t.id} label title={t.title}
              after={<Toggle component="div" checked={!muted} onChange={() => patchProfile((p) => { p.mutedTopics = flip(p.mutedTopics, t.id); }, `${muted ? 'Unmuted' : 'Muted'} the topic "${t.id}"`)} />}
            />
          );
        })}
      </List>

      <BlockTitle>Mode</BlockTitle>
      <List strong inset dividers>
        {MODES.map((m) => (
          <ListItem
            key={m.id} label title={m.title} footer={m.note}
            media={<Radio component="div" name="mode" value={m.id} checked={profile.mode === m.id} onChange={() => { if (profile.mode !== m.id) setMode(m.id); }} />}
          />
        ))}
      </List>

      <BlockTitle>Sources</BlockTitle>
      <List strong inset dividers>
        {SOURCES.map((s) => {
          const on = profile.sources[s.id];
          return (
            <ListItem
              key={s.id} label title={s.title} footer={s.note}
              after={<Toggle component="div" checked={on} onChange={() => patchProfile((p) => { p.sources[s.id] = !on; }, `${s.title} turned ${on ? 'off' : 'on'}`)} />}
            />
          );
        })}
      </List>
      {profile.sources.usage && (
        <>
          <BlockTitle>Apps</BlockTitle>
          <List strong inset dividers>
            {WATCHABLE.map((app) => {
              const on = profile.watchedApps.includes(app);
              return (
                <ListItem
                  key={app} label title={APP_LABEL[app]}
                  after={<Toggle component="div" checked={on} onChange={() => patchProfile((p) => { p.watchedApps = flip(p.watchedApps, app); }, `${APP_LABEL[app]} ${on ? 'no longer watched' : 'watched'}`)} />}
                />
              );
            })}
          </List>
        </>
      )}

      <BlockTitle>Where I show up</BlockTitle>
      <List strong inset dividers>
        {SURFACES.map((s) => {
          const on = profile.surfaces[s.id];
          return (
            <ListItem
              key={s.id} label title={s.title} footer={s.note}
              after={<Toggle component="div" checked={on} onChange={() => patchProfile((p) => { p.surfaces[s.id] = !on; }, `${s.title} turned ${on ? 'off' : 'on'}`)} />}
            />
          );
        })}
      </List>

      <BlockTitle>Privacy</BlockTitle>
      <List strong inset dividers>
        <ListItem title="Your data" after="On this phone" />
        <ListItem
          label title="Share anonymous reaction logs" footer="Answered or ignored, never your data"
          after={(
            <Toggle
              component="div" checked={profile.anonymousLogs}
              onChange={() => patchProfile((p) => { p.anonymousLogs = !p.anonymousLogs; }, `Anonymous logs turned ${profile.anonymousLogs ? 'off' : 'on'}`)}
            />
          )}
        />
        <ListItem title="Findings pack" after={FINDINGS_PACK.version} footer="Illustrative, not clinically reviewed" />
      </List>

      <List strong inset>
        <ListButton colors={{ textIos: 'text-red-500' }} onClick={() => setDeleting(true)}>Delete everything</ListButton>
      </List>

      <Actions opened={pausing} onBackdropClick={() => setPausing(false)}>
        <ActionsGroup>
          <ActionsLabel>Pause all questions</ActionsLabel>
          <ActionsButton onClick={() => pick('day')}>For a day</ActionsButton>
          <ActionsButton onClick={() => pick('week')}>For a week</ActionsButton>
          <ActionsButton onClick={() => pick('until')}>Until I say</ActionsButton>
          {paused && <ActionsButton onClick={() => pick('resume')}>Resume now</ActionsButton>}
        </ActionsGroup>
        <ActionsGroup>
          <ActionsButton bold onClick={() => setPausing(false)}>Cancel</ActionsButton>
        </ActionsGroup>
      </Actions>

      <Dialog
        opened={deleting}
        onBackdropClick={() => setDeleting(false)}
        title="Delete everything?"
        content="This cannot be undone."
        buttons={(
          <>
            <DialogButton onClick={() => setDeleting(false)}>Cancel</DialogButton>
            <DialogButton strong onClick={() => { setDeleting(false); deleteEverything(); }}>Delete</DialogButton>
          </>
        )}
      />

      <Responses opened={reading} onClose={() => setReading(false)} />
    </Page>
  );
}
