const configuredAvailability = import.meta.env.VITE_PARTY_RUNS_ENABLED?.trim()

export const partyRunsEnabled = configuredAvailability
  ? configuredAvailability === 'true'
  : import.meta.env.DEV
