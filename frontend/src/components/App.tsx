import { AuthProvider, useAuth } from '../auth/AuthContext';
import { ServicesProvider } from '../services';
import { WizardProvider, useWizard, STEP_TITLES, STEP } from '../wizard/WizardContext';
import { SignInStep, MyProfilesStep, SubscriptionStep, GymStep, TrainerProfileStep,
  ParticipantProfileStep, AddTrainerStep, RoomStep, SessionStep, ReservationStep,
  SessionsBrowseStep } from './Steps';

function renderStep(step: number) {
  switch (step) {
    case 0:
      return <SignInStep />;
    case 1:
      return <MyProfilesStep />;
    case 2:
      return <SubscriptionStep />;
    case 3:
      return <GymStep />;
    case 4:
      return <TrainerProfileStep />;
    case 5:
      return <ParticipantProfileStep />;
    case 6:
      return <AddTrainerStep />;
    case 7:
      return <RoomStep />;
    case 8:
      return <SessionStep />;
    case 9:
      return <ReservationStep />;
    case 10:
      return <SessionsBrowseStep />;
    default:
      return null;
  }
}

export function Shell() {
  const auth = useAuth();
  const wizard = useWizard();

  return (
    <div className="app">
      <header className="app-header">
        <h1>Dome-Gym</h1>
        {auth.user ? (
          <div className="app-user">
            <span>
              Signed in as {auth.user.firstName} {auth.user.lastName} ({auth.user.email})
            </span>
            <button type="button" className="button" onClick={() => auth.logout()}>
              Log out
            </button>
          </div>
        ) : null}
      </header>
      <nav className="stepper">
        {STEP_TITLES.map((title, index) => {
          const blocked = wizard.isStepBlocked(index);
          return (
            <button
              key={title}
              type="button"
              className={'stepper-button' + (index === wizard.step ? ' active' : '')}
              disabled={blocked}
              title={
                blocked
                  ? 'Waiting for the Admin Profile to propagate to Gym Management'
                  : undefined
              }
              onClick={() => wizard.goTo(index)}
            >
              {index + 1}. {title}
            </button>
          );
        })}
      </nav>
      <main className="step-content">
        {renderStep(wizard.step)}
        {wizard.error ? <div className="form-error" role="alert">{wizard.error}</div> : null}
        {wizard.notice ? <div className="form-notice">{wizard.notice}</div> : null}
        {wizard.waiting ? <div className="form-waiting">{wizard.waiting}</div> : null}
        {wizard.waitFailed ? (
          <div className="form-error" role="alert">
            {wizard.adminTimedOut
              ? 'Propagation timed out while waiting for the Admin Profile to appear in Gym Management. Retry the wait.'
              : 'Propagation timed out. Retry the wait for the record to appear.'}
            {wizard.waitFailureStep === STEP.session && wizard.sessionRetryGymName ? (
              <span className="retry-target-gym">
                {' '}
                The Session will be created in the selected Gym (
                {wizard.sessionRetryGymName}).
              </span>
            ) : null}
            <button type="button" className="button" onClick={() => void wizard.retryWait()}>
              Retry
            </button>
          </div>
        ) : null}
      </main>
    </div>
  );
}

export function App() {
  return (
    <ServicesProvider>
      <AuthProvider>
        <WizardProvider>
          <Shell />
        </WizardProvider>
      </AuthProvider>
    </ServicesProvider>
  );
}
