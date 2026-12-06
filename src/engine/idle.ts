// Idle scrolling or looking for something? The detector reads the rhythm of one session, never its content.
// This is the ideal behaviour. What iOS can really report is a question for the native build.

import { MIN, fmtDuration } from './clock';
import { RULES } from './config';
import type { AppId, Profile, Screen, Session } from './types';

export const APP_LABEL: Record<Screen, string> = {
  lock: 'Lock screen', home: 'Home screen', clips: 'Clips', feed: 'Feed', shop: 'Shop', eats: 'Eats', calendar: 'Calendar', tend: 'Tend',
};

export const isWatchedApp = (app: Screen, profile: Profile): app is AppId =>
  app !== 'lock' && app !== 'home' && app !== 'tend' && profile.watchedApps.includes(app);

export interface IdleCheck { idle: boolean; reason: string }

export function isIdle(session: Session | null, profile: Profile, now: number): IdleCheck {
  const no = (reason: string): IdleCheck => ({ idle: false, reason });
  if (!profile.surfaces.liveActivities) return no('Live Activities are off: the widget carries questions instead');
  if (!profile.sources.usage) return no('App-usage rhythm is off: it cannot tell when she is idle');
  if (!session || session.app === 'lock' || session.app === 'home') return no('Not in an app: no idle moment yet');
  if (session.app === 'tend') return no('She is in the companion app itself');
  if (!isWatchedApp(session.app, profile)) return no(`${APP_LABEL[session.app]} is not on her watch list`);
  const app = APP_LABEL[session.app];
  if (session.searchFocused) return no(`Search field active in ${app}: she is looking for something`);
  if (session.lastTypingAt !== null && now - session.lastTypingAt < RULES.typingCooldownMin * MIN) return no(`She just typed in ${app}: purposeful, so it waits`);
  const length = now - session.startedAt;
  if (length < RULES.idleMinSessionMin * MIN) return no(`Only ${fmtDuration(length)} in ${app}: too early to call it idle`);
  if (session.scrolls < RULES.idleMinScrolls) return no(`Open in ${app} but hardly scrolling`);
  if (session.lastScrollAt === null || now - session.lastScrollAt > RULES.idleRecentScrollMin * MIN) return no(`Stopped scrolling in ${app}`);
  return { idle: true, reason: `Scrolling ${app} for ${fmtDuration(length)} without typing or searching` };
}
