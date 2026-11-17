import type { PublicLotDetailState } from '../index.ts';

export function createLotRefresh(load: () => Promise<PublicLotDetailState>, publish: (value: PublicLotDetailState) => void) {
  let generation = 0;
  let active = true;
  return {
    async refresh() {
      const request = ++generation;
      let value: PublicLotDetailState;
      try { value = await load(); }
      catch { value = { status: 'error', error: 'Unable to refresh lot' }; }
      if (active && request === generation) publish(value);
    },
    dispose() { active = false; generation++; },
  };
}
