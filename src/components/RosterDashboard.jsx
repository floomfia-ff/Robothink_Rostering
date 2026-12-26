import { useState } from 'react'
import { RosterProvider, useRoster } from '../context/RosterContext.jsx'
import { ConfirmProvider } from './ConfirmProvider.jsx'
import AvailabilityPanel from './AvailabilityPanel.jsx'
import CoachProfiles from './CoachProfiles.jsx'
import CoachSwapModal from './CoachSwapModal.jsx'
import { Glide } from './Motion.jsx'
import HeaderControls from './HeaderControls.jsx'
import PhoneRoster from './PhoneRoster.jsx'
import RulesTab from './RulesTab.jsx'
import TopNav, { PhoneNav } from './TopNav.jsx'
import VenueProfiles from './VenueProfiles.jsx'
import WeeklyGrid from './WeeklyGrid.jsx'
import { usePhone } from '../lib/phone.js'

// Takes no input until the roster kept from last time has been checked with the server. No box of its own in the layout.
function Checked({ children }) {
  return <div inert={!!useRoster().checking} className="contents">{children}</div>
}

// Names travel to where they are moved, and another week comes in from its side.
function Week({ children }) {
  const { week, weekId } = useRoster()
  return (
    <div className="min-w-[1380px] overflow-x-clip">
      <Glide watch={week} page={weekId}>{children}</Glide>
    </div>
  )
}

export default function RosterDashboard() {
  const [tab, setTab] = useState('roster')
  const phone = usePhone()
  const Nav = phone ? PhoneNav : TopNav
  return (
    <RosterProvider>
      <ConfirmProvider>
      <div className="min-h-screen bg-slate-100">
        <Nav tab={tab} setTab={setTab} />

        <main key={tab} className={`rt-page mx-auto max-w-[1700px] print:p-0 ${phone ? 'pb-[calc(5rem+env(safe-area-inset-bottom))]' : ''} ${phone && tab === 'roster' ? '' : 'space-y-4 px-4 pt-4 md:pb-4'}`}>
          {phone && tab === 'roster' ? (
            <PhoneRoster />
          ) : tab === 'roster' ? (
            <>
              <HeaderControls />
              {/* one scroll area so the grid and availability columns stay aligned */}
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white print:overflow-visible print:rounded-none print:border-0">
                <Checked>
                  <Week>
                    <WeeklyGrid />
                    <AvailabilityPanel />
                  </Week>
                </Checked>
              </div>
              <CoachSwapModal />
            </>
          ) : tab === 'profiles' ? (
            <Checked><CoachProfiles /></Checked>
          ) : tab === 'rules' ? (
            <Checked><RulesTab /></Checked>
          ) : (
            <Checked><VenueProfiles /></Checked>
          )}
        </main>
      </div>
      </ConfirmProvider>
    </RosterProvider>
  )
}
