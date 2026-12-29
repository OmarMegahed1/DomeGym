import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { gymClient } from './api/gymClient';
import type { GymApi } from './api/gymClient';
import { sessionClient } from './api/sessionClient';
import type { SessionApi } from './api/sessionClient';
import type { UserApi } from './api/userClient';
import { userClient } from './api/userClient';

export interface Services {
  user: UserApi;
  gym: GymApi;
  session: SessionApi;
}

export const ServicesContext = createContext<Services | null>(null);

export function useServices(): Services {
  const context = useContext(ServicesContext);
  if (context === null) {
    throw new Error('useServices must be used within a ServicesContext provider');
  }
  return context;
}

export function createDefaultServices(): Services {
  return {
    user: userClient,
    gym: gymClient,
    session: sessionClient,
  };
}

export function ServicesProvider({
  children,
  services,
}: {
  children: ReactNode;
  services?: Services;
}) {
  const context = useContext(ServicesContext);
  const value = services ?? context ?? createDefaultServices();
  return (
    <ServicesContext.Provider value={value}>{children}</ServicesContext.Provider>
  );
}
