// The app she rarely opens: setup once, then Today (mood cards), Patterns and Profile.
// Everything in here is private to her. Nothing in here is glanceable.
// The whole app sits in "the sea": a bright gradient that takes the colour of the mood she picked today.

import { useState } from 'react';
import { Icon, Tabbar, TabbarLink, ToolbarPane } from 'konsta/react';
import { ChartBarFill, PersonCropCircleFill, SmileyFill } from 'framework7-icons/react';
import { moodToday } from '../../engine/status';
import { lookOf } from '../../mood';
import { useStore } from '../../store/store';
import { Patterns } from './Patterns';
import { Settings } from './Settings';
import { Setup, SetupDone } from './Setup';
import { Today } from './Today';
import { BAR } from './shared';

function Tabs() {
  const tab = useStore((s) => s.tend.tab);
  // A weekly summary that has been computed and not opened yet.
  const fresh = useStore((s) => s.world.ctx.weekly.readyDay !== null && s.world.ctx.weekly.openedDay !== s.world.ctx.weekly.readyDay);
  const setTendTab = useStore((s) => s.setTendTab);
  return (
    <>
      {tab === 'today' && <Today />}
      {tab === 'patterns' && <Patterns />}
      {tab === 'settings' && <Settings />}
      <Tabbar labels icons colors={BAR} className="fixed bottom-0 left-0">
        <ToolbarPane>
          <TabbarLink active={tab === 'today'} onClick={() => setTendTab('today')} icon={<Icon ios={<SmileyFill className="h-7 w-7" />} />} label="Today" />
          <TabbarLink
            active={tab === 'patterns'} onClick={() => setTendTab('patterns')} label="Patterns"
            icon={<Icon ios={<ChartBarFill className="h-7 w-7" />} badge={fresh && tab !== 'patterns' ? '1' : undefined} badgeColors={{ bg: 'bg-primary' }} />}
          />
          <TabbarLink active={tab === 'settings'} onClick={() => setTendTab('settings')} icon={<Icon ios={<PersonCropCircleFill className="h-7 w-7" />} />} label="Profile" />
        </ToolbarPane>
      </Tabbar>
    </>
  );
}

export function TendApp() {
  const setupDone = useStore((s) => s.world.profile.setupDone);
  const mood = useStore((s) => moodToday(s.world.ctx, s.world.now));
  const home = useStore((s) => s.home);
  // The last setup step is shown after setup has been saved.
  const [welcome, setWelcome] = useState(false);
  return (
    <div className={`tend-sea ${lookOf(mood).theme} absolute inset-0`} data-mood={mood ?? undefined}>
      {welcome ? <SetupDone onClose={home} /> : setupDone ? <Tabs /> : <Setup onFinished={() => setWelcome(true)} />}
    </div>
  );
}
