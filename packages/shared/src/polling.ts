export interface VisibilitySource {
  visibilityState?: string;
  addEventListener?: (type: 'visibilitychange', listener: () => void) => void;
  removeEventListener?: (type: 'visibilitychange', listener: () => void) => void;
}

export interface PollingControllerOptions<TState> {
  clearTimeoutImpl?: (timer: unknown) => void;
  hiddenIntervalMs: number;
  initialState: TState;
  isErrorState?: (state: TState) => boolean;
  isFinalState: (state: TState) => boolean;
  load: () => Promise<TState>;
  onState?: (state: TState) => void;
  setTimeoutImpl?: (callback: () => void, delayMs: number) => unknown;
  visibilitySource?: VisibilitySource;
  visibleIntervalMs: number;
}

export interface PollingController<TState, TReason extends string = string> {
  getState(): TState;
  handleVisibilityChange(): void;
  refreshNow(reason?: TReason): Promise<void>;
  setIntervals(intervals: { hiddenIntervalMs: number; visibleIntervalMs: number }): void;
  start(): Promise<void>;
  stop(): void;
}

const consecutiveErrorBackoffThreshold = 3;

export function createPollingController<TState, TReason extends string = string>(
  options: PollingControllerOptions<TState>,
): PollingController<TState, TReason> {
  const setTimer = options.setTimeoutImpl || ((callback, delayMs) => setTimeout(callback, delayMs));
  const clearTimer =
    options.clearTimeoutImpl || ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  let state = options.initialState;
  let stopped = true;
  let timer: unknown;
  let inFlight = false;
  let consecutiveErrors = 0;
  let visibleIntervalMs = options.visibleIntervalMs;
  let hiddenIntervalMs = options.hiddenIntervalMs;

  const emit = (nextState: TState) => {
    state = nextState;
    options.onState?.(state);
  };

  const clearScheduled = () => {
    if (timer !== undefined) {
      clearTimer(timer);
      timer = undefined;
    }
  };

  const scheduleNext = () => {
    clearScheduled();

    if (stopped || options.isFinalState(state)) {
      return;
    }

    const useBackoffInterval =
      options.visibilitySource?.visibilityState === 'hidden' ||
      consecutiveErrors >= consecutiveErrorBackoffThreshold;
    const delayMs = useBackoffInterval ? hiddenIntervalMs : visibleIntervalMs;

    timer = setTimer(() => {
      void controller.refreshNow('poll' as TReason);
    }, delayMs);
  };

  const visibilityListener = () => {
    controller.handleVisibilityChange();
  };

  const controller: PollingController<TState, TReason> = {
    getState() {
      return state;
    },
    handleVisibilityChange() {
      if (stopped) {
        return;
      }

      scheduleNext();
    },
    async refreshNow() {
      if (stopped || inFlight) {
        return;
      }

      inFlight = true;
      clearScheduled();

      try {
        const nextState = await options.load();
        emit(nextState);
        consecutiveErrors = options.isErrorState?.(nextState) ? consecutiveErrors + 1 : 0;
      } catch (error) {
        consecutiveErrors += 1;
        throw error;
      } finally {
        inFlight = false;
        scheduleNext();
      }
    },
    setIntervals(intervals) {
      visibleIntervalMs = intervals.visibleIntervalMs;
      hiddenIntervalMs = intervals.hiddenIntervalMs;
      if (!stopped && !inFlight) {
        scheduleNext();
      }
    },
    async start() {
      if (!stopped) {
        return;
      }

      stopped = false;
      options.visibilitySource?.addEventListener?.('visibilitychange', visibilityListener);
      await controller.refreshNow('start' as TReason);
    },
    stop() {
      stopped = true;
      clearScheduled();
      options.visibilitySource?.removeEventListener?.('visibilitychange', visibilityListener);
    },
  };

  return controller;
}
