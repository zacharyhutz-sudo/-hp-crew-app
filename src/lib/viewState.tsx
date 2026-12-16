import React from 'react';

// Per signed-in session only. Keep filters across tab switches, never form drafts.
const Views = React.createContext(new Map<string, unknown>());
export function ViewState({children}: React.PropsWithChildren) {
  const [values] = React.useState(() => new Map<string, unknown>());
  return <Views.Provider value={values}>{children}</Views.Provider>;
}
export function useFilter<T>(key: string, initial: T) {
  const values = React.useContext(Views);
  const [value,set] = React.useState<T>(() => values.has(key) ? values.get(key) as T : initial);
  React.useEffect(() => { values.set(key,value); },[values,key,value]);
  return [value,set] as const;
}
